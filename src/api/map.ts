import type {
  AuditEntry, Category, FirstContact, Handover, Language, Note, Nurse, Patient, Proposal, Visitor, VisitorCheck,
} from '@/data/types';
import { mediaUrl } from './client';
import type {
  ApiActivity, ApiContact, ApiFact, ApiHandover, ApiNote, ApiPatient, ApiUser, ApiVisitor, FieldType, PatientRecord,
} from './types';

const at = (time: string) => Date.parse(time);

export const toLanguage = (code: string | null): Language =>
  code?.startsWith('te') ? 'te-IN' : code?.startsWith('hi') ? 'hi-IN' : 'en-IN';

// The script decides the font, so an answer is readable whatever language it comes in.
export const languageOf = (text: string): Language =>
  /[\u0C00-\u0C7F]/.test(text) ? 'te-IN' : /[\u0900-\u097F]/.test(text) ? 'hi-IN' : 'en-IN';

// The app has no group for family contacts or conditions, so they are shown with care needs.
export function toCategory(type: FieldType, key: string): Category {
  if (type === 'medical_flag') return key.startsWith('allergy_') ? 'allergy' : key.startsWith('medication_') ? 'medication' : 'care_need';
  return type === 'family_contact' ? 'care_need' : type;
}

export function ageOn(birth: string | null, now: number): number | null {
  if (!birth) return null;
  const [year, month, day] = birth.split('-').map(Number);
  const today = new Date(now);
  const hadBirthday = today.getMonth() + 1 > month || (today.getMonth() + 1 === month && today.getDate() >= day);
  return today.getFullYear() - year - (hadBirthday ? 0 : 1);
}

// The server keeps "101" or "12, window bed". Anything that does not start with a number is shown as written.
export const showRoom = (room: string | null) => (room && /^\d/.test(room) ? `Room ${room}` : room);
export const storeRoom = (room: string) => room.trim().replace(/^room\s+(?=\d)/i, '') || null;

const toPatient = (p: ApiPatient, now: number): Patient => ({
  id: p.id, name: p.full_name, room: showRoom(p.room_number), age: ageOn(p.date_of_birth, now), photoUri: null, isDementia: p.memory_impairment,
  communicationNeeds: [], language: toLanguage(p.preferred_language),
});

// "5 mg every morning" alone does not say which medicine, so the name from the key goes first.
function factText(f: ApiFact): string {
  const name = f.field_key.startsWith('medication_') ? f.field_key.slice('medication_'.length).replaceAll('_', ' ') : '';
  if (!name || f.field_value.toLowerCase().includes(name)) return f.field_value;
  const shown = name.length < 3 ? name.toUpperCase() : `${name[0].toUpperCase()}${name.slice(1)}`; // BP
  return `${shown}: ${f.field_value}`;
}

const toProposal = (f: ApiFact): Proposal => ({
  id: f.id, category: toCategory(f.field_type, f.field_key), text: factText(f),
  status: f.status === 'confirmed' ? 'accepted' : f.status, needsManualCategory: false,
  decidedBy: f.confirmed_by, decidedAt: f.confirmed_at ? at(f.confirmed_at) : null,
  excerpt: f.source_excerpt ?? undefined,
  conflict: f.conflicting_field ? {
    id: f.conflicting_field.id, text: f.conflicting_field.field_value,
    category: toCategory(f.conflicting_field.field_type, f.field_key),
  } : undefined,
});

export const toNote = (n: ApiNote, facts: ApiFact[]): Note => ({
  id: n.id, patientId: n.patient_id, authorId: n.author_id, timestamp: at(n.observed_at), language: toLanguage(n.language),
  originalText: n.current_text, source: n.capture_type === 'voice' ? 'voice' : 'typed', isSampleTranscript: false, syncStatus: 'synced',
  proposals: facts.filter((f) => f.source_observation_id === n.id).map(toProposal),
});

// Drafts are left out. So is a handover of this nurse's own patient that waits for someone else: only that
// person can answer it. For a patient this nurse only reads, the log shows who it waits for.
function toHandover(h: ApiHandover, userId: string, assigned: boolean): Handover[] {
  // A rejected handover waits for the nurse who sent it, until they have seen it.
  if (h.status === 'rejected' && !h.taken_back_at && (h.outgoing_nurse_id === userId || !assigned)) {
    return [{
      id: h.id, patientId: h.patient_id, shiftEndAt: at(h.rejected_at ?? h.period_end), fromId: h.rejected_by, toId: h.outgoing_nurse_id,
      message: h.summary, acknowledgedBy: null, acknowledgedAt: null, rejectedBy: null, rejectedAt: null, returned: true,
    }];
  }
  const waitsForMe = h.outgoing_nurse_id !== userId && (h.incoming_nurse_id ?? userId) === userId;
  if (h.status === 'draft' || (h.status === 'confirmed' && assigned && !waitsForMe)) return [];
  return [{
    id: h.id, patientId: h.patient_id, shiftEndAt: at(h.period_end), fromId: h.outgoing_nurse_id, toId: h.incoming_nurse_id, message: h.summary,
    acknowledgedBy: h.status === 'acknowledged' ? h.incoming_nurse_id : null,
    acknowledgedAt: h.acknowledged_at ? at(h.acknowledged_at) : null, rejectedBy: h.rejected_by, rejectedAt: h.rejected_at ? at(h.rejected_at) : null, returned: false,
  }];
}

