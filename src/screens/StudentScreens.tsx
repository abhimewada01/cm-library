import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Alert, Image, Linking, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import type { NavigationProp } from '@react-navigation/native';
import { useFocusEffect } from '@react-navigation/native';
import { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { BookOpen, CalendarDays, Check, ChevronRight, Clock3, Flame, Languages, LockKeyhole, LogOut, MessageCircle, Phone, ScanLine, Sparkles, UserRound, Bell, CircleAlert, RefreshCw, ShieldCheck } from 'lucide-react-native';
import { Dialog, Divider, Portal, Surface, Text, TextInput } from 'react-native-paper';
import { libraryApi } from '../api/libraryApi';
import { userFacingError } from '../utils/userFacingError';
import type { AttendanceDay, Notice, StudentFeeSummary, StudentProfile } from '../api/contracts';
import { seatShiftShortLabel } from '../utils/seatShift';
import { clearTokens } from '../api/secureSession';
import type { RootStackParamList, StudentTabParamList } from '../navigation/types';
import { useAppPreferences, useStudentCopy } from '../preferences/AppPreferences';
import { GlassButton as Button } from '../components/GlassButton';
import { getUnreadNoticeCount, markNoticesSeen } from '../utils/noticeReadState';
import { chooseImageDataUrl } from '../utils/imageUpload';

type HomeProps = BottomTabScreenProps<StudentTabParamList, 'Home'>;
type ScanProps = BottomTabScreenProps<StudentTabParamList, 'Scan'>;
type ProfileProps = BottomTabScreenProps<StudentTabParamList, 'Profile'>;
type NoticesProps = BottomTabScreenProps<StudentTabParamList, 'Notices'>;
type OverdueProps = BottomTabScreenProps<StudentTabParamList, 'Overdue'>;

function monthKey(d = new Date()) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; }
function formatTime(value?: string | null) { return value ? new Date(value).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : ''; }
function formatRupees(value: number) { return `₹${Math.max(0, Number(value) || 0).toLocaleString('en-IN')}`; }
function useScreenStyles() {
  const { colors } = useAppPreferences();
  return useMemo(() => StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background }, content: { width: '100%', maxWidth: 1120, alignSelf: 'center', padding: 20, paddingBottom: 28, gap: 16 },
    heading: { gap: 5, marginBottom: 2 }, title: { color: colors.text, fontWeight: '800' }, body: { color: colors.text, fontSize: 16, lineHeight: 24 }, muted: { color: colors.muted, fontSize: 14, lineHeight: 21 },
    card: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 20, padding: 18, gap: 14 }, row: { flexDirection: 'row', alignItems: 'center', gap: 12 }, between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }, grow: { flex: 1, minWidth: 0 },
    eyebrow: { color: colors.muted, fontSize: 14, fontWeight: '600' }, primaryButton: { minHeight: 54, borderRadius: 16, justifyContent: 'center', backgroundColor: colors.primary }, outlineButton: { minHeight: 50, borderRadius: 15, justifyContent: 'center', borderColor: colors.border },
    badge: { backgroundColor: colors.softAccent, paddingHorizontal: 11, paddingVertical: 7, borderRadius: 30, alignSelf: 'flex-start', maxWidth: '100%' }, badgeText: { color: colors.text, fontSize: 14, fontWeight: '700', flexShrink: 1 },
    iconBox: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.softAccent }, avatar: { width: 64, height: 64, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.softAccent },
    line: { height: 1, backgroundColor: colors.border }, dayCell: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center', margin: 2 }, calendarGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-start' },
    error: { color: colors.danger, fontSize: 14, lineHeight: 20 }, success: { color: colors.success, fontSize: 14 }, empty: { alignItems: 'center', padding: 24, gap: 10 }, camera: { height: 380, borderRadius: 24, overflow: 'hidden', backgroundColor: '#252525' }, scanFrame: { position: 'absolute', top: '20%', left: '12%', right: '12%', bottom: '20%', borderWidth: 3, borderColor: colors.accent, borderRadius: 24 },
    settingsCard: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 20, paddingHorizontal: 15, paddingVertical: 6 },
    rowButton: { minHeight: 72, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', gap: 12, paddingVertical: 10, paddingHorizontal: 2, borderRadius: 12 }, qr: { width: 176, height: 176, backgroundColor: '#FFFFFF', borderRadius: 12 }, center: { alignItems: 'center', gap: 12 }, number: { color: colors.text, fontSize: 30, fontWeight: '800' },
  }), [colors]);
}

