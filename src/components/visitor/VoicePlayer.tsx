import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { Pause, Play } from '@/components/icons';
import { useEffect, useMemo, useRef, useState } from 'react';
import { mediaSource } from '@/api/client';
import { StyleSheet, View } from 'react-native';
import { AppText, Press } from '@/components/ui';
import { copy } from '@/constants/copy';
import { firstName, formatTimer } from '@/lib/format';
import { color, radius, space } from '@/theme';

// `autoPlay` starts it once, as soon as it is ready. `silent` stops it, for example while recording.
type Props = { uri: string; ms: number; name: string; autoPlay?: boolean; silent?: boolean };

export function VoicePlayer({ uri, ms, name, autoPlay = false, silent = false }: Props) {
  const source = useMemo(() => mediaSource(uri), [uri]);
  const player = useAudioPlayer(source, { updateInterval: 100 });
  const status = useAudioPlayerStatus(player);
  const [failed, setFailed] = useState(false);
  const total = ms / 1000;
  const at = Math.min(status.currentTime, total);
  const label = status.playing ? copy.people.pause : copy.people.play(firstName(name));

  const started = useRef(false);
  useEffect(() => {
    if (silent) {
      started.current = true;
      player.pause();
      return;
    }
    if (!autoPlay || started.current || !status.isLoaded) return;
    started.current = true;
    setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false }).then(() => player.play()).catch(() => setFailed(true));
  }, [autoPlay, silent, status.isLoaded, player]);

  const toggle = async () => {
    setFailed(false);
    try {
      if (status.playing) {
        player.pause();
        return;
      }
      // Heard even when the phone is on silent.
      await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false });
      if (status.didJustFinish || at >= total - 0.2) await player.seekTo(0);
      player.play();
    } catch {
      setFailed(true);
    }
  };

  return (
    <View>
      <Press onPress={toggle} accessibilityLabel={label} style={styles.player} pressedStyle={styles.pressed}>
        <View style={styles.circle}>
          {status.playing
            ? <Pause size={22} strokeWidth={2} color={color.onDark} fill={color.onDark} />
            : <Play size={22} strokeWidth={2} color={color.onDark} fill={color.onDark} style={styles.play} />}
        </View>
        <View style={styles.middle}>
          <AppText variant="bodyStrong">{label}</AppText>
          <View style={styles.track}>
            <View style={[styles.fill, { width: `${total > 0 ? (at / total) * 100 : 0}%` }]} />
          </View>
        </View>
        <AppText variant="caption" tone="muted" style={styles.time}>{formatTimer(status.playing ? at * 1000 : ms)}</AppText>
      </Press>
      {failed ? <AppText tone="critical" accessibilityLiveRegion="polite">{copy.people.playFailed}</AppText> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  player: {
    minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.sm, paddingRight: space.lg,
    borderRadius: radius.pill, backgroundColor: color.soft,
  },
  pressed: { backgroundColor: color.highlight },
  circle: { width: 48, height: 48, borderRadius: radius.pill, backgroundColor: color.primary, alignItems: 'center', justifyContent: 'center' },
  play: { marginLeft: 2 }, // a triangle looks centred slightly towards its point
  middle: { flex: 1, gap: space.xs },
  track: { height: 4, borderRadius: radius.pill, backgroundColor: color.highlight, overflow: 'hidden' },
  fill: { height: 4, borderRadius: radius.pill, backgroundColor: color.primary },
  time: { fontVariant: ['tabular-nums'] },
});
