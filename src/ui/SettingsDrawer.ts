import { el } from './domSafe.ts';
import type { GameProgress, GameSettings } from '../core/schema.ts';
import type { AuthActionResult, AuthSessionInfo } from '../core/auth.ts';
import type { CloudSyncResult } from '../core/cloudSync.ts';

export interface SettingsDrawerCallbacks {
  onClose: () => void;
  onUpdateSettings: (patch: Partial<GameSettings>) => void;
  onResetSave: () => void;
  onPasskeySignIn: () => Promise<AuthActionResult>;
  onGoogleSignIn: () => Promise<AuthActionResult>;
  onSendEmailOtp: (email: string) => Promise<AuthActionResult>;
  onVerifyEmailOtp: (email: string, code: string) => Promise<AuthActionResult>;
  onSyncCloud: () => Promise<CloudSyncResult>;
  onSignOut: () => Promise<AuthActionResult>;
  onDeleteAccount: () => Promise<AuthActionResult>;
}

export function renderSettingsDrawer(
  progress: GameProgress,
  authSession: AuthSessionInfo,
  callbacks: SettingsDrawerCallbacks
): HTMLElement {
  let confirmReset = false;
  let confirmDelete = false;
  const s = progress.settings;

  const backdrop = el('div', {
    className: 'drawer-backdrop',
    attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Settings' },
  });

  const closeBtn = el('button', {
    className: 'px-btn',
    text: 'Close',
    attrs: { type: 'button' },
  });
  closeBtn.addEventListener('click', callbacks.onClose);

  const body = el('div', { className: 'drawer-body' });

  const addToggle = (
    title: string,
    note: string,
    checked: boolean,
    onChange: (next: boolean) => void
  ): void => {
    const btn = el('button', {
      className: checked ? 'px-btn px-btn-primary' : 'px-btn',
      text: checked ? 'ON' : 'OFF',
      attrs: { type: 'button', 'aria-pressed': String(checked) },
    });
    btn.addEventListener('click', () => onChange(!checked));
    body.appendChild(
      el('div', {
        className: 'card-row',
        children: [
          el('div', {
            className: 'card-col',
            children: [el('strong', { text: title }), el('span', { className: 'muted-note', text: note })],
          }),
          btn,
        ],
      })
    );
  };

  addToggle(
    'Gentle Mode',
    'Turns off all hunger and sleep timers so pets never get hungry or hibernate.',
    s.gentleMode,
    (v) => callbacks.onUpdateSettings({ gentleMode: v })
  );

  addToggle('Sound Effects', 'Soft offline chiptune chimes on rewards & care.', s.sound, (v) =>
    callbacks.onUpdateSettings({ sound: v })
  );

  addToggle(
    'High-Legibility Font',
    'Uses clean sans-serif for menu text while keeping pixel headers.',
    s.highLegibilityFont,
    (v) => callbacks.onUpdateSettings({ highLegibilityFont: v })
  );

  addToggle(
    'Reduced Motion',
    'Reveals dialogue immediately and pauses particles & wandering.',
    s.reducedMotion,
    (v) => callbacks.onUpdateSettings({ reducedMotion: v })
  );

  addToggle(
    'Colour-Blind Safe Palette',
    'High-contrast Okabe-Ito theme paired with distinct token icons.',
    s.colorBlindSafe,
    (v) => callbacks.onUpdateSettings({ colorBlindSafe: v })
  );

  // Text Size selector
  const textRow = el('div', { className: 'chip-row' });
  (['sm', 'md', 'lg'] as const).forEach((sz) => {
    const b = el('button', {
      className: s.textSize === sz ? 'px-btn px-btn-blue' : 'px-btn',
      text: sz.toUpperCase(),
      attrs: { type: 'button' },
    });
    b.addEventListener('click', () => callbacks.onUpdateSettings({ textSize: sz }));
    textRow.appendChild(b);
  });
  body.appendChild(
    el('div', {
      className: 'card-row',
      children: [el('strong', { text: 'Text Size' }), textRow],
    })
  );

  // Day/Night cycle selector (FR-18)
  const dnRow = el('div', { className: 'chip-row' });
  (['auto', 'day', 'dusk', 'night'] as const).forEach((mode) => {
    const b = el('button', {
      className: s.dayNightMode === mode ? 'px-btn px-btn-blue' : 'px-btn',
      text: mode.toUpperCase(),
      attrs: { type: 'button' },
    });
    b.addEventListener('click', () => callbacks.onUpdateSettings({ dayNightMode: mode }));
    dnRow.appendChild(b);
  });
  body.appendChild(
    el('div', {
      className: 'card-row',
      children: [el('strong', { text: 'Sky Time Tint' }), dnRow],
    })
  );

  // 13+ Social Readiness Age Gate (PRD §6.1 / §13)
  addToggle(
    'Age Gate (13+ Option)',
    'Confirm you are 13 or older to enable Google/Email cloud backup & future social features.',
    s.ageGateConfirmed13Plus,
    (v) => callbacks.onUpdateSettings({ ageGateConfirmed13Plus: v })
  );

  // Account & Cloud Backup (13+ gated; PrivateTasks always stay device-local)
  if (!s.ageGateConfirmed13Plus) {
    body.appendChild(
      el('div', {
        className: 'banner-soft',
        attrs: { 'data-testid': 'account-gated-note' },
        children: [
          el('span', {
            className: 'muted-note',
            text: 'Confirm 13+ above to unlock optional Google or Email login for cloud save backup.',
          }),
        ],
      })
    );
  } else {
    const statusNote = el('span', {
      className: 'muted-note',
      attrs: { role: 'status', 'data-testid': 'account-status' },
      text: authSession.signedIn
        ? `Signed in as ${authSession.email ?? 'Player'} (${authSession.provider ?? 'account'}). Private tasks stay on-device.`
        : authSession.configured
          ? 'Sign in to back up island progress across Android, iOS, and Web.'
          : 'Offline mode active. Add Supabase keys to .env to activate live cloud login.',
    });

    const accountChildren: HTMLElement[] = [
      el('strong', { text: 'Account & Cloud Backup' }),
      statusNote,
    ];

    if (authSession.signedIn) {
      const syncBtn = el('button', {
        className: 'px-btn px-btn-primary',
        text: 'Sync Backup Now',
        attrs: { type: 'button', 'data-testid': 'auth-sync-btn' },
      });
      syncBtn.addEventListener('click', async () => {
        syncBtn.disabled = true;
        const res = await callbacks.onSyncCloud();
        statusNote.textContent = res.message;
        syncBtn.disabled = false;
      });

      const signOutBtn = el('button', {
        className: 'px-btn',
        text: 'Sign Out',
        attrs: { type: 'button', 'data-testid': 'auth-signout-btn' },
      });
      signOutBtn.addEventListener('click', async () => {
        signOutBtn.disabled = true;
        const res = await callbacks.onSignOut();
        statusNote.textContent = res.message;
        signOutBtn.disabled = false;
      });

      const deleteBtn = el('button', {
        className: 'px-btn px-btn-danger',
        text: 'Delete Cloud Account',
        attrs: { type: 'button', 'data-testid': 'auth-delete-btn' },
      });
      deleteBtn.addEventListener('click', async () => {
        if (!confirmDelete) {
          confirmDelete = true;
          deleteBtn.textContent = 'Tap Again to Delete Account';
          return;
        }
        deleteBtn.disabled = true;
        const res = await callbacks.onDeleteAccount();
        statusNote.textContent = res.message;
        deleteBtn.disabled = false;
      });

      accountChildren.push(
        el('div', { className: 'chip-row', children: [syncBtn, signOutBtn, deleteBtn] })
      );
    } else {
      const passkeyBtn = el('button', {
        className: 'px-btn px-btn-primary',
        text: 'Sign in with Passkey',
        attrs: { type: 'button', 'data-testid': 'auth-passkey-btn' },
      });
      passkeyBtn.addEventListener('click', async () => {
        passkeyBtn.disabled = true;
        const res = await callbacks.onPasskeySignIn();
        statusNote.textContent = res.message;
        passkeyBtn.disabled = false;
      });

      const googleBtn = el('button', {
        className: 'px-btn px-btn-blue',
        text: 'Continue with Google',
        attrs: { type: 'button', 'data-testid': 'auth-google-btn' },
      });
      googleBtn.addEventListener('click', async () => {
        googleBtn.disabled = true;
        const res = await callbacks.onGoogleSignIn();
        statusNote.textContent = res.message;
        googleBtn.disabled = false;
      });

      const emailInput = el('input', {
        className: 'px-input',
        attrs: {
          type: 'email',
          placeholder: 'you@example.com',
          autocomplete: 'email',
          'aria-label': 'Account email',
          'data-testid': 'auth-email-input',
        },
      });
      const sendOtpBtn = el('button', {
        className: 'px-btn px-btn-primary',
        text: 'Send Email Code',
        attrs: { type: 'button', 'data-testid': 'auth-send-otp-btn' },
      });

      const otpInput = el('input', {
        className: 'px-input',
        attrs: {
          type: 'text',
          inputmode: 'numeric',
          maxlength: '6',
          placeholder: '6-digit code',
          autocomplete: 'one-time-code',
          'aria-label': '6-digit login code',
          'data-testid': 'auth-otp-input',
        },
      });
      const verifyOtpBtn = el('button', {
        className: 'px-btn px-btn-accent',
        text: 'Verify Code',
        attrs: { type: 'button', 'data-testid': 'auth-verify-otp-btn' },
      });
      const otpRow = el('div', {
        className: 'chip-row',
        attrs: { style: 'display: none' },
        children: [otpInput, verifyOtpBtn],
      });

      sendOtpBtn.addEventListener('click', async () => {
        sendOtpBtn.disabled = true;
        const res = await callbacks.onSendEmailOtp(emailInput.value);
        statusNote.textContent = res.message;
        if (res.ok) {
          otpRow.style.display = 'flex';
        }
        sendOtpBtn.disabled = false;
      });

      verifyOtpBtn.addEventListener('click', async () => {
        verifyOtpBtn.disabled = true;
        const res = await callbacks.onVerifyEmailOtp(emailInput.value, otpInput.value);
        statusNote.textContent = res.message;
        verifyOtpBtn.disabled = false;
      });

      accountChildren.push(
        passkeyBtn,
        googleBtn,
        el('div', { className: 'chip-row', children: [emailInput, sendOtpBtn] }),
        otpRow
      );
    }

    body.appendChild(
      el('div', {
        className: 'card-row',
        attrs: { 'data-testid': 'account-section' },
        children: [el('div', { className: 'card-col', children: accountChildren })],
      })
    );
  }

  // Privacy & Support Resources notice (PRD §10)
  body.appendChild(
    el('div', {
      className: 'banner-soft',
      children: [
        el('div', {
          className: 'card-col',
          children: [
            el('strong', { text: `Offline Save · ${progress.displayName}` }),
            el('span', {
              className: 'muted-note',
              text: 'Island Pets is a calm companion game, not medical or professional therapy. All tasks stay privately on your device.',
            }),
          ],
        }),
      ],
    })
  );

  const resetBtn = el('button', {
    className: 'px-btn px-btn-danger',
    text: 'Reset Local Save',
    attrs: { type: 'button' },
  });
  resetBtn.addEventListener('click', () => {
    if (!confirmReset) {
      confirmReset = true;
      resetBtn.textContent = 'Tap Again to Confirm';
      return;
    }
    callbacks.onResetSave();
  });
  body.appendChild(resetBtn);

  const header = el('div', {
    className: 'drawer-header',
    children: [el('h2', { className: 'drawer-title', text: 'Settings' }), closeBtn],
  });
  const sheet = el('div', { className: 'drawer-sheet', children: [header, body] });
  backdrop.appendChild(sheet);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) {
      callbacks.onClose();
    }
  });

  return backdrop;
}
