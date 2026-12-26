import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { errorMessage } from '@/api/client';
import { decideFact, readFacts } from '@/api/server';
import { TriangleAlert } from '@/components/icons';
import { AppText, Card, CategoryChip, FieldError, InfoNote, kindOf, NoteText, PrimaryButton, SecondaryButton, SectionTitle, StatusPill, TextButton } from '@/components/ui';
import { categoryName, copy } from '@/constants/copy';
import type { Note, Proposal } from '@/data/types';
import { medicalFirst } from '@/lib/facts';
import { haptics } from '@/lib/haptics';
import { color, space, tap } from '@/theme';

const t = copy.factCheck;

// Right after a note is saved: the AI lists the facts it found, and the nurse says which are true.
// Anything left open waits on the patient's page.
export function FactCheck({ note }: { note: Note }) {
  const [state, setState] = useState<'reading' | 'done' | 'failed'>('reading');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback((current: () => boolean = () => true) =>
    readFacts(note.patientId, note.id).then(
      (finished) => { if (current()) setState(finished ? 'done' : 'failed'); },
      () => { if (current()) setState('failed'); },
    ), [note.patientId, note.id]);
  useEffect(() => {
    let here = true;
    load(() => here);
    return () => { here = false; };
  }, [load]);

  const decide = async (fact: Proposal, accept: boolean) => {
    if (busy) return;
    setBusy(fact.id);
    setMessage('');
    try {
      await decideFact(note.patientId, fact, accept);
      haptics.success();
    } catch (e) {
      setMessage(errorMessage(e));
    }
    setBusy(null);
  };

  if (state === 'reading') {
    return (
      <View style={styles.reading} accessibilityLiveRegion="polite">
        <ActivityIndicator size="large" color={color.primary} />
        <AppText tone="muted" style={styles.centred}>{t.reading}</AppText>
      </View>
    );
  }
  if (state === 'failed') {
    return (
      <View style={styles.reading}>
        <AppText style={styles.centred}>{t.failed}</AppText>
        <TextButton label={copy.note.sendAgain} onPress={() => { setState('reading'); load(); }} />
      </View>
    );
  }
  if (note.proposals.length === 0) return <AppText tone="muted" style={styles.centred}>{t.none}</AppText>;
  return (
    <View style={styles.list}>
      <SectionTitle>{t.title}</SectionTitle>
      <AppText tone="muted">{t.help}</AppText>
      {message ? <FieldError text={message} /> : null}
      {[...note.proposals].sort(medicalFirst).map((fact) => (
        <Card key={fact.id} style={[styles.card, fact.status === 'pending' && styles.pending]}>
          <View style={styles.wrap}>
            <CategoryChip category={fact.category} />
            <StatusPill kind={kindOf(fact.status)} label={copy.status[kindOf(fact.status)]} />
          </View>
          <NoteText strong text={fact.text} language="en-IN" />
          {fact.excerpt ? (
            <View>
              <AppText variant="caption" tone="muted">{t.said}</AppText>
              <NoteText quoted text={fact.excerpt} language={note.language} />
            </View>
          ) : null}
          {fact.category === 'medication' ? <AppText tone="muted">{copy.dosing}</AppText> : null}
          {fact.status === 'pending' ? (
            <>
              {fact.conflict ? <InfoNote icon={TriangleAlert} text={copy.sheet.conflict(fact.conflict.text, categoryName[fact.conflict.category])} /> : null}
              <View style={styles.buttons}>
                <SecondaryButton
                  label={copy.common.notCorrect} a11yLabel={`${copy.common.notCorrect}, ${fact.text}`}
                  height={tap.min} style={styles.flex} disabled={!!busy} onPress={() => decide(fact, false)}
                />
                <PrimaryButton
                  label={busy === fact.id ? copy.sheet.saving : fact.conflict ? copy.sheet.replace : copy.common.confirm}
                  a11yLabel={`${fact.conflict ? copy.sheet.replace : copy.common.confirm}, ${fact.text}`}
                  height={tap.min} style={styles.flex} disabled={!!busy} onPress={() => decide(fact, true)}
                />
              </View>
            </>
          ) : null}
        </Card>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  reading: { alignItems: 'center', gap: space.md },
  centred: { textAlign: 'center' },
  list: { gap: space.md },
  card: { gap: space.sm },
  pending: { backgroundColor: color.pendingBg },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  buttons: { flexDirection: 'row', gap: space.sm },
  flex: { flex: 1, paddingHorizontal: space.sm },
});
