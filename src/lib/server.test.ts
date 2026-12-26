import { afterEach, describe, expect, it, vi } from 'vitest';
import { ageOn, languageOf, showRoom, storeRoom, toAppData, toCategory } from '@/api/map';
import type { ApiFact, ApiHandover, ApiNote, PatientRecord } from '@/api/types';
import { makeUuid } from '@/lib/id';

const me = { id: 'me', full_name: 'Anjali Rao', email: '', role: 'nurse' as const };
const note: ApiNote = {
  id: 'o1', patient_id: 'p1', author_id: 'other', author_name: 'Rahul Kumar', capture_type: 'text', current_text: 'Insulin 10 units.',
  language: 'te', observed_at: '2026-01-05T10:00:00.000Z',
};
const fact = (patch: Partial<ApiFact>): ApiFact => ({
  id: 'f1', source_observation_id: 'o1', field_type: 'medical_flag', field_key: 'medication_insulin', field_value: '10 units', source_excerpt: 'Insulin 10 units',
  status: 'pending', confirmed_by: null, confirmed_by_name: null, confirmed_at: null, conflicting_field: null, ...patch,
});
const handover = (patch: Partial<ApiHandover>): ApiHandover => ({
  id: 'h1', patient_id: 'p1', outgoing_nurse_id: 'other', outgoing_nurse_name: 'Rahul Kumar', incoming_nurse_id: null, incoming_nurse_name: null,
  rejected_by: null, rejected_by_name: null, rejected_at: null, taken_back_at: null, period_end: '2026-01-05T14:00:00.000Z', summary: '- Slept.', status: 'confirmed', acknowledged_at: null, created_at: '', items: [], ...patch,
});
const load = (patch: Partial<PatientRecord>) => toAppData(me, 'en-IN', [{
  patient: { id: 'p1', full_name: 'Lakshmi Devi', date_of_birth: '1948-05-12', room_number: '101', preferred_language: 'te', memory_impairment: false },
  notes: [note], facts: [], handovers: [], visitors: [], contact: null, assignments: [{ nurse_id: 'me', nurse_name: 'Anjali Rao', ended_at: null }], ...patch,
}], Date.parse('2026-01-06T00:00:00Z'));

