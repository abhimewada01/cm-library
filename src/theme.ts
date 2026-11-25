import { MD3LightTheme } from 'react-native-paper';

export const lightPalette = {
  background: '#F8F4EE',
  primary: '#443A35',
  primaryText: '#F8F4EE',
  accent: '#E4DDCC',
  accentBright: '#C5B49D',
  lightPink: '#E4DDCC',
  softAccent: '#E4DDCC',
  text: '#252525',
  muted: '#443A35',
  border: '#C5B49D',
  surface: '#FFFFFF',
  surfacePink: '#E4DDCC',
  success: '#443A35',
  successBg: '#E4DDCC',
  warning: '#443A35',
  warningBg: '#E4DDCC',
  danger: '#252525',
  disabled: '#C5B49D',
  tabInactive: '#C5B49D',
  navigation: '#443A35',
  navigationActive: '#F8F4EE',
  navigationInactive: '#C5B49D',
} as const;



export type Palette = { [K in keyof typeof lightPalette]: string };

/** Backwards-compatible light colors for the existing auth and admin screens. */
export const palette = lightPalette;

export function buildPaperTheme() {
  const colors = lightPalette;
  const base = MD3LightTheme;
  return {
    ...base,
    colors: {
      ...base.colors,
      primary: colors.primary,
      onPrimary: colors.primaryText,
      secondary: colors.accent,
      onSecondary: colors.primary,
      background: colors.background,
      surface: colors.surface,
      onSurface: colors.text,
      onBackground: colors.text,
      outline: colors.border,
      error: colors.danger,
    },
  };
}

export const paperTheme = buildPaperTheme();

export const commonStyles = {
  screen: { flex: 1, backgroundColor: lightPalette.background } as const,
  content: { paddingHorizontal: 24, paddingTop: 20, paddingBottom: 28 } as const,
  card: {
    backgroundColor: lightPalette.surface,
    borderRadius: 16,
    borderColor: lightPalette.border,
    borderWidth: 1,
    padding: 18,
  } as const,
};
