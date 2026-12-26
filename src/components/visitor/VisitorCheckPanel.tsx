import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { errorMessage } from '@/api/client';
import { emailContactAgain, recordCall } from '@/api/server';
import { AppText, BottomSheet, PrimaryButton, SecondaryButton, StatusPill } from '@/components/ui';
import { copy } from '@/constants/copy';
import type { FirstContact, Visitor, VisitorCheck } from '@/data/types';
import { formatStampInline } from '@/lib/format';
import { useAppStore } from '@/store/useAppStore';
import { showToast } from '@/store/useToast';
import { space, tap } from '@/theme';

const t = copy.contact;
const pill = { not_checked: 'pending', waiting: 'pending', approved: 'confirmed', refused: 'rejected' } as const;

function detail(c: VisitorCheck): string {
  if (c.status === 'not_checked') return '';
  if (c.status === 'waiting') {
    if (!c.emailSent) return t.unsent;
    return c.expiresAt !== null && c.expiresAt <= Date.now() ? t.expired : t.asked(c.contactName);
  }
  const time = c.checkedAt ? formatStampInline(c.checkedAt) : '';
  return c.calledBy ? t.byPhone(c.contactName, c.calledBy, time) : t.byEmail(c.contactName, time);
}

// On a visitor's card: whether the patient's first contact knows them. Empty without a server or a contact.
export function VisitorCheckPanel({ visitor, canEdit }: { visitor: Visitor; canEdit: boolean }) {
  const contact = useAppStore((s) => s.contacts[visitor.patientId]);
  const [calling, setCalling] = useState<FirstContact | null>(null);
  const [busy, setBusy] = useState(false);
  const { check, id, name, patientId } = visitor;
  if (!check || (check.status === 'not_checked' && !contact)) return null;

  const run = async (work: () => Promise<string>) => {
    if (busy) return;
    setBusy(true);
    try {
      showToast(await work());
    } catch (e) {
      showToast(errorMessage(e));
    }
    setBusy(false);
  };
  const email = () => run(async () => ((await emailContactAgain(patientId, id)).check_email_sent_at ? t.resent : t.notSent));
  const answer = (known: boolean) => {
    const called = calling; // the contact who was on the screen, even if it has just changed
    setCalling(null);
    if (called) run(async () => { await recordCall(patientId, id, known, called.updatedAt); return t.recorded; });
  };

  const text = detail(check);
  const emailLabel = check.status === 'waiting' ? t.resend : t.askEmail;
  const open = check.status === 'waiting' || check.status === 'not_checked';
  return (
    <View style={styles.wrap}>
      <StatusPill kind={pill[check.status]} label={t.status[check.status]} />
      {text ? <AppText tone="muted">{text}</AppText> : null}
      {check.status === 'refused' ? <AppText tone="critical">{t.stop}</AppText> : null}
      {open && canEdit && contact ? (
        <>
          <SecondaryButton height={tap.min} label={emailLabel} a11yLabel={`${emailLabel}, ${name}`} disabled={busy} onPress={email} />
          <SecondaryButton height={tap.min} label={t.phoneAnswer} a11yLabel={`${t.phoneAnswer}, ${name}`} disabled={busy} onPress={() => setCalling(contact)} />
        </>
      ) : null}
      <BottomSheet
        visible={!!calling}
        title={calling ? t.ask(calling.name, name) : ''}
        onClose={() => setCalling(null)}
        footer={(
          <>
            <PrimaryButton label={t.yes} onPress={() => answer(true)} />
            <SecondaryButton label={t.no} onPress={() => answer(false)} />
          </>
        )}
      >
        {calling ? <AppText variant="heading">{calling.phone}</AppText> : null}
        <AppText>{t.askHelp}</AppText>
      </BottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({ wrap: { gap: space.sm } });
