import type { Draft, FirstContact, Language, Note, Proposal } from '@/data/types';
import { useAppStore } from '@/store/useAppStore';
import { AI_TIMEOUT_MS, api, ApiError, getToken, isOffline, setOffline, setToken } from './client';
import { storeRoom, toAppData, toLanguage, toNote } from './map';
import type { ApiActivity, ApiAnswer, ApiAssignment, ApiContact, ApiFact, ApiHandover, ApiNote, ApiPatient, ApiUser, ApiVisitor, PatientRecord } from './types';

let user: ApiUser | null = null;
let language: Language = 'en-IN';
let latest = 0;

export const isAdmin = () => user?.role === 'admin';

const PAGE = 100;

// Notes that have not reached the server. Kept in memory only, and only ever sent as the nurse who wrote them.
type Unsent = { authorId: string; draft: Draft; id: string; at: string };
let outbox: Unsent[] = [];
const mineUnsent = () => outbox.filter((u) => u.authorId === user?.id);
const toLocalNote = ({ authorId, draft, id, at }: Unsent): Note => ({
  id, patientId: draft.patientId, authorId, timestamp: Date.parse(at), language: draft.language, originalText: draft.text,
  source: draft.source, isSampleTranscript: false, syncStatus: 'local', proposals: [],
});

async function listAll<K extends string, T>(path: string, key: K): Promise<T[]> {
  const all: T[] = [];
  for (;;) {
    const join = path.includes('?') ? '&' : '?';
    const page = (await api<Record<K, T[]>>('GET', `${path}${join}limit=${PAGE}&offset=${all.length}`))[key];
    all.push(...page);
    if (page.length < PAGE) return all;
  }
}

async function readPatient(patient: ApiPatient): Promise<PatientRecord> {
  const path = `/patients/${patient.id}`;
  const facts = (status: string) => listAll<'card_fields', ApiFact>(`${path}/card-fields?status=${status}`, 'card_fields');
  const assigned = api<{ assignments: ApiAssignment[] }>('GET', `${path}/assignments`);
  // Only the patient's own nurses may see the contact's phone number and email address.
  const firstContact = assigned.then(({ assignments: all }) => (
    isAdmin() || all.some((a) => a.nurse_id === user?.id && !a.ended_at)
      ? api<{ contact: ApiContact | null }>('GET', `${path}/contact`) : { contact: null }));
  const [notes, confirmed, pending, rejected, handovers, { assignments }, visitors, { contact }] = await Promise.all([
    listAll<'observations', ApiNote>(`${path}/observations`, 'observations'),
    facts('confirmed'), facts('pending'), facts('rejected'),
    listAll<'handovers', ApiHandover>(`${path}/handovers`, 'handovers'),
    assigned,
    listAll<'visitors', ApiVisitor>(`${path}/visitors`, 'visitors'),
    firstContact,
  ]);
  return { patient, notes, facts: [...confirmed, ...pending, ...rejected], handovers, assignments, visitors, contact };
}

// Loads the whole home into the store. An older answer never replaces a newer one.
export async function refresh(): Promise<void> {
  const me = user;
  if (!me) return;
  const mine = (latest += 1);
  const [patients, { activity }] = await Promise.all([
    listAll<'patients', ApiPatient>('/patients?scope=home', 'patients'),
    api<{ activity: ApiActivity[] }>('GET', `/activity?limit=${PAGE}`), // the newest are enough for the log
  ]);
  const records = await Promise.all(patients.map(readPatient));
  if (mine !== latest || user !== me) return;
  const data = toAppData(me, language, records, Date.now(), activity);
  useAppStore.setState({ ...data, notes: [...mineUnsent().map(toLocalNote), ...data.notes], unreachable: false });
}

const refreshSoon = () => { refresh().catch(() => {}); };

