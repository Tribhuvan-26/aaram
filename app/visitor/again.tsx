import { Redirect, useLocalSearchParams, usePreventRemove, useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { errorMessage, SERVER } from '@/api/client';
import { saveVisit } from '@/api/visitors';
import { AppText, AskSheet, Avatar, Card, FormFooter, InfoNote, NotFound, PrimaryButton, Screen, ScreenHeader, SectionTitle, underHeader } from '@/components/ui';
import { PromptText } from '@/components/visitor/PromptText';
import { isClearPurpose, PurposeField } from '@/components/visitor/PurposeField';
import { VoicePlayer } from '@/components/visitor/VoicePlayer';
import { type Voice, VoiceRecorder } from '@/components/visitor/VoiceRecorder';
import { copy } from '@/constants/copy';
import type { Patient, Visitor } from '@/data/types';
import { firstName, formatDate, withRoom } from '@/lib/format';
import { haptics } from '@/lib/haptics';
import { useLeave } from '@/lib/useLeave';
import { cleanPurpose } from '@/lib/visit';
import { useCurrentNurse } from '@/store/selectors';
import { useAppStore } from '@/store/useAppStore';
import { showToast } from '@/store/useToast';
import { space } from '@/theme';

const t = copy.again;

export default function AgainRoute() {
  const { patientId, visitorId } = useLocalSearchParams<{ patientId?: string; visitorId?: string }>();
  const nurse = useCurrentNurse();
  const patient = useAppStore((s) => s.patients.find((p) => p.id === patientId));
  const visitor = useAppStore((s) => s.visitors.find((v) => v.id === visitorId && v.patientId === patientId));
  if (!patient || !visitor) return <NotFound />;
  if (!patient.isDementia || !nurse.assignedPatientIds.includes(patient.id)) return <Redirect href={`/patient/${patient.id}`} />;
  return <Again patient={patient} visitor={visitor} />;
}

// A visitor who came before is back. First the patient is reminded of the last visit, in the visitor's own voice.
// Then today's visit is recorded, ready for the next time.
function Again({ patient, visitor }: { patient: Patient; visitor: Visitor }) {
  const router = useRouter();
  const patientHref = `/patient/${patient.id}?tab=people` as const;
  const leave = useLeave(patientHref);
  const [last] = useState(visitor); // stays the last visit while today's is being saved
  const [purpose, setPurpose] = useState('');
  const [voice, setVoice] = useState<Voice | null>(null);
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const [finished, setFinished] = useState(false);
  const [ask, setAsk] = useState<{ repeat: () => void } | null>(null);
  const disablePrevention = usePreventRemove((!!purpose || !!voice || recording) && !finished, ({ repeat }) => setAsk({ repeat }));
  const name = firstName(visitor.name);
  const complete = isClearPurpose(purpose) && !recording && !busy;

  const save = async () => {
    if (!complete || finished) return;
    const visit = { visitPurpose: cleanPurpose(purpose), voiceUri: voice?.uri ?? null, voiceMs: voice?.ms ?? 0 };
    setBusy(true);
    try {
      if (SERVER) await saveVisit(patient.id, visitor.id, visit);
      else useAppStore.getState().recordVisit(visitor.id, visit);
    } catch (e) {
      setBusy(false);
      showToast(errorMessage(e));
      return;
    }
    haptics.success();
    setFinished(true);
    disablePrevention();
    showToast(t.saved);
    if (router.canGoBack()) router.back();
    else router.replace(patientHref);
  };

  return (
    <Screen form header={<ScreenHeader title={t.title(name)} subtitle={withRoom(patient)} icon="close" onBack={leave} />}>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
        <View style={styles.gap}>
          <SectionTitle>{t.remind(firstName(patient.name))}</SectionTitle>
          <Card style={styles.last}>
            <Avatar
              name={last.name}
              size={160}
              photoUri={last.photoUri}
              a11yLabel={last.photoUri ? copy.people.photo(last.name, last.relationship) : copy.people.noPhoto(last.name)}
            />
            <AppText tone="muted">{t.last(formatDate(last.visitedAt))}</AppText>
            <PromptText big language={last.promptLanguage} name={last.name} relationship={last.relationship} purpose={last.visitPurpose} />
            {last.voiceUri ? (
              <View style={styles.voice}><VoicePlayer autoPlay silent={recording} uri={last.voiceUri} ms={last.voiceMs} name={last.name} /></View>
            ) : <AppText tone="muted" style={styles.centred}>{t.noVoice}</AppText>}
          </Card>
        </View>
        <View style={styles.gap}>
          <SectionTitle>{t.today}</SectionTitle>
          <Card style={styles.card}>
            <PurposeField value={purpose} onChange={setPurpose} />
            <View style={styles.gap}>
              <AppText variant="bodyStrong">{copy.visitor.voice}</AppText>
              <AppText tone="muted">{t.voiceHelp(firstName(patient.name))}</AppText>
              {visitor.consentGiven ? null : <InfoNote text={t.consentFirst} />}
              <VoiceRecorder value={voice} name={visitor.name} disabled={!visitor.consentGiven} onChange={setVoice} onRecording={setRecording} />
            </View>
          </Card>
        </View>
      </ScrollView>
      <FormFooter hideWhileTyping>
        <PrimaryButton label={busy ? copy.visitor.saving : t.save} disabled={!complete} onPress={save} />
      </FormFooter>
      <AskSheet
        visible={!!ask}
        title={t.discardTitle}
        body={copy.note.discardBody}
        keepLabel={copy.note.keepEditing}
        actionLabel={t.discard}
        onKeep={() => setAsk(null)}
        onAction={() => { setAsk(null); setFinished(true); ask?.repeat(); }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { padding: space.lg, paddingTop: underHeader, gap: space.xxl },
  gap: { gap: space.sm },
  card: { gap: space.xl },
  last: { alignItems: 'center', gap: space.md },
  voice: { alignSelf: 'stretch' },
  centred: { textAlign: 'center' },
});
