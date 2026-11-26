import {
  PublicIslandSnapshotSchema,
  type GameProgress,
  type PublicIslandSnapshot,
} from './schema.ts';

/**
 * Builds an allow-listed public snapshot (PRD §6.4 / §8).
 * Never includes customTasks, tokens, streak, mood numbers, or private settings.
 */
export function buildPublicSnapshot(progress: GameProgress): PublicIslandSnapshot {
  const raw = {
    displayName: progress.displayName,
    unlockedBiomes: [...progress.unlockedBiomes],
    decorations: [...progress.decorations],
    pets: progress.pets.map((p) => ({
      species: p.species,
      name: p.name,
      currentBiome: p.currentBiome,
      visualState:
        p.state === 'asleep' || p.state === 'hibernating'
          ? ('resting' as const)
          : ('awake' as const),
    })),
  };

  return PublicIslandSnapshotSchema.parse(raw);
}