describe('server data', () => {
  it('puts a fact on its note, names the medicine and keeps the words behind it', () => {
    const [saved] = load({ facts: [fact({}), fact({ id: 'f2', source_observation_id: 'another' })] }).notes;
    expect(saved).toMatchObject({ language: 'te-IN', source: 'typed', timestamp: Date.parse('2026-01-05T10:00:00Z') });
    expect(saved.proposals).toMatchObject([{ id: 'f1', category: 'medication', text: 'Insulin: 10 units', status: 'pending', excerpt: 'Insulin 10 units' }]);
  });

  it('shows which confirmed fact a new one would replace', () => {
    const [saved] = load({ facts: [fact({
      field_type: 'preference', field_key: 'food_peanut', field_value: 'Likes peanuts',
      conflicting_field: { id: 'old', field_type: 'avoid', field_value: 'Peanut allergy' },
    })] }).notes;
    expect(saved.proposals[0].conflict).toEqual({ id: 'old', text: 'Peanut allergy', category: 'avoid' });
  });

  it('shows who to call first, and whether they know a visitor', () => {
    const { contacts, visitors } = load({
      contact: { full_name: 'Suresh Devi', relationship: 'Son', email: 'suresh@example.com', phone: '+91 98765 43210', updated_at: '2026-01-05T10:00:00.000Z' },
      visitors: [{
        id: 'v1', patient_id: 'p1', full_name: 'Ravi Kumar', relationship: null, recorded_by: 'me', recorded_by_name: 'Anjali Rao', visit_purpose: null, photo_ref: null,
        voice_message_ref: null, voice_ms: 0, prompt_language: null, consent_given: false, visited_at: '2026-01-05T10:00:00.000Z', check_status: 'waiting',
        check_method: null, check_contact_name: 'Suresh Devi', checked_by_name: null, checked_at: null, check_email_sent_at: null, check_expires_at: null,
      }],
    });
    expect(contacts.p1.phone).toBe('+91 98765 43210');
    expect(visitors).toMatchObject([{ name: 'Ravi Kumar', relationship: '', check: { status: 'waiting', emailSent: false } }]);
    expect(load({}).contacts).toEqual({});
  });

  it('gives every kind of fact a group the patient page shows', () => {
    expect(toCategory('medical_flag', 'allergy_dust')).toBe('allergy');
    expect(toCategory('medical_flag', 'condition_diabetes')).toBe('care_need');
    expect(toCategory('family_contact', 'contact_son')).toBe('care_need');
    expect(toCategory('avoid', 'food_egg')).toBe('avoid');
  });

  it('asks a nurse to acknowledge only a handover meant for them', () => {
    const waiting = (patch: Partial<ApiHandover>) => load({ handovers: [handover(patch)] }).handovers.length;
    expect(waiting({})).toBe(1);
    expect(waiting({ incoming_nurse_id: 'me' })).toBe(1);
    expect(waiting({ incoming_nurse_id: 'third' })).toBe(0);
    expect(waiting({ outgoing_nurse_id: 'me' })).toBe(0);
    expect(waiting({ status: 'draft' })).toBe(0);
  });

  it('shows a rejection to the nurse who sent it, until they have seen it', () => {
    const rejected = { status: 'rejected' as const, outgoing_nurse_id: 'me', rejected_by: 'other', rejected_by_name: 'Rahul Kumar', rejected_at: '2026-01-05T15:00:00.000Z' };
    expect(load({ handovers: [handover(rejected)] }).handovers).toMatchObject([{ returned: true, fromId: 'other', rejectedAt: null }]);
    expect(load({ handovers: [handover({ ...rejected, taken_back_at: '2026-01-05T16:00:00.000Z' })] }).handovers)
      .toMatchObject([{ returned: false, rejectedBy: 'other', rejectedAt: Date.parse('2026-01-05T15:00:00Z') }]);
  });

  it('reads patients of other nurses without being assigned, and sees who their handovers wait for', () => {
    const data = load({ assignments: [{ nurse_id: 'third', nurse_name: 'Priya Reddy', ended_at: null }], handovers: [handover({ incoming_nurse_id: 'third' })] });
    expect(data.patients).toHaveLength(1);
    expect(data.nurses[0].assignedPatientIds).toEqual([]);
    expect(data.handovers).toMatchObject([{ toId: 'third', acknowledgedAt: null }]);
  });

  it('keeps activity oldest first and leaves out steps nobody needs', () => {
    const step = (id: string, action: string, time: string) => ({ id, actor_id: 'n9', actor_name: 'Priya Reddy', patient_id: 'p1', action, entity_id: 'e', created_at: time });
    const data = toAppData(me, 'en-IN', [], 0, [
      step('c', 'handover.rejected', '2026-01-05T12:00:00Z'), step('b', 'handover.created', '2026-01-05T11:00:00Z'), step('a', 'visitor.visited', '2026-01-05T10:00:00Z'),
    ]);
    expect(data.audit.map((e) => [e.id, e.action, e.entity])).toEqual([['a', 'visit', 'visitor'], ['c', 'reject', 'handover']]);
    expect(data.nurses.map((n) => n.name)).toContain('Priya Reddy');
  });

  it('writes a room once, however the nurse types it', () => {
    expect([showRoom('101'), showRoom('12, window bed'), showRoom('Garden wing'), showRoom(null)]).toEqual(['Room 101', 'Room 12, window bed', 'Garden wing', null]);
    expect([storeRoom('Room 101'), storeRoom(' garden wing '), storeRoom(' ')]).toEqual(['101', 'garden wing', null]);
  });

  it('puts the signed-in nurse first and knows every author', () => {
    const { nurses } = load({ assignments: [{ nurse_id: 'me', nurse_name: 'Anjali Rao', ended_at: null }] });
    expect(nurses.map((n) => [n.id, n.name, n.assignedPatientIds])).toEqual([['me', 'Anjali Rao', ['p1']], ['other', 'Rahul Kumar', []]]);
  });

  it('works out ages, scripts and UUIDs', () => {
    expect(ageOn('1948-05-12', new Date(2026, 4, 11).getTime())).toBe(77);
    expect(ageOn('1948-05-12', new Date(2026, 4, 12).getTime())).toBe(78);
    expect(ageOn(null, 0)).toBeNull();
    expect([languageOf('పాలు'), languageOf('दूध'), languageOf('milk')]).toEqual(['te-IN', 'hi-IN', 'en-IN']);
    expect(makeUuid()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});

describe('api', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetModules(); });

  it('sends the token, passes on the server’s message, and signs out when the token has run out', async () => {
    vi.stubEnv('EXPO_PUBLIC_API_URL', 'http://test');
    vi.resetModules();
    const { api, ApiError, setSignedOutHandler, setToken } = await import('@/api/client');
    const signedOut = vi.fn();
    setSignedOutHandler(signedOut);
    const answer = (status: number, body: object) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })));

    answer(401, { error: 'Invalid email or password' });
    await expect(api('POST', '/auth/login', {})).rejects.toMatchObject({ status: 401, message: 'Invalid email or password' });
    expect(signedOut).not.toHaveBeenCalled();

    setToken('abc');
    answer(200, { ok: true });
    expect(await api('GET', '/x')).toEqual({ ok: true });
    expect(fetch).toHaveBeenCalledWith('http://test/x', expect.objectContaining({ headers: { Authorization: 'Bearer abc' } }));
    answer(401, {});
    await expect(api('GET', '/x')).rejects.toBeInstanceOf(ApiError);
    expect(signedOut).toHaveBeenCalledTimes(1);

    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('no network'); }));
    await expect(api('GET', '/x')).rejects.toMatchObject({ status: 0 });
  });
});