function Heading({ title, subtitle, styles }: { title: string; subtitle: string; styles: ReturnType<typeof useScreenStyles> }) {
  return <View style={styles.heading}><Text variant="headlineMedium" style={styles.title}>{title}</Text><Text style={styles.muted}>{subtitle}</Text></View>;
}
function ErrorLine({ text, onRetry, styles }: { text: string; onRetry: () => void; styles: ReturnType<typeof useScreenStyles> }) {
  return <View accessibilityLabel={`Oops. ${text}`} style={[styles.row,{alignItems:'flex-start',backgroundColor:'#FFF1E8',borderColor:'#F2C8AC',borderWidth:1,borderRadius:12,padding:12}]}><CircleAlert size={19} color="#C65322"/><View style={[styles.grow,{gap:3}]}><Text style={{color:'#8F3D1C',fontWeight:'800'}}>Oops! That didn’t work.</Text><Text style={[styles.error,{color:'#634B40'}]}>{text}</Text></View><Button compact onPress={onRetry} accessibilityLabel="Retry">Retry</Button></View>;
}
function InfoRow({ icon, label, value, styles }: { icon: ReactNode; label: string; value: string; styles: ReturnType<typeof useScreenStyles> }) {
  return <View style={styles.row}><View style={styles.iconBox}>{icon}</View><View style={styles.grow}><Text style={styles.muted}>{label}</Text><Text style={[styles.body, { fontWeight: '700' }]}>{value}</Text></View></View>;
}

function formatHours(minutes: number) {
  const safe = Math.max(0, Math.round(minutes));
  const h = Math.floor(safe / 60); const m = safe % 60;
  return h ? `${h}h ${m}m` : `${m}m`;
}

