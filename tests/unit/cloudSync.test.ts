import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createDefaultProgress } from '../../src/core/storage.ts';
import { buildSafeCloudPayload, syncProgressWithCloud } from '../../src/core/cloudSync.ts';

function createMemoryStorage(): Pick<Storage, 'getItem' | 'setItem'> {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
}

describe('cloudSync privacy & optimistic locking', () => {
  it('strips unexpected or private task fields from cloud payloads', () => {
    const prog = createDefaultProgress(1_700_000_000_000);
    const polluted = {
      ...prog,
      customTasks: [{ id: 'secret', title: 'private therapy note' }],
      strugglingToday: true,
    };
    const safe = buildSafeCloudPayload(polluted as unknown as typeof prog);
    expect('customTasks' in safe).toBe(false);
    expect('strugglingToday' in safe).toBe(false);
  });

  it('pushes progress via upsert_game_progress RPC and records incremented version', async () => {
    const prog = createDefaultProgress(1_700_000_000_000);
    const rpc = vi.fn().mockResolvedValue({
      data: [{ new_version: 1, saved_at: '2026-11-26T00:00:00Z' }],
      error: null,
    });
    const maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
    const select = vi.fn().mockReturnValue({ maybeSingle });
    const from = vi.fn().mockReturnValue({ select });
    const mockClient = { from, rpc } as unknown as SupabaseClient;

    const storage = createMemoryStorage();
    const res = await syncProgressWithCloud(prog, mockClient, storage);
    expect(res.ok).toBe(true);
    expect(res.cloudVersion).toBe(1);
    expect(rpc).toHaveBeenCalledWith('upsert_game_progress', {
      expected_version: 0,
      payload: expect.objectContaining({ displayName: prog.displayName }),
    });
  });

  it('restores newer cloud progress when cloud has equal or higher tasksCompletedTotal', async () => {
    const localProg = createDefaultProgress(1_700_000_000_000);
    const cloudProg = { ...localProg, tasksCompletedTotal: 12, streak: 5 };

    const rpc = vi.fn();
    const maybeSingle = vi.fn().mockResolvedValue({
      data: { version: 4, progress: cloudProg },
      error: null,
    });
    const select = vi.fn().mockReturnValue({ maybeSingle });
    const from = vi.fn().mockReturnValue({ select });
    const mockClient = { from, rpc } as unknown as SupabaseClient;

    const storage = createMemoryStorage();
    const res = await syncProgressWithCloud(localProg, mockClient, storage);
    expect(res.ok).toBe(true);
    expect(res.mergedProgress?.tasksCompletedTotal).toBe(12);
    expect(rpc).not.toHaveBeenCalled();
  });
});
