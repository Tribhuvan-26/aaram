import { Redirect, useLocalSearchParams, usePreventRemove, useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { errorMessage, SERVER } from '@/api/client';
import { isAdmin, saveContact } from '@/api/server';
import { AppText, AskSheet, Card, Field, FormFooter, InfoNote, NotFound, PrimaryButton, Screen, ScreenHeader, underHeader } from '@/components/ui';
import { copy } from '@/constants/copy';
import type { Patient } from '@/data/types';
import { withRoom } from '@/lib/format';
import { haptics } from '@/lib/haptics';
import { useLeave } from '@/lib/useLeave';
import { useCurrentNurse } from '@/store/selectors';
import { useAppStore } from '@/store/useAppStore';
import { showToast } from '@/store/useToast';
import { space } from '@/theme';

const t = copy.contact;
// The server checks both again.
const PHONE = /^\+?[0-9][0-9 -]{6,19}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function ContactRoute() {
  const { patientId } = useLocalSearchParams<{ patientId?: string }>();
  const nurse = useCurrentNurse();
  const patient = useAppStore((s) => s.patients.find((p) => p.id === patientId));
  if (!SERVER) return <Redirect href="/" />;
  if (!patient) return <NotFound />;
  if (!nurse.assignedPatientIds.includes(patient.id)) return <Redirect href={`/patient/${patient.id}`} />;
  return <ContactForm patient={patient} />;
}

function ContactForm({ patient }: { patient: Patient }) {
  const router = useRouter();
  const href = `/patient/${patient.id}` as const;
  const leave = useLeave(href);
  const [old] = useState(useAppStore.getState().contacts[patient.id]);
  const [name, setName] = useState(old?.name ?? '');
  const [relationship, setRelationship] = useState(old?.relationship ?? '');
  const [phone, setPhone] = useState(old?.phone ?? '');
  const [email, setEmail] = useState(old?.email ?? '');
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [finished, setFinished] = useState(false);
  const [ask, setAsk] = useState<{ repeat: () => void } | null>(null);

  const now = JSON.stringify([name, relationship, phone, email]);
  const [initial] = useState(now);
  const disablePrevention = usePreventRemove(now !== initial && !finished, ({ repeat }) => setAsk({ repeat }));
  const wrong = {
    name: name.trim() ? undefined : t.nameError,
    relationship: relationship.trim() ? undefined : t.relationshipError,
    phone: PHONE.test(phone.trim()) ? undefined : t.phoneError,
    email: EMAIL.test(email.trim()) ? undefined : t.emailError,
  };
  const complete = !Object.values(wrong).some(Boolean);
  const field = (key: keyof typeof wrong) => ({
    editable: !busy, onBlur: () => setTouched((s) => ({ ...s, [key]: true })), error: touched[key] ? wrong[key] : undefined,
  });

  const save = async () => {
    if (!complete || busy || finished) return;
    setBusy(true);
    try {
      await saveContact(patient.id, { name: name.trim(), relationship: relationship.trim(), phone: phone.trim(), email: email.trim() });
    } catch (e) {
      setBusy(false);
      showToast(errorMessage(e)); // the form stays filled in, ready to send again
      return;
    }
    haptics.success();
    setFinished(true);
    disablePrevention();
    showToast(t.contactSaved);
    if (router.canGoBack()) router.back();
    else router.replace(href);
  };

  return (
    <Screen form header={<ScreenHeader title={old ? t.edit : t.add} subtitle={withRoom(patient)} icon="close" onBack={leave} />}>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
        <AppText>{t.formHelp}</AppText>
        <Card style={styles.card}>
          <Field label={t.name} value={name} onChangeText={setName} maxLength={200} autoCapitalize="words" {...field('name')} />
          <Field label={t.relationship} value={relationship} onChangeText={setRelationship} maxLength={100} {...field('relationship')} />
          <Field label={t.phone} value={phone} onChangeText={setPhone} maxLength={21} keyboardType="phone-pad" {...field('phone')} />
          <Field label={t.email} value={email} onChangeText={setEmail} maxLength={254} keyboardType="email-address" autoCapitalize="none" {...field('email')} />
        </Card>
        {isAdmin() ? null : <InfoNote text={t.once} />}
      </ScrollView>
      <FormFooter hideWhileTyping>
        <PrimaryButton label={busy ? t.saving : t.save} disabled={!complete || busy} onPress={save} />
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
  body: { padding: space.lg, paddingTop: underHeader, gap: space.lg },
  card: { gap: space.xl },
});
