import { NextRequest, NextResponse } from "next/server";
import {
  savePodcastMetadata,
  StorageNotConfiguredError,
  type PodcastRecord,
} from "@/lib/storage";

export const runtime = "nodejs";

// Saves the podcast RECORD only (small JSON). The audio MP3 is uploaded
// directly to Blob from the browser via /api/podcasts/upload, so the large
// payload never passes through this function — no 413.
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as Partial<PodcastRecord>;

    if (!body.title) {
      return NextResponse.json({ error: "title required" }, { status: 400 });
    }
    if (!body.slug || !/^[a-z0-9-]+$/.test(body.slug)) {
      return NextResponse.json(
        { error: "valid slug required" },
        { status: 400 },
      );
    }
    if (!body.audioUrl) {
      return NextResponse.json({ error: "audioUrl required" }, { status: 400 });
    }

    const record: PodcastRecord = {
      slug: body.slug,
      title: body.title,
      showNotes: body.showNotes ?? "",
      lines: body.lines ?? [],
      drivingQuestion: body.drivingQuestion,
      premise: body.premise,
      audioUrl: body.audioUrl,
      savedAt: new Date().toISOString(),
      mode: body.mode ?? "podcast",
      clawsOut: body.clawsOut ?? 3,
      model: body.model,
      hostNames: body.hostNames,
      cast: body.cast,
      narratorVoiceId: body.narratorVoiceId,
      research: body.research,
      sourceExcerpt: body.sourceExcerpt,
      sourceFormat: body.sourceFormat,
      speakerCount: body.speakerCount,
      utteranceCount: body.utteranceCount,
    };

    await savePodcastMetadata(record);

    return NextResponse.json({
      slug: record.slug,
      audioUrl: record.audioUrl,
      publicUrl: `/p/${record.slug}`,
    });
  } catch (err: unknown) {
    if (err instanceof StorageNotConfiguredError) {
      return NextResponse.json(
        { error: err.message, code: "storage_not_configured" },
        { status: 503 },
      );
    }
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
