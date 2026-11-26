import { Capacitor } from '@capacitor/core';
import { SocialLogin } from '@capgo/capacitor-social-login';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { getCloudEnv, getSupabaseClient } from './supabase.ts';

export interface AuthSessionInfo {
  signedIn: boolean;
  userId: string | null;
  email: string | null;
  provider: string | null;
  configured: boolean;
}

export interface AuthActionResult {
  ok: boolean;
  message: string;
  session?: AuthSessionInfo;
}

let googleInitialized = false;

function userToSession(user: User | null, configured: boolean): AuthSessionInfo {
  if (!user) {
    return { signedIn: false, userId: null, email: null, provider: null, configured };
  }
  const provider =
    typeof user.app_metadata?.['provider'] === 'string'
      ? user.app_metadata['provider']
      : 'email';
  return {
    signedIn: true,
    userId: user.id,
    email: user.email ?? null,
    provider,
    configured,
  };
}

export async function generateNoncePair(): Promise<{ raw: string; hashed: string }> {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  const raw = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
  const hashed = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  return { raw, hashed };
}

export function isValidEmail(email: string): boolean {
  const trimmed = email.trim();
  return trimmed.length >= 5 && trimmed.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
}

export function isValidOtpCode(code: string): boolean {
  return /^\d{6}$/.test(code.trim());
}

export async function getAuthSession(
  client: SupabaseClient | null = getSupabaseClient()
): Promise<AuthSessionInfo> {
  if (!client) {
    return { signedIn: false, userId: null, email: null, provider: null, configured: false };
  }
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) {
    return { signedIn: false, userId: null, email: null, provider: null, configured: true };
  }
  return userToSession(data.user, true);
}

export async function signInWithGoogle(
  client: SupabaseClient | null = getSupabaseClient(),
  deps?: {
    isNative?: () => boolean;
    socialLogin?: Pick<typeof SocialLogin, 'initialize' | 'login'>;
    googleWebClientId?: string;
    googleIosClientId?: string;
  }
): Promise<AuthActionResult> {
  if (!client) {
    return {
      ok: false,
      message: 'Cloud login is not configured yet. Add Supabase keys in .env to enable.',
    };
  }

  const isNative = deps?.isNative ? deps.isNative() : Capacitor.isNativePlatform();
  if (!isNative) {
    const { error } = await client.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin + window.location.pathname },
    });
    if (error) {
      return { ok: false, message: error.message };
    }
    return { ok: true, message: 'Redirecting to Google sign-in...' };
  }

  const env = getCloudEnv();
  const webClientId = deps?.googleWebClientId ?? env.googleWebClientId;
  const iOSClientId = deps?.googleIosClientId ?? env.googleIosClientId;
  if (!webClientId) {
    return { ok: false, message: 'Missing VITE_GOOGLE_WEB_CLIENT_ID for native Google Sign-In.' };
  }

  const social = deps?.socialLogin ?? SocialLogin;
  try {
    if (!googleInitialized || deps?.socialLogin) {
      await social.initialize({
        google: {
          webClientId,
          ...(iOSClientId ? { iOSClientId } : {}),
        },
      });
      if (!deps?.socialLogin) {
        googleInitialized = true;
      }
    }

    const nonce = await generateNoncePair();
    const res = await social.login({
      provider: 'google',
      options: {
        scopes: ['email', 'profile'],
        nonce: nonce.hashed,
      },
    });

    const idToken =
      res.result && 'idToken' in res.result && typeof res.result.idToken === 'string'
        ? res.result.idToken
        : null;
    if (!idToken) {
      return { ok: false, message: 'Google Sign-In did not return an ID token.' };
    }

    const { data, error } = await client.auth.signInWithIdToken({
      provider: 'google',
      token: idToken,
      nonce: nonce.raw,
    });
    if (error || !data.user) {
      return { ok: false, message: error?.message ?? 'Google sign-in failed.' };
    }
    return {
      ok: true,
      message: `Signed in as ${data.user.email ?? 'Google user'}.`,
      session: userToSession(data.user, true),
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Google sign-in was cancelled.';
    return { ok: false, message: msg };
  }
}

export async function sendEmailOtp(
  email: string,
  client: SupabaseClient | null = getSupabaseClient()
): Promise<AuthActionResult> {
  if (!client) {
    return {
      ok: false,
      message: 'Cloud login is not configured yet. Add Supabase keys in .env to enable.',
    };
  }
  const clean = email.trim().toLowerCase();
  if (!isValidEmail(clean)) {
    return { ok: false, message: 'Please enter a valid email address.' };
  }
  const { error } = await client.auth.signInWithOtp({
    email: clean,
    options: { shouldCreateUser: true },
  });
  if (error) {
    return { ok: false, message: error.message };
  }
  return { ok: true, message: `Sent 6-digit login code to ${clean}.` };
}

export async function verifyEmailOtp(
  email: string,
  code: string,
  client: SupabaseClient | null = getSupabaseClient()
): Promise<AuthActionResult> {
  if (!client) {
    return { ok: false, message: 'Cloud login is not configured yet.' };
  }
  const cleanEmail = email.trim().toLowerCase();
  const cleanCode = code.trim();
  if (!isValidEmail(cleanEmail) || !isValidOtpCode(cleanCode)) {
    return { ok: false, message: 'Enter your email and the 6-digit code.' };
  }
  const { data, error } = await client.auth.verifyOtp({
    email: cleanEmail,
    token: cleanCode,
    type: 'email',
  });
  if (error || !data.user) {
    return { ok: false, message: error?.message ?? 'Invalid or expired code.' };
  }
  return {
    ok: true,
    message: `Signed in as ${data.user.email ?? cleanEmail}.`,
    session: userToSession(data.user, true),
  };
}

export async function signOutAccount(
  client: SupabaseClient | null = getSupabaseClient()
): Promise<AuthActionResult> {
  if (!client) {
    return { ok: true, message: 'Signed out locally.' };
  }
  if (Capacitor.isNativePlatform()) {
    try {
      await SocialLogin.logout({ provider: 'google' });
    } catch {
      // Ignore if signed in via email OTP
    }
  }
  const { error } = await client.auth.signOut();
  if (error) {
    return { ok: false, message: error.message };
  }
  return {
    ok: true,
    message: 'Signed out. Your local island save remains on this device.',
    session: { signedIn: false, userId: null, email: null, provider: null, configured: true },
  };
}

export async function deleteCloudAccount(
  client: SupabaseClient | null = getSupabaseClient()
): Promise<AuthActionResult> {
  if (!client) {
    return { ok: false, message: 'Cloud login is not configured.' };
  }
  const { error } = await client.rpc('delete_my_account');
  if (error) {
    return { ok: false, message: error.message };
  }
  await signOutAccount(client);
  return {
    ok: true,
    message: 'Cloud account and backup deleted. Local device progress kept.',
    session: { signedIn: false, userId: null, email: null, provider: null, configured: true },
  };
}
