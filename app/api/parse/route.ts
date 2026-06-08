import { NextRequest, NextResponse } from "next/server";
import { del } from "@vercel/blob";
import { parseTranscript, fetchUrlText } from "@/lib/parsers";
import { extractFile } from "@/lib/extractors";
import { transcribeAudio, isAudioFile } from "@/lib/extractors/audio";
import { classifyError, missingKeyError } from "@/lib/errors";
import type { Transcript } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 300;

const FORMAT_TO_SOURCE: Record<string, Transcript["source"]> = {
  pdf: "pdf",
  docx: "docx",
  rtf: "rtf",
  html: "html",
  markdown: "markdown",
  audio: "audio",
};

export async function POST(req: NextRequest) {
  try {
    const ct = req.headers.get("content-type") || "";

    let text = "";
    let hint: Transcript["source"] | undefined;

    if (ct.includes("multipart/form-data")) {
      const form = await req.formData();
      const file = form.get("file");
      if (!file || !(file instanceof File)) {
        return NextResponse.json({ error: "no file uploaded" }, { status: 400 });
      }

      if (isAudioFile(file.name)) {
        const byoKey = (form.get("byoKey") as string) || "";
        const whisperKey = byoKey || process.env.OPENAI_API_KEY;
        if (!whisperKey) {
          const c = missingKeyError("openai");
          return NextResponse.json(
            {
              error: c.message,
              code: c.code,
              provider: c.provider,
              needsByoKey: true,
            },
            { status: 402 },
          );
        }
        const language = (form.get("language") as string) || undefined;
        try {
          text = await transcribeAudio({ file, apiKey: whisperKey, language });
        } catch (err) {
          const c = classifyError(err, "openai");
          return NextResponse.json(
            {
              error: c.message,
              code: c.code,
              provider: c.provider,
              needsByoKey: c.needsByoKey,
            },
            { status: c.needsByoKey ? 402 : 502 },
          );
        }
        hint = "audio";
      } else {
        const extracted = await extractFile(file);
        text = extracted.text;
        hint = FORMAT_TO_SOURCE[extracted.format];
      }
    } else {
      const body = await req.json();

      // Audio uploaded to Blob from the browser (bypasses the 4.5 MB function
      // body limit). Fetch the bytes here and transcribe via Whisper.
      if (body.audioUrl) {
        const whisperKey = body.byoKey || process.env.OPENAI_API_KEY;
        if (!whisperKey) {
          const c = missingKeyError("openai");
          return NextResponse.json(
            { error: c.message, code: c.code, provider: c.provider, needsByoKey: true },
            { status: 402 },
          );
        }
        let audioBytes: ArrayBuffer;
        try {
          const blobRes = await fetch(body.audioUrl);
          if (!blobRes.ok) throw new Error(`fetch blob ${blobRes.status}`);
          audioBytes = await blobRes.arrayBuffer();
        } catch {
          return NextResponse.json(
            { error: "Could not read the uploaded audio. Please try again." },
            { status: 502 },
          );
        }
        const filename =
          typeof body.filename === "string" ? body.filename : "audio.mp3";
        const file = new File([audioBytes], filename, { type: "audio/mpeg" });
        try {
          text = await transcribeAudio({
            file,
            apiKey: whisperKey,
            language: body.language,
          });
        } catch (err) {
          const c = classifyError(err, "openai");
          return NextResponse.json(
            { error: c.message, code: c.code, provider: c.provider, needsByoKey: c.needsByoKey },
            { status: c.needsByoKey ? 402 : 502 },
          );
        } finally {
          // Best-effort cleanup of the transient upload.
          void del(body.audioUrl).catch(() => {});
        }
        hint = "audio";
      } else {
        text = body.text ?? "";
        if (body.url && !text) {
          text = await fetchUrlText(body.url);
          hint = "url";
        }
      }
    }

    if (!text.trim()) {
      return NextResponse.json(
        { error: "no extractable text in input" },
        { status: 400 },
      );
    }

    const transcript = parseTranscript(text, hint);
    if (transcript.utterances.length === 0) {
      return NextResponse.json(
        { error: "no utterances found in input" },
        { status: 400 },
      );
    }

    return NextResponse.json({ transcript });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
