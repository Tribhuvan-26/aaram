import { StyleSheet, View } from 'react-native';
import { AppText } from '@/components/ui';
import { copy } from '@/constants/copy';
import type { Language } from '@/data/types';
import { promptIn } from '@/lib/prompt';
import { noteType, space, type } from '@/theme';

type Props = { language: Language; name: string; relationship: string; purpose: string; big?: boolean };

// The sentence the patient hears, with the English under it so any nurse can check it.
export function PromptText({ language, big = false, ...person }: Props) {
  const said = promptIn(language, person);
  const english = said.language === 'en-IN';
  // Hindi and Telugu need taller lines, so vowel signs are not clipped.
  const script = english ? null : { ...noteType[said.language].strong, fontSize: big ? 26 : 20, lineHeight: big ? 44 : 34 };
  const centred = big && styles.centred;
  return (
    <View style={styles.gap}>
      <AppText accessibilityLanguage={said.language} style={[big ? type.title : type.heading, script, centred]}>{said.text}</AppText>
      {english ? null : <AppText tone="muted" style={centred}>{copy.people.promptEnglish(said.english)}</AppText>}
      {said.leftOut.length > 0 ? <AppText tone="muted" style={centred}>{copy.people.promptLeftOut(said.leftOut)}</AppText> : null}
    </View>
  );
}

const styles = StyleSheet.create({ gap: { gap: space.xs }, centred: { textAlign: 'center' } });
