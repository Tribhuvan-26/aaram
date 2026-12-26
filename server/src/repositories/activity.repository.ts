import type { Db } from "../db/transaction.js";
import type { Page } from "../validation.js";

/** What staff did for active patients, newest first. Values are left out. */
export async function listActivity(
  db: Db,
  filter: { actorId?: string | undefined },
  page: Page
) {
  const result = await db.query(
    `SELECT a.id, a.actor_id, u.full_name AS actor_name, a.patient_id,
            a.action, a.entity_type, a.entity_id, a.created_at
     FROM audit_logs a
     JOIN users u ON u.id = a.actor_id
     JOIN patients p ON p.id = a.patient_id AND p.is_active = TRUE
     WHERE ($1::uuid IS NULL OR a.actor_id = $1)
     ORDER BY a.created_at DESC, a.id DESC
     LIMIT $2 OFFSET $3`,
    [filter.actorId, page.limit, page.offset]
  );
  return result.rows;
}
