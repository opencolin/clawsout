import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";

// Mints a short-lived client token so the browser can upload the audio MP3
// straight to Vercel Blob, bypassing the 4.5 MB serverless function body
// limit (the cause of the 413 "Request Entity Too Large" on save).
export async function POST(req: NextRequest) {
  const body = (await req.json()) as HandleUploadBody;
  try {
    const json = await handleUpload({
      body,
      request: req,
      onBeforeGenerateToken: async (pathname) => {
        // podcasts/<slug>/audio.mp3  → saved podcast audio
        // uploads/<name>            → transient source audio for transcription
        const isPodcastAudio =
          pathname.startsWith("podcasts/") && pathname.endsWith("/audio.mp3");
        const isTranscribeUpload = pathname.startsWith("uploads/");
        if (!isPodcastAudio && !isTranscribeUpload) {
          throw new Error("invalid upload path");
        }
        return {
          allowedContentTypes: [
            "audio/mpeg",
            "audio/mp3",
            "audio/wav",
            "audio/x-wav",
            "audio/mp4",
            "audio/m4a",
            "audio/x-m4a",
            "audio/ogg",
            "audio/flac",
            "audio/webm",
            "video/mp4",
            "video/webm",
            "application/octet-stream",
          ],
          addRandomSuffix: false,
          allowOverwrite: true,
          maximumSizeInBytes: 100 * 1024 * 1024, // 100 MB
        };
      },
      // Called by Vercel via webhook after upload completes. We persist the
      // podcast record separately from the client (see /api/podcasts), so
      // there is nothing to do here. This won't fire on localhost.
      onUploadCompleted: async () => {},
    });
    return NextResponse.json(json);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    // Only the genuine missing-credential signals — not the generic SDK error
    // prefix, which also fires on ordinary validation failures.
    const notConfigured =
      /BLOB_READ_WRITE_TOKEN|No token found|requires a token|missing.{0,15}token/i.test(
        msg,
      );
    return NextResponse.json(
      {
        error: notConfigured
          ? "Vercel Blob is not configured. Create a Blob store in your Vercel project → Storage, then redeploy."
          : msg,
        code: notConfigured ? "storage_not_configured" : undefined,
      },
      { status: notConfigured ? 503 : 400 },
    );
  }
}