const toContact = (c: ApiContact): FirstContact =>
  ({ name: c.full_name, relationship: c.relationship, email: c.email, phone: c.phone, updatedAt: c.updated_at });

const toCheck = (v: ApiVisitor): VisitorCheck => ({
  status: v.check_status, contactName: v.check_contact_name ?? '', checkedAt: v.checked_at ? at(v.checked_at) : null,
  calledBy: v.checked_by_name, emailSent: v.check_email_sent_at !== null, expiresAt: v.check_expires_at ? at(v.check_expires_at) : null,
});

const toVisitor = (v: ApiVisitor, patient: ApiPatient): Visitor => ({
  id: v.id, patientId: v.patient_id, name: v.full_name, relationship: v.relationship ?? '', visitPurpose: v.visit_purpose ?? '',
  visitedAt: at(v.visited_at), consentGiven: v.consent_given, consentRecordedBy: v.recorded_by,
  photoUri: v.photo_ref && mediaUrl(v.patient_id, v.photo_ref), voiceUri: v.voice_message_ref && mediaUrl(v.patient_id, v.voice_message_ref),
  voiceMs: v.voice_ms, promptLanguage: toLanguage(v.prompt_language ?? patient.preferred_language), check: toCheck(v),
});

// Steps nobody needs to read about, such as starting a draft, are not listed here and stay out of the log.
const ACTIONS: Record<string, [AuditEntry['action'], AuditEntry['entity']]> = {
  'observation.created': ['create', 'note'], 'observation.revised': ['edit', 'note'],
  'card_field.confirmed': ['confirm', 'proposal'], 'card_field.rejected': ['reject', 'proposal'],
  'handover.confirmed': ['create', 'handover'], 'handover.acknowledged': ['acknowledge', 'handover'],
  'handover.rejected': ['reject', 'handover'], 'handover.taken_back': ['withdraw', 'handover'],
  'visitor.created': ['create', 'visitor'], 'visitor.updated': ['edit', 'visitor'], 'visitor.visited': ['visit', 'visitor'],
  'visitor.approved': ['confirm', 'visitor'], 'visitor.refused': ['reject', 'visitor'], 'contact.updated': ['edit', 'contact'],
  'patient.updated': ['edit', 'patient'], 'patient.created': ['create', 'patient'],
  'assignment.created': ['edit', 'assignment'], 'assignment.ended': ['edit', 'assignment'],
};

// The server sends the newest first; the app keeps the oldest first.
const toAudit = (activity: ApiActivity[]): AuditEntry[] => activity.flatMap((a) => {
  const known = ACTIONS[a.action];
  return known ? [{
    id: a.id, timestamp: at(a.created_at), actorId: a.actor_id, action: known[0], entity: known[1], entityId: a.entity_id, patientId: a.patient_id,
  }] : [];
}).reverse();

// The server lists the whole home. Being assigned decides what this nurse may change.
export function toAppData(user: ApiUser, language: Language, records: PatientRecord[], now: number, activity: ApiActivity[] = []) {
  const assignedTo = (r: PatientRecord, id: string) => r.assignments.some((a) => a.nurse_id === id && !a.ended_at);
  const mine = (r: PatientRecord) => user.role === 'admin' || assignedTo(r, user.id);
  const names = new Map<string, string>();
  for (const r of records) {
    for (const a of r.assignments) if (!a.ended_at) names.set(a.nurse_id, a.nurse_name);
    for (const n of r.notes) names.set(n.author_id, n.author_name);
    for (const f of r.facts) if (f.confirmed_by && f.confirmed_by_name) names.set(f.confirmed_by, f.confirmed_by_name);
    for (const h of r.handovers) {
      names.set(h.outgoing_nurse_id, h.outgoing_nurse_name);
      if (h.incoming_nurse_id && h.incoming_nurse_name) names.set(h.incoming_nurse_id, h.incoming_nurse_name);
      if (h.rejected_by && h.rejected_by_name) names.set(h.rejected_by, h.rejected_by_name);
    }
  }
  for (const a of activity) names.set(a.actor_id, a.actor_name);
  names.delete(user.id);
  const nurse = (id: string, name: string, assignedPatientIds: string[]): Nurse =>
    ({ id, name, role: 'nurse', languages: [language], assignedPatientIds });
  return {
    nurses: [
      nurse(user.id, user.full_name, records.filter(mine).map((r) => r.patient.id)),
      ...[...names].map(([id, name]) => nurse(id, name, records.filter((r) => assignedTo(r, id)).map((r) => r.patient.id))),
    ],
    patients: records.map((r) => toPatient(r.patient, now)),
    notes: records.flatMap((r) => r.notes.map((n) => toNote(n, r.facts))),
    handovers: records.flatMap((r) => r.handovers.flatMap((h) => toHandover(h, user.id, mine(r)))),
    visitors: records.flatMap((r) => r.visitors.map((v) => toVisitor(v, r.patient))),
    audit: toAudit(activity),
    contacts: Object.fromEntries(records.flatMap((r) => (r.contact ? [[r.patient.id, toContact(r.contact)]] : []))),
  };
}
