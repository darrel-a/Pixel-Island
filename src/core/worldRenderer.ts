import type { GameAtlases } from './atlas.ts';
import type { GameProgress } from './schema.ts';
import { getBiomeDef, BIOMES } from '../data/catalog.ts';
import type { BiomeId, PetEntity } from '../systems/petNeeds.ts';

export type SceneMode = 'habitat' | 'world';

interface WanderActor {
  petId: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facingLeft: boolean;
  waitUntilMs: number;
  hopUntilMs: number;
}

interface Particle {
  active: boolean;
  sprite: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  expiresAtMs: number;
}

interface FloatingText {
  active: boolean;
  text: string;
  color: string;
  x: number;
  y: number;
  vy: number;
  expiresAtMs: number;
}

export interface CanvasHitResult {
  kind: 'pet' | 'biome' | 'ground';
  id?: string;
}

const CORE_W = 176; // 11 tiles × 16px
const CORE_H = 176; // 11 tiles × 16px
const MAX_PARTICLES = 40;
const MAX_FLOATING_TEXTS = 12;

const WORLD_QUADRANTS: Readonly<
  Record<BiomeId, { tx: number; ty: number; w: number; h: number }>
> = {
  forest: { tx: 1, ty: 1, w: 4, h: 4 },
  water: { tx: 6, ty: 1, w: 4, h: 4 },
  desert: { tx: 1, ty: 6, w: 4, h: 4 },
  city: { tx: 6, ty: 6, w: 4, h: 4 },
};