export async function signIn(email: string, password: string, spoken: Language): Promise<string> {
  const before = getToken();
  setToken(null);
  const result = await api<{ token: string; user: ApiUser }>('POST', '/auth/login', { email, password })
    .catch((e: unknown) => { setToken(before); throw e; }); // when switching, the first nurse stays signed in
  if (before) {
    setToken(before);
    api('POST', '/auth/logout').catch(() => {});
  }
  setToken(result.token);
  setOffline(false);
  user = result.user;
  language = spoken;
  useAppStore.setState({ currentNurseId: user.id, draft: null, requests: [], visitors: [], contacts: {}, audit: [], offline: false });
  await sending?.catch(() => {}); // it was loading for the nurse before this one
  await syncNow();
  return result.token;
}

export function signOut() {
  if (user) api('POST', '/auth/logout').catch(() => {}); // signs out on this phone even without a connection
  user = null;
  setToken(null);
  setOffline(false);
  useAppStore.setState({ patients: [], notes: [], handovers: [], visitors: [], contacts: {}, audit: [], draft: null, offline: false, unreachable: false });
}

export const signedInEmail = () => user?.email ?? null;

// Keeps a note on the phone while offline mode is on.
export function keepNote(draft: Draft, id: string, observedAt: string): string {
  if (user && !outbox.some((u) => u.id === id)) {
    const kept = { authorId: user.id, draft, id, at: observedAt };
    outbox.push(kept);
    useAppStore.setState((s) => ({ notes: [toLocalNote(kept), ...s.notes] }));
  }
  return id;
}

let sending: Promise<number> | null = null;
// Sends what is waiting, then loads the home again. The server saves a note once, however often it is sent.
// Returns how many notes the server refused, for example because the patient has another nurse now. They stay here.
export function syncNow(): Promise<number> {
  sending ??= (async () => {
    let refused = 0;
    for (const unsent of mineUnsent()) {
      if (unsent.authorId !== user?.id) break;
      try {
        await postNote(unsent.draft, unsent.id, unsent.at);
      } catch (e) {
        if (!(e instanceof ApiError) || e.status < 400 || e.status >= 500 || e.status === 401) throw e;
        refused += 1; // one refused note must not hold up the others
        continue;
      }
      outbox = outbox.filter((u) => u !== unsent);
      useAppStore.setState((s) => ({ notes: s.notes.filter((n) => n.id !== unsent.id) }));
    }
    await refresh();
    return refused;
  })().finally(() => { sending = null; });
  return sending;
}

export async function setOfflineMode(on: boolean): Promise<number> {
  setOffline(on);
  latest += 1; // a load that was already under way must not land after this
  useAppStore.setState({ offline: on, unreachable: false });
  return on ? 0 : syncNow();
}

async function postNote(draft: Draft, id: string, observedAt: string): Promise<ApiNote> {
  const { observation } = await api<{ observation: ApiNote }>('POST', `/patients/${draft.patientId}/observations`, {
    capture_type: draft.source === 'voice' ? 'voice' : 'text', raw_transcript: draft.text,
    language: draft.language.slice(0, 2), client_note_id: id, observed_at: observedAt,
  });
  return observation;
}

// The caller clears the draft, once its own screen no longer needs it.
// `id` and `at` stay the same when the same note is sent again, so it is saved once.
export async function sendNote(draft: Draft, id: string, observedAt: string): Promise<string> {
  if (isOffline()) return keepNote(draft, id, observedAt);
  let observation: ApiNote;
  try {
    observation = await postNote(draft, id, observedAt);
  } catch (e) {
    // No answer: keep it here and send it again on its own. The ID stops it from being saved twice.
    if (e instanceof ApiError && e.status === 0) return keepNote(draft, id, observedAt);
    throw e;
  }
  useAppStore.setState((s) => ({ notes: [toNote(observation, []), ...s.notes.filter((n) => n.id !== observation.id)] }));
  refreshSoon();
  return observation.id;
}

// Speech to text. Neither the recording nor the text is saved: the nurse checks the text first.
// Without a language, the speech service hears which one it is.
export async function transcribe(patientId: string, recording: Uint8Array<ArrayBuffer>, spoken: Language | null) {
  const { transcription } = await api<{ transcription: { text: string; language: string } }>(
    'POST', `/patients/${patientId}/transcriptions${spoken ? `?language=${spoken.slice(0, 2)}` : ''}`, recording, AI_TIMEOUT_MS,
  );
  return { text: transcription.text, language: toLanguage(transcription.language) };
}

