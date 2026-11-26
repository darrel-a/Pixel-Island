import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { GameProgressSchema, sanitizeJsonValue, type GameProgress } from './schema.ts';
import { getSupabaseClient } from './supabase.ts';

const CloudProgressSchema = z.object(GameProgressSchema.shape);

export interface CloudSyncResult {
  ok: boolean;
  message: string;
  cloudVersion?: number;
  mergedProgress?: GameProgress;
}

const CLOUD_VERSION_KEY = 'island_pets_cloud_version_v1';

export function readLocalCloudVersion(storage: Pick<Storage, 'getItem'> = window.localStorage): number {
  const raw = storage.getItem(CLOUD_VERSION_KEY);
  const parsed = raw ? Number.parseInt(raw, 10) : 0;
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

export function writeLocalCloudVersion(
  version: number,
  storage: Pick<Storage, 'setItem'> = window.localStorage
): void {
  storage.setItem(CLOUD_VERSION_KEY, String(Math.max(0, Math.floor(version))));
}

/**
 * Strips any unexpected fields and guarantees PrivateTasks never enter cloud payloads.
 */
export function buildSafeCloudPayload(progress: GameProgress): GameProgress {
  const sanitized = sanitizeJsonValue(progress);
  return CloudProgressSchema.parse(sanitized);
}

export async function syncProgressWithCloud(
  localProgress: GameProgress,
  client: SupabaseClient | null = getSupabaseClient(),
  storage: Pick<Storage, 'getItem' | 'setItem'> = window.localStorage
): Promise<CloudSyncResult> {
  if (!client) {
    return { ok: false, message: 'Cloud backup not configured.' };
  }

  const { data: row, error: fetchErr } = await client
    .from('game_saves')
    .select('version, progress')
    .maybeSingle();

  if (fetchErr) {
    return { ok: false, message: `Cloud read failed: ${fetchErr.message}` };
  }

  let expectedVersion = readLocalCloudVersion(storage);
  let targetProgress = buildSafeCloudPayload(localProgress);

  if (row && typeof row.version === 'number') {
    const parsedCloud = GameProgressSchema.safeParse(sanitizeJsonValue(row.progress));
    if (parsedCloud.success && row.version > expectedVersion) {
      // Keep whichever save has more completed tasks; otherwise prefer newer cloud save.
      if (parsedCloud.data.tasksCompletedTotal >= targetProgress.tasksCompletedTotal) {
        writeLocalCloudVersion(row.version, storage);
        return {
          ok: true,
          message: `Restored cloud backup (v${row.version}).`,
          cloudVersion: row.version,
          mergedProgress: parsedCloud.data,
        };
      }
    }
    expectedVersion = row.version;
  } else {
    expectedVersion = 0;
  }

  const { data: rpcData, error: rpcErr } = await client.rpc('upsert_game_progress', {
    expected_version: expectedVersion,
    payload: targetProgress,
  });

  if (rpcErr) {
    return { ok: false, message: `Cloud save failed: ${rpcErr.message}` };
  }

  const savedRow = Array.isArray(rpcData) ? rpcData[0] : rpcData;
  const nextVersion =
    savedRow && typeof savedRow.new_version === 'number'
      ? savedRow.new_version
      : expectedVersion + 1;

  writeLocalCloudVersion(nextVersion, storage);
  return {
    ok: true,
    message: `Cloud backup synced (v${nextVersion}).`,
    cloudVersion: nextVersion,
  };
}