export function HomeScreen({ navigation }: HomeProps) {
  const styles = useScreenStyles(); const copy = useStudentCopy(); const { colors } = useAppPreferences();
  const [profile, setProfile] = useState<StudentProfile | null>(null); const [days, setDays] = useState<AttendanceDay[]>([]); const [attendanceHistory, setAttendanceHistory] = useState<AttendanceDay[]>([]); const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [open, setOpen] = useState<AttendanceDay | null>(null); const [statusKnown, setStatusKnown] = useState(false); const [checkingOut, setCheckingOut] = useState(false);
  const load = useCallback(async () => { setLoading(true); setError(''); try { const [p, a, history] = await Promise.all([libraryApi.getStudentProfile(), libraryApi.getAttendance(monthKey()), libraryApi.getAttendanceHistory()]); setProfile(p); setDays(a); setAttendanceHistory(history); setOpen(a.find(x => !x.checkOutAt) ?? null); setStatusKnown(true); } catch (e) { setError(userFacingError(e, 'Could not load your library details.')); } finally { setLoading(false); } }, []);
  const refreshAttendance = useCallback(async()=>{try{const a=await libraryApi.getAttendance(monthKey());setDays(a);setOpen(a.find(x=>!x.checkOutAt)??null);setStatusKnown(true);}catch{}},[]);
  useFocusEffect(useCallback(() => { void load();const timer=setInterval(()=>void refreshAttendance(),30_000);return()=>clearInterval(timer); }, [load,refreshAttendance]));
  const checkout = async () => { setCheckingOut(true); setError(''); try { await libraryApi.checkOutAttendance(); await load(); } catch (e) { setError(userFacingError(e, 'Could not check out.')); } finally { setCheckingOut(false); } };
  const checkedDates = new Set(days.map(d => d.date.slice(0, 10)));
  const allCheckedDates = new Set(attendanceHistory.map(d => d.date.slice(0, 10)));
  const now = new Date(); const offset = new Date(now.getFullYear(), now.getMonth(), 1).getDay(); const max = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const streakCursor = new Date(); const todayKey = `${streakCursor.getFullYear()}-${String(streakCursor.getMonth()+1).padStart(2,'0')}-${String(streakCursor.getDate()).padStart(2,'0')}`;
  if (!allCheckedDates.has(todayKey)) streakCursor.setDate(streakCursor.getDate()-1);
  let streak = 0; for (let d = streakCursor; allCheckedDates.has(`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`); d.setDate(d.getDate()-1)) streak++;
  const minutesFor = (d: AttendanceDay) => d.durationMinutes ?? (d.checkOutAt || !d.checkInAt ? 0 : Math.max(0, Math.floor((Date.now() - Date.parse(d.checkInAt)) / 60000)));
  const todayMinutes = days.filter(d => d.date.slice(0,10) === todayKey).reduce((sum, d) => sum + minutesFor(d), 0);
  const monthMinutes = days.reduce((sum, d) => sum + minutesFor(d), 0);
  return <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
    <View style={styles.between}><View style={styles.grow}><Text variant="headlineSmall" style={styles.title}>{copy.greeting}{profile?.name ? `, ${profile.name.split(' ')[0]}` : ''}</Text><Text style={styles.muted}>{new Date().toLocaleDateString(undefined,{weekday:'long',month:'long',day:'numeric'})}</Text></View><Button compact mode="text" onPress={() => navigation.navigate('Profile')} icon={() => <UserRound size={20} color={colors.primary} />} accessibilityLabel="Open profile">Profile</Button></View>
    {error ? <Surface style={styles.card}><ErrorLine text={error} onRetry={() => void load()} styles={styles} /></Surface> : null}
    <Surface elevation={0} style={[styles.card, { borderColor: open ? colors.success : colors.border }]}>
      <View style={styles.between}><View style={styles.row}><View style={[styles.iconBox,{backgroundColor:open?colors.successBg:colors.softAccent}]}>{open ? <Check size={22} color={colors.success}/> : <Clock3 size={22} color={colors.muted}/>}</View><View style={styles.grow}><Text variant="titleLarge" style={styles.title}>{loading ? 'Loading status…' : statusKnown ? open ? copy.checkedIn : copy.notCheckedIn : 'Attendance status unavailable'}</Text><Text style={styles.muted}>{open ? `Since ${formatTime(open.checkInAt)}` : statusKnown ? 'You are not checked in right now.' : 'Reconnect to check your current attendance.'}</Text></View></View></View>
      {open ? <View style={styles.between}><Text style={styles.eyebrow}>TIME IN LIBRARY</Text><LiveDuration startedAt={open.checkInAt} color={colors.success} /></View> : null}
      <View style={styles.row}><View style={[styles.badge,{backgroundColor:colors.background}]}><Text style={styles.badgeText}>Today: {formatHours(todayMinutes)}</Text></View><View style={[styles.badge,{backgroundColor:colors.background}]}><Text style={styles.badgeText}>This month: {formatHours(monthMinutes)}</Text></View></View>
      {open ? <Button mode="contained" loading={checkingOut} disabled={checkingOut} icon={() => <LogOut color={colors.primaryText} size={21}/>} style={styles.primaryButton} contentStyle={{minHeight:52}} onPress={() => void checkout()}>Check out now</Button> : null}
      {profile ? <View style={styles.row}><View style={styles.badge}><Text style={styles.badgeText}>Seat {profile.seatNumber} · {seatShiftShortLabel(profile.seatShift)}</Text></View><Text style={[styles.muted,styles.grow]}>{profile.libraryName}</Text></View> : null}
    </Surface>
    <Surface elevation={0} style={[styles.card,{backgroundColor:colors.softAccent,borderColor:colors.border}]}>
      <View style={styles.row}><View style={[styles.iconBox,{backgroundColor:colors.surface}]}><Sparkles size={22} color={colors.primary}/></View><View style={styles.grow}><Text variant="titleMedium" style={styles.title}>Today’s thought</Text><Text style={styles.body}>"Dream is not that which you see while sleeping, it is something that does not let you sleep."</Text><Text style={[styles.muted,{fontWeight:'700'}]}>— A. P. J. Abdul Kalam</Text></View></View>
    </Surface>
    <Surface elevation={0} style={styles.card}>
      <View style={styles.between}><View><Text variant="titleMedium" style={styles.title}>{copy.attendance}</Text><Text style={styles.muted}>{now.toLocaleDateString(undefined,{month:'long',year:'numeric'})}</Text></View><View style={styles.center}><Text style={[styles.number,{fontSize:24}]}>{checkedDates.size}</Text><Text style={styles.muted}>{copy.days}</Text></View></View>
      <View style={styles.calendarGrid}>{Array.from({length:offset},(_,i)=><View key={`blank-${i}`} style={styles.dayCell}/>)}{Array.from({length:max},(_,i)=>{const day=i+1;const date=`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(day).padStart(2,'0')}`;const attended=checkedDates.has(date);return <View key={date} accessibilityLabel={`${day}${attended?', attended':''}`} style={[styles.dayCell,{backgroundColor:attended?colors.successBg:colors.background,borderWidth:1,borderColor:attended?colors.success:colors.border}]}><Text style={{fontSize:14,color:attended?colors.success:colors.text,fontWeight:attended?'700':'500'}}>{day}</Text></View>;})}</View>
      <View style={styles.row}><View style={{width:12,height:12,borderRadius:4,backgroundColor:colors.successBg,borderColor:colors.success,borderWidth:1}}/><Text style={styles.muted}>Attended</Text><View style={{width:12,height:12,borderRadius:4,backgroundColor:colors.background,borderColor:colors.border,borderWidth:1}}/><Text style={styles.muted}>No visit</Text></View>
    </Surface>
    <Surface elevation={0} style={[styles.card,{backgroundColor:'#FFF1E8',borderColor:'#FDBA74'}]}><View style={styles.row}><View style={[styles.iconBox,{backgroundColor:'#FFE0C7'}]}><Flame size={27} color="#F97316" fill={streak?'#F97316':'none'}/></View><View style={styles.grow}><Text variant="titleMedium" style={styles.title}>Attendance streak</Text><Text style={styles.muted}>{streak?`${streak} ${streak===1?'day':'days'} in a row. Keep your routine going.`:'Check in on consecutive days to start a streak.'}</Text></View><View style={styles.center}><Text style={[styles.number,{color:'#EA580C',fontSize:34}]}>{streak}</Text><Text style={styles.muted}>days</Text></View></View></Surface>
    <Button mode="outlined" icon={() => <Bell size={19} color={colors.primary}/>} style={styles.outlineButton} onPress={() => navigation.navigate('Notices')}>{copy.notices}</Button>
  </ScrollView>;
}

