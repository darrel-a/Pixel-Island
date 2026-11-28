import { GameAtlases } from './core/atlas.ts';
import {
  createDefaultPrivateTasks,
  createDefaultProgress,
  loadPrivateTasks,
  loadProgress,
  savePrivateTasks,
  saveProgress,
} from './core/storage.ts';
import type {
  GameProgress,
  GameSettings,
  PrivateTasks,
  TaskCategory,
} from './core/schema.ts';
import { IslandRenderer, type SceneMode } from './core/worldRenderer.ts';
import { SoundEffects } from './audio/sfx.ts';
import {
  getBiomeDef,
  getShopItemDef,
  getSpeciesDef,
} from './data/catalog.ts';
import {
  CHEST_TASK_TARGET,
  addCoins,
  rollChestReward,
  rollTaskReward,
  spendCoins,
} from './systems/economy.ts';
import {
  advancePetNeeds,
  applyFeed,
  applyPlay,
  applyStrugglingNap,
  formatLocalDateKey,
  updateForgivingStreak,
  type BiomeId,
  type PetEntity,
} from './systems/petNeeds.ts';
import type { TaskDefinition } from './systems/tasks.ts';
import { clearChildren, el } from './ui/domSafe.ts';
import { DialogueBox } from './ui/DialogueBox.ts';
import { renderTaskDrawer } from './ui/TaskDrawer.ts';
import { renderCareDrawer } from './ui/CareDrawer.ts';
import { renderShopDexDrawer } from './ui/ShopDexDrawer.ts';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import {
  deleteCloudAccount,
  getAuthSession,
  sendEmailOtp,
  signInWithGoogle,
  signOutAccount,
  verifyEmailOtp,
  type AuthActionResult,
  type AuthSessionInfo,
} from './core/auth.ts';
import { syncProgressWithCloud, type CloudSyncResult } from './core/cloudSync.ts';
import { signInWithPasskey } from './core/passkey.ts';
import { isCloudConfigured } from './core/supabase.ts';
import { renderSettingsDrawer } from './ui/SettingsDrawer.ts';
import {
  ONBOARDING_DONE_KEY,
  renderOnboardingOverlay,
} from './ui/OnboardingOverlay.ts';

type ActiveDrawer = 'none' | 'tasks' | 'care' | 'shop' | 'settings';

export class IslandPetsApp {
  private readonly mountEl: HTMLElement;
  private readonly atlases: GameAtlases;
  private readonly sfx = new SoundEffects();

  private progress: GameProgress;
  private privateTasks: PrivateTasks;
  private authSession: AuthSessionInfo = {
    signedIn: false,
    userId: null,
    email: null,
    provider: null,
    configured: isCloudConfigured(),
  };
  private scene: SceneMode = 'habitat';
  private activeDrawer: ActiveDrawer = 'none';
  private drawerEl: HTMLElement | null = null;
  private onboardingEl: HTMLElement | null = null;

  private canvas!: HTMLCanvasElement;
  private stageWrap!: HTMLElement;
  private renderer!: IslandRenderer;
  private dialogue!: DialogueBox;

  private sceneBtn!: HTMLButtonElement;
  private chestBtn!: HTMLButtonElement;
  private chestLabelEl!: HTMLElement;
  private muteBtn!: HTMLButtonElement;
  private coinsEl!: HTMLElement;
  private streakEl!: HTMLElement;

  private rafId: number | null = null;
  private lastFrameMs = performance.now();
  private lastNeedsTickMs = Date.now();
  private resizeObserver: ResizeObserver | null = null;

  constructor(mountEl: HTMLElement, atlases: GameAtlases) {
    this.mountEl = mountEl;
    this.atlases = atlases;

    const now = Date.now();
    const progLoad = loadProgress(window.localStorage, now);
    const taskLoad = loadPrivateTasks(window.localStorage);

    this.progress = progLoad.data;
    this.privateTasks = taskLoad.data;

    // Reset daily struggling toggle on new local calendar day without losing tasks
    const todayKey = formatLocalDateKey(now);
    if (
      this.privateTasks.strugglingToday &&
      this.privateTasks.strugglingDate &&
      this.privateTasks.strugglingDate !== todayKey
    ) {
      this.privateTasks = {
        ...this.privateTasks,
        strugglingToday: false,
        strugglingDate: null,
      };
    }

    // Apply capped offline pet decay & forgiving streak update
    this.progress = {
      ...this.progress,
      pets: this.progress.pets.map((p) =>
        advancePetNeeds(p, this.progress.lastTickAt, now, this.progress.settings.gentleMode)
      ),
      lastTickAt: now,
    };

    const streakRes = updateForgivingStreak(
      this.progress.streak,
      this.progress.lastActiveDay,
      now
    );
    this.progress = {
      ...this.progress,
      streak: streakRes.streak,
      lastActiveDay: streakRes.lastActiveDay,
    };

    this.persistAll();
    this.buildShell();
    this.applySettingsToDocument();
    this.refreshHud();

    if (progLoad.recoveredFromBackup || taskLoad.recoveredFromBackup) {
      this.sayPrimaryPet('Your island save was safely restored from local backup!');
    } else if (streakRes.nappedWhileAway) {
      this.sayPrimaryPet('Welcome back! Your pet had a nice nap while you were away.');
    } else {
      const activePet = this.getFeaturedPet();
      const sp = getSpeciesDef(activePet.species);
      if (activePet.state === 'hungry') {
        this.sayPrimaryPet('My tummy is a little rumbly! Complete a quick task or share a berry.');
      } else if (activePet.state === 'hibernating') {
        this.sayPrimaryPet('Zzz... tucked in deep! One gentle task or snack wakes me right up.');
      } else {
        this.sayPrimaryPet(sp?.lines[0] ?? 'What a calm day on the island!');
      }
    }

    this.bindLifecycle();
    this.startLoop();
    this.maybeShowOnboarding();
    void this.initMobileAndAuth();
  }

