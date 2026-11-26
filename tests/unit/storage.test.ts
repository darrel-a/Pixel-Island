import { describe, expect, it } from 'vitest';
import {
  PROGRESS_BACKUP_KEY,
  PROGRESS_KEY,
  PRIVATE_TASKS_KEY,
  createDefaultPrivateTasks,
  createDefaultProgress,
  loadPrivateTasks,
  loadProgress,
  savePrivateTasks,
  saveProgress,
  type StorageBackend,
} from '../../src/core/storage.ts';
import { buildPublicSnapshot } from '../../src/core/snapshot.ts';
import { sanitizeJsonValue } from '../../src/core/schema.ts';

function createMemoryStorage(): StorageBackend & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
}

describe('storage & security schemas', () => {
  it('strips prototype-pollution keys during JSON sanitization', () => {
    const malicious = JSON.parse(
      '{"__proto__":{"polluted":true},"constructor":{"bad":1},"ok":42}'
    ) as unknown;
    const clean = sanitizeJsonValue(malicious) as Record<string, unknown>;
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(clean, '__proto__')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(clean, 'constructor')).toBe(false);
    expect(clean['ok']).toBe(42);
  });

  it('recovers from backup slot when primary save is corrupted or tampered', () => {
    const store = createMemoryStorage();
    const prog = createDefaultProgress(1_700_000_000_000);
    prog.coins = 35;
    saveProgress(store, prog);

    // Corrupt primary slot
    store.setItem(PROGRESS_KEY, '{corrupted_json');
    const loaded = loadProgress(store, 1_700_000_000_000);
    expect(loaded.recoveredFromBackup).toBe(true);
    expect(loaded.wasCorrupted).toBe(true);
    expect(loaded.data.coins).toBe(35);
    expect(store.getItem(PROGRESS_BACKUP_KEY)).not.toBeNull();
  });

  it('separates private custom tasks from GameProgress and public snapshots', () => {
    const store = createMemoryStorage();
    const prog = createDefaultProgress(1_700_000_000_000);
    const priv = createDefaultPrivateTasks();
    priv.customTasks.push({
      id: 't1',
      title: 'Take evening medication',
      category: 'Self-Care',
    });

    saveProgress(store, prog);
    savePrivateTasks(store, priv);

    expect(store.getItem(PROGRESS_KEY)).not.toContain('medication');
    expect(store.getItem(PRIVATE_TASKS_KEY)).toContain('medication');

    const loadedPriv = loadPrivateTasks(store);
    expect(loadedPriv.data.customTasks).toHaveLength(1);

    const snapshot = buildPublicSnapshot(prog);
    const snapshotJson = JSON.stringify(snapshot);
    expect(snapshotJson).not.toContain('tokens');
    expect(snapshotJson).not.toContain('streak');
    expect(snapshotJson).not.toContain('customTasks');
    expect(snapshotJson).not.toContain('mood');
  });
});
