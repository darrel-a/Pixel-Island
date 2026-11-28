#!/usr/bin/env python3
"""Offline zero-dependency PNG atlas compiler for Island Pets.

Compiles cohesive 24x24 sprites from `pixel_animals_pack`, generates missing
sleep frames + camel sprite, builds a shared-palette 16x16 FireRed-inspired
world/UI atlas with 1px extruded tile borders, and writes JSON metadata into
`public/assets/`.
"""

from __future__ import annotations

import json
import os
import struct
import zlib
from typing import Dict, List, Optional, Tuple

RGBA = Tuple[int, int, int, int]
RGB = Tuple[int, int, int]

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PACK1_FRAMES = os.path.join(ROOT, "pixel_animals_pack", "frames")
OUT_DIR = os.path.join(ROOT, "public", "assets")

OUTLINE: RGB = (38, 26, 38)
BLACK: RGB = (20, 16, 24)
WHITE: RGB = (255, 255, 255)


# ---------------------------------------------------------------------------
# Pure Python stdlib PNG encoder / decoder (supports color types 0,2,3,4,6)
# ---------------------------------------------------------------------------

def _paeth(a: int, b: int, c: int) -> int:
    p = a + b - c
    pa = abs(p - a)
    pb = abs(p - b)
    pc = abs(p - c)
    if pa <= pb and pa <= pc:
        return a
    if pb <= pc:
        return b
    return c


def read_png(path: str) -> Tuple[int, int, List[List[RGBA]]]:
    with open(path, "rb") as f:
        data = f.read()
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError(f"Invalid PNG signature: {path}")

    pos = 8
    width = height = bit_depth = color_type = 0
    palette: List[RGB] = []
    trns: bytes = b""
    idat = bytearray()

    while pos < len(data):
        length = struct.unpack(">I", data[pos : pos + 4])[0]
        ctype = data[pos + 4 : pos + 8]
        chunk = data[pos + 8 : pos + 8 + length]
        pos += 12 + length
        if ctype == b"IHDR":
            width, height, bit_depth, color_type, comp, filt, inter = struct.unpack(
                ">IIBBBBB", chunk
            )
            if bit_depth != 8 or comp != 0 or filt != 0 or inter != 0:
                raise ValueError(f"Unsupported PNG header in {path}")
        elif ctype == b"PLTE":
            palette = [
                (chunk[i], chunk[i + 1], chunk[i + 2]) for i in range(0, len(chunk), 3)
            ]
        elif ctype == b"tRNS":
            trns = chunk
        elif ctype == b"IDAT":
            idat.extend(chunk)
        elif ctype == b"IEND":
            break

    raw = zlib.decompress(bytes(idat))
    bpp_map = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}
    bpp = bpp_map[color_type]
    stride = width * bpp
    prev = bytearray(stride)
    rows: List[List[RGBA]] = []
    idx = 0

    for _ in range(height):
        ftype = raw[idx]
        idx += 1
        scan = bytearray(raw[idx : idx + stride])
        idx += stride
        recon = bytearray(stride)
        for i in range(stride):
            a = recon[i - bpp] if i >= bpp else 0
            b = prev[i]
            c = prev[i - bpp] if i >= bpp else 0
            x = scan[i]
            if ftype == 0:
                recon[i] = x
            elif ftype == 1:
                recon[i] = (x + a) & 0xFF
            elif ftype == 2:
                recon[i] = (x + b) & 0xFF
            elif ftype == 3:
                recon[i] = (x + ((a + b) >> 1)) & 0xFF
            elif ftype == 4:
                recon[i] = (x + _paeth(a, b, c)) & 0xFF
            else:
                raise ValueError(f"Unsupported PNG filter {ftype}")
        prev = recon

        row: List[RGBA] = []
        if color_type == 6:
            for x in range(0, stride, 4):
                row.append((recon[x], recon[x + 1], recon[x + 2], recon[x + 3]))
        elif color_type == 2:
            for x in range(0, stride, 3):
                row.append((recon[x], recon[x + 1], recon[x + 2], 255))
        elif color_type == 3:
            for x in range(stride):
                pi = recon[x]
                r, g, b = palette[pi]
                a = trns[pi] if pi < len(trns) else 255
                row.append((r, g, b, a))
        elif color_type == 4:
            for x in range(0, stride, 2):
                v = recon[x]
                row.append((v, v, v, recon[x + 1]))
        elif color_type == 0:
            for x in range(stride):
                v = recon[x]
                row.append((v, v, v, 255))
        rows.append(row)

    return width, height, rows


def _png_chunk(tag: bytes, payload: bytes) -> bytes:
    crc = zlib.crc32(tag + payload) & 0xFFFFFFFF
    return struct.pack(">I", len(payload)) + tag + payload + struct.pack(">I", crc)


def write_png(path: str, width: int, height: int, rows: List[List[RGBA]]) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    raw = bytearray()
    for y in range(height):
        raw.append(0)
        for r, g, b, a in rows[y]:
            raw.extend((r, g, b, a))
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    idat = zlib.compress(bytes(raw), 9)
    png = (
        b"\x89PNG\r\n\x1a\n"
        + _png_chunk(b"IHDR", ihdr)
        + _png_chunk(b"IDAT", idat)
        + _png_chunk(b"IEND", b"")
    )
    with open(path, "wb") as f:
        f.write(png)