function LiveDuration({ startedAt, color }: { startedAt?: string; color: string }) {
  const [seconds,setSeconds]=useState(()=>Math.max(0,Math.floor((Date.now()-Date.parse(startedAt||''))/1000)));
  useEffect(()=>{const timer=setInterval(()=>setSeconds(Math.max(0,Math.floor((Date.now()-Date.parse(startedAt||''))/1000))),1000);return()=>clearInterval(timer);},[startedAt]);
  const h=String(Math.floor(seconds/3600)).padStart(2,'0'),m=String(Math.floor(seconds%3600/60)).padStart(2,'0'),s=String(seconds%60).padStart(2,'0');
  return <Text style={{fontSize:20,fontWeight:'800',color,fontVariant:['tabular-nums']}}>{h}:{m}:{s}</Text>;
}

export function ScanScreen({ navigation }: ScanProps) {
  const styles=useScreenStyles();const {colors}=useAppPreferences();const [permission,requestPermission]=useCameraPermissions();const [busy,setBusy]=useState(false);const [open,setOpen]=useState<AttendanceDay|null>(null);const [error,setError]=useState('');const [done,setDone]=useState('');
  const load=useCallback(async()=>{try{const a=await libraryApi.getAttendance(monthKey());setOpen(a.find(x=>!x.checkOutAt)??null);}catch{}},[]);useFocusEffect(useCallback(()=>{void load();if(!open)return;const timer=setInterval(()=>void load(),30_000);return()=>clearInterval(timer);},[load,open]));
  const checkout=async()=>{setBusy(true);setError('');try{await libraryApi.checkOutAttendance();setDone('You have checked out.');await load();navigation.navigate('Home');}catch(e){setError(userFacingError(e, 'Could not check out.'));}finally{setBusy(false);}};
  const scan=async(data:string)=>{if(busy)return;setBusy(true);setError('');try{const result=await libraryApi.recordQrAttendance(data);setDone(result.status==='checked_in'?'You are checked in.':'You have checked out.');await load();}catch(e){setError(userFacingError(e, 'This library QR could not be read.'));}finally{setBusy(false);}};
  if(!permission)return <View style={[styles.screen,styles.empty]}><Text style={styles.body}>Checking camera access…</Text></View>;
  if(open)return <ScrollView style={styles.screen} contentContainerStyle={styles.content}><Heading title="You’re checked in" subtitle={`Since ${formatTime(open.checkInAt)} · Your timer keeps running until checkout.`} styles={styles}/><Surface style={styles.card}><View style={styles.center}><Clock3 size={36} color={colors.success}/><LiveDuration startedAt={open.checkInAt} color={colors.success}/><Text style={styles.muted}>Time in library</Text></View></Surface>{error?<Text style={styles.error}>{error}</Text>:null}<Text style={[styles.body,{fontWeight:'700'}]}>To sign out, tap the button below. You do not need to scan the QR again.</Text><Button loading={busy} disabled={busy} mode="contained" style={styles.primaryButton} contentStyle={{minHeight:54}} icon={()=><LogOut color={colors.primaryText} size={21}/>} onPress={()=>void checkout()}>Check out now · Sign out</Button></ScrollView>;
  if(done)return <View style={[styles.screen,styles.content]}><View style={styles.empty}><View style={[styles.iconBox,{backgroundColor:colors.successBg}]}><Check size={28} color={colors.success}/></View><Text variant="headlineSmall" style={styles.title}>{done}</Text><Text style={styles.muted}>Your attendance has been saved.</Text></View><Button mode="contained" style={styles.primaryButton} onPress={()=>navigation.navigate('Home')}>Back to Home</Button></View>;
  if(!permission.granted)return <View style={[styles.screen,styles.content]}><Heading title="Scan library QR" subtitle="Allow camera access once to check in when you arrive." styles={styles}/><View style={styles.empty}><ScanLine size={42} color={colors.primary}/><Text style={styles.body}>Your camera is used only to read the library attendance code.</Text></View><Button mode="contained" style={styles.primaryButton} contentStyle={{minHeight:52}} onPress={()=>void requestPermission()}>Allow camera</Button>{error?<Text style={styles.error}>{error}</Text>:null}</View>;
  return <ScrollView style={styles.screen} contentContainerStyle={styles.content}><Heading title="Scan library QR" subtitle="Place the library’s permanent code inside the frame to check in." styles={styles}/><View style={styles.camera}><CameraView style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={{barcodeTypes:['qr']}} onBarcodeScanned={busy?undefined:({data})=>void scan(data)}/><View pointerEvents="none" style={styles.scanFrame}/></View>{busy?<Text style={styles.muted}>Saving attendance…</Text>:null}{error?<Text style={styles.error}>{error}</Text>:null}{done?<Text style={styles.success}>{done}</Text>:null}<Button mode="outlined" style={styles.outlineButton} onPress={()=>navigation.navigate('Home')}>Back to Home</Button></ScrollView>;
}

