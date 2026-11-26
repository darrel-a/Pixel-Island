import { describe, expect, it, vi } from 'vitest';
import { readStoredPasskey, signInWithPasskey } from '../../src/core/passkey.ts';

function createMemoryStorage(): Pick<Storage, 'getItem' | 'setItem'> {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
}

describe('passkey WebAuthn auth', () => {
  it('returns clear fallback message when WebAuthn is unsupported', async () => {
    const res = await signInWithPasskey('CozyFox12', {
      isSupported: () => false,
    });
    expect(res.ok).toBe(false);
    expect(res.message).toMatch(/Passkeys require/i);
  });

  it('registers a passkey on first use and verifies via credentials.get on return', async () => {
    const storage = createMemoryStorage();
    const fakeRawId = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]).buffer;

    const create = vi.fn().mockResolvedValue({ rawId: fakeRawId });
    const get = vi.fn().mockResolvedValue({ rawId: fakeRawId });

    // First use: creates passkey
    const first = await signInWithPasskey('CozyFox12', {
      isSupported: () => true,
      credentials: { create, get },
      storage,
      rpId: 'localhost',
    });
    expect(first.ok).toBe(true);
    expect(first.session?.provider).toBe('passkey');
    expect(create).toHaveBeenCalledTimes(1);
    expect(get).not.toHaveBeenCalled();
    expect(readStoredPasskey(storage)?.displayName).toBe('CozyFox12');

    // Second use: authenticates with stored credential ID
    const second = await signInWithPasskey('CozyFox12', {
      isSupported: () => true,
      credentials: { create, get },
      storage,
      rpId: 'localhost',
    });
    expect(second.ok).toBe(true);
    expect(second.session?.provider).toBe('passkey');
    expect(get).toHaveBeenCalledTimes(1);
  });
});