  private maybeShowOnboarding(): void {
    try {
      if (window.localStorage.getItem(ONBOARDING_DONE_KEY) === '1') {
        return;
      }
    } catch {
      return;
    }

    this.onboardingEl = renderOnboardingOverlay(this.atlases, {
      onPasskeySignIn: async () => {
        const res = await this.handlePasskeySignIn();
        if (res.ok) {
          this.finishOnboarding();
        }
        return res;
      },
      onGoogleSignIn: async () => {
        const res = await this.handleGoogleSignIn();
        if (res.ok && res.session?.signedIn) {
          this.finishOnboarding();
        }
        return res;
      },
      onSendEmailOtp: (email) => sendEmailOtp(email),
      onVerifyEmailOtp: async (email, code) => {
        const res = await this.handleVerifyEmailOtp(email, code);
        if (res.ok && res.session?.signedIn) {
          this.finishOnboarding();
        }
        return res;
      },
      onConfirmAge13Plus: () => {
        if (!this.progress.settings.ageGateConfirmed13Plus) {
          this.handleUpdateSettings({ ageGateConfirmed13Plus: true });
        }
      },
      onFinishOffline: () => this.finishOnboarding(),
    });
    this.mountEl.appendChild(this.onboardingEl);
  }

  private finishOnboarding(): void {
    try {
      window.localStorage.setItem(ONBOARDING_DONE_KEY, '1');
    } catch {
      // Ignore storage quota errors
    }
    if (this.onboardingEl?.parentElement) {
      this.onboardingEl.parentElement.removeChild(this.onboardingEl);
    }
    this.onboardingEl = null;
    this.sfx.play('tap');
  }

  private async initMobileAndAuth(): Promise<void> {
    if (Capacitor.isNativePlatform()) {
      try {
        await StatusBar.setStyle({ style: Style.Dark });
      } catch {
        // Ignore on platforms where StatusBar styling is unsupported
      }
    }
    this.authSession = await getAuthSession();
    if (this.activeDrawer === 'settings') {
      this.openDrawer('settings');
    }
  }