function AccountRow({ icon, title, subtitle, onPress, styles, danger=false }: { icon:ReactNode;title:string;subtitle?:string;onPress:()=>void;styles:ReturnType<typeof useScreenStyles>;danger?:boolean }) {
  const {colors}=useAppPreferences();return <Pressable onPress={onPress} style={styles.rowButton} accessibilityRole="button" accessibilityLabel={title} accessibilityHint={subtitle}><View style={styles.iconBox}>{icon}</View><View style={styles.grow}><Text style={{fontSize:16,fontWeight:'700',color:danger?colors.danger:colors.text}}>{title}</Text>{subtitle?<Text style={styles.muted}>{subtitle}</Text>:null}</View><ChevronRight size={20} color={danger?colors.danger:colors.muted}/></Pressable>;
}
export function ProfileScreen({navigation}:ProfileProps) {
  const styles=useScreenStyles();const copy=useStudentCopy();const {colors,language,setLanguage}=useAppPreferences();const [student,setStudent]=useState<StudentProfile|null>(null);const [error,setError]=useState('');const [pinOpen,setPinOpen]=useState(false);const [currentPin,setCurrentPin]=useState('');const [newPin,setNewPin]=useState('');const [pinBusy,setPinBusy]=useState(false);
  const load=useCallback(async()=>{setError('');try{setStudent(await libraryApi.getStudentProfile());}catch(e){setError(userFacingError(e, 'Could not load profile.'));}},[]);useFocusEffect(useCallback(()=>{void load();},[load]));
  const doLogout=()=>{void libraryApi.logout().catch(()=>clearTokens()).finally(()=>navigation.getParent<NavigationProp<RootStackParamList>>()?.reset({index:0,routes:[{name:'Login'}]}));};
  const logout=()=>{if(Platform.OS==='web'){if(typeof window!=='undefined'&&window.confirm('Log out? You can sign in again any time.'))doLogout();return;}Alert.alert('Log out?','You can sign in again any time.',[{text:'Cancel',style:'cancel'},{text:'Log out',style:'destructive',onPress:doLogout}]);};
  const changePin=async()=>{if(newPin.length<4){Alert.alert('PIN too short','Choose a PIN with at least 4 characters.');return;}setPinBusy(true);try{await libraryApi.changePin(currentPin,newPin);setPinOpen(false);setCurrentPin('');setNewPin('');Alert.alert('PIN changed','Your new PIN is ready to use.');}catch(e){Alert.alert('Could not change PIN',userFacingError(e, 'Try again.'));}finally{setPinBusy(false);}};
  return <ScrollView style={styles.screen} contentContainerStyle={styles.content}><Heading title={copy.profileTitle} subtitle="Your account and preferences." styles={styles}/>{error?<Surface style={styles.card}><ErrorLine text={error} onRetry={()=>void load()} styles={styles}/></Surface>:null}
    <Surface style={styles.card}><View style={styles.center}><View style={styles.avatar}><UserRound size={32} color={colors.primary}/></View><Text variant="headlineSmall" style={styles.title}>{student?.name??'Student'}</Text><Text style={styles.muted}>{student?.libraryName??'CM Library'}</Text></View><View style={styles.line}/>{student?<><InfoRow styles={styles} icon={<Phone size={20} color={colors.primary}/>} label="Mobile number" value={student.mobile}/><InfoRow styles={styles} icon={<BookOpen size={20} color={colors.primary}/>} label="Seat" value={`${student.seatNumber} · ${seatShiftShortLabel(student.seatShift)}`}/></>:<Text style={styles.muted}>Loading account details…</Text>}</Surface>
    <Text variant="titleLarge" style={styles.title}>Account</Text><Surface style={styles.settingsCard}>
      <AccountRow styles={styles} icon={<CircleAlert size={20} color={colors.primary}/>} title={copy.overdueTitle} subtitle="View fee amount and due date" onPress={()=>navigation.navigate('Overdue')}/><Divider/>
      <AccountRow styles={styles} icon={<LockKeyhole size={20} color={colors.primary}/>} title="Change PIN" subtitle="Update your sign-in PIN" onPress={()=>setPinOpen(true)}/><Divider/>
      <AccountRow styles={styles} icon={<Bell size={20} color={colors.primary}/>} title={copy.notifications} subtitle="Library notices" onPress={()=>navigation.navigate('Notices')}/><Divider/>
      <AccountRow styles={styles} icon={<Languages size={20} color={colors.primary}/>} title={copy.language} subtitle={language==='en'?'English':'हिन्दी'} onPress={()=>setLanguage(language==='en'?'hi':'en')}/><Divider/>
      <AccountRow styles={styles} icon={<ShieldCheck size={20} color={colors.primary}/>} title="Privacy & policies" subtitle="Privacy, terms, cookies and fees" onPress={()=>navigation.getParent<NavigationProp<RootStackParamList>>()?.navigate('Legal')}/><Divider/>
      <AccountRow styles={styles} icon={<LogOut size={20} color={colors.danger}/>} title="Log out" danger onPress={logout}/>
    </Surface>
    <Portal><Dialog visible={pinOpen} onDismiss={()=>setPinOpen(false)}><Dialog.Title>Change PIN</Dialog.Title><Dialog.Content><TextInput mode="outlined" label="Current PIN" secureTextEntry value={currentPin} onChangeText={setCurrentPin} style={{marginBottom:12}}/><TextInput mode="outlined" label="New PIN (4+ characters)" secureTextEntry value={newPin} onChangeText={setNewPin}/></Dialog.Content><Dialog.Actions><Button onPress={()=>setPinOpen(false)}>Cancel</Button><Button loading={pinBusy} onPress={()=>void changePin()}>Save PIN</Button></Dialog.Actions></Dialog></Portal>
  </ScrollView>;
}

