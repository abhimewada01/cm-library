import { useRef } from 'react';
import { Animated, Platform, StyleSheet } from 'react-native';
import { Button as PaperButton } from 'react-native-paper';


type GlassButtonProps = React.ComponentProps<typeof PaperButton>;

const glassSurface = {
  borderWidth: 1,
  borderColor: 'rgba(255,255,255,0.58)',
  shadowColor: '#FFFFFF',
  shadowOpacity: 0.18,
  shadowRadius: 10,
  shadowOffset: { width: 0, height: 2 },
  elevation: 2,
} as const;

function translucentColor(color: string, opacity: number) {
  const hex = color.replace('#', '');
  if (!/^[0-9a-f]{6}$/i.test(hex)) return color;
  const channels = [0, 2, 4].map(index => Number.parseInt(hex.slice(index, index + 2), 16));
  return `rgba(${channels.join(',')},${opacity})`;
}

/** Keeps Paper button behavior and sizing while adding a restrained glass finish. */
export function GlassButton({ mode = 'text', style, rippleColor = 'rgba(255,255,255,0.3)', onPressIn, onPressOut, ...props }: GlassButtonProps) {
  const baseColor = props.buttonColor ?? '#5A321F';
  const surfaceColor = mode === 'outlined'
    ? 'rgba(255,255,255,0.48)'
    : translucentColor(baseColor, 0.88);
  const scale = useRef(new Animated.Value(1)).current;
  const flatStyle = StyleSheet.flatten(style);
  const transform = Array.isArray(flatStyle?.transform) ? flatStyle.transform : [];
  const animateTo = (value: number) => Animated.spring(scale, {
    toValue: value,
    damping: 18,
    stiffness: 280,
    mass: 0.7,
    useNativeDriver: true,
  }).start();

  return <PaperButton
    {...props}
    mode={mode}
    rippleColor={rippleColor}
    onPressIn={event => { onPressIn?.(event); if (!props.disabled) animateTo(0.985); }}
    onPressOut={event => { onPressOut?.(event); animateTo(1); }}
    style={[flatStyle, mode === 'text' ? null : [glassSurface, { backgroundColor: surfaceColor }], { transform: [...transform, { scale }] }]}
    {...(Platform.OS === 'web' ? ({ className: `liquid-glass-button${mode === 'text' ? ' liquid-glass-button--text' : ` liquid-glass-button--${mode === 'outlined' ? 'outlined' : 'filled'}-light`}` } as object) : {})}
  />;
}