export class IslandRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly atlases: GameAtlases;
  private actors = new Map<string, WanderActor>();
  private particles: Particle[] = Array.from({ length: MAX_PARTICLES }, () => ({
    active: false,
    sprite: 'fx_heart',
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    expiresAtMs: 0,
  }));
  private floatingTexts: FloatingText[] = Array.from({ length: MAX_FLOATING_TEXTS }, () => ({
    active: false,
    text: '',
    color: '#ffe46c',
    x: 0,
    y: 0,
    vy: -18,
    expiresAtMs: 0,
  }));

  private scale = 2;
  private logicalW = CORE_W;
  private logicalH = CORE_H;
  private islandOx = 0;
  private islandOy = 0;
  private cachedMaskKey = '';
  private cachedMask: boolean[][] | null = null;

  constructor(canvas: HTMLCanvasElement, atlases: GameAtlases) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context unavailable');
    }
    this.ctx = ctx;
    this.atlases = atlases;
  }

  resize(containerW: number, containerH: number): { scale: number; logicalW: number; logicalH: number } {
    const safeW = Math.max(160, Math.floor(containerW));
    const safeH = Math.max(144, Math.floor(containerH));

    // Whole-number pixel scaling (PRD §5) with dynamic ocean padding.
    const k = Math.max(1, Math.floor(Math.min(safeW / CORE_W, safeH / CORE_H)));
    const lw = Math.max(CORE_W, Math.floor(safeW / k));
    const lh = Math.max(CORE_H, Math.floor(safeH / k));

    if (
      this.scale !== k ||
      this.logicalW !== lw ||
      this.logicalH !== lh ||
      this.canvas.width !== lw ||
      this.canvas.height !== lh
    ) {
      this.scale = k;
      this.logicalW = lw;
      this.logicalH = lh;
      this.canvas.width = lw;
      this.canvas.height = lh;
      this.canvas.style.width = `${lw * k}px`;
      this.canvas.style.height = `${lh * k}px`;
    }

    this.ctx.imageSmoothingEnabled = false;
    this.islandOx = Math.round((this.logicalW - CORE_W) / 2);
    this.islandOy = Math.round((this.logicalH - CORE_H) / 2);

    return { scale: this.scale, logicalW: this.logicalW, logicalH: this.logicalH };
  }

  spawnBurst(
    sprite: string,
    count: number,
    reducedMotion: boolean,
    nowMs: number,
    originX?: number,
    originY?: number
  ): void {
    const cx = originX ?? this.islandOx + CORE_W / 2 - 8;
    const cy = originY ?? this.islandOy + CORE_H / 2 - 12;
    const actualCount = reducedMotion ? 1 : count;

    for (let n = 0; n < actualCount; n++) {
      const slot = this.particles.find((p) => !p.active);
      if (!slot) {
        break;
      }
      const spread = reducedMotion ? 0 : (n - (actualCount - 1) / 2) * 14;
      slot.active = true;
      slot.sprite = sprite;
      slot.x = cx + spread * 0.4;
      slot.y = cy;
      slot.vx = reducedMotion ? 0 : spread * 0.8;
      slot.vy = reducedMotion ? -8 : -22 - (n % 3) * 7;
      slot.expiresAtMs = nowMs + (reducedMotion ? 750 : 1100);
    }
  }

  triggerPetHop(petId: string, nowMs: number): void {
    const actor = this.actors.get(petId);
    if (actor) {
      actor.hopUntilMs = nowMs + 420;
    }
  }

  update(
    progress: GameProgress,
    scene: SceneMode,
    dtMs: number,
    nowMs: number
  ): void {
    const dtSec = Math.min(0.1, Math.max(0, dtMs / 1000));
    const activePets =
      scene === 'habitat'
        ? progress.pets.filter((p) => p.currentBiome === progress.activeBiome)
        : progress.pets;

    // Ensure every visible pet has a wander actor
    const validIds = new Set(activePets.map((p) => p.id));
    for (const key of this.actors.keys()) {
      if (!validIds.has(key)) {
        this.actors.delete(key);
      }
    }

    activePets.forEach((pet, idx) => {
      let actor = this.actors.get(pet.id);
      if (!actor) {
        actor = this.createInitialActor(pet, scene, idx, nowMs);
        this.actors.set(pet.id, actor);
      }

      // Sleeping/hibernating pets stay still; reduced motion freezes wandering
      const resting = pet.state === 'asleep' || pet.state === 'hibernating';
      if (resting || progress.settings.reducedMotion) {
        actor.vx = 0;
        actor.vy = 0;
        return;
      }

      if (nowMs >= actor.waitUntilMs) {
        // Alternate gently between pausing and short calm strolls
        if (actor.vx !== 0 || actor.vy !== 0) {
          actor.vx = 0;
          actor.vy = 0;
          actor.waitUntilMs = nowMs + 1400 + (idx * 370) % 1600;
        } else {
          const angle = ((nowMs + idx * 713) % 360) * (Math.PI / 180);
          const speed = 13;
          actor.vx = Math.cos(angle) * speed;
          actor.vy = Math.sin(angle) * speed * 0.65;
          if (Math.abs(actor.vx) > 0.5) {
            actor.facingLeft = actor.vx < 0;
          }
          actor.waitUntilMs = nowMs + 950 + (idx * 290) % 900;
        }
      }

      const bounds = this.getPetBounds(pet, scene);
      actor.x = Math.max(bounds.minX, Math.min(bounds.maxX, actor.x + actor.vx * dtSec));
      actor.y = Math.max(bounds.minY, Math.min(bounds.maxY, actor.y + actor.vy * dtSec));
      if (actor.x <= bounds.minX || actor.x >= bounds.maxX) {
        actor.vx = -actor.vx;
        actor.facingLeft = actor.vx < 0;
      }
      if (actor.y <= bounds.minY || actor.y >= bounds.maxY) {
        actor.vy = -actor.vy;
      }
    });

    // Update particles
    for (const p of this.particles) {
      if (!p.active) {
        continue;
      }
      if (nowMs >= p.expiresAtMs) {
        p.active = false;
        continue;
      }
      p.x += p.vx * dtSec;
      p.y += p.vy * dtSec;
    }

    // Update floating pixel text popups
    for (const ft of this.floatingTexts) {
      if (!ft.active) {
        continue;
      }
      if (nowMs >= ft.expiresAtMs) {
        ft.active = false;
        continue;
      }
      ft.y += ft.vy * dtSec;
    }
  }

  spawnFloatingText(
    text: string,
    color: string,
    reducedMotion: boolean,
    nowMs: number,
    originX?: number,
    originY?: number
  ): void {
    const slot = this.floatingTexts.find((f) => !f.active) ?? this.floatingTexts[0];
    if (!slot) {
      return;
    }
    slot.active = true;
    slot.text = text;
    slot.color = color;
    slot.x = (originX ?? this.islandOx + CORE_W / 2) + 8;
    slot.y = (originY ?? this.islandOy + CORE_H / 2) - 4;
    slot.vy = reducedMotion ? 0 : -18;
    slot.expiresAtMs = nowMs + 950;
  }

  render(progress: GameProgress, scene: SceneMode, nowMs: number): void {
    const ctx = this.ctx;
    ctx.imageSmoothingEnabled = false;

    this.drawOceanBackground(ctx, progress.settings.reducedMotion, nowMs);

    if (scene === 'world') {
      this.drawWorldMap(ctx, progress);
    } else {
      this.drawHabitatScene(ctx, progress, nowMs);
    }

    this.drawPets(ctx, progress, scene, nowMs);
    this.drawDayNightTint(ctx, progress);
    this.drawParticles(ctx);
  }

  hitTest(clientX: number, clientY: number, _progress: GameProgress, scene: SceneMode): CanvasHitResult {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return { kind: 'ground' };
    }
    const lx = ((clientX - rect.left) / rect.width) * this.logicalW;
    const ly = ((clientY - rect.top) / rect.height) * this.logicalH;

    // 1. Check pets in reverse y-order
    const sorted = [...this.actors.values()].sort((a, b) => b.y - a.y);
    for (const actor of sorted) {
      const px = this.islandOx + actor.x;
      const py = this.islandOy + actor.y;
      if (lx >= px - 4 && lx <= px + 28 && ly >= py - 4 && ly <= py + 28) {
        return { kind: 'pet', id: actor.petId };
      }
    }

    // 2. Check biome quadrants in world mode
    if (scene === 'world') {
      for (const biome of BIOMES) {
        const q = WORLD_QUADRANTS[biome.id];
        const bx = this.islandOx + q.tx * 16;
        const by = this.islandOy + q.ty * 16;
        if (lx >= bx && lx <= bx + q.w * 16 && ly >= by && ly <= by + q.h * 16) {
          return { kind: 'biome', id: biome.id };
        }
      }
    }

    return { kind: 'ground' };
  }

  getPetLogicalCenter(petId: string): { x: number; y: number } | null {
    const actor = this.actors.get(petId);
    if (!actor) {
      return null;
    }
    return {
      x: this.islandOx + actor.x + 4,
      y: this.islandOy + actor.y - 6,
    };
  }

  private createInitialActor(
    pet: PetEntity,
    scene: SceneMode,
    idx: number,
    nowMs: number
  ): WanderActor {
    const bounds = this.getPetBounds(pet, scene);
    const spanX = Math.max(8, bounds.maxX - bounds.minX);
    const spanY = Math.max(8, bounds.maxY - bounds.minY);
    return {
      petId: pet.id,
      x: bounds.minX + ((idx * 29 + 14) % spanX),
      y: bounds.minY + ((idx * 19 + 10) % spanY),
      vx: 0,
      vy: 0,
      facingLeft: idx % 2 === 1,
      waitUntilMs: nowMs + 500 + idx * 350,
      hopUntilMs: 0,
    };
  }

  private getPetBounds(
    pet: PetEntity,
    scene: SceneMode
  ): { minX: number; maxX: number; minY: number; maxY: number } {
    if (scene === 'world') {
      const q = WORLD_QUADRANTS[pet.currentBiome];
      return {
        minX: q.tx * 16 + 4,
        maxX: (q.tx + q.w) * 16 - 28,
        minY: q.ty * 16 + 4,
        maxY: (q.ty + q.h) * 16 - 26,
      };
    }
    return {
      minX: 44,
      maxX: CORE_W - 68,
      minY: 44,
      maxY: CORE_H - 68,
    };
  }

  private seededRand(seed: number): () => number {
    let s = seed | 0;
    return () => {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /**
   * Generates a deterministic, organic random 11x11 island mask from islandSeed + biome.
   * Smoothed to guarantee 100% clean Majadroid coastline auto-tiling with no 1-tile spikes.
   */
  private buildIslandMask(seed: number, biome: BiomeId): boolean[][] {
    const cacheKey = `${seed}:${biome}`;
    if (this.cachedMask && this.cachedMaskKey === cacheKey) {
      return this.cachedMask;
    }

    const biomeOffset =
      biome === 'forest' ? 17 : biome === 'water' ? 53 : biome === 'desert' ? 97 : 149;
    const rng = this.seededRand(seed + biomeOffset);
    const p1 = rng() * Math.PI * 2;
    const p2 = rng() * Math.PI * 2;
    const a1 = 0.55 + rng() * 0.55;
    const a2 = 0.35 + rng() * 0.45;
    const rx = 3.55 + rng() * 0.55;
    const ry = 3.55 + rng() * 0.55;

    const land: boolean[][] = Array.from({ length: 11 }, () =>
      Array.from({ length: 11 }, () => false)
    );

    for (let y = 1; y <= 9; y++) {
      for (let x = 1; x <= 9; x++) {
        const dx = x - 5;
        const dy = y - 5;
        const dist = Math.hypot(dx / rx, dy / ry);
        const ang = Math.atan2(dy, dx);
        const wave = 0.16 * a1 * Math.sin(2 * ang + p1) + 0.12 * a2 * Math.cos(3 * ang + p2);
        land[y]![x] = dist <= 1.0 + wave;
      }
    }

    // Guarantee a walkable natural core for pets
    for (let y = 4; y <= 6; y++) {
      for (let x = 4; x <= 6; x++) {
        land[y]![x] = true;
      }
    }

    // Smooth isolated spikes, 1-tile holes, and diagonal pinch points for crisp Majadroid cliffs
    const at = (x: number, y: number): boolean =>
      y >= 0 && y < 11 && x >= 0 && x < 11 ? Boolean(land[y]![x]) : false;

    for (let pass = 0; pass < 3; pass++) {
      for (let y = 1; y <= 9; y++) {
        for (let x = 1; x <= 9; x++) {
          const n =
            (at(x, y - 1) ? 1 : 0) +
            (at(x, y + 1) ? 1 : 0) +
            (at(x - 1, y) ? 1 : 0) +
            (at(x + 1, y) ? 1 : 0);
          if (!land[y]![x] && n >= 3) land[y]![x] = true;
          if (land[y]![x] && n <= 1) land[y]![x] = false;
        }
      }
      // Resolve 2x2 diagonal checkerboard pinch points
      for (let y = 1; y <= 8; y++) {
        for (let x = 1; x <= 8; x++) {
          const tl = land[y]![x];
          const tr = land[y]![x + 1];
          const bl = land[y + 1]![x];
          const br = land[y + 1]![x + 1];
          if ((tl && br && !tr && !bl) || (!tl && !br && tr && bl)) {
            land[y]![x] = true;
            land[y]![x + 1] = true;
          }
        }
      }
    }

    this.cachedMaskKey = cacheKey;
    this.cachedMask = land;
    return land;
  }

  private drawOceanBackground(
    ctx: CanvasRenderingContext2D,
    reducedMotion: boolean,
    nowMs: number
  ): void {
    const cols = Math.ceil(this.logicalW / 16) + 1;
    const rows = Math.ceil(this.logicalH / 16) + 1;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const hash = ((c * 73856093) ^ (r * 19349663)) >>> 0;
        if (hash % 13 === 0) {
          const phase = reducedMotion
            ? hash % 5
            : Math.floor(nowMs / 450 + (hash % 5)) % 5;
          this.atlases.drawWorldTile(ctx, `wave_${phase}`, c * 16, r * 16);
        } else {
          this.atlases.drawWorldTile(ctx, 'water_plain', c * 16, r * 16);
        }
      }
    }

    // Gentle Majadroid sailing ships drifting in outer ocean corners (sample-scene.png)
    const drift = reducedMotion ? 0 : Math.round(Math.sin(nowMs / 1800) * 6);
    this.atlases.drawWorldTile(ctx, 'ship_e', Math.max(18, this.islandOx - 6) + drift, this.islandOy + CORE_H + 6);
    this.atlases.drawWorldTile(
      ctx,
      'ship_w',
      Math.min(this.logicalW - 34, this.islandOx + CORE_W - 14) - drift,
      Math.max(18, this.islandOy - 16)
    );
  }

  private drawMapBorderFrame(ctx: CanvasRenderingContext2D): void {
    const maxX = Math.floor((this.logicalW - 1) / 16) * 16;
    const maxY = Math.floor((this.logicalH - 1) / 16) * 16;
    if (maxX < 32 || maxY < 32) return;

    for (let x = 16; x < maxX; x += 16) {
      this.atlases.drawWorldTile(ctx, 'frame_n', x, 0);
      this.atlases.drawWorldTile(ctx, 'frame_s', x, this.logicalH - 16);
    }
    for (let y = 16; y < maxY; y += 16) {
      this.atlases.drawWorldTile(ctx, 'frame_w', 0, y);
      this.atlases.drawWorldTile(ctx, 'frame_e', this.logicalW - 16, y);
    }
    this.atlases.drawWorldTile(ctx, 'frame_nw', 0, 0);
    this.atlases.drawWorldTile(ctx, 'frame_ne', this.logicalW - 16, 0);
    this.atlases.drawWorldTile(ctx, 'frame_sw', 0, this.logicalH - 16);
    this.atlases.drawWorldTile(ctx, 'frame_se', this.logicalW - 16, this.logicalH - 16);
  }

  private drawMajadroidCoastlineTile(
    ctx: CanvasRenderingContext2D,
    isLand: (x: number, y: number) => boolean,
    tx: number,
    ty: number,
    px: number,
    py: number
  ): void {
    const lN = isLand(tx, ty - 1);
    const lS = isLand(tx, ty + 1);
    const lW = isLand(tx - 1, ty);
    const lE = isLand(tx + 1, ty);

    // Concave inner bays/coves first (exact Majadroid inner_nw/ne/sw/se)
    if (lN && lW) {
      this.atlases.drawWorldTile(ctx, 'mj_inner_nw', px, py);
      return;
    }
    if (lN && lE) {
      this.atlases.drawWorldTile(ctx, 'mj_inner_ne', px, py);
      return;
    }
    if (lS && lW) {
      this.atlases.drawWorldTile(ctx, 'mj_inner_sw', px, py);
      return;
    }
    if (lS && lE) {
      this.atlases.drawWorldTile(ctx, 'mj_inner_se', px, py);
      return;
    }

    // Orthogonal shoreline edges (north beach lip, iconic brown southern cliff, west/east edges)
    if (lN) {
      this.atlases.drawWorldTile(ctx, 'mj_outer_s', px, py);
      return;
    }
    if (lS) {
      this.atlases.drawWorldTile(ctx, 'mj_outer_n', px, py);
      return;
    }
    if (lW) {
      this.atlases.drawWorldTile(ctx, 'mj_outer_e', px, py);
      return;
    }
    if (lE) {
      this.atlases.drawWorldTile(ctx, 'mj_outer_w', px, py);
      return;
    }

    // Convex outer corners
    if (isLand(tx + 1, ty + 1)) this.atlases.drawWorldTile(ctx, 'mj_outer_nw', px, py);
    else if (isLand(tx - 1, ty + 1)) this.atlases.drawWorldTile(ctx, 'mj_outer_ne', px, py);
    else if (isLand(tx + 1, ty - 1)) this.atlases.drawWorldTile(ctx, 'mj_outer_sw', px, py);
    else if (isLand(tx - 1, ty - 1)) this.atlases.drawWorldTile(ctx, 'mj_outer_se', px, py);
  }

  private drawHabitatScene(
    ctx: CanvasRenderingContext2D,
    progress: GameProgress,
    nowMs: number
  ): void {
    const biome = progress.activeBiome;
    const ox = this.islandOx;
    const oy = this.islandOy;
    const land = this.buildIslandMask(progress.islandSeed, biome);
    const isLand = (x: number, y: number): boolean =>
      y >= 0 && y < 11 && x >= 0 && x < 11 ? Boolean(land[y]![x]) : false;

    const windSeq = [0, 1, 2, 1];
    const windIdx = progress.settings.reducedMotion
      ? 1
      : windSeq[Math.floor(nowMs / 420) % windSeq.length]!;

    const propRng = this.seededRand(progress.islandSeed * 3 + 19);

    for (let ty = 0; ty < 11; ty++) {
      for (let tx = 0; tx < 11; tx++) {
        const x = ox + tx * 16;
        const y = oy + ty * 16;

        if (!isLand(tx, ty)) {
          this.drawMajadroidCoastlineTile(ctx, isLand, tx, ty, x, y);
          continue;
        }

        // Check if this land tile is on the island perimeter (touches water orthogonally)
        const wN = !isLand(tx, ty - 1);
        const wS = !isLand(tx, ty + 1);
        const wW = !isLand(tx - 1, ty);
        const wE = !isLand(tx + 1, ty);
        const isPerimeter = wN || wS || wW || wE;

        if (isPerimeter) {
          if (biome === 'desert') {
            this.atlases.drawWorldTile(ctx, 'sand_0', x, y);
          } else {
            let sandTile = 'sand_0';
            if (wN && wW && !wS && !wE) sandTile = 'sand_edge_nw';
            else if (wN && wE && !wS && !wW) sandTile = 'sand_edge_ne';
            else if (wS && wW && !wN && !wE) sandTile = 'sand_edge_sw';
            else if (wS && wE && !wN && !wW) sandTile = 'sand_edge_se';
            else if (wN && !wS && !wW && !wE) sandTile = 'sand_edge_n';
            else if (wS && !wN && !wW && !wE) sandTile = 'sand_edge_s';
            else if (wW && !wN && !wS && !wE) sandTile = 'sand_edge_w';
            else if (wE && !wN && !wS && !wW) sandTile = 'sand_edge_e';
            this.atlases.drawWorldTile(ctx, sandTile, x, y);
          }
          continue;
        }

        // Interior biome ground + nature-only props (zero houses, paths, or fences!)
        const roll = propRng();
        if (biome === 'forest') {
          if (roll < 0.34) {
            // Animated grass gently swaying in the wind
            const localWind = progress.settings.reducedMotion
              ? 1
              : windSeq[(Math.floor(nowMs / 420) + tx + ty) % windSeq.length]!;
            this.atlases.drawWorldTile(ctx, `grass_wind_${localWind}`, x, y);
          } else {
            this.atlases.drawWorldTile(ctx, (tx + ty) % 3 === 0 ? 'grass_1' : 'grass_0', x, y);
          }

          // Keep central 3x3 clearing open for pets; scatter Majadroid pine groves, rocks, bushes & flowers around
          const isCenterClear = tx >= 4 && tx <= 6 && ty >= 4 && ty <= 6;
          if (!isCenterClear) {
            if (roll > 0.78) {
              this.atlases.drawWorldTile(ctx, 'mj_trees', x, y);
            } else if (roll > 0.65) {
              this.atlases.drawWorldTile(ctx, 'mj_rocks', x, y);
            } else if (roll > 0.56) {
              this.atlases.drawWorldTile(ctx, 'bush', x, y);
            } else if (roll > 0.48) {
              this.atlases.drawWorldTile(ctx, 'grass_flower', x, y);
            }
          } else if (tx === 4 && ty === 6 && progress.tasksCompletedTotal >= 1) {
            this.atlases.drawWorldTile(ctx, 'sprout', x, y);
          } else if (tx === 6 && ty === 6 && progress.tasksCompletedTotal >= 3) {
            this.atlases.drawWorldTile(ctx, 'mushroom', x, y);
          }
        } else if (biome === 'water') {
          const isLagoon = tx >= 4 && tx <= 6 && ty >= 4 && ty <= 6;
          if (isLagoon) {
            this.atlases.drawWorldTile(ctx, (tx + ty) % 3 === 0 ? 'lilypad' : 'lagoon_0', x, y);
          } else {
            this.atlases.drawWorldTile(ctx, roll < 0.3 ? `grass_wind_${windIdx}` : 'grass_0', x, y);
            if (roll > 0.72) this.atlases.drawWorldTile(ctx, 'bush', x, y);
            else if (roll > 0.6) this.atlases.drawWorldTile(ctx, 'mj_rocks', x, y);
          }
        } else if (biome === 'desert') {
          const isOasis = tx === 5 && ty === 5;
          this.atlases.drawWorldTile(ctx, isOasis ? 'lagoon_0' : 'sand_0', x, y);
          if (!isOasis && !(tx >= 4 && tx <= 6 && ty >= 4 && ty <= 6)) {
            if (roll > 0.75) this.atlases.drawWorldTile(ctx, 'cactus', x, y);
            else if (roll > 0.62) this.atlases.drawWorldTile(ctx, 'mj_rocks', x, y);
          }
        } else {
          // Lush mountain-rock sanctuary (nature-only, zero artificial structures)
          this.atlases.drawWorldTile(ctx, roll < 0.35 ? `grass_wind_${windIdx}` : 'grass_0', x, y);
          if (!(tx >= 4 && tx <= 6 && ty >= 4 && ty <= 6)) {
            if (roll > 0.72) this.atlases.drawWorldTile(ctx, 'mj_rocks', x, y);
            else if (roll > 0.56) this.atlases.drawWorldTile(ctx, 'mj_trees', x, y);
            else if (roll > 0.46) this.atlases.drawWorldTile(ctx, 'grass_flower', x, y);
          }
        }
      }
    }

    // Shop nature decorations placed softly in the clearing
    if (progress.decorations.includes('decor-flowers')) {
      this.atlases.drawWorldTile(ctx, 'grass_flower', ox + 4 * 16, oy + 5 * 16);
    }
    if (progress.decorations.includes('decor-lantern')) {
      this.atlases.drawWorldTile(ctx, 'lantern_on', ox + 6 * 16, oy + 4 * 16);
    }

    this.drawMapBorderFrame(ctx);
  }

  private drawWorldMap(
    ctx: CanvasRenderingContext2D,
    progress: GameProgress
  ): void {
    const ox = this.islandOx;
    const oy = this.islandOy;

    // Build mini archipelago mask with all 4 islands so Majadroid cliffs & foam wrap each island
    const arch: boolean[][] = Array.from({ length: 11 }, () =>
      Array.from({ length: 11 }, () => false)
    );
    for (const biome of BIOMES) {
      const q = WORLD_QUADRANTS[biome.id];
      for (let dy = 1; dy < q.h - 1; dy++) {
        for (let dx = 1; dx < q.w - 1; dx++) {
          arch[q.ty + dy]![q.tx + dx] = true;
        }
      }
    }
    const isArch = (x: number, y: number): boolean =>
      y >= 0 && y < 11 && x >= 0 && x < 11 ? Boolean(arch[y]![x]) : false;

    for (let ty = 0; ty < 11; ty++) {
      for (let tx = 0; tx < 11; tx++) {
        if (!isArch(tx, ty)) {
          this.drawMajadroidCoastlineTile(ctx, isArch, tx, ty, ox + tx * 16, oy + ty * 16);
        }
      }
    }

    for (const biome of BIOMES) {
      const q = WORLD_QUADRANTS[biome.id];
      const unlocked = progress.unlockedBiomes.includes(biome.id);

      for (let dy = 1; dy < q.h - 1; dy++) {
        for (let dx = 1; dx < q.w - 1; dx++) {
          const px = ox + (q.tx + dx) * 16;
          const py = oy + (q.ty + dy) * 16;
          const baseTile =
            biome.id === 'forest'
              ? 'grass_0'
              : biome.id === 'water'
                ? 'lagoon_0'
                : biome.id === 'desert'
                  ? 'sand_0'
                  : 'grass_1';
          this.atlases.drawWorldTile(ctx, baseTile, px, py);

          if (!unlocked && (dx + dy) % 2 === 0) {
            this.atlases.drawWorldTile(ctx, 'fog_cloud', px, py);
          }
        }
      }

      const cx = ox + (q.tx + 1) * 16 + 8;
      const cy = oy + (q.ty + 1) * 16 + 8;
      if (unlocked) {
        const landmark =
          biome.id === 'forest'
            ? 'mj_trees'
            : biome.id === 'water'
              ? 'lilypad'
              : biome.id === 'desert'
                ? 'cactus'
                : 'mj_rocks';
        this.atlases.drawWorldTile(ctx, landmark, cx, cy);
      } else {
        this.atlases.drawWorldTile(ctx, 'fog_cloud', cx, cy);
        const def = getBiomeDef(biome.id);
        ctx.fillStyle = '#261a26';
        ctx.fillRect(cx - 8, cy + 10, 32, 13);
        ctx.fillStyle = '#f8f4e3';
        ctx.fillRect(cx - 7, cy + 11, 30, 11);
        ctx.fillStyle = '#261a26';
        ctx.font = 'bold 8px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`${def.unlockCost}g`, cx + 8, cy + 19);
      }
    }

    this.drawMapBorderFrame(ctx);
  }

  private drawPets(
    ctx: CanvasRenderingContext2D,
    progress: GameProgress,
    scene: SceneMode,
    nowMs: number
  ): void {
    const visiblePets =
      scene === 'habitat'
        ? progress.pets.filter((p) => p.currentBiome === progress.activeBiome)
        : progress.pets;

    const sorted = [...visiblePets].sort((a, b) => {
      const ay = this.actors.get(a.id)?.y ?? 0;
      const by = this.actors.get(b.id)?.y ?? 0;
      return ay - by;
    });

    for (const pet of sorted) {
      const actor = this.actors.get(pet.id);
      if (!actor) {
        continue;
      }
      const resting = pet.state === 'asleep' || pet.state === 'hibernating';
      const moving = !resting && (Math.abs(actor.vx) > 0.1 || Math.abs(actor.vy) > 0.1);
      const anim: 'idle' | 'walk' | 'sleep' = resting
        ? 'sleep'
        : moving
          ? 'walk'
          : 'idle';

      // Subtle 1px idle breathing bounce + 5px hop when petted (suppressed if reducedMotion)
      let hopY = 0;
      if (!progress.settings.reducedMotion) {
        if (nowMs < actor.hopUntilMs) {
          const phase = (actor.hopUntilMs - nowMs) / 420;
          hopY = -Math.round(Math.sin(phase * Math.PI) * 5);
        } else if (!resting && !moving) {
          hopY = Math.sin(nowMs / 360 + actor.x) > 0.65 ? -1 : 0;
        }
      }

      const drawX = this.islandOx + actor.x;
      const drawY = this.islandOy + actor.y + hopY;

      // Ground shadow
      ctx.fillStyle = 'rgba(38, 26, 38, 0.28)';
      ctx.fillRect(Math.round(drawX + 5), Math.round(this.islandOy + actor.y + 20), 14, 3);

      this.atlases.drawPetFrame(
        ctx,
        pet.species,
        anim,
        progress.settings.reducedMotion ? 0 : nowMs,
        drawX,
        drawY,
        actor.facingLeft
      );

      // Gentle Zzz badge for resting pets
      if (resting) {
        const floatY = progress.settings.reducedMotion
          ? 0
          : Math.round(Math.sin(nowMs / 450) * 2);
        this.atlases.drawWorldTile(ctx, 'fx_zzz', drawX + 12, drawY - 8 + floatY);
      }
    }
  }

  private drawDayNightTint(
    ctx: CanvasRenderingContext2D,
    progress: GameProgress
  ): void {
    const mode = progress.settings.dayNightMode;
    let phase: 'day' | 'dusk' | 'night' = 'day';
    if (mode === 'auto') {
      const hour = new Date().getHours();
      if (hour >= 20 || hour < 6) {
        phase = 'night';
      } else if (hour >= 17 || hour === 6) {
        phase = 'dusk';
      }
    } else {
      phase = mode;
    }

    if (phase === 'dusk') {
      ctx.fillStyle = 'rgba(235, 146, 82, 0.14)';
      ctx.fillRect(0, 0, this.logicalW, this.logicalH);
    } else if (phase === 'night') {
      ctx.fillStyle = 'rgba(28, 36, 82, 0.32)';
      ctx.fillRect(0, 0, this.logicalW, this.logicalH);

      // Soft warm glow if lantern decoration or city biome is visible
      if (
        progress.activeBiome === 'city' ||
        progress.decorations.includes('decor-lantern')
      ) {
        ctx.fillStyle = 'rgba(255, 224, 128, 0.18)';
        ctx.fillRect(this.islandOx + 6 * 16 - 6, this.islandOy + 2 * 16 - 4, 28, 28);
      }
    }
  }

  private drawParticles(ctx: CanvasRenderingContext2D): void {
    for (const p of this.particles) {
      if (!p.active) {
        continue;
      }
      this.atlases.drawWorldTile(ctx, p.sprite, p.x, p.y);
    }

    // Crisp 32-bit GBA outlined floating text popups (+5g, +28 ♥, CHEST!)
    ctx.font = 'bold 8px monospace';
    ctx.textAlign = 'center';
    for (const ft of this.floatingTexts) {
      if (!ft.active) {
        continue;
      }
      const rx = Math.round(ft.x);
      const ry = Math.round(ft.y);
      ctx.fillStyle = '#261a26';
      ctx.fillText(ft.text, rx - 1, ry);
      ctx.fillText(ft.text, rx + 1, ry);
      ctx.fillText(ft.text, rx, ry - 1);
      ctx.fillText(ft.text, rx, ry + 1);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, rx, ry);
    }
  }
}
