import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Cat, RefreshCw } from 'lucide-react-native';

type Props = { children: React.ReactNode };
type State = { failed: boolean };

export class AppErrorBoundary extends React.Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State { return { failed: true }; }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    // Keep diagnostics in the developer console; never render stack/source text.
    console.error('CM Library screen failed to render.', error, info.componentStack);
  }

  private retry = () => this.setState({ failed: false });

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <View style={styles.screen} accessibilityLabel="Oops. Something went wrong. Please try again.">
        <View style={styles.card}>
          <View style={styles.illustration}><Cat size={112} color="#C88035" strokeWidth={1.7}/><View style={styles.sparkle}><Text style={styles.sparkleText}>✦</Text></View></View>
          <Text style={styles.eyebrow}>CM LIBRARY</Text>
          <Text style={styles.heading}>Oops!</Text>
          <Text style={styles.title}>Something went wrong.</Text>
          <Text style={styles.body}>We couldn’t finish loading this screen. Please try again.</Text>
          <Pressable accessibilityRole="button" onPress={this.retry} style={styles.button}>
            <RefreshCw size={17} color="#FFFFFF"/>
            <Text style={styles.buttonText}>Try again</Text>
          </Pressable>
          <Text style={styles.footer}>Your library data is safe. If this keeps happening, contact support.</Text>
        </View>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#FFFBE8', alignItems: 'center', justifyContent: 'center', padding: 22 },
  card: { width: '100%', maxWidth: 640, minHeight: 380, backgroundColor: '#FFFDF4', borderRadius: 24, padding: 30, alignItems: 'center', justifyContent: 'center', shadowColor: '#63452C', shadowOpacity: 0.1, shadowRadius: 20, shadowOffset: { width: 0, height: 8 }, elevation: 3 },
  illustration: { width: 160, height: 132, alignItems: 'center', justifyContent: 'center', position: 'relative', marginBottom: 4 },
  sparkle: { position: 'absolute', right: 14, top: 3, transform: [{ rotate: '15deg' }] },
  sparkleText: { color: '#F0781B', fontSize: 32, fontWeight: '900' },
  eyebrow: { marginTop: 2, color: '#76523F', fontSize: 11, letterSpacing: 2, fontWeight: '800' },
  heading: { color: '#E76F14', fontSize: 54, lineHeight: 60, fontWeight: '900', marginTop: 2 },
  title: { color: '#443A35', fontSize: 21, fontWeight: '800', textAlign: 'center', marginTop: 7 },
  body: { color: '#62574F', fontSize: 15, lineHeight: 22, textAlign: 'center', marginTop: 7, maxWidth: 430 },
  button: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, minWidth: 150, marginTop: 22, paddingHorizontal: 22, paddingVertical: 13, borderRadius: 999, backgroundColor: '#E76F14' },
  buttonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  footer: { color: '#87796E', fontSize: 12, textAlign: 'center', marginTop: 20, lineHeight: 18 },
});
