import { put, list } from "@vercel/blob";
import type { ResearchFinding } from "./research";

export type PodcastRecord = {
  slug: string;
  title: string;
  showNotes: string;
  lines: { speaker: string; text: string }[];
  drivingQuestion?: string;
  premise?: string;
  audioUrl: string;
  savedAt: string;

  mode: "podcast" | "reenactment" | "documentary";
  clawsOut: number;
  model?: string;
  hostNames?: { a: string; b: string };
  cast?: Record<string, string>;
  narratorVoiceId?: string;

  research?: ResearchFinding[];

  sourceExcerpt?: string;
  sourceFormat?: string;
  speakerCount?: number;
  utteranceCount?: number;
};

export class StorageNotConfiguredError extends Error {
  constructor() {
    super(
      "Vercel Blob is not configured. Go to your Vercel project → Storage → Create a Blob store, then redeploy.",
    );
    this.name = "StorageNotConfiguredError";
  }
}

function detectMissingToken(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  // Only the genuine "no credential" signals — NOT the generic "Vercel Blob"
  // error prefix, which also appears on unrelated validation failures and
  // would wrongly tell the user storage is unconfigured.
  return /BLOB_READ_WRITE_TOKEN|No token found|requires a token|missing.{0,15}token/i.test(
    msg,
  );
}

// Writes the podcast record (small JSON). The audio is uploaded to Blob
// directly from the browser, so it never passes through the function body.
export async function savePodcastMetadata(
  record: PodcastRecord,
): Promise<{ slug: string; metadataUrl: string }> {
  try {
    const metaResult = await put(
      `podcasts/${record.slug}/metadata.json`,
      JSON.stringify(record),
      {
        access: "public",
        contentType: "application/json",
        addRandomSuffix: false,
        allowOverwrite: true,
      },
    );
    return { slug: record.slug, metadataUrl: metaResult.url };
  } catch (err: unknown) {
    if (detectMissingToken(err)) throw new StorageNotConfiguredError();
    throw err;
  }
}

export async function loadPodcast(slug: string): Promise<PodcastRecord | null> {
  try {
    const result = await list({
      prefix: `podcasts/${slug}/metadata.json`,
      limit: 1,
    });
    if (result.blobs.length === 0) return null;
    const res = await fetch(result.blobs[0].url, {
      cache: "no-store",
    });
    if (!res.ok) return null;
    return (await res.json()) as PodcastRecord;
  } catch (err: unknown) {
    if (detectMissingToken(err)) throw new StorageNotConfiguredError();
    return null;
  }
}
