import {
  GameProgressSchema,
  PrivateTasksSchema,
  sanitizeJsonValue,
  type GameProgress,
  type PrivateTasks,
} from './schema.ts';
import { formatLocalDateKey } from '../systems/petNeeds.ts';

export const PROGRESS_KEY = 'island_pets_progress_v1';
export const PROGRESS_BACKUP_KEY = 'island_pets_progress_v1_backup';
export const PRIVATE_TASKS_KEY = 'island_pets_private_tasks_v1';
export const PRIVATE_TASKS_BACKUP_KEY = 'island_pets_private_tasks_v1_backup';

export interface StorageBackend {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const ADJECTIVES = ['Cozy', 'Sunny', 'Gentle', 'Breezy', 'Mossy', 'Starry', 'Warm'];
const CREATURES = ['Fox', 'Bunny', 'Frog', 'Duck', 'Turtle', 'Owl', 'Sprout'];

export function generateCalmDisplayName(): string {
  const adj = ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)] ?? 'Cozy';
  const ani = CREATURES[Math.floor(Math.random() * CREATURES.length)] ?? 'Fox';
  const num = 10 + Math.floor(Math.random() * 89);
  return `${adj}${ani}${num}`;
}

export function createDefaultProgress(nowMs = Date.now()): GameProgress {
  const today = formatLocalDateKey(nowMs);
  return {
    version: 1,
    displayName: generateCalmDisplayName(),
    islandSeed: Math.max(1, Math.floor(Math.random() * 2_000_000_000)),
    coins: 5,
    chestProgress: 0,
    chestsOpened: 0,
    streak: 1,
    lastActiveDay: today,
    lastTickAt: nowMs,
    tasksCompletedTotal: 0,
    activeBiome: 'forest',
    unlockedBiomes: ['forest'],
    collection: ['fox'],
    pets: [
      {
        id: 'starter-fox',
        species: 'fox',
        name: 'Pip',
        homeBiome: 'forest',
        currentBiome: 'forest',
        hunger: 80,
        energy: 88,
        mood: 85,
        state: 'awake',
        careCount: 0,
      },
    ],
    inventory: {
      berry: 2,
      yarn: 1,
    },
    decorations: [],
    settings: {
      gentleMode: false,
      sound: true,
      textSize: 'md',
      highLegibilityFont: false,
      reducedMotion: false,
      colorBlindSafe: false,
      dayNightMode: 'auto',
      ageGateConfirmed13Plus: false,
    },
  };
}

export function createDefaultPrivateTasks(): PrivateTasks {
  return {
    version: 1,
    customTasks: [],
    strugglingToday: false,
    strugglingDate: null,
  };
}

function migrateLegacyProgress(data: unknown): unknown {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return data;
  }
  const obj = { ...(data as Record<string, unknown>) };
  // Migrate pre-single-currency `tokens: { small, medium, big }` wallet safely into `coins`
  if (typeof obj['coins'] !== 'number' && obj['tokens'] && typeof obj['tokens'] === 'object') {
    const t = obj['tokens'] as Record<string, unknown>;
    const s = typeof t['small'] === 'number' && Number.isFinite(t['small']) ? Math.max(0, Math.floor(t['small'])) : 0;
    const m = typeof t['medium'] === 'number' && Number.isFinite(t['medium']) ? Math.max(0, Math.floor(t['medium'])) : 0;
    const b = typeof t['big'] === 'number' && Number.isFinite(t['big']) ? Math.max(0, Math.floor(t['big'])) : 0;
    obj['coins'] = s + m * 3 + b * 6;
    delete obj['tokens'];
  }
  if (typeof obj['islandSeed'] !== 'number') {
    obj['islandSeed'] = Math.max(1, Math.floor(Math.random() * 2_000_000_000));
  }
  if (typeof obj['chestProgress'] !== 'number') {
    obj['chestProgress'] = 0;
  }
  if (typeof obj['chestsOpened'] !== 'number') {
    obj['chestsOpened'] = 0;
  }
  return obj;
}

