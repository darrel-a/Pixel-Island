import biomesRaw from './biomes.json';
import speciesRaw from './species.json';
import tasksRaw from './tasks.json';
import shopRaw from './shop.json';
import type { BiomeId } from '../systems/petNeeds.ts';
import type { TaskCategory } from '../core/schema.ts';

export interface BiomeDef {
  id: BiomeId;
  name: string;
  unlockCost: number;
  starterSpecies: string;
  paletteAccent: string;
  description: string;
}

export interface SpeciesDef {
  id: string;
  name: string;
  homeBiome: BiomeId;
  unlockCost: number;
  favoriteFood: string;
  favoriteToy: string;
  lines: string[];
}

export interface LibraryTaskDef {
  id: string;
  title: string;
  category: TaskCategory;
}

export interface ShopItemDef {
  id: string;
  name: string;
  kind: 'food' | 'toy' | 'decor';
  cost: number;
  icon: string;
  hungerRestore: number;
  energyRestore: number;
  moodRestore: number;
  description: string;
}

export const BIOMES = biomesRaw as BiomeDef[];
export const SPECIES = speciesRaw as SpeciesDef[];
export const TASK_LIBRARY = tasksRaw as LibraryTaskDef[];
export const SHOP_ITEMS = shopRaw as ShopItemDef[];

export function getBiomeDef(id: BiomeId): BiomeDef {
  return BIOMES.find((b) => b.id === id) ?? BIOMES[0]!;
}

export function getSpeciesDef(id: string): SpeciesDef | undefined {
  return SPECIES.find((s) => s.id === id);
}

export function getShopItemDef(id: string): ShopItemDef | undefined {
  return SHOP_ITEMS.find((item) => item.id === id);
}
