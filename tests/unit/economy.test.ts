import { describe, expect, it } from 'vitest';
import {
  CHEST_TASK_TARGET,
  addCoins,
  rollChestReward,
  rollTaskReward,
  spendCoins,
} from '../../src/systems/economy.ts';

describe('single currency economy, random task rewards & reward chests', () => {
  it('adds and spends integer coins safely without allowing negative balances', () => {
    expect(addCoins(5, 4)).toBe(9);
    expect(spendCoins(9, 4)).toBe(5);
    expect(spendCoins(5, 6)).toBeNull();
    expect(spendCoins(5, -1)).toBeNull();
  });

  it('rolls random task rewards in 2..6 range and adds +1 gentle bonus when Struggling Today', () => {
    expect(rollTaskReward(false, () => 0)).toBe(2);
    expect(rollTaskReward(false, () => 0.999)).toBe(6);
    expect(rollTaskReward(true, () => 0)).toBe(3);
    expect(rollTaskReward(true, () => 0.999)).toBe(7);
  });

  it('rolls Reward Chest bonus coins (5..10) and valid Storage item after 3 tasks', () => {
    expect(CHEST_TASK_TARGET).toBe(3);
    const min = rollChestReward(() => 0);
    const max = rollChestReward(() => 0.999);
    expect(min.coins).toBe(5);
    expect(max.coins).toBe(10);
    expect(['berry', 'biscuit', 'honey', 'yarn']).toContain(min.bonusItemId);
    expect(['berry', 'biscuit', 'honey', 'yarn']).toContain(max.bonusItemId);
  });
});
