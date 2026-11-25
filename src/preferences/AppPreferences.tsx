import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { PropsWithChildren } from 'react';
import * as SecureStore from 'expo-secure-store';
import { lightPalette } from '../theme';
import type { Palette } from '../theme';

export type AppLanguage = 'en' | 'hi';
type AppPreferencesValue = {
  language: AppLanguage;
  colors: Palette;
  setLanguage: (language: AppLanguage) => void;
};

const PreferencesContext = createContext<AppPreferencesValue | null>(null);
const LANGUAGE_KEY = 'cm-library.language';

export function AppPreferencesProvider({ children }: PropsWithChildren) {
  const [language, setLanguageValue] = useState<AppLanguage>('en');

  useEffect(() => {
    void SecureStore.getItemAsync(LANGUAGE_KEY).then((savedLanguage) => {
      if (savedLanguage === 'en' || savedLanguage === 'hi') setLanguageValue(savedLanguage);
    }).catch(() => {});
  }, []);

  const setLanguage = useCallback((next: AppLanguage) => {
    setLanguageValue(next);
    void SecureStore.setItemAsync(LANGUAGE_KEY, next).catch(() => {});
  }, []);

  const value = useMemo(() => ({ language, colors: lightPalette, setLanguage }), [language, setLanguage]);
  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

export function useAppPreferences() {
  const value = useContext(PreferencesContext);
  if (!value) throw new Error('AppPreferencesProvider is missing.');
  return value;
}

export function useStudentCopy() {
  const { language } = useAppPreferences();
  return useMemo(() => language === 'hi' ? {
    home: 'होम', scan: 'स्कैन', profile: 'प्रोफ़ाइल', notices: 'सूचनाएँ', overdue: 'बकाया शुल्क',
    greeting: 'नमस्ते', scanIn: 'लाइब्रेरी में आने के लिए स्कैन करें', checkOut: 'अभी चेक आउट करें',
    checkedIn: 'आप लाइब्रेरी में हैं', notCheckedIn: 'अभी चेक इन नहीं किया', attendance: 'इस महीने की उपस्थिति',
    days: 'दिन', streak: 'लगातार दिन', noNotices: 'अभी कोई नई सूचना नहीं है।',
    profileTitle: 'आपकी प्रोफ़ाइल', overdueTitle: 'बकाया शुल्क', contact: 'लाइब्रेरियन से संपर्क करें',
    loading: 'लोड हो रहा है…', retry: 'फिर कोशिश करें', language: 'भाषा', notifications: 'सूचनाएँ',
  } : {
    home: 'Home', scan: 'Scan', profile: 'Profile', notices: 'Notices', overdue: 'Overdue',
    greeting: 'Hello', scanIn: 'Scan to check in', checkOut: 'Check out now',
    checkedIn: 'You’re checked in', notCheckedIn: 'Not checked in', attendance: 'Attendance this month',
    days: 'days', streak: 'day streak', noNotices: 'No new notices right now.',
    profileTitle: 'Your profile', overdueTitle: 'Overdue details', contact: 'Contact librarian',
    loading: 'Loading…', retry: 'Try again', language: 'Language', notifications: 'Notifications',
  }, [language]);
}
