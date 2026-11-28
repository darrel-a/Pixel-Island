import { z } from 'zod';

export const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Recursively copy parsed JSON into null-prototype/plain containers while
 * stripping prototype-pollution keys and bounding nesting depth.
 */
export function sanitizeJsonValue(value: unknown, depth = 0): unknown {
  if (depth > 16) {
    throw new Error('JSON nesting depth limit exceeded');
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeJsonValue(item, depth + 1));
  }
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(k)) {
      continue;
    }
    Object.defineProperty(clean, k, {
      value: sanitizeJsonValue(v, depth + 1),
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return clean;
}

export const BiomeIdSchema = z.enum(['forest', 'water', 'desert', 'city']);
export const PetStateSchema = z.enum([
  'awake',
  'hungry',
  'sleepy',
  'asleep',
  'hibernating',
]);
export const TextSizeSchema = z.enum(['sm', 'md', 'lg']);
export const DayNightSettingSchema = z.enum(['auto', 'day', 'dusk', 'night']);
export const TaskCategorySchema = z.enum(['Self-Care', 'Movement', 'Mind', 'Space']);

export const PetSchema = z.strictObject({
  id: z.string().min(1).max(40),
  species: z.string().min(1).max(32),
  name: z.string().min(1).max(32),
  homeBiome: BiomeIdSchema,
  currentBiome: BiomeIdSchema,
  hunger: z.number().int().min(0).max(100),
  energy: z.number().int().min(0).max(100),
  mood: z.number().int().min(0).max(100),
  state: PetStateSchema,
  careCount: z.number().int().min(0).max(999999),
  avatarDataUrl: z.string().startsWith('data:image/png;base64,').max(6144).optional(),
});

export const SettingsSchema = z.strictObject({
  gentleMode: z.boolean(),
  sound: z.boolean(),
  textSize: TextSizeSchema,
  highLegibilityFont: z.boolean(),
  reducedMotion: z.boolean(),
  colorBlindSafe: z.boolean(),
  dayNightMode: DayNightSettingSchema,
  ageGateConfirmed13Plus: z.boolean(),
});

export const GameProgressSchema = z.strictObject({
  version: z.literal(1),
  displayName: z.string().min(1).max(32),
  islandSeed: z.number().int().min(1).max(2147483647),
  coins: z.number().int().min(0).max(9999999),
  chestProgress: z.number().int().min(0).max(3).default(0),
  chestsOpened: z.number().int().min(0).max(999999).default(0),
  streak: z.number().int().min(1).max(99999),
  lastActiveDay: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  lastTickAt: z.number().int().min(0),
  tasksCompletedTotal: z.number().int().min(0).max(999999),
  activeBiome: BiomeIdSchema,
  unlockedBiomes: z.array(BiomeIdSchema).min(1).max(8),
  collection: z.array(z.string().min(1).max(32)).min(1).max(64),
  pets: z.array(PetSchema).min(1).max(32),
  inventory: z.record(z.string().min(1).max(32), z.number().int().min(0).max(999)),
  decorations: z.array(z.string().min(1).max(32)).max(64),
  settings: SettingsSchema,
});

export const CustomTaskSchema = z.strictObject({
  id: z.string().min(1).max(48),
  title: z.string().trim().min(1).max(80),
  category: TaskCategorySchema,
});

export const PrivateTasksSchema = z.strictObject({
  version: z.literal(1),
  customTasks: z.array(CustomTaskSchema).max(100),
  strugglingToday: z.boolean(),
  strugglingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
});

export const PublicIslandSnapshotSchema = z.strictObject({
  displayName: z.string().min(1).max(32),
  unlockedBiomes: z.array(BiomeIdSchema).min(1).max(8),
  decorations: z.array(z.string().min(1).max(32)).max(64),
  pets: z
    .array(
      z.strictObject({
        species: z.string().min(1).max(32),
        name: z.string().min(1).max(32),
        currentBiome: BiomeIdSchema,
        visualState: z.enum(['awake', 'resting']),
      })
    )
    .max(32),
});

export type GameProgress = z.infer<typeof GameProgressSchema>;
export type PrivateTasks = z.infer<typeof PrivateTasksSchema>;
export type PublicIslandSnapshot = z.infer<typeof PublicIslandSnapshotSchema>;
export type GameSettings = z.infer<typeof SettingsSchema>;
export type CustomTask = z.infer<typeof CustomTaskSchema>;
export type TaskCategory = z.infer<typeof TaskCategorySchema>;