const READ_FOR_MS = 60_000;
// Has the AI read a saved note now. True when it finished; the facts are then on the note, waiting for a nurse.
export async function readFacts(patientId: string, noteId: string): Promise<boolean> {
  // The server itself gives up on a note after three attempts, and then says "failed".
  for (const until = Date.now() + READ_FOR_MS; Date.now() < until;) {
    const { processing_status: status } = await api<{ processing_status: string }>(
      'POST', `/patients/${patientId}/observations/${noteId}/facts`, undefined, AI_TIMEOUT_MS,
    );
    if (status === 'completed') {
      await refresh();
      return true;
    }
    if (status === 'failed') return false;
    if (status === 'processing') await new Promise((done) => setTimeout(done, 3000)); // the worker has it
  }
  return false;
}

export async function updateCare(patientId: string, change: { room?: string; isDementia?: boolean }): Promise<void> {
  await api('PATCH', `/patients/${patientId}/care`, {
    ...(change.room === undefined ? {} : { room_number: storeRoom(change.room) }),
    ...(change.isDementia === undefined ? {} : { memory_impairment: change.isDementia }),
  });
  await refresh().catch(() => {});
}

export async function decideFact(patientId: string, fact: Proposal, accept: boolean): Promise<void> {
  try {
    await api('POST', `/patients/${patientId}/card-fields/${fact.id}/${accept ? 'confirm' : 'reject'}`,
      accept && fact.conflict ? { supersedes: fact.conflict.id } : {});
  } finally {
    await refresh().catch(() => {}); // on an error too: a colleague may have decided first
  }
}

export const askQuestion = async (patientId: string, question: string) =>
  (await api<{ answer: ApiAnswer }>('POST', `/patients/${patientId}/questions`, { question }, AI_TIMEOUT_MS)).answer;

export type HandoverRequest = { generation_id: string; period_start: string; period_end: string; incoming_nurse_id?: string };

// null: nothing was recorded in the period.
export const writeHandover = async (patientId: string, request: HandoverRequest) =>
  (await api<{ handover: ApiHandover | null }>('POST', `/patients/${patientId}/handovers/generate`, request, AI_TIMEOUT_MS)).handover;

export async function lastDraft(patientId: string): Promise<ApiHandover | null> {
  const all = await listAll<'handovers', ApiHandover>(`/patients/${patientId}/handovers`, 'handovers');
  const newest = all.find((h) => h.outgoing_nurse_id === user?.id);
  return newest?.status === 'draft' ? newest : null;
}

export async function advanceHandover(patientId: string, id: string, step: 'confirm' | 'acknowledge' | 'reject' | 'take-back'): Promise<void> {
  try {
    await api('POST', `/patients/${patientId}/handovers/${id}/${step}`);
  } finally {
    await refresh().catch(() => {});
  }
}

// After each of these, reload even on an error: the server may have saved it before the connection was lost.
async function changeVisitor(path: string, body?: object): Promise<ApiVisitor> {
  try {
    return (await api<{ visitor: ApiVisitor }>('POST', path, body)).visitor;
  } finally {
    await refresh().catch(() => {});
  }
}
export const emailContactAgain = (patientId: string, id: string) =>
  changeVisitor(`/patients/${patientId}/visitors/${id}/check-email`);
export const recordCall = (patientId: string, id: string, known: boolean, contactUpdatedAt: string) =>
  changeVisitor(`/patients/${patientId}/visitors/${id}/check-phone`, { known, contact_updated_at: contactUpdatedAt });

export async function saveContact(patientId: string, contact: Omit<FirstContact, 'updatedAt'>): Promise<void> {
  try {
    await api('PUT', `/patients/${patientId}/contact`, {
      full_name: contact.name, relationship: contact.relationship, email: contact.email, phone: contact.phone,
    });
  } finally {
    await refresh().catch(() => {});
  }
}
