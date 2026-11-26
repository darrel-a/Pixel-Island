import type { AuthActionResult, AuthSessionInfo } from './auth.ts';

const PASSKEY_STORE_KEY = 'island_pets_passkey_v1';

interface StoredPasskeyMeta {
  credentialId: string;
  displayName: string;
  createdAt: number;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) {
    bin += String.fromCharCode(b);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const padded = b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4);
  const bin = atob(padded);
  const buf = new ArrayBuffer(bin.length);
  const out = new Uint8Array(buf);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function randomChallenge(): Uint8Array<ArrayBuffer> {
  const buf = new ArrayBuffer(32);
  const out = new Uint8Array(buf);
  crypto.getRandomValues(out);
  return out;
}

export function isPasskeySupported(win: typeof window = window): boolean {
  return (
    typeof win.PublicKeyCredential !== 'undefined' &&
    typeof win.navigator?.credentials?.create === 'function' &&
    typeof win.navigator?.credentials?.get === 'function'
  );
}

export function readStoredPasskey(
  storage: Pick<Storage, 'getItem'> = window.localStorage
): StoredPasskeyMeta | null {
  try {
    const raw = storage.getItem(PASSKEY_STORE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredPasskeyMeta>;
    if (typeof parsed.credentialId === 'string' && typeof parsed.displayName === 'string') {
      return {
        credentialId: parsed.credentialId,
        displayName: parsed.displayName,
        createdAt: typeof parsed.createdAt === 'number' ? parsed.createdAt : Date.now(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function clearStoredPasskey(
  storage: Pick<Storage, 'removeItem'> = window.localStorage
): void {
  storage.removeItem(PASSKEY_STORE_KEY);
}

function makePasskeySession(meta: StoredPasskeyMeta): AuthSessionInfo {
  return {
    signedIn: true,
    userId: `passkey:${meta.credentialId.slice(0, 12)}`,
    email: meta.displayName,
    provider: 'passkey',
    configured: true,
  };
}

/**
 * Registers a device Passkey on first use or verifies an existing Passkey via WebAuthn.
 * shortcut: local device WebAuthn verification only, upgrade to Supabase Edge Function challenge verification when multi-device passkey cloud sync is added.
 */
export async function signInWithPasskey(
  displayName: string,
  deps?: {
    credentials?: Pick<CredentialsContainer, 'create' | 'get'>;
    storage?: Pick<Storage, 'getItem' | 'setItem'>;
    rpId?: string;
    isSupported?: () => boolean;
  }
): Promise<AuthActionResult> {
  const supported = deps?.isSupported ? deps.isSupported() : isPasskeySupported();
  if (!supported) {
    return {
      ok: false,
      message: 'Passkeys require HTTPS or localhost on a device with biometrics/PIN enabled.',
    };
  }

  const credentials = deps?.credentials ?? window.navigator.credentials;
  const storage = deps?.storage ?? window.localStorage;
  const rpId = deps?.rpId ?? (window.location.hostname || 'localhost');
  const existing = readStoredPasskey(storage);

  try {
    if (existing) {
      const assertion = await credentials.get({
        publicKey: {
          challenge: randomChallenge(),
          rpId,
          allowCredentials: [
            {
              type: 'public-key',
              id: base64UrlToBytes(existing.credentialId),
            },
          ],
          userVerification: 'preferred',
          timeout: 60_000,
        },
      });
      if (!assertion) {
        return { ok: false, message: 'Passkey sign-in was cancelled.' };
      }
      return {
        ok: true,
        message: `Signed in with Passkey (${existing.displayName}).`,
        session: makePasskeySession(existing),
      };
    }

    const userIdBuf = new ArrayBuffer(16);
    const userIdBytes = new Uint8Array(userIdBuf);
    crypto.getRandomValues(userIdBytes);
    const created = (await credentials.create({
      publicKey: {
        challenge: randomChallenge(),
        rp: { name: 'Island Pets', id: rpId },
        user: {
          id: userIdBytes,
          name: displayName,
          displayName,
        },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 }, // ES256
          { type: 'public-key', alg: -257 }, // RS256
        ],
        authenticatorSelection: {
          residentKey: 'preferred',
          userVerification: 'preferred',
        },
        timeout: 60_000,
      },
    })) as PublicKeyCredential | null;

    if (!created) {
      return { ok: false, message: 'Passkey setup was cancelled.' };
    }

    const meta: StoredPasskeyMeta = {
      credentialId: bytesToBase64Url(new Uint8Array(created.rawId)),
      displayName,
      createdAt: Date.now(),
    };
    storage.setItem(PASSKEY_STORE_KEY, JSON.stringify(meta));
    return {
      ok: true,
      message: `Passkey created & signed in (${displayName}).`,
      session: makePasskeySession(meta),
    };
  } catch (err) {
    const msg =
      err instanceof Error && err.name === 'NotAllowedError'
        ? 'Passkey prompt was cancelled or timed out.'
        : err instanceof Error
          ? err.message
          : 'Passkey sign-in failed.';
    return { ok: false, message: msg };
  }
}