  private buildShell(): void {
    clearChildren(this.mountEl);

    // Compact 1-row Top HUD (Map button + single gold Coin currency + Day streak)
    this.sceneBtn = el('button', {
      className: 'px-btn px-btn-blue px-btn-compact',
      text: 'Map',
      attrs: { type: 'button', 'data-testid': 'toggle-scene-btn' },
    });
    this.sceneBtn.addEventListener('click', () => {
      this.sfx.play('tap');
      this.scene = this.scene === 'habitat' ? 'world' : 'habitat';
      this.refreshHud();
      if (this.scene === 'world') {
        this.sayPrimaryPet('Island Map! Tap any unlocked island to visit or fog to unlock.');
      } else {
        this.sayPrimaryPet(`Exploring ${getBiomeDef(this.progress.activeBiome).name}!`);
      }
    });

    this.coinsEl = el('span', { text: '0' });
    this.streakEl = el('span', { className: 'token-pill', text: 'Day 1' });

    this.chestLabelEl = el('span', { text: `0/${CHEST_TASK_TARGET}` });
    this.chestBtn = el('button', {
      className: 'px-btn px-btn-compact',
      attrs: {
        type: 'button',
        'data-testid': 'reward-chest-btn',
        'aria-label': 'Reward Chest progress',
      },
      children: [this.atlases.createIconCanvas('icon_chest', 1), this.chestLabelEl],
    });
    this.chestBtn.addEventListener('click', () => this.handleOpenRewardChest());

    this.muteBtn = el('button', {
      className: 'px-btn px-btn-compact',
      attrs: {
        type: 'button',
        'data-testid': 'hud-mute-btn',
        'aria-label': 'Toggle sound',
      },
      children: [this.atlases.createIconCanvas('icon_sound_on', 1)],
    });
    this.muteBtn.addEventListener('click', () => {
      const nextSound = !this.progress.settings.sound;
      this.handleUpdateSettings({ sound: nextSound });
      if (nextSound) {
        this.sfx.play('tap');
      }
    });

    const leftGroup = el('div', {
      className: 'hud-group',
      children: [this.sceneBtn, this.chestBtn],
    });

    const tokenGroup = el('div', {
      className: 'hud-group',
      children: [
        el('span', {
          className: 'token-pill',
          attrs: { title: 'Island Coins', 'data-testid': 'coin-pill' },
          children: [this.atlases.createIconCanvas('icon_coin', 1), this.coinsEl],
        }),
        this.streakEl,
        this.muteBtn,
      ],
    });

    const hudBar = el('header', {
      className: 'hud-bar',
      children: [leftGroup, tokenGroup],
    });

    // Stage Canvas
    this.canvas = el('canvas', {
      className: 'game-canvas',
      attrs: { 'aria-label': 'Island Pets game world', 'data-testid': 'game-canvas' },
    });
    this.stageWrap = el('main', {
      className: 'stage-wrap',
      children: [this.canvas],
    });
    this.renderer = new IslandRenderer(this.canvas, this.atlases);

    this.canvas.addEventListener('pointerdown', (e) => {
      this.sfx.unlock();
      this.handleCanvasTap(e.clientX, e.clientY);
    });

    // Bottom Console with pixelated Tasks, Storage Chest, Shop, and Gear Settings buttons
    this.dialogue = new DialogueBox(() => this.sfx.unlock());

    const navTasks = el('button', {
      className: 'px-btn px-btn-primary nav-icon-btn',
      attrs: { type: 'button', 'data-testid': 'nav-tasks', 'aria-label': 'Tasks' },
      children: [this.atlases.createIconCanvas('icon_tasks', 1), el('span', { text: 'Tasks' })],
    });
    const navStorage = el('button', {
      className: 'px-btn px-btn-accent nav-icon-btn',
      attrs: { type: 'button', 'data-testid': 'nav-care', 'aria-label': 'Storage' },
      children: [this.atlases.createIconCanvas('icon_chest', 1), el('span', { text: 'Storage' })],
    });
    const navShop = el('button', {
      className: 'px-btn px-btn-blue nav-icon-btn',
      attrs: { type: 'button', 'data-testid': 'nav-shop', 'aria-label': 'Shop' },
      children: [this.atlases.createIconCanvas('icon_shop', 1), el('span', { text: 'Shop' })],
    });
    const navGear = el('button', {
      className: 'px-btn nav-icon-btn nav-gear-btn',
      attrs: { type: 'button', 'data-testid': 'nav-settings', 'aria-label': 'Settings' },
      children: [this.atlases.createIconCanvas('icon_gear', 2)],
    });

    navTasks.addEventListener('click', () => this.openDrawer('tasks'));
    navStorage.addEventListener('click', () => this.openDrawer('care'));
    navShop.addEventListener('click', () => this.openDrawer('shop'));
    navGear.addEventListener('click', () => this.openDrawer('settings'));

    const navRow = el('nav', {
      className: 'nav-row',
      attrs: { 'aria-label': 'Primary game menu' },
      children: [navTasks, navStorage, navShop, navGear],
    });

    const consoleWrap = el('section', {
      className: 'bottom-console',
      children: [this.dialogue.root, navRow],
    });

    const shell = el('div', {
      className: 'app-shell',
      children: [hudBar, this.stageWrap, consoleWrap],
    });
    this.mountEl.appendChild(shell);

    this.resizeCanvas();
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resizeCanvas());
      this.resizeObserver.observe(this.stageWrap);
    }
    window.addEventListener('resize', () => this.resizeCanvas());
  }

  private resizeCanvas(): void {
    const rect = this.stageWrap.getBoundingClientRect();
    this.renderer.resize(rect.width, rect.height);
  }

  private handleCanvasTap(clientX: number, clientY: number): void {
    const hit = this.renderer.hitTest(clientX, clientY, this.progress, this.scene);
    if (hit.kind === 'pet' && hit.id) {
      this.handlePetTouch(hit.id);
      return;
    }
    if (hit.kind === 'biome' && hit.id && this.scene === 'world') {
      const bId = hit.id as BiomeId;
      if (this.progress.unlockedBiomes.includes(bId)) {
        this.progress = { ...this.progress, activeBiome: bId };
        this.scene = 'habitat';
        this.sfx.play('tap');
        this.persistAll();
        this.refreshHud();
        this.sayPrimaryPet(`Welcome to ${getBiomeDef(bId).name}!`);
      } else {
        this.openDrawer('shop');
        const def = getBiomeDef(bId);
        this.sayPrimaryPet(`${def.name} needs ${def.unlockCost} token pts to clear the mist.`);
      }
    }
  }

  private handlePetTouch(petId: string): void {
    const target = this.progress.pets.find((p) => p.id === petId);
    if (!target) {
      return;
    }
    const now = performance.now();
    this.sfx.play('play');
    this.renderer.triggerPetHop(petId, now);
    const pt = this.renderer.getPetLogicalCenter(petId);
    this.renderer.spawnBurst(
      'fx_heart',
      3,
      this.progress.settings.reducedMotion,
      now,
      pt?.x,
      pt?.y
    );

    const updated = applyPlay(
      target,
      6,
      0,
      false,
      this.progress.settings.gentleMode
    );
    this.progress = {
      ...this.progress,
      pets: this.progress.pets.map((p) => (p.id === petId ? updated : p)),
    };
    this.persistAll();

    const sp = getSpeciesDef(target.species);
    const lines = sp?.lines ?? ['Happy tail wags!'];
    const line = lines[target.careCount % lines.length] ?? 'Warm cuddles!';
    this.dialogue.say(`${target.name} (${sp?.name ?? target.species})`, line, now);
  }

  private openDrawer(drawer: ActiveDrawer): void {
    this.sfx.play('tap');
    this.closeDrawer();
    this.activeDrawer = drawer;

    if (drawer === 'tasks') {
      this.drawerEl = renderTaskDrawer(this.atlases, this.privateTasks, {
        onClose: () => this.closeDrawer(),
        onCompleteTask: (task) => this.handleCompleteTask(task),
        onToggleStruggling: (val) => this.handleToggleStruggling(val),
        onAddCustomTask: (title, cat) => this.handleAddCustomTask(title, cat),
        onDeleteCustomTask: (id) => this.handleDeleteCustomTask(id),
      });
    } else if (drawer === 'care') {
      this.drawerEl = renderCareDrawer(this.atlases, this.progress, {
        onClose: () => this.closeDrawer(),
        onFeedPet: (petId, itemId) => this.handleFeedPet(petId, itemId),
        onPlayPet: (petId, itemId) => this.handlePlayPet(petId, itemId),
        onGentlePet: (petId) => this.handlePetTouch(petId),
        onMovePetBiome: (petId, b) => this.handleMovePetBiome(petId, b),
        onRenamePet: (petId, nextName) => this.handleRenamePet(petId, nextName),
        onSetPetAvatar: (petId, dataUrl) => this.handleSetPetAvatar(petId, dataUrl),
      });
    } else if (drawer === 'shop') {
      this.drawerEl = renderShopDexDrawer(this.atlases, this.progress, {
        onClose: () => this.closeDrawer(),
        onBuyItem: (id) => this.handleBuyItem(id),
        onUnlockBiome: (id) => this.handleUnlockBiome(id),
        onAdoptSpecies: (id) => this.handleAdoptSpecies(id),
      });
    } else if (drawer === 'settings') {
      this.drawerEl = renderSettingsDrawer(this.progress, this.authSession, {
        onClose: () => this.closeDrawer(),
        onUpdateSettings: (patch) => this.handleUpdateSettings(patch),
        onResetSave: () => this.handleResetSave(),
        onPasskeySignIn: () => this.handlePasskeySignIn(),
        onGoogleSignIn: () => this.handleGoogleSignIn(),
        onSendEmailOtp: (email) => sendEmailOtp(email),
        onVerifyEmailOtp: (email, code) => this.handleVerifyEmailOtp(email, code),
        onSyncCloud: () => this.handleSyncCloud(),
        onSignOut: () => this.handleSignOut(),
        onDeleteAccount: () => this.handleDeleteAccount(),
      });
    }

    if (this.drawerEl) {
      this.mountEl.appendChild(this.drawerEl);
    }
  }

  private async handlePasskeySignIn(): Promise<AuthActionResult> {
    const res = await signInWithPasskey(this.progress.displayName);
    if (res.session) {
      this.authSession = res.session;
      if (this.activeDrawer === 'settings') {
        this.openDrawer('settings');
      }
      this.sayPrimaryPet(res.message);
    }
    return res;
  }

  private async handleGoogleSignIn(): Promise<AuthActionResult> {
    const res = await signInWithGoogle();
    if (res.session) {
      this.authSession = res.session;
      if (res.session.signedIn) {
        void this.handleSyncCloud();
      }
      if (this.activeDrawer === 'settings') {
        this.openDrawer('settings');
      }
    }
    return res;
  }

  private async handleVerifyEmailOtp(email: string, code: string): Promise<AuthActionResult> {
    const res = await verifyEmailOtp(email, code);
    if (res.session) {
      this.authSession = res.session;
      if (res.session.signedIn) {
        void this.handleSyncCloud();
      }
      if (this.activeDrawer === 'settings') {
        this.openDrawer('settings');
      }
    }
    return res;
  }

  private async handleSyncCloud(): Promise<CloudSyncResult> {
    const res = await syncProgressWithCloud(this.progress);
    if (res.ok && res.mergedProgress) {
      this.progress = res.mergedProgress;
      this.persistAll();
      this.applySettingsToDocument();
      this.refreshHud();
      if (this.activeDrawer === 'settings') {
        this.openDrawer('settings');
      }
    }
    return res;
  }

  private async handleSignOut(): Promise<AuthActionResult> {
    const res = await signOutAccount();
    if (res.session) {
      this.authSession = res.session;
      this.openDrawer('settings');
    }
    return res;
  }

  private async handleDeleteAccount(): Promise<AuthActionResult> {
    const res = await deleteCloudAccount();
    if (res.session) {
      this.authSession = res.session;
      this.openDrawer('settings');
    }
    return res;
  }

  private closeDrawer(): void {
    if (this.drawerEl && this.drawerEl.parentElement) {
      this.drawerEl.parentElement.removeChild(this.drawerEl);
    }
    this.drawerEl = null;
    this.activeDrawer = 'none';
  }

  private handleCompleteTask(task: TaskDefinition): void {
    const now = Date.now();
    const perfNow = performance.now();
    const coinsEarned = rollTaskReward(this.privateTasks.strugglingToday);
    const nextCoins = addCoins(this.progress.coins, coinsEarned);
    const nextChestProgress = Math.min(CHEST_TASK_TARGET, this.progress.chestProgress + 1);

    const nextPets = this.progress.pets.map((p) =>
      p.state === 'hibernating'
        ? { ...p, energy: Math.max(p.energy, 60), state: 'hungry' as const }
        : p
    );

    const streakRes = updateForgivingStreak(
      this.progress.streak,
      this.progress.lastActiveDay,
      now
    );

    this.progress = {
      ...this.progress,
      coins: nextCoins,
      chestProgress: nextChestProgress,
      tasksCompletedTotal: this.progress.tasksCompletedTotal + 1,
      streak: streakRes.streak,
      lastActiveDay: streakRes.lastActiveDay,
      pets: nextPets,
    };
    this.persistAll();
    this.refreshHud();
    this.closeDrawer();

    this.sfx.play('reward');
    const featured = this.getFeaturedPet();
    const pt = this.renderer.getPetLogicalCenter(featured.id);

    this.renderer.triggerPetHop(featured.id, perfNow);
    this.renderer.spawnBurst(
      'icon_coin',
      4,
      this.progress.settings.reducedMotion,
      perfNow,
      pt?.x,
      pt?.y
    );
    this.renderer.spawnBurst(
      'fx_heart',
      2,
      this.progress.settings.reducedMotion,
      perfNow,
      pt?.x,
      pt?.y
    );
    this.renderer.spawnFloatingText(
      `+${coinsEarned}g`,
      '#ffe46c',
      this.progress.settings.reducedMotion,
      perfNow,
      pt?.x,
      pt?.y
    );

    const chestNote =
      nextChestProgress >= CHEST_TASK_TARGET
        ? ' Reward Chest is ready—tap it in the top bar!'
        : ` (Chest ${nextChestProgress}/${CHEST_TASK_TARGET})`;
    this.sayPrimaryPet(
      `Yay! Completed "${task.title}" (+${coinsEarned} coins)!${chestNote}`
    );
  }

  private handleOpenRewardChest(): void {
    const perfNow = performance.now();
    if (this.progress.chestProgress < CHEST_TASK_TARGET) {
      const rem = CHEST_TASK_TARGET - this.progress.chestProgress;
      this.sfx.play('tap');
      this.sayPrimaryPet(
        `Complete ${rem} more task${rem === 1 ? '' : 's'} to unlock your Reward Chest!`
      );
      return;
    }

    const reward = rollChestReward();
    const itemDef = getShopItemDef(reward.bonusItemId);
    const nextCoins = addCoins(this.progress.coins, reward.coins);
    const nextInv = {
      ...this.progress.inventory,
      [reward.bonusItemId]: (this.progress.inventory[reward.bonusItemId] ?? 0) + 1,
    };

    this.progress = {
      ...this.progress,
      coins: nextCoins,
      chestProgress: 0,
      chestsOpened: this.progress.chestsOpened + 1,
      inventory: nextInv,
    };
    this.persistAll();
    this.refreshHud();
    this.sfx.play('chest');

    const featured = this.getFeaturedPet();
    const pt = this.renderer.getPetLogicalCenter(featured.id);
    this.renderer.triggerPetHop(featured.id, perfNow);
    this.renderer.spawnBurst(
      'icon_chest_open',
      2,
      this.progress.settings.reducedMotion,
      perfNow,
      pt?.x,
      pt?.y
    );
    this.renderer.spawnBurst(
      'icon_coin',
      6,
      this.progress.settings.reducedMotion,
      perfNow,
      pt?.x,
      pt?.y
    );
    this.renderer.spawnBurst(
      'fx_heart',
      3,
      this.progress.settings.reducedMotion,
      perfNow,
      pt?.x,
      pt?.y
    );
    this.renderer.spawnFloatingText(
      `CHEST +${reward.coins}g!`,
      '#ffe46c',
      this.progress.settings.reducedMotion,
      perfNow,
      pt?.x,
      pt?.y
    );

    this.sayPrimaryPet(
      `Reward Chest opened! Found +${reward.coins} coins and a ${itemDef?.name ?? reward.bonusItemId} stored in your chest!`
    );
  }

  private handleRenamePet(petId: string, nextName: string): void {
    const clean = nextName.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 24);
    if (!clean) {
      return;
    }
    this.progress = {
      ...this.progress,
      pets: this.progress.pets.map((p) => (p.id === petId ? { ...p, name: clean } : p)),
    };
    this.sfx.play('pop');
    this.persistAll();
    if (this.activeDrawer === 'care') {
      this.openDrawer('care');
    }
    this.sayPrimaryPet(`Nice to meet you! I love my name, ${clean}!`);
  }

  private handleSetPetAvatar(petId: string, dataUrl: string | undefined): void {
    this.progress = {
      ...this.progress,
      pets: this.progress.pets.map((p) => {
        if (p.id !== petId) return p;
        if (!dataUrl) {
          const { avatarDataUrl: _removed, ...rest } = p;
          return rest;
        }
        return { ...p, avatarDataUrl: dataUrl };
      }),
    };
    this.sfx.play('pop');
    this.persistAll();
    if (this.activeDrawer === 'care') {
      this.openDrawer('care');
    }
  }

  private handleToggleStruggling(nextVal: boolean): void {
    const now = Date.now();
    this.privateTasks = {
      ...this.privateTasks,
      strugglingToday: nextVal,
      strugglingDate: nextVal ? formatLocalDateKey(now) : null,
    };

    if (nextVal) {
      this.sfx.play('nap');
      this.progress = {
        ...this.progress,
        pets: this.progress.pets.map((p, idx) =>
          idx === 0 ? applyStrugglingNap(p) : p
        ),
      };
      this.sayPrimaryPet(
        'Gentle pace is on. Take it slow today—your pet curled up right beside you.'
      );
    } else {
      this.sfx.play('tap');
      this.sayPrimaryPet('Standard pace restored whenever you feel ready.');
    }

    this.persistAll();
    if (this.activeDrawer === 'tasks') {
      this.openDrawer('tasks');
    }
  }

  private handleAddCustomTask(
    title: string,
    category: TaskCategory
  ): void {
    if (this.privateTasks.customTasks.length >= 100) {
      this.sayPrimaryPet('Custom task shelf is full (100 tasks max).');
      return;
    }
    const id = `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    this.privateTasks = {
      ...this.privateTasks,
      customTasks: [
        { id, title, category },
        ...this.privateTasks.customTasks,
      ],
    };
    this.sfx.play('tap');
    this.persistAll();
    this.openDrawer('tasks');
  }

  private handleDeleteCustomTask(id: string): void {
    this.privateTasks = {
      ...this.privateTasks,
      customTasks: this.privateTasks.customTasks.filter((t) => t.id !== id),
    };
    this.sfx.play('tap');
    this.persistAll();
    this.openDrawer('tasks');
  }

  private handleFeedPet(petId: string, itemId: string): void {
    const count = this.progress.inventory[itemId] ?? 0;
    const item = getShopItemDef(itemId);
    const target = this.progress.pets.find((p) => p.id === petId);
    if (!item || count <= 0 || !target) {
      return;
    }
    const sp = getSpeciesDef(target.species);
    const isFav = sp?.favoriteFood === item.id;
    const updatedPet = applyFeed(
      target,
      item.hungerRestore,
      item.energyRestore,
      item.moodRestore,
      isFav,
      this.progress.settings.gentleMode
    );

    const nextInv = { ...this.progress.inventory, [itemId]: count - 1 };
    if ((nextInv[itemId] ?? 0) <= 0) {
      delete nextInv[itemId];
    }

    this.progress = {
      ...this.progress,
      inventory: nextInv,
      pets: this.progress.pets.map((p) => (p.id === petId ? updatedPet : p)),
    };
    this.sfx.play('feed');
    this.persistAll();
    this.openDrawer('care');

    const perfNow = performance.now();
    const pt = this.renderer.getPetLogicalCenter(petId);
    this.renderer.triggerPetHop(petId, perfNow);
    this.renderer.spawnBurst(
      'fx_heart',
      3,
      this.progress.settings.reducedMotion,
      perfNow,
      pt?.x,
      pt?.y
    );
    this.renderer.spawnFloatingText(
      isFav ? `FAV! +${item.hungerRestore}` : `+${item.hungerRestore} ♥`,
      '#9ff498',
      this.progress.settings.reducedMotion,
      perfNow,
      pt?.x,
      pt?.y
    );
    this.dialogue.say(
      target.name,
      isFav ? `Yum! ${item.name} is my favorite!` : `Delicious ${item.name}! Thank you!`
    );
  }

  private handlePlayPet(petId: string, itemId: string): void {
    const count = this.progress.inventory[itemId] ?? 0;
    const item = getShopItemDef(itemId);
    const target = this.progress.pets.find((p) => p.id === petId);
    if (!item || count <= 0 || !target) {
      return;
    }
    const sp = getSpeciesDef(target.species);
    const isFav = sp?.favoriteToy === item.id;
    const updatedPet = applyPlay(
      target,
      item.moodRestore,
      item.energyRestore,
      isFav,
      this.progress.settings.gentleMode
    );

    this.progress = {
      ...this.progress,
      pets: this.progress.pets.map((p) => (p.id === petId ? updatedPet : p)),
    };
    this.sfx.play('play');
    this.persistAll();
    this.openDrawer('care');
    this.renderer.triggerPetHop(petId, performance.now());
    this.dialogue.say(
      target.name,
      isFav ? `Woohoo! I love ${item.name}!` : `Playtime with ${item.name} is so fun!`
    );
  }

  private handleMovePetBiome(petId: string, biome: BiomeId): void {
    if (!this.progress.unlockedBiomes.includes(biome)) {
      return;
    }
    this.progress = {
      ...this.progress,
      activeBiome: biome,
      pets: this.progress.pets.map((p) =>
        p.id === petId ? { ...p, currentBiome: biome } : p
      ),
    };
    this.sfx.play('tap');
    this.persistAll();
    this.refreshHud();
    this.openDrawer('care');
  }

  private handleBuyItem(itemId: string): void {
    const item = getShopItemDef(itemId);
    if (!item) {
      return;
    }
    if (item.kind === 'decor' && this.progress.decorations.includes(item.id)) {
      return;
    }
    const spent = spendCoins(this.progress.coins, item.cost);
    if (spent === null) {
      return;
    }
    if (item.kind === 'decor') {
      this.progress = {
        ...this.progress,
        coins: spent,
        decorations: [...this.progress.decorations, item.id],
      };
    } else {
      this.progress = {
        ...this.progress,
        coins: spent,
        inventory: {
          ...this.progress.inventory,
          [item.id]: (this.progress.inventory[item.id] ?? 0) + 1,
        },
      };
    }
    this.sfx.play('unlock');
    this.persistAll();
    this.refreshHud();
    this.openDrawer('shop');
    this.sayPrimaryPet(`Stored ${item.name} in your chest!`);
  }

  private handleUnlockBiome(biomeId: BiomeId): void {
    if (this.progress.unlockedBiomes.includes(biomeId)) {
      return;
    }
    const def = getBiomeDef(biomeId);
    const spent = spendCoins(this.progress.coins, def.unlockCost);
    if (spent === null) {
      return;
    }

    const spDef = getSpeciesDef(def.starterSpecies);
    const newPets = [...this.progress.pets];
    const nextCollection = new Set(this.progress.collection);

    if (spDef && !nextCollection.has(spDef.id)) {
      nextCollection.add(spDef.id);
      newPets.push({
        id: `pet-${spDef.id}`,
        species: spDef.id,
        name: spDef.name.split(' ')[0] ?? spDef.name,
        homeBiome: biomeId,
        currentBiome: biomeId,
        hunger: 85,
        energy: 90,
        mood: 90,
        state: 'awake',
        careCount: 0,
      });
    }

    this.progress = {
      ...this.progress,
      coins: spent,
      activeBiome: biomeId,
      unlockedBiomes: [...this.progress.unlockedBiomes, biomeId],
      collection: [...nextCollection],
      pets: newPets,
    };
    this.scene = 'habitat';
    this.sfx.play('unlock');
    this.persistAll();
    this.refreshHud();
    this.closeDrawer();
    this.sayPrimaryPet(`Unlocked ${def.name}! ${spDef?.name ?? 'A new friend'} joined your island!`);
  }

  private handleAdoptSpecies(speciesId: string): void {
    const sp = getSpeciesDef(speciesId);
    if (!sp || this.progress.collection.includes(sp.id)) {
      return;
    }
    if (!this.progress.unlockedBiomes.includes(sp.homeBiome)) {
      return;
    }
    const spent = spendCoins(this.progress.coins, sp.unlockCost);
    if (spent === null) {
      return;
    }
    const newPet: PetEntity = {
      id: `pet-${sp.id}`,
      species: sp.id,
      name: sp.name.split(' ')[0] ?? sp.name,
      homeBiome: sp.homeBiome,
      currentBiome: sp.homeBiome,
      hunger: 85,
      energy: 90,
      mood: 90,
      state: 'awake',
      careCount: 0,
    };

    this.progress = {
      ...this.progress,
      coins: spent,
      activeBiome: sp.homeBiome,
      collection: [...this.progress.collection, sp.id],
      pets: [...this.progress.pets, newPet],
    };
    this.scene = 'habitat';
    this.sfx.play('unlock');
    this.persistAll();
    this.refreshHud();
    this.closeDrawer();
    this.sayPrimaryPet(`${sp.name} moved into ${getBiomeDef(sp.homeBiome).name}!`);
  }

  private handleUpdateSettings(patch: Partial<GameSettings>): void {
    const nextSettings = { ...this.progress.settings, ...patch };
    const nextPets = nextSettings.gentleMode
      ? this.progress.pets.map((p) =>
          advancePetNeeds(p, Date.now(), Date.now(), true)
        )
      : this.progress.pets;

    this.progress = {
      ...this.progress,
      settings: nextSettings,
      pets: nextPets,
    };
    this.persistAll();
    this.applySettingsToDocument();
    this.refreshHud();
    this.sfx.play('tap');
    if (this.activeDrawer === 'settings') {
      this.openDrawer('settings');
    }
  }

  private handleResetSave(): void {
    const now = Date.now();
    this.progress = createDefaultProgress(now);
    this.privateTasks = createDefaultPrivateTasks();
    this.scene = 'habitat';
    this.persistAll();
    this.applySettingsToDocument();
    this.refreshHud();
    this.closeDrawer();
    this.sayPrimaryPet('Fresh island started! Pip Fox is happy to see you.');
  }

  private applySettingsToDocument(): void {
    const s = this.progress.settings;
    const root = document.documentElement;
    root.dataset['textSize'] = s.textSize;
    root.dataset['legibleFont'] = String(s.highLegibilityFont);
    root.dataset['reducedMotion'] = String(s.reducedMotion);
    root.dataset['colorblind'] = String(s.colorBlindSafe);
    this.sfx.setEnabled(s.sound);
    this.dialogue.setReducedMotion(s.reducedMotion);
  }

  private refreshHud(): void {
    this.sceneBtn.textContent =
      this.scene === 'habitat' ? 'Map' : 'Island';
    this.coinsEl.textContent = String(this.progress.coins);
    this.streakEl.textContent = `Day ${this.progress.streak}`;

    const ready = this.progress.chestProgress >= CHEST_TASK_TARGET;
    this.chestBtn.classList.toggle('chest-ready', ready);
    this.chestLabelEl.textContent = ready
      ? 'OPEN!'
      : `${this.progress.chestProgress}/${CHEST_TASK_TARGET}`;
    this.chestBtn.setAttribute(
      'aria-label',
      ready
        ? 'Open Reward Chest'
        : `Reward Chest ${this.progress.chestProgress} of ${CHEST_TASK_TARGET}`
    );

    const soundOn = this.progress.settings.sound;
    this.muteBtn.replaceChildren(
      this.atlases.createIconCanvas(soundOn ? 'icon_sound_on' : 'icon_sound_off', 1)
    );
    this.muteBtn.setAttribute('aria-pressed', String(!soundOn));
    this.muteBtn.setAttribute('aria-label', soundOn ? 'Mute sound' : 'Unmute sound');
  }

  private getFeaturedPet(): PetEntity {
    return (
      this.progress.pets.find((p) => p.currentBiome === this.progress.activeBiome) ??
      this.progress.pets[0]!
    );
  }

  private sayPrimaryPet(message: string): void {
    const pet = this.getFeaturedPet();
    const sp = getSpeciesDef(pet.species);
    this.dialogue.say(`${pet.name} (${sp?.name ?? pet.species})`, message);
  }

  private persistAll(): void {
    try {
      saveProgress(window.localStorage, this.progress);
      savePrivateTasks(window.localStorage, this.privateTasks);
    } catch {
      // Fail gracefully if storage quota is temporarily unavailable
    }
  }

  private bindLifecycle(): void {
    const flushOnPause = (): void => {
      this.stopLoop();
      this.progress = { ...this.progress, lastTickAt: Date.now() };
      this.persistAll();
    };

    window.addEventListener('pagehide', flushOnPause);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        flushOnPause();
      } else {
        const now = Date.now();
        this.progress = {
          ...this.progress,
          pets: this.progress.pets.map((p) =>
            advancePetNeeds(
              p,
              this.progress.lastTickAt,
              now,
              this.progress.settings.gentleMode
            )
          ),
          lastTickAt: now,
        };
        this.persistAll();
        this.startLoop();
      }
    });
  }

  private startLoop(): void {
    if (this.rafId !== null) {
      return;
    }
    this.lastFrameMs = performance.now();
    const tick = (nowMs: number): void => {
      const dtMs = nowMs - this.lastFrameMs;
      this.lastFrameMs = nowMs;

      // Periodic 30s needs tick while open (skip storage write when unchanged in Gentle Mode)
      const realNow = Date.now();
      if (realNow - this.lastNeedsTickMs >= 30_000) {
        const nextPets = this.progress.pets.map((p) =>
          advancePetNeeds(
            p,
            this.progress.lastTickAt,
            realNow,
            this.progress.settings.gentleMode
          )
        );
        const changed = nextPets.some(
          (np, idx) =>
            np.hunger !== this.progress.pets[idx]?.hunger ||
            np.energy !== this.progress.pets[idx]?.energy ||
            np.mood !== this.progress.pets[idx]?.mood ||
            np.state !== this.progress.pets[idx]?.state
        );
        this.lastNeedsTickMs = realNow;
        if (changed) {
          this.progress = {
            ...this.progress,
            pets: nextPets,
            lastTickAt: realNow,
          };
          this.persistAll();
        }
      }

      this.renderer.update(this.progress, this.scene, dtMs, nowMs);
      this.renderer.render(this.progress, this.scene, nowMs);
      this.dialogue.tick(nowMs);

      this.rafId = window.requestAnimationFrame(tick);
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  private stopLoop(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }
}
