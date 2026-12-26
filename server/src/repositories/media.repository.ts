import type { Db } from "../db/transaction.js";

export type MediaKind = "photo" | "voice";

export async function insertMedia(
  db: Db,
  media: {
    patientId: string;
    uploadedBy: string;
    kind: MediaKind;
    contentType: string;
    bytes: Buffer;
  }
): Promise<string> {
  const result = await db.query<{ id: string }>(
    `INSERT INTO media (patient_id, uploaded_by, kind, content_type, bytes)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id`,
    [
      media.patientId,
      media.uploadedBy,
      media.kind,
      media.contentType,
      media.bytes,
    ]
  );
  return result.rows[0]!.id;
}

export async function findMedia(db: Db, patientId: string, mediaId: string) {
  const result = await db.query<{ content_type: string; bytes: Buffer }>(
    "SELECT content_type, bytes FROM media WHERE id = $1 AND patient_id = $2",
    [mediaId, patientId]
  );
  return result.rows[0];
}

export async function hasMedia(
  db: Db,
  patientId: string,
  mediaId: string,
  kind: MediaKind
): Promise<boolean> {
  const result = await db.query(
    "SELECT 1 FROM media WHERE id::text = $1 AND patient_id = $2 AND kind = $3",
    [mediaId, patientId, kind]
  );
  return result.rows.length > 0;
}

/** Removes files of this patient that no visitor uses: replaced, or never saved. */
export async function deleteUnusedMedia(
  db: Db,
  patientId: string
): Promise<void> {
  await db.query(
    `DELETE FROM media m
     WHERE m.patient_id = $1
       AND m.created_at < NOW() - INTERVAL '1 hour'
       AND NOT EXISTS (
         SELECT 1 FROM visitors v
         WHERE v.patient_id = $1
           AND m.id::text IN (v.photo_ref, v.voice_message_ref)
       )`,
    [patientId]
  );
}
