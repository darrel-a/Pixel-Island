import { describe, expect, it } from 'vitest';
import { addCoins, rollTaskReward, spendCoins } from '../../src/systems/economy.ts';

describe('single currency economy & random task rewards', () => {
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
});
