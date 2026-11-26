import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export interface CloudEnv {
  supabaseUrl: string;
  supabaseAnonKey: string;
  googleWebClientId: string;
  googleIosClientId: string;
}

export function getCloudEnv(): CloudEnv {
  const env = import.meta.env as Record<string, string | undefined>;
  return {
    supabaseUrl: (env['VITE_SUPABASE_URL'] ?? '').trim(),
    supabaseAnonKey: (env['VITE_SUPABASE_ANON_KEY'] ?? '').trim(),
    googleWebClientId: (env['VITE_GOOGLE_WEB_CLIENT_ID'] ?? '').trim(),
    googleIosClientId: (env['VITE_GOOGLE_IOS_CLIENT_ID'] ?? '').trim(),
  };
}

export function isCloudConfigured(env: CloudEnv = getCloudEnv()): boolean {
  return Boolean(env.supabaseUrl && env.supabaseAnonKey);
}

// Native storage adapter prevents iOS WebView from evicting auth sessions under storage pressure.
const capacitorStorage = {
  async getItem(key: string): Promise<string | null> {
    const { value } = await Preferences.get({ key });
    return value;
  },
  async setItem(key: string, value: string): Promise<void> {
    await Preferences.set({ key, value });
  },
  async removeItem(key: string): Promise<void> {
    await Preferences.remove({ key });
  },
};

let cachedClient: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (cachedClient) {
    return cachedClient;
  }
  const env = getCloudEnv();
  if (!isCloudConfigured(env)) {
    return null;
  }
  cachedClient = createClient(env.supabaseUrl, env.supabaseAnonKey, {
    auth: {
      flowType: 'pkce',
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: !Capacitor.isNativePlatform(),
      ...(Capacitor.isNativePlatform() ? { storage: capacitorStorage } : {}),
    },
  });
  return cachedClient;
}
