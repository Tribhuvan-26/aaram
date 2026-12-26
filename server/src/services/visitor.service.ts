import { pool } from "../db/pool.js";
import { withTransaction, type Db } from "../db/transaction.js";
import { HttpError } from "../errors.js";
import { recordAudit } from "../repositories/audit.repository.js";
import { findContact } from "../repositories/contact.repository.js";
import { hasMedia } from "../repositories/media.repository.js";
import { lockPatient } from "../repositories/patient.repository.js";
import { resetCheck } from "../repositories/visitor-check.repository.js";
import * as visitors from "../repositories/visitor.repository.js";
import type { AuthUser } from "../types/auth.js";
import { id, type Page } from "../validation.js";
import { getPatient } from "./patient.service.js";
import { askContact, prepareCheck } from "./visitor-check.service.js";

export const listVisitors = (patientId: string, page: Page) =>
  visitors.listVisitors(pool, patientId, page);

/** An uploaded file must be this patient's own. Other keys are kept as they are. */
async function requireOwnMedia(
  db: Db,
  patientId: string,
  refs: {
    photo_ref?: string | null | undefined;
    voice_message_ref?: string | null | undefined;
  }
): Promise<void> {
  const files = [
    ["photo", refs.photo_ref],
    ["voice", refs.voice_message_ref],
  ] as const;
  for (const [kind, ref] of files) {
    if (
      ref &&
      id.safeParse(ref).success &&
      !(await hasMedia(db, patientId, ref.toLowerCase(), kind))
    ) {
      throw new HttpError(400, `The ${kind} was not found; send it again`);
    }
  }
}

/** Also asks the first contact, if there is one, whether they know the visitor. */
export async function createVisitor(
  user: AuthUser,
  patientId: string,
  input: visitors.NewVisitor
) {
  const { visitorId, request } = await withTransaction(async (db) => {
    // Before reading the contact, so a change of contact cannot miss a link made at the same moment.
    await lockPatient(db, patientId);
    await requireOwnMedia(db, patientId, input);
    const visitor = await visitors.insertVisitor(db, patientId, user.id, input);
    await recordAudit(db, {
      actorId: user.id,
      patientId,
      action: "visitor.created",
      entityType: "visitor",
      entityId: visitor.id,
      newValues: { consent_given: input.consent_given },
    });
    const contact = await findContact(db, patientId);
    return {
      visitorId: visitor.id,
      request: contact && (await prepareCheck(db, visitor.id, contact)),
    };
  });
  if (request) {
    const patient = await getPatient(patientId);
    await askContact(request, input, patient!.full_name);
  }
  return visitors.findVisitor(pool, visitorId);
}

type Changes = { [K in keyof visitors.Visitor]?: visitors.Visitor[K] | undefined };

async function change(
  user: AuthUser,
  patientId: string,
  visitorId: string,
  action: "visitor.updated" | "visitor.visited",
  changes: Changes
) {
  return withTransaction(async (db) => {
    const before = await visitors.lockVisitor(db, patientId, visitorId);
    if (!before) throw new HttpError(404, "Visitor not found");

    const next = { ...before, ...(changes as Partial<visitors.Visitor>) };
    if (!next.voice_message_ref) next.voice_ms = 0;
    if (!next.consent_given && (next.photo_ref || next.voice_message_ref)) {
      throw new HttpError(400, "Consent is needed for a photo or voice message");
    }
    await requireOwnMedia(db, patientId, changes);
    // The first contact answered about the old name, so it says nothing about a new one.
    // A refusal stays: editing must not clear a warning.
    if (
      before.check_status !== "refused" &&
      (next.full_name !== before.full_name ||
        next.relationship !== before.relationship)
    ) {
      await resetCheck(db, visitorId);
    }
    const after = await visitors.updateVisitor(db, next);

    const pick = (visitor: visitors.Visitor) => ({
      visit_purpose: visitor.visit_purpose,
      visited_at: visitor.visited_at,
      consent_given: visitor.consent_given,
    });
    await recordAudit(db, {
      actorId: user.id,
      patientId,
      action,
      entityType: "visitor",
      entityId: visitorId,
      oldValues: pick(before),
      newValues: pick(after),
    });
    return after;
  });
}

export const updateVisitor = (
  user: AuthUser,
  patientId: string,
  visitorId: string,
  changes: Changes
) => change(user, patientId, visitorId, "visitor.updated", changes);

/**
 * The same person came again. This visit, with its own message or none,
 * becomes the one the patient is reminded of next time.
 */
export const recordVisit = (
  user: AuthUser,
  patientId: string,
  visitorId: string,
  visit: {
    visit_purpose: string;
    voice_message_ref?: string | undefined;
    voice_ms?: number | undefined;
  }
) =>
  change(user, patientId, visitorId, "visitor.visited", {
    visit_purpose: visit.visit_purpose,
    voice_message_ref: visit.voice_message_ref ?? null,
    voice_ms: visit.voice_ms ?? 0,
    visited_at: new Date(),
  });
