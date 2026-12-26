import { pool } from "../db/pool.js";
import { withTransaction } from "../db/transaction.js";
import { HttpError } from "../errors.js";
import * as media from "../repositories/media.repository.js";
import type { AuthUser } from "../types/auth.js";

/**
 * The type is read from the file itself, never taken from the sender, so a
 * page or script can not be stored and later served as something else.
 */
export function contentTypeOf(
  bytes: Buffer,
  kind: media.MediaKind
): string | undefined {
  const ascii = (from: number, to: number) =>
    bytes.subarray(from, to).toString("latin1");
  if (kind === "photo") {
    if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) {
      return "image/jpeg";
    }
    if (ascii(0, 8) === "\x89PNG\r\n\x1a\n") return "image/png";
    if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
    return undefined;
  }
  if (ascii(4, 8) === "ftyp") return "audio/mp4";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WAVE") return "audio/wav";
  if (bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) {
    return "audio/webm";
  }
  return undefined;
}

export async function saveMedia(
  user: AuthUser,
  patientId: string,
  kind: media.MediaKind,
  bytes: Buffer
) {
  const contentType = contentTypeOf(bytes, kind);
  if (!contentType) {
    throw new HttpError(
      415,
      kind === "photo"
        ? "Send a JPEG, PNG or WebP photo"
        : "The voice message could not be read as audio"
    );
  }
  return withTransaction(async (db) => {
    await media.deleteUnusedMedia(db, patientId);
    const id = await media.insertMedia(db, {
      patientId,
      uploadedBy: user.id,
      kind,
      contentType,
      bytes,
    });
    return { id, kind, content_type: contentType };
  });
}

export async function getMedia(patientId: string, mediaId: string) {
  const found = await media.findMedia(pool, patientId, mediaId);
  if (!found) throw new HttpError(404, "File not found");
  return found;
}
