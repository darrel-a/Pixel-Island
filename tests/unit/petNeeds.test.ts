import { describe, expect, it } from 'vitest';
import {
  MAX_OFFLINE_CAP_MS,
  advancePetNeeds,
  applyFeed,
  getEffectiveMood,
  updateForgivingStreak,
  type PetEntity,
} from '../../src/systems/petNeeds.ts';

function makePet(overrides: Partial<PetEntity> = {}): PetEntity {
  return {
    id: 'starter-fox',
    species: 'fox',
    name: 'Pip',
    homeBiome: 'forest',
    currentBiome: 'forest',
    hunger: 90,
    energy: 90,
    mood: 80,
    state: 'awake',
    careCount: 0,
    ...overrides,
  };
}

describe('petNeeds', () => {
  it('caps offline decay at 24h and enforces gentle floors', () => {
    const pet = makePet({ hunger: 90, energy: 90, mood: 80 });
    const start = 1_700_000_000_000;
    // 10 days offline
    const after10Days = advancePetNeeds(
      pet,
      start,
      start + 10 * MAX_OFFLINE_CAP_MS,
      false
    );
    expect(after10Days.hunger).toBeGreaterThanOrEqual(25);
    expect(after10Days.energy).toBeGreaterThanOrEqual(20);
    expect(after10Days.mood).toBeGreaterThanOrEqual(35);
    // Capped 24h decay from 90 shouldn't drop to 0
    expect(after10Days.hunger).toBe(28);
  });

  it('ignores negative clock deltas (backwards clock immunity)', () => {
    const pet = makePet({ hunger: 72, energy: 66 });
    const start = 1_700_000_000_000;
    const after = advancePetNeeds(pet, start, start - 500_000, false);
    expect(after.hunger).toBe(72);
    expect(after.energy).toBe(66);
  });

  it('freezes need decay and wakes hibernating pets in Gentle Mode', () => {
    const pet = makePet({ hunger: 25, energy: 20, state: 'hibernating' });
    const start = 1_700_000_000_000;
    const after = advancePetNeeds(pet, start, start + MAX_OFFLINE_CAP_MS, true);
    expect(after.state).toBe('awake');
    expect(after.hunger).toBeGreaterThanOrEqual(75);
    expect(after.energy).toBeGreaterThanOrEqual(80);
  });

  it('never resets streak across missed days and signals nappedWhileAway', () => {
    const day1 = new Date(2026, 10, 1, 12, 0, 0).getTime();
    const day5 = new Date(2026, 10, 5, 12, 0, 0).getTime();
    const res = updateForgivingStreak(4, '2026-11-01', day5);
    expect(res.streak).toBe(5);
    expect(res.nappedWhileAway).toBe(true);
    expect(res.lastActiveDay).toBe('2026-11-05');

    // Same day visit keeps streak unchanged
    const sameDay = updateForgivingStreak(5, '2026-11-05', day5 + 3600_000);
    expect(sameDay.streak).toBe(5);
    expect(sameDay.nappedWhileAway).toBe(false);
    expect(day1).toBeLessThan(day5);
  });

  it('grants habitat happiness bonus when in homeBiome and wakes hibernating on feed', () => {
    const homePet = makePet({ currentBiome: 'forest', homeBiome: 'forest', mood: 75 });
    const awayPet = makePet({ currentBiome: 'water', homeBiome: 'forest', mood: 75 });
    expect(getEffectiveMood(homePet)).toBe(85);
    expect(getEffectiveMood(awayPet)).toBe(75);

    const sleepy = makePet({ hunger: 30, energy: 22, state: 'hibernating' });
    const fed = applyFeed(sleepy, 30, 10, 10, true, false);
    expect(fed.state).not.toBe('hibernating');
    expect(fed.hunger).toBe(60);
  });
});
