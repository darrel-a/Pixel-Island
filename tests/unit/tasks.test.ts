import { describe, expect, it } from 'vitest';
import { normalizeCustomTaskTitle } from '../../src/systems/tasks.ts';

describe('tasks sanitization', () => {
  it('strips control characters, trims whitespace, and caps custom titles at 80 chars', () => {
    expect(normalizeCustomTaskTitle('  Drink\u0007  water\nnow  ')).toBe('Drink water now');
    expect(normalizeCustomTaskTitle('a'.repeat(120)).length).toBe(80);
  });
});
