export const CHEST_TASK_TARGET = 3;

export interface ChestReward {
  coins: number;
  bonusItemId: 'berry' | 'biscuit' | 'honey' | 'yarn';
}

const CHEST_LOOT_TABLE: readonly ChestReward['bonusItemId'][] = [
  'berry',
  'biscuit',
  'honey',
  'yarn',
];

export function clampNonNegInt(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return Math.floor(value);
}

export function addCoins(balance: number, amount: number): number {
  return clampNonNegInt(balance) + clampNonNegInt(amount);
}

export function spendCoins(balance: number, cost: number): number | null {
  if (!Number.isFinite(cost) || cost < 0 || !Number.isInteger(cost)) {
    return null;
  }
  const safeBal = clampNonNegInt(balance);
  if (safeBal < cost) {
    return null;
  }
  return safeBal - cost;
}

/**
 * Every completed task awards a random integer reward (2..6 coins, +1 when Struggling Today).
 */
export function rollTaskReward(
  strugglingToday = false,
  rng: () => number = Math.random
): number {
  const roll = Math.floor(Math.max(0, Math.min(0.999999, rng())) * 5) + 2; // 2..6
  return strugglingToday ? roll + 1 : roll;
}

/**
 * Opening a 3-task Reward Chest awards 5..10 bonus coins + a random food/toy for Storage.
 */
export function rollChestReward(rng: () => number = Math.random): ChestReward {
  const r1 = Math.max(0, Math.min(0.999999, rng()));
  const r2 = Math.max(0, Math.min(0.999999, rng()));
  const coins = Math.floor(r1 * 6) + 5; // 5..10
  const bonusItemId = CHEST_LOOT_TABLE[Math.floor(r2 * CHEST_LOOT_TABLE.length)] ?? 'berry';
  return { coins, bonusItemId };
}
