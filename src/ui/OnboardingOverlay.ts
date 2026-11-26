import type { GameAtlases } from '../core/atlas.ts';
import type { AuthActionResult } from '../core/auth.ts';
import { el } from './domSafe.ts';

export const ONBOARDING_DONE_KEY = 'island_pets_onboarded_v1';

export interface OnboardingCallbacks {
  onPasskeySignIn: () => Promise<AuthActionResult>;
  onGoogleSignIn: () => Promise<AuthActionResult>;
  onSendEmailOtp: (email: string) => Promise<AuthActionResult>;
  onVerifyEmailOtp: (email: string, code: string) => Promise<AuthActionResult>;
  onConfirmAge13Plus: () => void;
  onFinishOffline: () => void;
}

export function renderOnboardingOverlay(
  atlases: GameAtlases,
  callbacks: OnboardingCallbacks
): HTMLElement {
  let activeSlide = 0;

  const backdrop = el('div', {
    className: 'drawer-backdrop onboarding-backdrop',
    attrs: {
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': 'Welcome to Island Pets',
      'data-testid': 'onboarding-overlay',
    },
  });

  const track = el('div', {
    className: 'onboarding-track',
    attrs: { 'data-testid': 'onboarding-track' },
  });

  // Slide 1: Meet Your Island
  const slide1 = el('section', {
    className: 'onboarding-card',
    attrs: { 'data-testid': 'onboarding-slide-0' },
    children: [
      el('div', { className: 'onboarding-art', children: [atlases.createPetIconCanvas('fox', 3)] }),
      el('h2', { className: 'drawer-title', text: 'Welcome to Island Pets' }),
      el('p', {
        className: 'muted-note',
        text: 'Turn small daily habits into cozy tokens for your pixel pet companions—no guilt, no broken streaks.',
      }),
    ],
  });

  // Slide 2: Calm Pace & Private Tasks
  const slide2 = el('section', {
    className: 'onboarding-card',
    attrs: { 'data-testid': 'onboarding-slide-1' },
    children: [
      el('div', {
        className: 'onboarding-art',
        children: [atlases.createIconCanvas('food_berry', 3), atlases.createIconCanvas('fx_heart', 3)],
      }),
      el('h2', { className: 'drawer-title', text: 'Calm Pace, 100% Private' }),
      el('p', {
        className: 'muted-note',
        text: 'Your personal tasks stay strictly on this device. Switch on Struggling Today or Gentle Mode whenever you need rest.',
      }),
    ],
  });

  // Slide 3: Grow Habitats
  const slide3 = el('section', {
    className: 'onboarding-card',
    attrs: { 'data-testid': 'onboarding-slide-2' },
    children: [
      el('div', {
        className: 'onboarding-art',
        children: [atlases.createPetIconCanvas('duck', 3), atlases.createPetIconCanvas('cat', 3)],
      }),
      el('h2', { className: 'drawer-title', text: 'Unlock 4 Cozy Habitats' }),
      el('p', {
        className: 'muted-note',
        text: 'Clear the mist around Forest Glade, Blue Lagoon, Sunlit Oasis, and Cozy Town to welcome 11 pixel friends.',
      }),
    ],
  });

  // Slide 4: Sign In (Passkey primary + Google / Email / Offline Skip)
  const statusEl = el('span', {
    className: 'muted-note',
    attrs: { role: 'status', 'data-testid': 'onboarding-auth-status' },
    text: 'Use your device Passkey (biometrics / PIN) for instant passwordless sign-in, or continue offline.',
  });

  const passkeyBtn = el('button', {
    className: 'px-btn px-btn-primary',
    text: 'Sign in with Passkey',
    attrs: { type: 'button', 'data-testid': 'onboarding-passkey-btn' },
  });
  passkeyBtn.addEventListener('click', async () => {
    passkeyBtn.disabled = true;
    const res = await callbacks.onPasskeySignIn();
    statusEl.textContent = res.message;
    passkeyBtn.disabled = false;
  });

  const googleBtn = el('button', {
    className: 'px-btn px-btn-blue',
    text: 'Continue with Google',
    attrs: { type: 'button', 'data-testid': 'onboarding-google-btn' },
  });
  googleBtn.addEventListener('click', async () => {
    callbacks.onConfirmAge13Plus();
    googleBtn.disabled = true;
    const res = await callbacks.onGoogleSignIn();
    statusEl.textContent = res.message;
    googleBtn.disabled = false;
  });

  const emailInput = el('input', {
    className: 'px-input',
    attrs: {
      type: 'email',
      placeholder: 'Email for 6-digit code',
      autocomplete: 'email',
      'aria-label': 'Login email',
      'data-testid': 'onboarding-email-input',
    },
  });
  const sendOtpBtn = el('button', {
    className: 'px-btn',
    text: 'Send Code',
    attrs: { type: 'button', 'data-testid': 'onboarding-send-otp-btn' },
  });
  const otpInput = el('input', {
    className: 'px-input',
    attrs: {
      type: 'text',
      inputmode: 'numeric',
      maxlength: '6',
      placeholder: '6-digit code',
      'aria-label': '6-digit email code',
      'data-testid': 'onboarding-otp-input',
    },
  });
  const verifyOtpBtn = el('button', {
    className: 'px-btn px-btn-accent',
    text: 'Verify',
    attrs: { type: 'button', 'data-testid': 'onboarding-verify-otp-btn' },
  });
  const otpRow = el('div', {
    className: 'chip-row',
    attrs: { style: 'display: none' },
    children: [otpInput, verifyOtpBtn],
  });

  sendOtpBtn.addEventListener('click', async () => {
    callbacks.onConfirmAge13Plus();
    sendOtpBtn.disabled = true;
    const res = await callbacks.onSendEmailOtp(emailInput.value);
    statusEl.textContent = res.message;
    if (res.ok) {
      otpRow.style.display = 'flex';
    }
    sendOtpBtn.disabled = false;
  });

  verifyOtpBtn.addEventListener('click', async () => {
    verifyOtpBtn.disabled = true;
    const res = await callbacks.onVerifyEmailOtp(emailInput.value, otpInput.value);
    statusEl.textContent = res.message;
    verifyOtpBtn.disabled = false;
  });

  const offlineBtn = el('button', {
    className: 'px-btn',
    text: 'Play Offline (Skip Login)',
    attrs: { type: 'button', 'data-testid': 'onboarding-skip-btn' },
  });
  offlineBtn.addEventListener('click', () => callbacks.onFinishOffline());

  const slide4 = el('section', {
    className: 'onboarding-card',
    attrs: { 'data-testid': 'onboarding-slide-3' },
    children: [
      el('h2', { className: 'drawer-title', text: 'Sign In to Your Island' }),
      statusEl,
      el('div', {
        className: 'card-col',
        children: [
          passkeyBtn,
          googleBtn,
          el('div', { className: 'chip-row', children: [emailInput, sendOtpBtn] }),
          otpRow,
          offlineBtn,
        ],
      }),
    ],
  });

  const slides = [slide1, slide2, slide3, slide4];
  track.append(...slides);

  const dots = slides.map((_, idx) =>
    el('button', {
      className: idx === 0 ? 'onboarding-dot active' : 'onboarding-dot',
      attrs: {
        type: 'button',
        'aria-label': `Slide ${idx + 1} of ${slides.length}`,
      },
    })
  );

  const backBtn = el('button', {
    className: 'px-btn',
    text: 'Back',
    attrs: { type: 'button', disabled: 'true', 'data-testid': 'onboarding-back-btn' },
  });
  const nextBtn = el('button', {
    className: 'px-btn px-btn-primary',
    text: 'Next',
    attrs: { type: 'button', 'data-testid': 'onboarding-next-btn' },
  });

  const goToSlide = (idx: number): void => {
    activeSlide = Math.max(0, Math.min(slides.length - 1, idx));
    const width = track.clientWidth || 320;
    if (typeof track.scrollTo === 'function') {
      track.scrollTo({ left: activeSlide * width, behavior: 'smooth' });
    } else {
      track.scrollLeft = activeSlide * width;
    }
    syncControls();
  };

  const syncControls = (): void => {
    dots.forEach((d, i) => d.classList.toggle('active', i === activeSlide));
    backBtn.disabled = activeSlide === 0;
    nextBtn.style.display = activeSlide === slides.length - 1 ? 'none' : '';
  };

  dots.forEach((d, idx) => d.addEventListener('click', () => goToSlide(idx)));
  backBtn.addEventListener('click', () => goToSlide(activeSlide - 1));
  nextBtn.addEventListener('click', () => goToSlide(activeSlide + 1));

  track.addEventListener('scroll', () => {
    const width = track.clientWidth;
    if (width <= 0) return;
    const idx = Math.round(track.scrollLeft / width);
    if (idx !== activeSlide && idx >= 0 && idx < slides.length) {
      activeSlide = idx;
      syncControls();
    }
  });

  const footer = el('div', {
    className: 'onboarding-footer',
    children: [
      backBtn,
      el('div', { className: 'onboarding-dots', children: dots }),
      nextBtn,
    ],
  });

  const sheet = el('div', {
    className: 'drawer-sheet onboarding-sheet',
    children: [track, footer],
  });

  backdrop.appendChild(sheet);
  return backdrop;
}
