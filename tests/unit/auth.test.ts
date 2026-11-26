import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  deleteCloudAccount,
  isValidEmail,
  isValidOtpCode,
  sendEmailOtp,
  signInWithGoogle,
  verifyEmailOtp,
} from '../../src/core/auth.ts';

describe('auth security & providers', () => {
  it('validates email and 6-digit OTP inputs before hitting network', async () => {
    expect(isValidEmail('player@example.com')).toBe(true);
    expect(isValidEmail('bad-email')).toBe(false);
    expect(isValidOtpCode('123456')).toBe(true);
    expect(isValidOtpCode('12ab')).toBe(false);

    const mockClient = {
      auth: { signInWithOtp: vi.fn(), verifyOtp: vi.fn() },
    } as unknown as SupabaseClient;

    const badEmail = await sendEmailOtp('not-an-email', mockClient);
    expect(badEmail.ok).toBe(false);
    expect(mockClient.auth.signInWithOtp).not.toHaveBeenCalled();

    const badOtp = await verifyEmailOtp('player@example.com', '123', mockClient);
    expect(badOtp.ok).toBe(false);
    expect(mockClient.auth.verifyOtp).not.toHaveBeenCalled();
  });

  it('exchanges native Google ID token + raw nonce with Supabase on mobile', async () => {
    const signInWithIdToken = vi.fn().mockResolvedValue({
      data: { user: { id: 'u-1', email: 'fox@example.com', app_metadata: { provider: 'google' } } },
      error: null,
    });
    const mockClient = { auth: { signInWithIdToken } } as unknown as SupabaseClient;

    const initialize = vi.fn().mockResolvedValue(undefined);
    const login = vi.fn().mockResolvedValue({
      provider: 'google',
      result: { responseType: 'online', idToken: 'fake-google-jwt' },
    });

    const res = await signInWithGoogle(mockClient, {
      isNative: () => true,
      socialLogin: { initialize, login },
      googleWebClientId: 'web-client-123',
    });

    expect(res.ok).toBe(true);
    expect(res.session?.signedIn).toBe(true);
    expect(res.session?.provider).toBe('google');
    expect(initialize).toHaveBeenCalledWith({ google: { webClientId: 'web-client-123' } });
    expect(signInWithIdToken).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: 'google',
        token: 'fake-google-jwt',
      })
    );
  });

  it('calls delete_my_account RPC and signs out on account deletion', async () => {
    const rpc = vi.fn().mockResolvedValue({ error: null });
    const signOut = vi.fn().mockResolvedValue({ error: null });
    const mockClient = { rpc, auth: { signOut } } as unknown as SupabaseClient;

    const res = await deleteCloudAccount(mockClient);
    expect(res.ok).toBe(true);
    expect(rpc).toHaveBeenCalledWith('delete_my_account');
    expect(signOut).toHaveBeenCalled();
  });
});
