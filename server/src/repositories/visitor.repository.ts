import type { Db } from "../db/transaction.js";
import type { Page } from "../validation.js";

export interface NewVisitor {
  full_name: string;
  relationship?: string | undefined;
  visit_purpose?: string | undefined;
  caption?: string | undefined;
  photo_ref?: string | undefined;
  voice_message_ref?: string | undefined;
  consent_given: boolean;
  visited_at?: string | undefined;
  prompt_language?: string | undefined;
  voice_ms?: number | undefined;
}

const COLUMNS = `id, patient_id, recorded_by,
  (SELECT u.full_name FROM users u WHERE u.id = recorded_by)
    AS recorded_by_name,
  full_name, relationship,
  visit_purpose, caption, photo_ref, voice_message_ref,
  consent_given, consent_at, visited_at, created_at,
  prompt_language, voice_ms,
  check_status, check_method, check_contact_name,
  (SELECT u.full_name FROM users u WHERE u.id = checked_by) AS checked_by_name,
  checked_at, check_email_sent_at, check_expires_at`;

export async function findVisitor(db: Db, visitorId: string) {
  const result = await db.query<{ id: string }>(
    `SELECT ${COLUMNS} FROM visitors WHERE id = $1`,
    [visitorId]
  );
  return result.rows[0]!;
}

export async function listVisitors(db: Db, patientId: string, page: Page) {
  const result = await db.query(
    `SELECT ${COLUMNS} FROM visitors
     WHERE patient_id = $1
     ORDER BY visited_at DESC, id DESC
     LIMIT $2 OFFSET $3`,
    [patientId, page.limit, page.offset]
  );
  return result.rows;
}

export async function insertVisitor(
  db: Db,
  patientId: string,
  recordedBy: string,
  visitor: NewVisitor
): Promise<{ id: string }> {
  const result = await db.query<{ id: string }>(
    `INSERT INTO visitors
       (patient_id, recorded_by, full_name, relationship, visit_purpose,
        caption, photo_ref, voice_message_ref, consent_given, consent_at,
        visited_at, prompt_language, voice_ms)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::boolean,
             CASE WHEN $9::boolean THEN NOW() END,
             COALESCE($10::timestamptz, NOW()), $11, COALESCE($12, 0))
     RETURNING ${COLUMNS}`,
    [
      patientId,
      recordedBy,
      visitor.full_name,
      visitor.relationship,
      visitor.visit_purpose,
      visitor.caption,
      visitor.photo_ref,
      visitor.voice_message_ref,
      visitor.consent_given,
      visitor.visited_at,
      visitor.prompt_language,
      visitor.voice_ms,
    ]
  );
  return result.rows[0]!;
}

export interface Visitor {
  id: string;
  full_name: string;
  relationship: string | null;
  visit_purpose: string | null;
  caption: string | null;
  photo_ref: string | null;
  voice_message_ref: string | null;
  consent_given: boolean;
  prompt_language: string | null;
  voice_ms: number;
  visited_at: Date;
  check_status: "not_checked" | "waiting" | "approved" | "refused";
}

/** Locks the row, so that two nurses never overwrite each other unseen. */
export async function lockVisitor(
  db: Db,
  patientId: string,
  visitorId: string
): Promise<Visitor | undefined> {
  const result = await db.query<Visitor>(
    `SELECT ${COLUMNS} FROM visitors
     WHERE id = $1 AND patient_id = $2 FOR UPDATE`,
    [visitorId, patientId]
  );
  return result.rows[0];
}

export async function updateVisitor(
  db: Db,
  visitor: Visitor
): Promise<Visitor> {
  const result = await db.query<Visitor>(
    `UPDATE visitors
     SET full_name = $2, relationship = $3, visit_purpose = $4, caption = $5,
         photo_ref = $6, voice_message_ref = $7, prompt_language = $8,
         voice_ms = $9, visited_at = $10, consent_given = $11::boolean,
         consent_at = CASE
           WHEN $11::boolean THEN COALESCE(consent_at, NOW())
         END
     WHERE id = $1
     RETURNING ${COLUMNS}`,
    [
      visitor.id,
      visitor.full_name,
      visitor.relationship,
      visitor.visit_purpose,
      visitor.caption,
      visitor.photo_ref,
      visitor.voice_message_ref,
      visitor.prompt_language,
      visitor.voice_ms,
      visitor.visited_at,
      visitor.consent_given,
    ]
  );
  return result.rows[0]!;
}
