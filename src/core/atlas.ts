export interface AtlasRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface AtlasFrameEntry {
  frame: AtlasRect;
}

interface PetsAtlasJson {
  frames: Record<string, AtlasFrameEntry>;
  animations: Record<string, { frames: string[]; fps: number; loop: boolean }>;
}

interface WorldAtlasJson {
  frames: Record<string, AtlasFrameEntry>;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load image: ${src}`));
    img.src = src;
  });
}

export class GameAtlases {
  readonly petsImg: HTMLImageElement;
  readonly petsMeta: PetsAtlasJson;
  readonly worldImg: HTMLImageElement;
  readonly worldMeta: WorldAtlasJson;

  private constructor(
    petsImg: HTMLImageElement,
    petsMeta: PetsAtlasJson,
    worldImg: HTMLImageElement,
    worldMeta: WorldAtlasJson
  ) {
    this.petsImg = petsImg;
    this.petsMeta = petsMeta;
    this.worldImg = worldImg;
    this.worldMeta = worldMeta;
  }

  static async load(): Promise<GameAtlases> {
    const [petsImg, petsResp, worldImg, worldResp] = await Promise.all([
      loadImage('./assets/atlas_pets.png'),
      fetch('./assets/atlas_pets.json'),
      loadImage('./assets/atlas_world.png'),
      fetch('./assets/atlas_world.json'),
    ]);
    if (!petsResp.ok || !worldResp.ok) {
      throw new Error('Failed to load atlas metadata JSON');
    }
    const petsMeta = (await petsResp.json()) as PetsAtlasJson;
    const worldMeta = (await worldResp.json()) as WorldAtlasJson;
    return new GameAtlases(petsImg, petsMeta, worldImg, worldMeta);
  }

  drawWorldTile(
    ctx: CanvasRenderingContext2D,
    name: string,
    dx: number,
    dy: number
  ): void {
    const entry = this.worldMeta.frames[name];
    if (!entry) {
      return;
    }
    const { x, y, w, h } = entry.frame;
    ctx.drawImage(
      this.worldImg,
      x,
      y,
      w,
      h,
      Math.round(dx),
      Math.round(dy),
      w,
      h
    );
  }

  drawPetFrame(
    ctx: CanvasRenderingContext2D,
    species: string,
    anim: 'idle' | 'walk' | 'sleep',
    tickMs: number,
    dx: number,
    dy: number,
    flipX: boolean
  ): void {
    const seq = this.petsMeta.animations[`${species}_${anim}`];
    if (!seq || seq.frames.length === 0) {
      return;
    }
    const frameIdx = Math.floor((tickMs / 1000) * seq.fps) % seq.frames.length;
    const frameKey = seq.frames[frameIdx];
    if (!frameKey) {
      return;
    }
    const entry = this.petsMeta.frames[frameKey];
    if (!entry) {
      return;
    }
    const { x, y, w, h } = entry.frame;
    const ix = Math.round(dx);
    const iy = Math.round(dy);

    if (!flipX) {
      ctx.drawImage(this.petsImg, x, y, w, h, ix, iy, w, h);
      return;
    }

    ctx.save();
    ctx.translate(ix + w, iy);
    ctx.scale(-1, 1);
    ctx.drawImage(this.petsImg, x, y, w, h, 0, 0, w, h);
    ctx.restore();
  }

  createIconCanvas(name: string, scale = 2): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = 16;
    c.height = 16;
    c.style.width = `${16 * scale}px`;
    c.style.height = `${16 * scale}px`;
    c.className = 'pixel-icon';
    const ctx = c.getContext('2d');
    if (ctx) {
      ctx.imageSmoothingEnabled = false;
      this.drawWorldTile(ctx, name, 0, 0);
    }
    return c;
  }

  createPetIconCanvas(species: string, scale = 2): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = 24;
    c.height = 24;
    c.style.width = `${24 * scale}px`;
    c.style.height = `${24 * scale}px`;
    c.className = 'pixel-icon';
    const ctx = c.getContext('2d');
    if (ctx) {
      ctx.imageSmoothingEnabled = false;
      this.drawPetFrame(ctx, species, 'idle', 0, 0, 0, false);
    }
    return c;
  }
}
