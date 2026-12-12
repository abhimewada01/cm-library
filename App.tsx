import { NavigationContainer, DefaultTheme as NavigationDefaultTheme } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Bell, CircleAlert, Home, ScanLine, UserRound } from 'lucide-react-native';
import { Animated, Image, Platform, StatusBar, StyleSheet, Text, View } from 'react-native';
import { useEffect, useState } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PaperProvider } from 'react-native-paper';
import { Brand } from './src/components/Brand';
import { LoginScreen, RegisterScreen, ForgotPinScreen, ResetPasswordScreen, LibraryApplicationScreen, SuperAdminApprovalsScreen } from './src/screens/AuthScreens';
import { LibraryAdminDashboard, LibraryAssistantScreen } from './src/screens/AdminScreens';
import { HomeScreen, ProfileScreen, ScanScreen, NoticesScreen, OverdueScreen } from './src/screens/StudentScreens';
import { RootStackParamList, StudentTabParamList } from './src/navigation/types';
import { buildPaperTheme } from './src/theme';
import { AppPreferencesProvider, useAppPreferences } from './src/preferences/AppPreferences';
import { useStudentCopy } from './src/preferences/AppPreferences';
import { libraryApi } from './src/api/libraryApi';
import { getUnreadNoticeCount } from './src/utils/noticeReadState';
import * as Notifications from 'expo-notifications';
import { LegalScreen } from './src/screens/LegalScreens';
import { CookieConsentBanner } from './src/components/CookieConsentBanner';
import { AppErrorBoundary } from './src/components/AppErrorBoundary';
import { liquidGlassCss } from './src/styles/liquidGlass';

Notifications.setNotificationHandler({ handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: true }) });

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tabs = createBottomTabNavigator<StudentTabParamList>();

function StudentTabs() {
  const { colors } = useAppPreferences();
  const copy = useStudentCopy();
  const insets = useSafeAreaInsets();
  const [noticeCount, setNoticeCount] = useState(0);
  useEffect(() => { void Promise.all([libraryApi.getStudentProfile(), libraryApi.getNotices()]).then(async ([profile, notices]) => setNoticeCount(await getUnreadNoticeCount(profile.id, notices))).catch(() => {}); }, []);
  return <PaperProvider theme={buildPaperTheme()}><StatusBar barStyle="dark-content" /><Tabs.Navigator initialRouteName="Home" screenOptions={({ route }) => ({
    headerTitle: () => <Brand themed />,
    headerTitleAlign: 'left',
    headerStyle: { backgroundColor: colors.background, height: 76 },
    headerTitleContainerStyle: { left: 20 },
    headerShadowVisible: false,
    headerTransparent: false,
    tabBarActiveTintColor: colors.navigationActive,
    tabBarInactiveTintColor: colors.navigationInactive,
    tabBarStyle: { height: 64 + Math.max(8, insets.bottom), paddingTop: 6, paddingBottom: Math.max(8, insets.bottom), backgroundColor: colors.navigation, borderTopColor: colors.navigation },
    tabBarLabelStyle: { fontSize: 12, fontWeight: '700' },
    tabBarIcon: ({ color, size, focused }) => {
      const iconSize = Math.min(size, 22);
      const icon = route.name === 'Home' ? <Home color={color} size={iconSize} />
        : route.name === 'Notices' ? <Bell color={color} size={iconSize} />
        : route.name === 'Scan' ? <ScanLine color={focused ? colors.primaryText : color} size={iconSize} />
        : route.name === 'Overdue' ? <CircleAlert color={color} size={iconSize} />
        : <UserRound color={color} size={iconSize} />;
      return route.name === 'Scan'
        ? <View style={{ width: 52, height: 52, borderRadius: 18, marginTop: -16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary, borderWidth: 4, borderColor: colors.surface }}>{icon}</View>
        : icon;
    },
  })}>
    <Tabs.Screen name="Home" component={HomeScreen} options={{ title: copy.home }} />
    <Tabs.Screen name="Notices" component={NoticesScreen} options={{ title: copy.notices, tabBarBadge: noticeCount || undefined, tabBarBadgeStyle: { backgroundColor: colors.accent, color: colors.text } }} listeners={{ tabPress: () => setNoticeCount(0) }} />
    <Tabs.Screen name="Scan" component={ScanScreen} options={{ title: copy.scan }} />
    <Tabs.Screen name="Overdue" component={OverdueScreen} options={{ title: copy.overdue }} />
    <Tabs.Screen name="Profile" component={ProfileScreen} options={{ title: copy.profile }} />
  </Tabs.Navigator></PaperProvider>;
}

