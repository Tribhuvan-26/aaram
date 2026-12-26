import { beforeEach, describe, expect, it } from 'vitest';
import { useAppStore } from '@/store/useAppStore';

const st = () => useAppStore.getState();
const mine = () => {
  const me = st().nurses.find((n) => n.id === st().currentNurseId)!;
  return st().patients.find((p) => me.assignedPatientIds.includes(p.id))!;
};

describe('a visitor who comes again', () => {
  beforeEach(() => st().openHome('org1', 'n1', 'en-IN'));

  it('replaces the last purpose and message, and is written to the log', () => {
    st().addVisitor({
      patientId: mine().id, name: 'Meera', relationship: 'Daughter', visitPurpose: 'share a meal', consentGiven: true,
      photoUri: 'file:///face.jpg', voiceUri: 'file:///first.m4a', voiceMs: 4000, promptLanguage: 'en-IN',
    });
    const { id } = st().visitors[0];
    st().recordVisit(id, { visitPurpose: 'celebrate a birthday', voiceUri: null, voiceMs: 0 });
    expect(st().visitors.find((v) => v.id === id)).toMatchObject({
      name: 'Meera', photoUri: 'file:///face.jpg', visitPurpose: 'celebrate a birthday', voiceUri: null,
    });
    expect(st().audit.at(-1)).toMatchObject({ action: 'visit', entity: 'visitor', entityId: id });
  });

  it('lets only the assigned nurse record memory impairment', () => {
    const patient = mine();
    st().setDementia(patient.id, !patient.isDementia);
    expect(mine().isDementia).toBe(!patient.isDementia);
    const me = st().nurses.find((n) => n.id === st().currentNurseId)!;
    const other = st().patients.find((p) => !me.assignedPatientIds.includes(p.id))!;
    st().setDementia(other.id, !other.isDementia);
    expect(st().patients.find((p) => p.id === other.id)!.isDementia).toBe(other.isDementia);
  });
});
