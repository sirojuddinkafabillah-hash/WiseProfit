import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { AuthError, User as SupabaseUser } from '@supabase/supabase-js';
import { supabase, testSupabaseConnection } from '../lib/supabase';

export type TokenServiceStatus = 'active' | 'pending_activation' | 'unknown';
export interface AppUser {
  uid: string;
  id: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  userMetadata: Record<string, unknown>;
}

function mapUser(user: SupabaseUser | null): AppUser | null {
  if (!user) return null;
  const metadata = user.user_metadata || {};
  return {
    uid: user.id,
    id: user.id,
    email: user.email || null,
    displayName: String(metadata.full_name || metadata.name || metadata.display_name || user.email || ''),
    photoURL: typeof metadata.avatar_url === 'string' ? metadata.avatar_url : (typeof metadata.picture === 'string' ? metadata.picture : null),
    userMetadata: { ...metadata, ...(user.app_metadata || {}) },
  };
}

interface AuthContextType {
  user: AppUser | null;
  loading: boolean;
  isOnline: boolean;
  tokenServiceStatus: TokenServiceStatus;
  checkConnection: () => Promise<boolean>;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, pass: string) => Promise<AppUser>;
  signUpWithEmail: (email: string, pass: string) => Promise<AppUser>;
  resetPassword: (email: string) => Promise<void>;
  sendPhoneMfaCode: (...args: any[]) => Promise<string>;
  resolvePhoneMfa: (...args: any[]) => Promise<AppUser>;
  resolveTotpMfa: (...args: any[]) => Promise<AppUser>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function authMessage(error: AuthError | Error): Error {
  const message = error.message || 'Autentikasi gagal.';
  if (/invalid login credentials/i.test(message)) return new Error('Email atau kata sandi tidak cocok.');
  if (/user already registered/i.test(message)) return new Error('Email ini sudah terdaftar. Silakan masuk.');
  if (/password should be at least/i.test(message)) return new Error('Kata sandi terlalu pendek. Gunakan minimal 6 karakter.');
  if (/email not confirmed/i.test(message)) return new Error('Email belum dikonfirmasi. Periksa kotak masuk email.');
  return new Error(message);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AppUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [isOnline, setIsOnline] = useState(false);
  const [tokenServiceStatus, setTokenServiceStatus] = useState<TokenServiceStatus>('unknown');

  const checkConnection = async (): Promise<boolean> => {
    try {
      const connected = await Promise.race([
        testSupabaseConnection(),
        new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 8000)),
      ]);
      setIsOnline(connected);
      setTokenServiceStatus(connected ? 'active' : 'unknown');
      return connected;
    } catch (error) {
      console.warn('[WiseProfit Auth] Connection check failed:', error);
      setIsOnline(false);
      setTokenServiceStatus('unknown');
      return false;
    }
  };

  useEffect(() => {
    let mounted = true;
    // Auth initialization must never block the interface indefinitely if Supabase is unreachable.
    void checkConnection();
    const sessionTimeout = window.setTimeout(() => {
      if (mounted) {
        console.warn('[WiseProfit Auth] Session check timed out; showing sign-in screen.');
        setUser(null);
        setLoading(false);
      }
    }, 8000);

    supabase.auth.getSession()
      .then(({ data, error }) => {
        if (!mounted) return;
        if (error) console.warn('[WiseProfit Auth] Session:', error.message);
        window.clearTimeout(sessionTimeout);
        setUser(mapUser(data.session?.user || null));
        setLoading(false);
      })
      .catch((error) => {
        if (!mounted) return;
        window.clearTimeout(sessionTimeout);
        console.error('[WiseProfit Auth] Could not restore session:', error);
        setUser(null);
        setLoading(false);
      });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!mounted) return;
      window.clearTimeout(sessionTimeout);
      setUser(mapUser(session?.user || null));
      setLoading(false);
      setTokenServiceStatus(session ? 'active' : 'unknown');
    });
    return () => {
      mounted = false;
      window.clearTimeout(sessionTimeout);
      listener.subscription.unsubscribe();
    };
  }, []);

  const AUTH_REDIRECT_URL = 'https://wiseprofit.vercel.app/';

  const signInWithGoogle = async (): Promise<void> => {
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: AUTH_REDIRECT_URL },
    });
    if (error) throw authMessage(error);
    if (!data.url) throw new Error('Supabase tidak memberikan alamat pengalihan Google. Periksa konfigurasi provider Google.');
    // OAuth must navigate to the provider first; the authenticated session is restored
    // by onAuthStateChange after Supabase redirects back to this site.
    window.location.assign(data.url);
  };

  const signInWithEmail = async (email: string, pass: string): Promise<AppUser> => {
    const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password: pass });
    if (error) throw authMessage(error);
    const mapped = mapUser(data.user);
    if (!mapped) throw new Error('Login berhasil tetapi data akun tidak ditemukan.');
    setUser(mapped);
    return mapped;
  };

  const signUpWithEmail = async (email: string, pass: string): Promise<AppUser> => {
    const { data, error } = await supabase.auth.signUp({
      email: email.trim().toLowerCase(),
      password: pass,
      options: { emailRedirectTo: window.location.origin },
    });
    if (error) throw authMessage(error);
    const mapped = mapUser(data.user);
    if (!mapped) throw new Error('Akun dibuat. Silakan cek email untuk konfirmasi, lalu masuk.');
    if (!data.session) throw new Error('Akun berhasil dibuat. Silakan cek email untuk konfirmasi sebelum masuk.');
    setUser(mapped);
    return mapped;
  };

  const resetPassword = async (email: string): Promise<void> => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) throw new Error('Masukkan alamat email terlebih dahulu.');
    const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, { redirectTo: AUTH_REDIRECT_URL });
    if (error) throw authMessage(error);
  };

  const unsupportedMfa = async (): Promise<any> => {
    throw new Error('Verifikasi MFA lama tidak digunakan lagi. Konfigurasikan MFA melalui Supabase Auth sebelum mengaktifkannya.');
  };

  const logout = async () => {
    const { error } = await supabase.auth.signOut();
    if (error) throw authMessage(error);
    setUser(null);
    try {
      Object.keys(localStorage).filter((key) => (key.startsWith('niaganova_') && key !== 'niaganova_bg_theme') || (key.startsWith('wiseprofit_') && !key.startsWith('wiseprofit_notes_'))).forEach((key) => localStorage.removeItem(key));
    } catch {}
  };

  return <AuthContext.Provider value={{
    user, loading, isOnline, tokenServiceStatus, checkConnection,
    signInWithGoogle, signInWithEmail, signUpWithEmail, resetPassword,
    sendPhoneMfaCode: unsupportedMfa, resolvePhoneMfa: unsupportedMfa, resolveTotpMfa: unsupportedMfa, logout,
  }}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
}