# ---------------------------------------------------------------------------
# 24x24 Canvas helper matching make_animals.py style + sleep synthesis
# ---------------------------------------------------------------------------

def blank_grid(w: int, h: int, fill: RGBA = (0, 0, 0, 0)) -> List[List[RGBA]]:
    return [[fill for _ in range(w)] for _ in range(h)]


class Sprite24:
    def __init__(self) -> None:
        self.g: List[List[Optional[RGB]]] = [[None] * 24 for _ in range(24)]
        self.dets: List[Tuple[int, int, RGB]] = []

    def px(self, x: float, y: float, c: RGB) -> None:
        ix, iy = int(round(x)), int(round(y))
        if 0 <= ix < 24 and 0 <= iy < 24:
            self.g[iy][ix] = c

    def rect(self, x0: float, y0: float, x1: float, y1: float, c: RGB) -> None:
        for y in range(int(y0), int(y1) + 1):
            for x in range(int(x0), int(x1) + 1):
                self.px(x, y, c)

    def ell(self, cx: float, cy: float, rx: float, ry: float, c: RGB) -> None:
        for y in range(24):
            for x in range(24):
                if ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1.0:
                    self.px(x, y, c)

    def tri(self, a: Tuple[float, float], b: Tuple[float, float], d: Tuple[float, float], c: RGB) -> None:
        def s(p1: Tuple[float, float], p2: Tuple[float, float], p3: Tuple[float, float]) -> float:
            return (p1[0] - p3[0]) * (p2[1] - p3[1]) - (p2[0] - p3[0]) * (p1[1] - p3[1])
        for y in range(24):
            for x in range(24):
                p = (float(x), float(y))
                d1, d2, d3 = s(p, a, b), s(p, b, d), s(p, d, a)
                neg = d1 < 0 or d2 < 0 or d3 < 0
                pos = d1 > 0 or d2 > 0 or d3 > 0
                if not (neg and pos):
                    self.px(x, y, c)

    def det(self, x: float, y: float, c: RGB) -> None:
        self.dets.append((int(round(x)), int(round(y)), c))

    def render(self) -> List[List[RGBA]]:
        g = self.g
        out: List[List[Optional[RGB]]] = [[None] * 24 for _ in range(24)]

        def at(x: int, y: int) -> Optional[RGB]:
            return g[y][x] if 0 <= x < 24 and 0 <= y < 24 else None

        for y in range(24):
            for x in range(24):
                c = g[y][x]
                if c is None:
                    continue
                if at(x, y + 1) is None:
                    c = (int(c[0] * 0.74), int(c[1] * 0.74), int(c[2] * 0.74))
                elif at(x, y - 1) is None:
                    c = (
                        min(255, int(c[0] * 1.1 + 10)),
                        min(255, int(c[1] * 1.1 + 10)),
                        min(255, int(c[2] * 1.1 + 10)),
                    )
                out[y][x] = c

        for y in range(24):
            for x in range(24):
                if out[y][x] is None and any(
                    at(x + dx, y + dy) is not None
                    for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))
                ):
                    out[y][x] = OUTLINE

        for x, y, c in self.dets:
            if 0 <= x < 24 and 0 <= y < 24 and out[y][x] is not None:
                out[y][x] = c

        res = blank_grid(24, 24)
        for y in range(24):
            for x in range(24):
                c = out[y][x]
                if c is not None:
                    res[y][x] = (c[0], c[1], c[2], 255)
        return res


def draw_camel(dy: int, lp: int) -> List[List[RGBA]]:
    """Cohesive 24x24 camel matching pixel_animals_pack outline & shading."""
    sand: RGB = (224, 174, 102)
    dark: RGB = (176, 124, 64)
    muzzle: RGB = (242, 206, 148)
    s = Sprite24()
    # Legs
    s.rect(6 - lp, 17, 7 - lp, 21, dark)
    s.rect(14 + lp, 17, 15 + lp, 21, dark)
    s.rect(8 + lp, 17, 9 + lp, 21, sand)
    s.rect(12 - lp, 17, 13 - lp, 21, sand)
    # Tail
    s.rect(3, 14 + dy, 4, 17 + dy, dark)
    # Body + gentle single hump
    s.ell(10, 14 + dy, 6, 3.8, sand)
    s.ell(10, 10 + dy, 3.3, 3.0, sand)
    # Neck & head
    s.rect(15, 9 + dy, 17, 14 + dy, sand)
    s.ell(18, 8 + dy, 3.5, 2.5, sand)
    s.rect(20, 8 + dy, 22, 9 + dy, muzzle)
    # Ears
    s.px(16, 5 + dy, dark)
    s.px(18, 5 + dy, dark)
    # Eye + nostril
    s.det(19, 7 + dy, BLACK)
    s.det(22, 8 + dy, dark)
    return s.render()