function migrateLegacyPrivateTasks(data: unknown): unknown {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return data;
  }
  const obj = { ...(data as Record<string, unknown>) };
  if (Array.isArray(obj['customTasks'])) {
    obj['customTasks'] = obj['customTasks'].map((item) => {
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        const clean = { ...(item as Record<string, unknown>) };
        delete clean['defaultDifficulty'];
        return clean;
      }
      return item;
    });
  }
  return obj;
}

function tryParseValidated<T>(
  raw: string | null,
  parseFn: (data: unknown) => { success: true; data: T } | { success: false },
  migrateFn?: (data: unknown) => unknown
): T | null {
  if (!raw || raw.length > 220_000) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    const sanitized = sanitizeJsonValue(parsed);
    const normalized = migrateFn ? migrateFn(sanitized) : sanitized;
    const result = parseFn(normalized);
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

export interface LoadResult<T> {
  data: T;
  recoveredFromBackup: boolean;
  wasCorrupted: boolean;
}

export function loadProgress(
  backend: StorageBackend,
  nowMs = Date.now()
): LoadResult<GameProgress> {
  const primary = tryParseValidated(
    backend.getItem(PROGRESS_KEY),
    (d) => GameProgressSchema.safeParse(d),
    migrateLegacyProgress
  );
  if (primary) {
    return { data: primary, recoveredFromBackup: false, wasCorrupted: false };
  }

  const hasPrimaryRaw = backend.getItem(PROGRESS_KEY) !== null;
  const backup = tryParseValidated(
    backend.getItem(PROGRESS_BACKUP_KEY),
    (d) => GameProgressSchema.safeParse(d),
    migrateLegacyProgress
  );
  if (backup) {
    return {
      data: backup,
      recoveredFromBackup: true,
      wasCorrupted: hasPrimaryRaw,
    };
  }

  return {
    data: createDefaultProgress(nowMs),
    recoveredFromBackup: false,
    wasCorrupted: hasPrimaryRaw,
  };
}

export function saveProgress(
  backend: StorageBackend,
  progress: GameProgress
): void {
  const validated = GameProgressSchema.parse(progress);
  const serialized = JSON.stringify(validated);
  backend.setItem(PROGRESS_KEY, serialized);
  backend.setItem(PROGRESS_BACKUP_KEY, serialized);
}

export function loadPrivateTasks(backend: StorageBackend): LoadResult<PrivateTasks> {
  const primary = tryParseValidated(
    backend.getItem(PRIVATE_TASKS_KEY),
    (d) => PrivateTasksSchema.safeParse(d),
    migrateLegacyPrivateTasks
  );
  if (primary) {
    return { data: primary, recoveredFromBackup: false, wasCorrupted: false };
  }

  const hasPrimaryRaw = backend.getItem(PRIVATE_TASKS_KEY) !== null;
  const backup = tryParseValidated(
    backend.getItem(PRIVATE_TASKS_BACKUP_KEY),
    (d) => PrivateTasksSchema.safeParse(d),
    migrateLegacyPrivateTasks
  );
  if (backup) {
    return {
      data: backup,
      recoveredFromBackup: true,
      wasCorrupted: hasPrimaryRaw,
    };
  }

  return {
    data: createDefaultPrivateTasks(),
    recoveredFromBackup: false,
    wasCorrupted: hasPrimaryRaw,
  };
}

export function savePrivateTasks(
  backend: StorageBackend,
  tasks: PrivateTasks
): void {
  const validated = PrivateTasksSchema.parse(tasks);
  const serialized = JSON.stringify(validated);
  backend.setItem(PRIVATE_TASKS_KEY, serialized);
  backend.setItem(PRIVATE_TASKS_BACKUP_KEY, serialized);
}