function AppNavigator() {
  const { colors } = useAppPreferences();
  const paperTheme = buildPaperTheme();
  const navBase = NavigationDefaultTheme;
  const navTheme = { ...navBase, colors: { ...navBase.colors, background: colors.background, card: colors.surface, primary: colors.primary, text: colors.text, border: colors.border } };
  const webSignupRoute = Platform.OS === 'web' && typeof window !== 'undefined' && window.location.pathname.replace(/\/+$/, '') === '/signup';
  const webResetRoute = Platform.OS === 'web' && typeof window !== 'undefined' && window.location.pathname.replace(/\/+$/, '') === '/reset-password';
  const [authReady, setAuthReady] = useState(webSignupRoute || webResetRoute);
  const [initialRouteName, setInitialRouteName] = useState<keyof RootStackParamList>(webResetRoute ? 'ResetPassword' : webSignupRoute ? 'Register' : 'Login');
  const [restoredName, setRestoredName] = useState('');
  const [splashVisible, setSplashVisible] = useState(true);
  const [splashOpacity] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (webSignupRoute || webResetRoute) return;
    let mounted = true;
    void libraryApi.restoreSession().then(session => {
      if (!mounted || !session) return;
      setRestoredName(session.account.name);
      setInitialRouteName(session.role === 'student' ? 'StudentTabs' : session.role === 'super_admin' ? 'SuperAdminApprovals' : 'LibraryAdminDashboard');
    }).finally(() => { if (mounted) setAuthReady(true); });
    return () => { mounted = false; };
  }, [webResetRoute, webSignupRoute]);
  useEffect(() => {
    if (!authReady) return;
    const timer = setTimeout(() => {
      Animated.timing(splashOpacity, { toValue: 0, duration: 450, useNativeDriver: true }).start(({ finished }) => { if (finished) setSplashVisible(false); });
    }, 1400);
    return () => clearTimeout(timer);
  }, [authReady, splashOpacity]);
  return <PaperProvider theme={paperTheme}>
    <NavigationContainer theme={navTheme}>
      <StatusBar barStyle="dark-content" />
      {authReady ? <Stack.Navigator initialRouteName={initialRouteName} screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background }, animation: 'slide_from_right' }}>
        <Stack.Screen name="Login" component={LoginScreen} />
        <Stack.Screen name="Register" component={RegisterScreen} />
        <Stack.Screen name="ForgotPin" component={ForgotPinScreen} options={{ animation: 'slide_from_bottom' }} />
        <Stack.Screen name="ResetPassword" component={ResetPasswordScreen} options={{ animation: 'slide_from_bottom' }} />
        <Stack.Screen name="Legal" component={LegalScreen} options={{ animation: 'slide_from_bottom' }} />
        <Stack.Screen name="LibraryApplication" component={LibraryApplicationScreen} />
        <Stack.Screen name="SuperAdminApprovals" component={SuperAdminApprovalsScreen} initialParams={{ name: restoredName }} />
        <Stack.Screen name="LibraryAdminDashboard" component={LibraryAdminDashboard} initialParams={{ name: restoredName }} />
        <Stack.Screen name="LibraryAssistant" component={LibraryAssistantScreen} />
        <Stack.Screen name="StudentTabs" component={StudentTabs} />
      </Stack.Navigator> : null}
    </NavigationContainer>
    {!authReady || splashVisible ? <Animated.View pointerEvents="none" style={[styles.splash, { backgroundColor: colors.background, opacity: splashOpacity }]}>
      <View style={styles.splashCard}>
        <Image source={require('./assets/cm-library-icon.png')} style={styles.splashLogo} resizeMode="contain" />
        <Text style={[styles.splashTitle, { color: colors.primary }]}>CM Library</Text>
        <Text style={[styles.splashSubtitle, { color: colors.muted }]}>Library Management System</Text>
      </View>
    </Animated.View> : null}
  </PaperProvider>;
}

const styles = StyleSheet.create({
  splash: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', zIndex: 9999 },
  splashCard: { alignItems: 'center', gap: 12, paddingHorizontal: 32 },
  splashLogo: { width: 112, height: 112, borderRadius: 28 },
  splashTitle: { fontSize: 34, fontWeight: '800', letterSpacing: -0.5 },
  splashSubtitle: { fontSize: 13, fontWeight: '700', letterSpacing: 1.5, textTransform: 'uppercase' },
});

export default function App() {
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined' || document.getElementById('cm-library-liquid-glass')) return;
    const style = document.createElement('style');
    style.id = 'cm-library-liquid-glass';
    style.textContent = liquidGlassCss;
    document.head.appendChild(style);
    return () => style.remove();
  }, []);
  return <SafeAreaProvider><AppPreferencesProvider><AppErrorBoundary><View style={{flex:1}}><AppNavigator /><CookieConsentBanner /></View></AppErrorBoundary></AppPreferencesProvider></SafeAreaProvider>;
}
