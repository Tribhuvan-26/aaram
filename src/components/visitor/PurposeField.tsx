import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ChoiceChips, Field } from '@/components/ui';
import { copy } from '@/constants/copy';
import { cleanPurpose, isVaguePurpose } from '@/lib/visit';
import { space } from '@/theme';

const t = copy.visitor;

export const isClearPurpose = (text: string) => !!cleanPurpose(text) && !isVaguePurpose(text);

// Why the visitor came, in words that help the patient remember.
export function PurposeField({ value, onChange }: { value: string; onChange: (text: string) => void }) {
  const [touched, setTouched] = useState(false);
  const clean = cleanPurpose(value);
  return (
    <Field
      label={t.purpose}
      prefix={t.purposePrefix}
      help={t.purposeHelp}
      value={value}
      onChangeText={onChange}
      maxLength={80}
      autoCapitalize="none"
      onBlur={() => setTouched(true)}
      error={!touched || isClearPurpose(value) ? undefined : clean ? t.purposeVague : t.purposeError}
    >
      <View style={styles.wrap} accessibilityRole="radiogroup" accessibilityLabel={t.purpose}>
        <ChoiceChips options={t.purposes.map((p) => ({ value: p, label: p }))} value={clean} onChange={onChange} />
      </View>
    </Field>
  );
}

const styles = StyleSheet.create({ wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm } });
