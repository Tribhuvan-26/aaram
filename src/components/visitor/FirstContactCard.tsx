import { useRouter } from 'expo-router';
import { Linking, StyleSheet } from 'react-native';
import { isAdmin } from '@/api/server';
import { Phone, Plus } from '@/components/icons';
import { AppText, Card, SecondaryButton, SectionTitle, TextButton } from '@/components/ui';
import { copy } from '@/constants/copy';
import { firstName } from '@/lib/format';
import { useAppStore } from '@/store/useAppStore';
import { showToast } from '@/store/useToast';
import { space } from '@/theme';

const t = copy.contact;

// Shown only to nurses assigned to the patient. They can add a missing contact; only an administrator changes one.
export function FirstContactCard({ patientId }: { patientId: string }) {
  const router = useRouter();
  const contact = useAppStore((s) => s.contacts[patientId]);
  const open = () => router.push(`/visitor/contact?patientId=${patientId}`);
  const call = () => {
    Linking.openURL(`tel:${contact.phone.replace(/[ -]/g, '')}`).catch(() => showToast(t.callFailed));
  };
  return (
    <Card style={styles.card}>
      <SectionTitle>{t.title}</SectionTitle>
      {contact ? (
        <>
          <AppText variant="heading">{contact.name}</AppText>
          <AppText>{contact.relationship} · {contact.phone}</AppText>
          <SecondaryButton icon={Phone} label={t.call(firstName(contact.name))} onPress={call} />
          {isAdmin() ? <TextButton label={t.edit} onPress={open} /> : null}
        </>
      ) : (
        <>
          <AppText tone="muted">{t.none}</AppText>
          <SecondaryButton icon={Plus} label={t.add} onPress={open} />
        </>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({ card: { gap: space.sm } });
