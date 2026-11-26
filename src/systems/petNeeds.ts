export type PetLifeState = 'awake' | 'hungry' | 'sleepy' | 'asleep' | 'hibernating';

export type BiomeId = 'forest' | 'water' | 'desert' | 'city';

export interface PetEntity {
  id: string;
  species: string;
  name: string;
  homeBiome: BiomeId;
  currentBiome: BiomeId;
  hunger: number; // 0..100 (100 = full)
  energy: number; // 0..100 (100 = rested)
  mood: number; // 0..100 (100 = joyful)
  state: PetLifeState;
  careCount: number;
}

export const MAX_OFFLINE_CAP_MS = 24 * 60 * 60 * 1000; // 24h max decay cap (PRD FR-09)
const HUNGER_FLOOR = 25;
const ENERGY_FLOOR = 20;
const MOOD_FLOOR = 35;

export function clampPercent(val: number): number {
  if (!Number.isFinite(val)) {
    return 50;
  }
  return Math.max(0, Math.min(100, Math.round(val)));
}

/**
 * Format local calendar day as YYYY-MM-DD (immune to UTC date shift).
 */
export function formatLocalDateKey(timestampMs: number): string {
  const d = new Date(timestampMs);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function derivePetState(
  hunger: number,
  energy: number,
  gentleMode: boolean
): PetLifeState {
  if (gentleMode) {
    return 'awake';
  }
  if (energy <= 22 && hunger <= 32) {
    return 'hibernating';
  }
  if (energy <= 30) {
    return 'asleep';
  }
  if (energy <= 50) {
    return 'sleepy';
  }
  if (hunger <= 45) {
    return 'hungry';
  }
  return 'awake';
}

/**
 * Advance pet needs deterministically from `lastTickAt` to `nowMs`.
 * Clamps negative clocks (nowMs < lastTickAt -> 0) and caps offline decay
 * so returning players never face loss or crisis (PRD FR-07, FR-08, FR-09).
 */
export function advancePetNeeds(
  pet: PetEntity,
  lastTickAt: number,
  nowMs: number,
  gentleMode: boolean
): PetEntity {
  if (gentleMode) {
    const gentleState: PetLifeState = pet.state === 'hibernating' ? 'awake' : 'awake';
    return {
      ...pet,
      hunger: Math.max(pet.hunger, 75),
      energy: Math.max(pet.energy, 80),
      state: gentleState,
    };
  }

  const rawDelta = nowMs - lastTickAt;
  if (!Number.isFinite(rawDelta) || rawDelta <= 0) {
    return {
      ...pet,
      state: derivePetState(pet.hunger, pet.energy, false),
    };
  }

  const elapsedMs = Math.min(rawDelta, MAX_OFFLINE_CAP_MS);
  const elapsedHours = elapsedMs / (60 * 60 * 1000);

  // Gentle slow decay: ~2.6 hunger/hr, ~2.2 energy/hr, ~1.2 mood/hr, floored safely.
  const nextHunger = Math.max(
    HUNGER_FLOOR,
    clampPercent(pet.hunger - elapsedHours * 2.6)
  );
  const nextEnergy = Math.max(
    ENERGY_FLOOR,
    clampPercent(pet.energy - elapsedHours * 2.2)
  );
  const nextMood = Math.max(
    MOOD_FLOOR,
    clampPercent(pet.mood - elapsedHours * 1.2)
  );

  return {
    ...pet,
    hunger: nextHunger,
    energy: nextEnergy,
    mood: nextMood,
    state: derivePetState(nextHunger, nextEnergy, false),
  };
}

/**
 * Habitat happiness bonus (PRD FR-11): pets resting in their home biome gain +10 effective mood.
 */
export function getEffectiveMood(pet: PetEntity): number {
  const bonus = pet.currentBiome === pet.homeBiome ? 10 : 0;
  return clampPercent(pet.mood + bonus);
}

export function applyFeed(
  pet: PetEntity,
  hungerGain: number,
  energyGain: number,
  moodGain: number,
  isFavoriteFood: boolean,
  gentleMode: boolean
): PetEntity {
  const bonus = isFavoriteFood ? 10 : 0;
  const hunger = clampPercent(pet.hunger + hungerGain);
  const energy = clampPercent(pet.energy + energyGain + (pet.state === 'hibernating' ? 35 : 0));
  const mood = clampPercent(pet.mood + moodGain + bonus);
  return {
    ...pet,
    hunger,
    energy,
    mood,
    careCount: pet.careCount + 1,
    state: derivePetState(hunger, energy, gentleMode),
  };
}

export function applyPlay(
  pet: PetEntity,
  moodGain: number,
  energyGain: number,
  isFavoriteToy: boolean,
  gentleMode: boolean
): PetEntity {
  const bonus = isFavoriteToy ? 10 : 0;
  const energy = clampPercent(pet.energy + energyGain);
  const mood = clampPercent(pet.mood + moodGain + bonus);
  return {
    ...pet,
    energy,
    mood,
    careCount: pet.careCount + 1,
    state: derivePetState(pet.hunger, energy, gentleMode),
  };
}

export function applyStrugglingNap(pet: PetEntity): PetEntity {
  return {
    ...pet,
    energy: clampPercent(Math.max(pet.energy, 70)),
    mood: clampPercent(pet.mood + 8),
    state: 'asleep',
  };
}

export interface StreakUpdate {
  streak: number;
  lastActiveDay: string;
  nappedWhileAway: boolean;
}

/**
 * Never-resetting streak updater (PRD FR-20).
 * Missing days never drops `streak`; instead signals `nappedWhileAway`.
 */
export function updateForgivingStreak(
  currentStreak: number,
  lastActiveDay: string,
  nowMs: number
): StreakUpdate {
  const today = formatLocalDateKey(nowMs);
  if (lastActiveDay === today) {
    return {
      streak: Math.max(1, currentStreak),
      lastActiveDay: today,
      nappedWhileAway: false,
    };
  }

  // Parse YYYY-MM-DD strictly in local time to compute calendar day gap
  const prevMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(lastActiveDay);
  let nappedWhileAway = false;
  if (prevMatch) {
    const py = Number(prevMatch[1]);
    const pm = Number(prevMatch[2]) - 1;
    const pd = Number(prevMatch[3]);
    const prevDate = new Date(py, pm, pd);
    const todayMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(today);
    if (todayMatch) {
      const ty = Number(todayMatch[1]);
      const tm = Number(todayMatch[2]) - 1;
      const td = Number(todayMatch[3]);
      const todayDate = new Date(ty, tm, td);
      const diffDays = Math.round(
        (todayDate.getTime() - prevDate.getTime()) / (24 * 60 * 60 * 1000)
      );
      if (diffDays > 1) {
        nappedWhileAway = true;
      }
    }
  }

  return {
    streak: Math.max(1, currentStreak + 1),
    lastActiveDay: today,
    nappedWhileAway,
  };
}