export function OverdueScreen({}:OverdueProps) {
  const styles=useScreenStyles();const copy=useStudentCopy();const {colors}=useAppPreferences();const [fee,setFee]=useState<StudentFeeSummary|null>(null);const [error,setError]=useState('');const [loading,setLoading]=useState(true);const [receipt,setReceipt]=useState<string|null>(null);const [submitting,setSubmitting]=useState(false);
  const load=useCallback(async()=>{setLoading(true);setError('');try{setFee(await libraryApi.getStudentFeeSummary(monthKey()));}catch(e){setError(userFacingError(e, 'Could not load your fee details.'));}finally{setLoading(false);}},[]);useFocusEffect(useCallback(()=>{void load();},[load]));
  const contact=()=>fee?.librarianMobile?void Linking.openURL(`tel:${fee.librarianMobile}`):Alert.alert('Contact librarian','Ask your librarian for payment details.');
  const submitProof=async()=>{if(!fee||!receipt)return;setSubmitting(true);setError('');try{await libraryApi.submitFeePayment({amount:fee.amountDue,feeMonth:fee.month,receiptDataUrl:receipt});setReceipt(null);await load();Alert.alert('Screenshot sent','Your library admin has been notified. The fee will be marked paid after review.');}catch(e){setError(userFacingError(e, 'Could not submit payment screenshot.'));}finally{setSubmitting(false);}};
  return <ScrollView style={styles.screen} contentContainerStyle={styles.content}><Heading title={copy.overdueTitle} subtitle="See your fee status for this month." styles={styles}/>{error?<Surface style={styles.card}><ErrorLine text={error} onRetry={()=>void load()} styles={styles}/></Surface>:null}<Surface style={styles.card}><Text style={styles.eyebrow}>{fee?.libraryName??'Library fee'}</Text><Text variant="displaySmall" style={[styles.number,{color:fee?.amountDue?colors.warning:colors.success}]}>{loading?'…':formatRupees(fee?.amountDue??0)}</Text><Text variant="titleMedium" style={styles.title}>{loading?'Loading fee status…':fee?.paymentStatus==='paid'?'No payment due':'Amount due'}</Text><Text style={styles.muted}>Monthly fee {formatRupees(fee?.monthlyFee??0)} · Paid {formatRupees(fee?.paidAmount??0)}</Text><View style={styles.line}/><View style={styles.row}><CalendarDays size={20} color={colors.primary}/><Text style={styles.body}>Due date: {fee?.dueDate??'Ask your librarian'}</Text></View>{fee?.paymentStatus==='due'&&fee.paymentQrData?<><Text variant="titleMedium" style={styles.title}>Pay now</Text><Text style={styles.muted}>Scan the payment QR set by your library admin. After paying, upload the payment app receipt here.</Text><Image source={{uri:fee.paymentQrData}} resizeMode="contain" style={{width:220,height:220,alignSelf:'center',backgroundColor:'#fff',borderRadius:14}}/>{fee.pendingSubmission?<Text style={styles.success}>Payment screenshot sent · Waiting for library admin verification.</Text>:<><Button mode="outlined" style={styles.outlineButton} onPress={()=>void chooseImageDataUrl().then(setReceipt)}>Choose payment screenshot</Button>{receipt?<><Image source={{uri:receipt}} resizeMode="contain" style={{width:'100%',height:220,borderRadius:14}}/><Button mode="contained" loading={submitting} disabled={submitting} style={styles.primaryButton} onPress={()=>void submitProof()}>Send screenshot to admin</Button></>:null}</>}</>:fee?.paymentStatus==='due'?<Text style={styles.muted}>Payment QR is not set up for {fee.libraryName}. Ask that library’s admin to upload and save its payment QR in Fees & expenses. Until then, you can contact the librarian for payment instructions.</Text>:fee?.paymentStatus==='paid'?<Text style={styles.muted}>There is no outstanding fee for {fee.month}. The payment QR is shown only while a fee is due.</Text>:null}<Button mode="outlined" icon={()=><MessageCircle color={colors.primary} size={20}/>} style={styles.outlineButton} onPress={contact}>{copy.contact}</Button><Text style={styles.muted}>Payment screenshots are reviewed by your library admin. Uploading a screenshot does not mark the fee paid; the admin must verify the actual payment first.</Text></Surface></ScrollView>;
}