def make_sleep_frame(base: List[List[RGBA]], breathe_dy: int) -> List[List[RGBA]]:
    """Convert an idle_0 24x24 sprite into a restful sleeping pose."""
    res = blank_grid(24, 24)
    # Find lowest opaque row so sprite sits grounded
    max_y = 0
    for y in range(24):
        for x in range(24):
            if base[y][x][3] > 0:
                max_y = max(max_y, y)

    # Gently settle sprite downward by 2px (resting) and compress legs slightly
    y_shift = min(2, 22 - max_y)
    for y in range(24):
        src_y = y - y_shift
        if src_y < 0 or src_y >= 24:
            continue
        # Subtle breathing lift on upper chest during sleep_1
        if breathe_dy and 8 <= y <= 16:
            src_y = max(0, src_y - breathe_dy)
        for x in range(24):
            px = base[src_y][x]
            if px[3] == 0:
                continue
            r, g, b, _ = px
            # Softly close eye pixels in the upper head region (white sclera / black pupil / colored iris)
            is_eye_pixel = (
                (r, g, b) == BLACK
                or (r, g, b) == (90, 200, 90)
                or (r, g, b) == (255, 80, 80)
                or ((r, g, b) == WHITE and y <= 11 + y_shift and 8 <= x <= 19)
            )
            if y <= 14 + y_shift and is_eye_pixel and x < 21:
                # Only close upper eye row so lower mouth/cheek stays warm
                res[y][x] = (OUTLINE[0], OUTLINE[1], OUTLINE[2], 255)
                continue
            res[y][x] = px
    return res


def blit_extruded(
    atlas: List[List[RGBA]],
    tile: List[List[RGBA]],
    ox: int,
    oy: int,
) -> None:
    """Copy a (w x h) sprite at (ox+1, oy+1) with a 1px duplicated outer border."""
    h = len(tile)
    w = len(tile[0])
    for y in range(h):
        for x in range(w):
            atlas[oy + 1 + y][ox + 1 + x] = tile[y][x]
    # Top & bottom extrusion
    for x in range(w):
        atlas[oy][ox + 1 + x] = tile[0][x]
        atlas[oy + h + 1][ox + 1 + x] = tile[h - 1][x]
    # Left & right extrusion
    for y in range(h):
        atlas[oy + 1 + y][ox] = tile[y][0]
        atlas[oy + 1 + y][ox + w + 1] = tile[y][w - 1]
    # Corners
    atlas[oy][ox] = tile[0][0]
    atlas[oy][ox + w + 1] = tile[0][w - 1]
    atlas[oy + h + 1][ox] = tile[h - 1][0]
    atlas[oy + h + 1][ox + w + 1] = tile[h - 1][w - 1]


def build_pets_atlas() -> None:
    species_list = [
        "bunny",
        "fox",
        "frog",
        "duck",
        "pig",
        "cat",
        "penguin",
        "turtle",
        "bat",
        "chicken",
        "camel",
    ]
    anims = [
        ("idle", 2, 3),
        ("walk", 4, 8),
        ("sleep", 2, 2),
    ]
    cols = 8  # idle_0..1, walk_0..3, sleep_0..1
    rows_n = len(species_list)
    cell = 26  # 24 + 2px extrusion
    atlas_w = cols * cell
    atlas_h = rows_n * cell
    sheet = blank_grid(atlas_w, atlas_h)

    frames_meta: Dict[str, Dict[str, object]] = {}
    anims_meta: Dict[str, Dict[str, object]] = {}

    for r, sp in enumerate(species_list):
        col = 0
        idle0: Optional[List[List[RGBA]]] = None
        for anim_name, count, fps in anims:
            seq_names: List[str] = []
            for idx in range(count):
                fname = f"{sp}_{anim_name}_{idx}"
                if sp == "camel":
                    if anim_name == "idle":
                        tile = draw_camel(idx, 0)
                    elif anim_name == "walk":
                        lp_seq = [0, 1, 0, -1]
                        tile = draw_camel(idx % 2, lp_seq[idx])
                    else:
                        assert idle0 is not None
                        tile = make_sleep_frame(idle0, idx)
                else:
                    if anim_name in ("idle", "walk"):
                        _, _, tile = read_png(os.path.join(PACK1_FRAMES, f"{fname}.png"))
                    else:
                        assert idle0 is not None
                        tile = make_sleep_frame(idle0, idx)
                if anim_name == "idle" and idx == 0:
                    idle0 = tile
                ox = col * cell
                oy = r * cell
                blit_extruded(sheet, tile, ox, oy)
                frames_meta[fname] = {
                    "frame": {"x": ox + 1, "y": oy + 1, "w": 24, "h": 24},
                    "sourceSize": {"w": 24, "h": 24},
                }
                seq_names.append(fname)
                col += 1
            anims_meta[f"{sp}_{anim_name}"] = {
                "frames": seq_names,
                "fps": fps,
                "loop": True,
            }

    write_png(os.path.join(OUT_DIR, "atlas_pets.png"), atlas_w, atlas_h, sheet)
    with open(os.path.join(OUT_DIR, "atlas_pets.json"), "w", encoding="utf-8") as f:
        json.dump(
            {
                "meta": {
                    "image": "atlas_pets.png",
                    "size": {"w": atlas_w, "h": atlas_h},
                    "frameSize": {"w": 24, "h": 24},
                    "extrusion": 1,
                    "license": "CC0",
                },
                "frames": frames_meta,
                "animations": anims_meta,
            },
            f,
            indent=2,
        )


# ---------------------------------------------------------------------------
# 16x16 FireRed-inspired shared-palette terrain & icon generator
# ---------------------------------------------------------------------------

def tile_blank() -> List[List[RGBA]]:
    return blank_grid(16, 16)


def fill_solid(c: RGB) -> List[List[RGBA]]:
    return [[(c[0], c[1], c[2], 255) for _ in range(16)] for _ in range(16)]


def set_px(t: List[List[RGBA]], x: int, y: int, c: RGB) -> None:
    if 0 <= x < 16 and 0 <= y < 16:
        t[y][x] = (c[0], c[1], c[2], 255)


