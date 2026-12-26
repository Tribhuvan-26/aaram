import { File } from 'expo-file-system';
import type { VisitorInput } from '@/store/useAppStore';
import { api, isMediaUrl } from './client';
import { refresh } from './server';
import type { ApiVisitor } from './types';

const UPLOAD_MS = 60_000;

// A file already on the server keeps its ID. A new one is sent, which needs the visitor's consent.
async function refOf(patientId: string, kind: 'photo' | 'voice', uri: string | null): Promise<string | null> {
  if (!uri) return null;
  if (isMediaUrl(uri)) return uri.slice(uri.lastIndexOf('/') + 1);
  const bytes = new Uint8Array(await new File(uri).arrayBuffer());
  const { media } = await api<{ media: { id: string } }>(
    'POST', `/patients/${patientId}/media?kind=${kind}&consent_given=true`, bytes, UPLOAD_MS,
  );
  return media.id;
}

export async function saveVisitor(input: VisitorInput, id?: string): Promise<ApiVisitor> {
  if (!input.consentGiven) throw new Error('Consent is needed before a visitor is saved.');
  const path = `/patients/${input.patientId}/visitors`;
  const [photo, voice] = await Promise.all([
    refOf(input.patientId, 'photo', input.photoUri), refOf(input.patientId, 'voice', input.voiceUri),
  ]);
  const body = {
    full_name: input.name, relationship: input.relationship, visit_purpose: input.visitPurpose, consent_given: true,
    prompt_language: input.promptLanguage.slice(0, 2), voice_ms: Math.round(input.voiceMs),
  };
  const { visitor } = id
    ? await api<{ visitor: ApiVisitor }>('PATCH', `${path}/${id}`, { ...body, photo_ref: photo, voice_message_ref: voice })
    : await api<{ visitor: ApiVisitor }>('POST', path, { ...body, ...(photo ? { photo_ref: photo } : {}), ...(voice ? { voice_message_ref: voice } : {}) });
  await refresh().catch(() => {});
  return visitor;
}

export type Visit = { visitPurpose: string; voiceUri: string | null; voiceMs: number };

export async function saveVisit(patientId: string, visitorId: string, visit: Visit): Promise<void> {
  const voice = await refOf(patientId, 'voice', visit.voiceUri);
  await api('POST', `/patients/${patientId}/visitors/${visitorId}/visits`, {
    visit_purpose: visit.visitPurpose, ...(voice ? { voice_message_ref: voice, voice_ms: Math.round(visit.voiceMs) } : {}),
  });
  await refresh().catch(() => {});
}