export function NoticesScreen({}:NoticesProps) {
  const styles=useScreenStyles();const copy=useStudentCopy();const {colors}=useAppPreferences();const [notices,setNotices]=useState<Notice[]>([]);const [unread,setUnread]=useState(0);const [error,setError]=useState('');const [loading,setLoading]=useState(true);
  const load=useCallback(async()=>{setLoading(true);setError('');try{const [list,p]=await Promise.all([libraryApi.getNotices(),libraryApi.getStudentProfile()]);setNotices(list);setUnread(await getUnreadNoticeCount(p.id,list));await markNoticesSeen(p.id,list);setUnread(0);}catch(e){setError(userFacingError(e, 'Could not load notices.'));}finally{setLoading(false);}},[]);useFocusEffect(useCallback(()=>{void load();},[load]));
  return <ScrollView style={styles.screen} contentContainerStyle={styles.content}><Heading title={copy.notices} subtitle={unread?`${unread} new ${unread===1?'notice':'notices'}`:'Updates from your library.'} styles={styles}/>{error?<Surface style={styles.card}><ErrorLine text={error} onRetry={()=>void load()} styles={styles}/></Surface>:null}{loading?<Surface style={styles.card}><Text style={styles.muted}>Loading notices…</Text><View style={[styles.line,{height:12,borderRadius:8}]}/><View style={[styles.line,{height:12,width:'72%',borderRadius:8}]}/></Surface>:notices.length?notices.map(n=><Surface key={n.id} style={styles.card}><View style={styles.row}><Bell size={20} color={colors.primary}/><Text variant="titleMedium" style={[styles.title,styles.grow]}>{n.title}</Text></View><Text style={styles.body}>{n.message}</Text><Text style={styles.muted}>{new Date(n.createdAt).toLocaleDateString()}</Text></Surface>):<Surface style={styles.card}><View style={styles.empty}><View style={styles.iconBox}><Bell size={24} color={colors.primary}/></View><Text variant="titleMedium" style={styles.title}>{copy.noNotices}</Text><Text style={styles.muted}>When your library shares an update, it will show here.</Text></View></Surface>}</ScrollView>;
}