def draw_rect_t(t: List[List[RGBA]], x0: int, y0: int, x1: int, y1: int, c: RGB) -> None:
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1):
            set_px(t, x, y, c)


MAJADROID_TILEMAP = os.path.join(
    ROOT, "sprite sheets", "Tiny-Islands-by-Majadroid", "tilemap.png"
)


def slice_16(sheet: List[List[RGBA]], col: int, row: int) -> List[List[RGBA]]:
    ox, oy = col * 16, row * 16
    return [[sheet[oy + y][ox + x] for x in range(16)] for y in range(16)]


def tint_grass_to_sand(tile: List[List[RGBA]]) -> List[List[RGBA]]:
    """Recolor Majadroid green lip pixels on coastline tiles into warm golden beach sand
    while preserving exact Majadroid ocean, scalloped white foam, and southern brown cliffs."""
    out = [row[:] for row in tile]
    for y in range(16):
        for x in range(16):
            r, g, b, a = out[y][x]
            if a == 0:
                continue
            if (r, g, b) == (50, 140, 25):
                out[y][x] = (238, 212, 134, a)
            elif (r, g, b) == (75, 105, 47):
                out[y][x] = (204, 174, 96, a)
    return out


def draw_world_tiles() -> Dict[str, List[List[RGBA]]]:
    tiles: Dict[str, List[List[RGBA]]] = {}

    _, _, mj = read_png(MAJADROID_TILEMAP)

    # Exact Tiny-Islands-by-Majadroid palette
    G_DARK: RGB = (34, 104, 18)
    G_SHADE: RGB = (38, 118, 20)
    G_BASE: RGB = (50, 140, 25)
    G_HI: RGB = (82, 174, 46)
    G_BRIGHT: RGB = (118, 204, 72)

    S_SHADE: RGB = (204, 174, 96)
    S_BASE: RGB = (238, 212, 134)
    S_HI: RGB = (252, 234, 168)

    L_BASE: RGB = (76, 196, 210)
    L_HI: RGB = (164, 238, 244)
    D_BASE: RGB = (182, 136, 84)
    D_HI: RGB = (214, 170, 114)
    C_SHADE: RGB = (118, 114, 138)
    C_BASE: RGB = (166, 162, 182)
    C_HI: RGB = (210, 206, 222)

    # 1. Exact Majadroid azure ocean & animated wave tiles
    tiles["water_plain"] = slice_16(mj, 3, 2)
    for i in range(5):
        tiles[f"wave_{i}"] = slice_16(mj, 4 + i, 2)
        tiles[f"wave_ov_{i}"] = slice_16(mj, 4 + i, 3)

    # 2. Exact Majadroid coastline auto-tiles (sand-rimmed lip + authentic cliffs & foam)
    tiles["mj_outer_nw"] = tint_grass_to_sand(slice_16(mj, 0, 0))
    tiles["mj_outer_n"] = tint_grass_to_sand(slice_16(mj, 1, 0))
    tiles["mj_outer_ne"] = tint_grass_to_sand(slice_16(mj, 2, 0))
    tiles["mj_outer_w"] = tint_grass_to_sand(slice_16(mj, 0, 1))
    tiles["mj_outer_e"] = tint_grass_to_sand(slice_16(mj, 2, 1))
    tiles["mj_outer_sw"] = tint_grass_to_sand(slice_16(mj, 0, 2))
    tiles["mj_outer_s"] = tint_grass_to_sand(slice_16(mj, 1, 2))
    tiles["mj_outer_se"] = tint_grass_to_sand(slice_16(mj, 2, 2))

    tiles["mj_inner_nw"] = tint_grass_to_sand(slice_16(mj, 3, 0))
    tiles["mj_inner_ne"] = tint_grass_to_sand(slice_16(mj, 4, 0))
    tiles["mj_inner_sw"] = tint_grass_to_sand(slice_16(mj, 3, 1))
    tiles["mj_inner_se"] = tint_grass_to_sand(slice_16(mj, 4, 1))

    # 3. Exact Majadroid braided gold/wood border frame (sample-scene.png viewport frame)
    tiles["frame_nw"] = slice_16(mj, 11, 1)
    tiles["frame_n"] = slice_16(mj, 12, 1)
    tiles["frame_ne"] = slice_16(mj, 13, 1)
    tiles["frame_w"] = slice_16(mj, 11, 2)
    tiles["frame_e"] = slice_16(mj, 13, 2)
    tiles["frame_sw"] = slice_16(mj, 11, 3)
    tiles["frame_s"] = slice_16(mj, 12, 3)
    tiles["frame_se"] = slice_16(mj, 13, 3)

    # 4. Exact Majadroid nature overlays (pine groves, craggy rocks) & sailing ships
    tiles["mj_trees"] = slice_16(mj, 5, 1)
    tiles["mj_rocks"] = slice_16(mj, 6, 1)
    tiles["ship_e"] = slice_16(mj, 0, 9)
    tiles["ship_se"] = slice_16(mj, 1, 9)
    tiles["ship_w"] = slice_16(mj, 4, 9)
    tiles["ship_sw"] = slice_16(mj, 5, 9)

    # 5. Exact Majadroid grass + subtle texture + animated wind-swaying grass
    tiles["grass_0"] = slice_16(mj, 1, 1)

    g1 = slice_16(mj, 1, 1)
    for bx, by in ((3, 5), (11, 11), (12, 3)):
        set_px(g1, bx, by, G_DARK)
        set_px(g1, bx + 1, max(0, by - 1), G_HI)
    tiles["grass_1"] = g1

    for w_idx, lean in enumerate((-1, 0, 1)):
        wg = slice_16(mj, 1, 1)
        for gy in (2, 9):
            for gx in (2, 7, 11):
                set_px(wg, gx, gy + 4, G_DARK)
                set_px(wg, gx + 1, gy + 4, G_DARK)
                set_px(wg, gx + 2, gy + 4, G_DARK)
                set_px(wg, gx + lean, gy + 2, G_HI)
                set_px(wg, gx + 1 + lean, gy + 3, G_DARK)
                set_px(wg, gx + 1 + lean, gy + 2, G_HI)
                set_px(wg, gx + 2 + lean, gy + 2, G_HI)
                set_px(wg, gx + 1 + lean, gy + 1, G_BRIGHT)
                if lean != 0:
                    set_px(wg, gx + 1 + lean * 2, gy, G_BRIGHT)
                else:
                    set_px(wg, gx + 1, gy, G_BRIGHT)
        tiles[f"grass_wind_{w_idx}"] = wg

    # Wildflowers on exact Majadroid grass
    gf = slice_16(mj, 1, 1)
    for fx, fy, pet in ((4, 5, (248, 108, 86)), (11, 10, (252, 224, 96))):
        set_px(gf, fx, fy + 1, G_DARK)
        set_px(gf, fx - 1, fy, pet)
        set_px(gf, fx + 1, fy, pet)
        set_px(gf, fx, fy - 1, pet)
        set_px(gf, fx, fy, (255, 248, 220))
    tiles["grass_flower"] = gf

    # Golden sand beach base tile (for island perimeter strip & desert biome)
    sd = fill_solid(S_BASE)
    for x, y in ((3, 3), (11, 5), (6, 12), (13, 11)):
        set_px(sd, x, y, S_SHADE)
        set_px(sd, min(15, x + 1), max(0, y - 1), S_HI)
    tiles["sand_0"] = sd

    # Soft rounded grass-over-sand edge overlays for inner meadow meeting sand perimeter
    def make_sand_in_edge(n: bool, s: bool, w: bool, e: bool) -> List[List[RGBA]]:
        bt = [row[:] for row in sd]
        for y in range(16):
            for x in range(16):
                # Keep outer 5px facing water as golden sand; interior turns lush Majadroid grass
                in_sand = (n and y < 6) or (s and y > 9) or (w and x < 6) or (e and x > 9)
                if not in_sand:
                    # Organic wavy grass border
                    wobble = 1 if (x + y) % 3 == 0 else 0
                    near = (
                        (n and y == 6 + wobble)
                        or (s and y == 9 - wobble)
                        or (w and x == 6 + wobble)
                        or (e and x == 9 - wobble)
                    )
                    set_px(bt, x, y, G_DARK if near else G_BASE)
        return bt

    tiles["sand_edge_n"] = make_sand_in_edge(True, False, False, False)
    tiles["sand_edge_s"] = make_sand_in_edge(False, True, False, False)
    tiles["sand_edge_w"] = make_sand_in_edge(False, False, True, False)
    tiles["sand_edge_e"] = make_sand_in_edge(False, False, False, True)
    tiles["sand_edge_nw"] = make_sand_in_edge(True, False, True, False)
    tiles["sand_edge_ne"] = make_sand_in_edge(True, False, False, True)
    tiles["sand_edge_sw"] = make_sand_in_edge(False, True, True, False)
    tiles["sand_edge_se"] = make_sand_in_edge(False, True, False, True)

    # 6. Pixelated UI Icons (Exact Majadroid Gold Coin centered + Chest + Shop + Gear + Tasks)
    raw_coin = slice_16(mj, 7, 4)
    coin_pts = [(x, y, raw_coin[y][x]) for y in range(16) for x in range(16) if raw_coin[y][x][3] > 0]
    if coin_pts:
        xs = [p[0] for p in coin_pts]
        ys = [p[1] for p in coin_pts]
        dx = (16 - (max(xs) - min(xs) + 1)) // 2 - min(xs)
        dy = (16 - (max(ys) - min(ys) + 1)) // 2 - min(ys)
        cc = tile_blank()
        for x, y, rgba in coin_pts:
            if 0 <= x + dx < 16 and 0 <= y + dy < 16:
                cc[y + dy][x + dx] = rgba
        tiles["icon_coin"] = cc
    else:
        tiles["icon_coin"] = raw_coin

    # Pixelated Wooden Storage Chest
    ch = tile_blank()
    draw_rect_t(ch, 2, 3, 13, 13, OUTLINE)
    draw_rect_t(ch, 3, 4, 12, 7, (196, 128, 64))
    draw_rect_t(ch, 3, 4, 12, 5, (226, 166, 92))
    draw_rect_t(ch, 3, 8, 12, 12, (154, 96, 48))
    draw_rect_t(ch, 2, 8, 13, 8, OUTLINE)
    draw_rect_t(ch, 6, 7, 9, 10, (248, 212, 72))
    set_px(ch, 7, 8, OUTLINE)
    set_px(ch, 8, 8, OUTLINE)
    tiles["icon_chest"] = ch

    # Pixelated Shop Awning Icon
    sh = tile_blank()
    draw_rect_t(sh, 1, 2, 14, 14, OUTLINE)
    for sx in range(2, 14):
        col = (224, 72, 64) if ((sx - 2) // 2) % 2 == 0 else (248, 244, 232)
        draw_rect_t(sh, sx, 3, sx, 6, col)
    draw_rect_t(sh, 2, 7, 13, 7, OUTLINE)
    draw_rect_t(sh, 2, 8, 13, 13, (244, 232, 200))
    draw_rect_t(sh, 4, 9, 7, 12, (112, 190, 238))
    draw_rect_t(sh, 9, 9, 12, 13, (148, 92, 56))
    tiles["icon_shop"] = sh

    # Pixelated Gear Icon
    gr = tile_blank()
    for tx, ty in (
        (7, 1), (8, 1), (7, 14), (8, 14), (1, 7), (1, 8), (14, 7), (14, 8),
        (3, 3), (12, 3), (3, 12), (12, 12),
    ):
        draw_rect_t(gr, max(1, tx - 1), max(1, ty - 1), min(14, tx + 1), min(14, ty + 1), OUTLINE)
    for y in range(3, 13):
        for x in range(3, 13):
            d = (x - 7.5) ** 2 + (y - 7.5) ** 2
            if 5.0 <= d <= 22.0:
                set_px(gr, x, y, (214, 220, 230) if x + y < 14 else (142, 150, 168))
            elif d < 5.0:
                set_px(gr, x, y, OUTLINE if d >= 2.2 else (248, 244, 227))
    tiles["icon_gear"] = gr

    # Tasks Checklist Icon
    tk = tile_blank()
    draw_rect_t(tk, 3, 2, 12, 14, OUTLINE)
    draw_rect_t(tk, 4, 3, 11, 13, (248, 244, 227))
    draw_rect_t(tk, 6, 1, 9, 3, (158, 104, 62))
    draw_rect_t(tk, 5, 6, 10, 6, (72, 168, 84))
    draw_rect_t(tk, 5, 9, 10, 9, (72, 168, 84))
    draw_rect_t(tk, 5, 12, 9, 12, (120, 114, 136))
    tiles["icon_tasks"] = tk

    # Open Treasure Chest Icon (for chest burst & opened state)
    co = tile_blank()
    draw_rect_t(co, 2, 1, 13, 6, OUTLINE)
    draw_rect_t(co, 3, 2, 12, 5, (196, 128, 64))
    draw_rect_t(co, 3, 2, 12, 3, (226, 166, 92))
    draw_rect_t(co, 2, 7, 13, 14, OUTLINE)
    draw_rect_t(co, 3, 8, 12, 13, (154, 96, 48))
    draw_rect_t(co, 4, 6, 11, 8, (255, 228, 96))  # Golden treasure glow
    set_px(co, 7, 5, WHITE)
    set_px(co, 9, 6, WHITE)
    tiles["icon_chest_open"] = co

    # Pixelated Sound On / Off Icons
    son = tile_blank()
    draw_rect_t(son, 2, 6, 5, 10, OUTLINE)
    draw_rect_t(son, 3, 7, 5, 9, (214, 220, 230))
    for i in range(4):
        draw_rect_t(son, 6 + i, max(3, 6 - i), 6 + i, min(13, 10 + i), OUTLINE)
        if i < 3:
            draw_rect_t(son, 6 + i, max(4, 7 - i), 6 + i, min(12, 9 + i), (180, 190, 206))
    draw_rect_t(son, 11, 6, 11, 10, (72, 168, 84))
    draw_rect_t(son, 13, 4, 13, 12, (72, 168, 84))
    tiles["icon_sound_on"] = son

    soff = tile_blank()
    draw_rect_t(soff, 2, 6, 5, 10, OUTLINE)
    draw_rect_t(soff, 3, 7, 5, 9, (170, 174, 186))
    for i in range(4):
        draw_rect_t(soff, 6 + i, max(3, 6 - i), 6 + i, min(13, 10 + i), OUTLINE)
        if i < 3:
            draw_rect_t(soff, 6 + i, max(4, 7 - i), 6 + i, min(12, 9 + i), (146, 150, 164))
    for d in range(5):
        set_px(soff, 10 + d, 6 + d, (216, 72, 72))
        set_px(soff, 14 - d, 6 + d, (216, 72, 72))
    tiles["icon_sound_off"] = soff

    # Dedicated Food Icons: Warm Biscuit & Honey Cake
    fb = tile_blank()
    for y in range(3, 13):
        for x in range(3, 13):
            d = (x - 7.5) ** 2 + (y - 7.5) ** 2
            if d <= 20.0:
                set_px(fb, x, y, (232, 184, 112) if x + y < 16 else (196, 142, 78))
            elif d <= 28.0:
                set_px(fb, x, y, OUTLINE)
    for cx, cy in ((6, 6), (9, 7), (7, 10), (10, 9)):
        set_px(fb, cx, cy, (112, 68, 42))
    tiles["food_biscuit"] = fb

    fh = tile_blank()
    draw_rect_t(fh, 3, 6, 12, 13, OUTLINE)
    draw_rect_t(fh, 4, 7, 11, 12, (242, 198, 96))
    draw_rect_t(fh, 4, 10, 11, 12, (216, 156, 60))
    draw_rect_t(fh, 3, 4, 12, 7, OUTLINE)
    draw_rect_t(fh, 4, 5, 11, 6, (255, 224, 96))
    set_px(fh, 5, 7, (255, 224, 96))
    set_px(fh, 9, 8, (255, 224, 96))
    draw_rect_t(fh, 7, 2, 8, 4, (232, 76, 86))  # Berry on top
    tiles["food_honey"] = fh

    # Cozy Nature Bush (matched to Majadroid grass palette)
    bu = tile_blank()
    for y in range(4, 15):
        for x in range(2, 14):
            dx, dy = (x - 7.5) / 5.5, (y - 9.5) / 4.2
            d = dx * dx + dy * dy
            if d <= 1.0:
                c = G_DARK if dy > 0.25 else (62, 156, 36)
                if dx + dy < -0.3:
                    c = G_BRIGHT
                set_px(bu, x, y, c)
            elif d <= 1.3:
                set_px(bu, x, y, (24, 66, 16))
    set_px(bu, 5, 8, (242, 86, 56))
    set_px(bu, 10, 10, (242, 86, 56))
    tiles["bush"] = bu

    # Mushroom / Sprout (island growth)
    mu = tile_blank()
    draw_rect_t(mu, 6, 9, 9, 13, (238, 228, 208))
    draw_rect_t(mu, 4, 4, 11, 8, (216, 76, 82))
    draw_rect_t(mu, 5, 3, 10, 4, (238, 106, 102))
    set_px(mu, 6, 6, WHITE)
    set_px(mu, 9, 5, WHITE)
    draw_rect_t(mu, 5, 14, 10, 14, OUTLINE)
    tiles["mushroom"] = mu

    sp = tile_blank()
    draw_rect_t(sp, 7, 9, 8, 13, G_DARK)
    draw_rect_t(sp, 4, 7, 7, 9, G_BRIGHT)
    draw_rect_t(sp, 8, 6, 11, 8, G_BRIGHT)
    tiles["sprout"] = sp

    # Lagoon tiles
    l0 = fill_solid(L_BASE)
    for wx, wy in ((3, 4), (9, 10)):
        draw_rect_t(l0, wx, wy, wx + 3, wy, L_HI)
    tiles["lagoon_0"] = l0

    lily = fill_solid(L_BASE)
    for y in range(4, 12):
        for x in range(4, 12):
            if (x - 7.5) ** 2 + (y - 7.5) ** 2 <= 14:
                set_px(lily, x, y, G_BASE)
    set_px(lily, 7, 6, (248, 152, 184))
    set_px(lily, 8, 6, (254, 218, 120))
    tiles["lilypad"] = lily

    dock = fill_solid(D_BASE)
    for y in (3, 7, 11, 15):
        draw_rect_t(dock, 0, y, 15, y, (112, 74, 44))
    draw_rect_t(dock, 2, 0, 2, 15, D_HI)
    tiles["dock"] = dock

    cac = tile_blank()
    draw_rect_t(cac, 6, 2, 9, 14, (68, 156, 78))
    draw_rect_t(cac, 7, 2, 7, 14, (112, 198, 102))
    draw_rect_t(cac, 3, 6, 5, 9, (68, 156, 78))
    draw_rect_t(cac, 10, 5, 12, 8, (68, 156, 78))
    draw_rect_t(cac, 6, 14, 9, 14, OUTLINE)
    tiles["cactus"] = cac

    # City tiles
    cb = fill_solid(C_BASE)
    for y in (0, 8):
        draw_rect_t(cb, 0, y, 15, y, C_SHADE)
    for x, y in ((7, 1), (7, 7), (3, 9), (12, 9)):
        draw_rect_t(cb, x, y, x, y + 6, C_SHADE)
    set_px(cb, 2, 2, C_HI)
    set_px(cb, 10, 10, C_HI)
    tiles["cobble_0"] = cb

    lan = tile_blank()
    draw_rect_t(lan, 7, 7, 8, 14, OUTLINE)
    draw_rect_t(lan, 5, 2, 10, 6, (72, 66, 86))
    draw_rect_t(lan, 6, 3, 9, 5, (254, 214, 104))
    tiles["lantern_on"] = lan

    # Fog cloud (locked biome overlay)
    fg = tile_blank()
    for y in range(2, 14):
        for x in range(1, 15):
            if ((x - 7.5) / 6.5) ** 2 + ((y - 8) / 4.5) ** 2 <= 1.0:
                c = (232, 236, 244) if y < 9 else (200, 210, 224)
                set_px(fg, x, y, c)
    tiles["fog_cloud"] = fg

    # ------------------------------------------------------------------
    # Colour-blind-safe Token & Care Icons (distinct silhouettes!)
    # ------------------------------------------------------------------
    # Small Token: Crisp Leaf Badge
    ts = tile_blank()
    leaf_shape = [
        "........xxxx....",
        "......xxLLLLx...",
        ".....xLLBBBBBx..",
        "....xLLBBBBSSx..",
        "...xLLBBBSSSx...",
        "...xLBBBSSSx....",
        "..xLLBBSSSx.....",
        "..xLBBSSSx......",
        "...xBBSSx.......",
        "...xBxx.........",
        "..xx............",
        ".x..............",
    ]
    for ry, row_str in enumerate(leaf_shape):
        for rx, ch in enumerate(row_str):
            if ch == "x":
                set_px(ts, rx + 1, ry + 2, OUTLINE)
            elif ch == "L":
                set_px(ts, rx + 1, ry + 2, G_HI)
            elif ch == "B":
                set_px(ts, rx + 1, ry + 2, G_BASE)
            elif ch == "S":
                set_px(ts, rx + 1, ry + 2, G_SHADE)
    tiles["token_small"] = ts

    # Medium Token: Seashell Medallion
    tm = tile_blank()
    for y in range(4, 13):
        for x in range(2, 14):
            if ((x - 7.5) / 5.5) ** 2 + ((y - 8.5) / 4.2) ** 2 <= 1.0:
                c = (242, 148, 114) if (x % 2 == 0) else (252, 204, 162)
                set_px(tm, x, y, c)
    draw_rect_t(tm, 5, 13, 10, 14, (206, 106, 84))
    tiles["token_medium"] = tm

    # Big Token: Golden 4-Point Star Gem
    tb_icon = tile_blank()
    for y in range(1, 15):
        for x in range(1, 15):
            if abs(x - 7.5) + abs(y - 7.5) <= 6.2 or (abs(x - 7.5) <= 2 and abs(y - 7.5) <= 6.5) or (abs(y - 7.5) <= 2 and abs(x - 7.5) <= 6.5):
                c = (254, 234, 116) if x + y < 14 else (238, 174, 48)
                set_px(tb_icon, x, y, c)
    set_px(tb_icon, 6, 5, WHITE)
    tiles["token_big"] = tb_icon

    # Food: Berry
    fb = tile_blank()
    for y in range(5, 14):
        for x in range(4, 12):
            if (x - 7.5) ** 2 + (y - 9.0) ** 2 <= 14:
                set_px(fb, x, y, (218, 66, 96) if x + y > 15 else (246, 112, 134))
    draw_rect_t(fb, 6, 3, 9, 4, G_BASE)
    set_px(fb, 6, 7, WHITE)
    tiles["food_berry"] = fb

    # Toy: Yarn ball
    ty = tile_blank()
    for y in range(4, 13):
        for x in range(3, 13):
            if (x - 7.5) ** 2 + (y - 8.0) ** 2 <= 18:
                set_px(ty, x, y, (114, 184, 242) if (x + y) % 3 else (74, 138, 204))
    draw_rect_t(ty, 11, 12, 14, 13, (114, 184, 242))
    tiles["toy_yarn"] = ty

    # Heart & Zzz particles
    ht = tile_blank()
    heart_pts = [
        "....xx....xx....",
        "...xxxx..xxxx...",
        "..xxxxxxxxxxxx..",
        "..xxxxxxxxxxxx..",
        "...xxxxxxxxxx...",
        "....xxxxxxxx....",
        ".....xxxxxx.....",
        "......xxxx......",
        ".......xx.......",
    ]
    for ry, line in enumerate(heart_pts):
        for rx, ch in enumerate(line):
            if ch == "x":
                set_px(ht, rx, ry + 3, (242, 86, 114))
    set_px(ht, 4, 5, WHITE)
    tiles["fx_heart"] = ht

    zz = tile_blank()
    z_grid = [
        "oooooooooooooooo",
        "oWWWWWWWWWWWWWWo",
        "oWWWWWWWWWWWWWWo",
        "oooooooooWWWWooo",
        ".......oWWWWo...",
        "......oWWWWo....",
        ".....oWWWWo.....",
        "....oWWWWo......",
        "...oWWWWo.......",
        "oooWWWWooooooooo",
        "oWWWWWWWWWWWWWWo",
        "oWWWWWWWWWWWWWWo",
        "oooooooooooooooo",
    ]
    for ry, row_str in enumerate(z_grid):
        for rx, ch in enumerate(row_str):
            if ch == "o":
                set_px(zz, rx, ry + 1, OUTLINE)
            elif ch == "W":
                set_px(zz, rx, ry + 1, (244, 248, 255))
    tiles["fx_zzz"] = zz

    return tiles


def build_world_atlas() -> None:
    tiles = draw_world_tiles()
    names = list(tiles.keys())
    cols = 8
    rows_n = (len(names) + cols - 1) // cols
    cell = 18  # 16 + 2px extrusion
    atlas_w = cols * cell
    atlas_h = rows_n * cell
    sheet = blank_grid(atlas_w, atlas_h)
    frames_meta: Dict[str, Dict[str, object]] = {}

    for i, name in enumerate(names):
        r = i // cols
        c = i % cols
        ox = c * cell
        oy = r * cell
        blit_extruded(sheet, tiles[name], ox, oy)
        frames_meta[name] = {
            "frame": {"x": ox + 1, "y": oy + 1, "w": 16, "h": 16},
            "sourceSize": {"w": 16, "h": 16},
        }

    write_png(os.path.join(OUT_DIR, "atlas_world.png"), atlas_w, atlas_h, sheet)
    with open(os.path.join(OUT_DIR, "atlas_world.json"), "w", encoding="utf-8") as f:
        json.dump(
            {
                "meta": {
                    "image": "atlas_world.png",
                    "size": {"w": atlas_w, "h": atlas_h},
                    "tileSize": {"w": 16, "h": 16},
                    "extrusion": 1,
                },
                "frames": frames_meta,
            },
            f,
            indent=2,
        )


def main() -> None:
    os.makedirs(OUT_DIR, exist_ok=True)
    build_pets_atlas()
    build_world_atlas()
    print("Built atlas_pets and atlas_world into", OUT_DIR)


if __name__ == "__main__":
    main()
