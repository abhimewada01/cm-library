import { useEffect, useState } from 'react';
import { Linking, Platform, Pressable, StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { palette } from '../theme';

const consentKey = 'cm-library.cookie-notice.v1';

/** The app uses essential sign-in storage only; no advertising/analytics cookies are configured. */
export function CookieConsentBanner() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    try { setVisible(window.localStorage.getItem(consentKey) !== 'acknowledged'); }
    catch { setVisible(true); }
  }, []);
  if (!visible || Platform.OS !== 'web') return null;
  const acknowledge = () => {
    try { window.localStorage.setItem(consentKey, 'acknowledged'); } catch { /* Storage may be disabled; keep the notice dismissed for this session. */ }
    setVisible(false);
  };
  return <View accessibilityRole="summary" style={styles.wrap}>
    <View style={styles.card}>
      <Text variant="titleMedium" style={styles.title}>Essential storage only</Text>
      <Text style={styles.body}>CM Library uses essential browser storage for sign-in and app preferences. No advertising or analytics cookies are configured.</Text>
      <Pressable accessibilityRole="link" onPress={() => { if (typeof window !== 'undefined') void Linking.openURL(`${window.location.origin}/privacy/`); }}><Text style={styles.link}>Read the Privacy Policy</Text></Pressable>
      <Pressable accessibilityRole="button" onPress={acknowledge} style={styles.button}><Text style={styles.buttonText}>Continue</Text></Pressable>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 12, right: 12, bottom: 12, zIndex: 1000, alignItems: 'center' },
  card: { width: '100%', maxWidth: 680, borderRadius: 16, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface, padding: 16, gap: 9, shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 12, elevation: 8 },
  title: { color: palette.text, fontWeight: '800' }, body: { color: palette.text, lineHeight: 21 }, link: { color: palette.primary, fontWeight: '700', textDecorationLine: 'underline' },
  button: { alignSelf: 'flex-start', minHeight: 44, minWidth: 120, borderRadius: 12, backgroundColor: palette.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18 }, buttonText: { color: '#FFFFFF', fontWeight: '800' },
});
