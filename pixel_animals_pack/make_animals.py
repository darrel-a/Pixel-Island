#!/usr/bin/env python3
"""Procedural pixel-art animal pack (Terraria-ish: dark outline + edge shading).
Run:  python make_animals.py   -> builds ./pixel_animals_pack/ and a zip next to it.
"""
import json, os, shutil, zipfile
from PIL import Image

W = H = 24
OUTLINE = (38, 26, 38)
BLACK = (20, 16, 24)
WHITE = (255, 255, 255)


class Canvas:
    def __init__(self):
        self.g = [[None] * W for _ in range(H)]
        self.dets = []  # drawn after shading/outline, only over existing pixels

    def px(self, x, y, c):
        x, y = int(round(x)), int(round(y))
        if 0 <= x < W and 0 <= y < H:
            self.g[y][x] = c

    def rect(self, x0, y0, x1, y1, c):
        for y in range(int(y0), int(y1) + 1):
            for x in range(int(x0), int(x1) + 1):
                self.px(x, y, c)

    def ell(self, cx, cy, rx, ry, c, ymax=None):
        for y in range(H):
            for x in range(W):
                if ymax is not None and y > ymax:
                    continue
                if ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1.0:
                    self.px(x, y, c)

    def tri(self, a, b, d, c):
        def s(p1, p2, p3):
            return (p1[0] - p3[0]) * (p2[1] - p3[1]) - (p2[0] - p3[0]) * (p1[1] - p3[1])
        for y in range(H):
            for x in range(W):
                p = (x, y)
                d1, d2, d3 = s(p, a, b), s(p, b, d), s(p, d, a)
                neg = d1 < 0 or d2 < 0 or d3 < 0
                pos = d1 > 0 or d2 > 0 or d3 > 0
                if not (neg and pos):
                    self.px(x, y, c)

    def det(self, x, y, c):
        self.dets.append((int(round(x)), int(round(y)), c))

    def leg(self, x, y0, y1, c, w=2):
        self.rect(x, y0, x + w - 1, y1, c)

    def render(self):
        g = self.g
        out = [[None] * W for _ in range(H)]

        def at(x, y):
            return g[y][x] if 0 <= x < W and 0 <= y < H else None

        for y in range(H):
            for x in range(W):
                c = g[y][x]
                if c is None:
                    continue
                if at(x, y + 1) is None:  # bottom edge -> darker
                    c = tuple(int(v * 0.74) for v in c)
                elif at(x, y - 1) is None:  # top edge -> lighter
                    c = tuple(min(255, int(v * 1.1 + 10)) for v in c)
                out[y][x] = c
        for y in range(H):
            for x in range(W):
                if out[y][x] is None and any(
                    at(x + dx, y + dy) is not None for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))
                ):
                    out[y][x] = OUTLINE
        for x, y, c in self.dets:
            if 0 <= x < W and 0 <= y < H and out[y][x] not in (None,):
                out[y][x] = c
        img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        for y in range(H):
            for x in range(W):
                if out[y][x] is not None:
                    img.putpixel((x, y), out[y][x] + (255,))
        return img


# ---------------------------------------------------------------- animals
# every drawer: f(c, dy, lp). dy = body bob (0/1), lp = leg phase (-1/0/1)

def bunny(c, dy, lp):
    F, I = (232, 226, 214), (240, 160, 170)
    c.leg(7 - lp, 18, 21, F); c.leg(14 + lp, 18, 21, F)
    c.ell(4, 14 + dy, 2, 2, WHITE)
    c.ell(10, 15 + dy, 6, 4, F)
    c.ell(16, 11 + dy, 4, 3.5, F)
    c.rect(13, 2 + dy, 14, 8 + dy, F); c.rect(16, 3 + dy, 17, 8 + dy, F)
    c.rect(14, 3 + dy, 14, 7 + dy, I); c.rect(17, 4 + dy, 17, 7 + dy, I)
    c.det(18, 10 + dy, BLACK); c.det(20, 12 + dy, (230, 120, 140))


def fox(c, dy, lp):
    O, D, Wt = (224, 120, 40), (110, 56, 30), (250, 240, 225)
    c.leg(6 - lp, 17, 21, D); c.leg(14 + lp, 17, 21, D)
    c.ell(4, 14 + dy, 3, 3.5, O); c.ell(2, 14 + dy, 1.5, 2, Wt)
    c.ell(10, 14 + dy, 6, 4, O)
    c.ell(14, 16 + dy, 2, 2, Wt)
    c.ell(17, 10 + dy, 4, 3.5, O)
    c.rect(20, 11 + dy, 22, 12 + dy, Wt)
    c.tri((14, 7 + dy), (15, 3 + dy), (17, 7 + dy), O)
    c.tri((17, 7 + dy), (19, 3 + dy), (20, 7 + dy), O)
    c.px(15, 5 + dy, D); c.px(19, 5 + dy, D)
    c.det(19, 9 + dy, BLACK); c.det(22, 11 + dy, BLACK)


def frog(c, dy, lp):
    G, L, W_ = (90, 180, 70), (190, 230, 140), WHITE
    c.rect(3 - lp, 19, 6 - lp, 21, G); c.rect(17 + lp, 19, 20 + lp, 21, G)
    c.ell(12, 15 + dy, 8, 5, G)
    c.ell(12, 18 + dy, 6, 2, L)
    c.ell(9, 9 + dy, 2.5, 2.5, G); c.ell(15, 9 + dy, 2.5, 2.5, G)
    c.ell(9, 9 + dy, 1.6, 1.6, W_); c.ell(15, 9 + dy, 1.6, 1.6, W_)
    c.det(10, 9 + dy, BLACK); c.det(16, 9 + dy, BLACK)
    for x in range(8, 17):
        c.det(x, 13 + dy, (40, 100, 40))


def duck(c, dy, lp):
    Y, Or, Wg = (250, 220, 60), (240, 140, 40), (225, 185, 40)
    c.leg(9 - lp, 19, 21, Or); c.leg(13 + lp, 19, 21, Or)
    c.ell(10, 15 + dy, 7, 4, Y)
    c.tri((4, 12 + dy), (1, 10 + dy), (4, 15 + dy), Y)
    c.rect(14, 10 + dy, 17, 13 + dy, Y)
    c.ell(16, 8 + dy, 3.5, 3.5, Y)
    c.rect(19, 8 + dy, 22, 9 + dy, Or)
    c.ell(9, 15 + dy, 3, 2, Wg)
    c.det(17, 7 + dy, BLACK)


def pig(c, dy, lp):
    P, Dk = (250, 160, 180), (214, 106, 138)
    c.leg(6 + lp, 17, 21, Dk); c.leg(9 - lp, 17, 21, Dk)
    c.leg(14 - lp, 17, 21, Dk); c.leg(17 + lp, 17, 21, Dk)
    c.ell(11, 14 + dy, 7, 5, P)
    c.ell(17, 12 + dy, 4, 4, P)
    c.ell(21, 13 + dy, 1.8, 2, Dk)
    c.tri((14, 8 + dy), (15, 4 + dy), (17, 8 + dy), Dk)
    c.px(3, 12 + dy, Dk); c.px(2, 11 + dy, Dk); c.px(3, 10 + dy, Dk)
    c.det(18, 11 + dy, BLACK); c.det(21, 13 + dy, (120, 50, 70))


def cat(c, dy, lp):
    Gy, Dg, Pk = (150, 150, 165), (100, 100, 120), (240, 170, 180)
    c.leg(10 - lp, 18, 21, Dg); c.leg(16 + lp, 18, 21, Dg)
    c.leg(7 + lp, 18, 21, Gy); c.leg(13 - lp, 18, 21, Gy)
    for (x, y) in [(3, 15), (3, 14), (2, 13), (2, 12), (2, 11), (2, 10), (3, 9)]:
        c.rect(x, y + dy, x + 1, y + dy, Gy)
    c.ell(10, 15 + dy, 6, 4, Gy)
    for x in (7, 10, 13):
        c.rect(x, 12 + dy, x, 14 + dy, Dg)
    c.ell(17, 10 + dy, 4, 3.5, Gy)
    c.tri((14, 7 + dy), (14, 3 + dy), (17, 6 + dy), Gy)
    c.tri((18, 6 + dy), (20, 3 + dy), (21, 7 + dy), Gy)
    c.px(15, 5 + dy, Pk); c.px(20, 5 + dy, Pk)
    c.det(19, 9 + dy, (90, 200, 90)); c.det(21, 11 + dy, Pk)


def penguin(c, dy, lp):
    Bk, Wt, Or = (40, 45, 70), (240, 240, 245), (250, 160, 40)
    c.rect(8 + lp, 20, 11 + lp, 21, Or); c.rect(13 - lp, 20, 16 - lp, 21, Or)
    c.ell(5, 14 + dy, 1.6, 3.5, Bk); c.ell(19, 14 + dy, 1.6, 3.5, Bk)
    c.ell(12, 13 + dy, 6, 8, Bk)
    c.ell(12, 15 + dy, 4, 6, Wt)
    c.rect(11, 8 + dy, 13, 9 + dy, Or)
    c.det(10, 7 + dy, WHITE); c.det(14, 7 + dy, WHITE)
    c.det(11, 7 + dy, BLACK); c.det(13, 7 + dy, BLACK)


def turtle(c, dy, lp):
    Sh, Sg, Sk = (40, 110, 70), (70, 150, 80), (170, 200, 110)
    c.rect(6 - lp, 18, 8 - lp, 21, Sk); c.rect(14 + lp, 18, 16 + lp, 21, Sk)
    c.tri((4, 17 + dy), (1, 19 + dy), (4, 19 + dy), Sk)
    c.rect(4, 17 + dy, 18, 18 + dy, Sk)
    c.ell(11, 15 + dy, 8, 6, Sh, ymax=16 + dy)
    for (x0, y0, x1, y1) in [(8, 11, 8, 15), (12, 10, 12, 15), (15, 12, 15, 15)]:
        c.rect(x0, y0 + dy, x1, y1 + dy, Sg)
    c.rect(17, 15 + dy, 18, 17 + dy, Sk)
    c.ell(20, 15 + dy, 2.5, 2.5, Sk)
    c.det(21, 14 + dy, BLACK)


def bat(c, dy, lp):
    Pu, Dp = (110, 70, 140), (70, 40, 100)
    if dy == 0:  # wings up
        c.tri((9, 10), (1, 5), (2, 13), Dp); c.tri((15, 10), (22, 5), (21, 13), Dp)
    else:        # wings down
        c.tri((9, 11), (1, 17), (5, 20), Dp); c.tri((15, 11), (22, 17), (18, 20), Dp)
    b = dy
    c.ell(12, 12 + b, 2.5, 4, Pu)
    c.ell(12, 8 + b, 3, 2.5, Pu)
    c.tri((9, 7 + b), (9, 3 + b), (12, 6 + b), Pu); c.tri((15, 7 + b), (15, 3 + b), (12, 6 + b), Pu)
    c.det(11, 8 + b, (255, 80, 80)); c.det(13, 8 + b, (255, 80, 80))
    c.det(11, 10 + b, WHITE); c.det(13, 10 + b, WHITE)


def chicken(c, dy, lp):
    Wh, Rd, Yl, Wg = (250, 248, 240), (220, 50, 50), (250, 200, 50), (222, 218, 205)
    c.leg(8 - lp, 19, 21, Yl); c.leg(12 + lp, 19, 21, Yl)
    c.tri((5, 13 + dy), (2, 7 + dy), (7, 12 + dy), Wh)
    c.ell(10, 15 + dy, 6, 4, Wh)
    c.rect(14, 11 + dy, 17, 13 + dy, Wh)
    c.ell(16, 9 + dy, 3, 3, Wh)
    c.rect(15, 5 + dy, 17, 6 + dy, Rd)
    c.rect(19, 9 + dy, 20, 10 + dy, Yl); c.px(19, 11 + dy, Rd); c.px(19, 12 + dy, Rd)
    c.ell(10, 15 + dy, 3, 2, Wg)
    c.det(17, 8 + dy, BLACK)


ANIMALS = [
    ("bunny", bunny), ("fox", fox), ("frog", frog), ("duck", duck), ("pig", pig),
    ("cat", cat), ("penguin", penguin), ("turtle", turtle), ("bat", bat), ("chicken", chicken),
]
IDLE = [(0, 0), (1, 0)]
WALK = [(0, 0), (1, 1), (0, 0), (1, -1)]


def frame(fn, dy, lp):
    c = Canvas(); fn(c, dy, lp); return c.render()


def main():
    root = "pixel_animals_pack"
    shutil.rmtree(root, ignore_errors=True)
    for d in ("frames", "strips"):
        os.makedirs(f"{root}/{d}")
    cols = len(IDLE) + len(WALK)
    sheet = Image.new("RGBA", (cols * W, len(ANIMALS) * H), (0, 0, 0, 0))
    atlas = {"frames": {}, "animations": {}, "meta": {
        "app": "make_animals.py", "image": "spritesheet.png", "format": "RGBA8888",
        "size": {"w": sheet.width, "h": sheet.height}, "frame_size": {"w": W, "h": H},
        "scale": 1, "note": "Facing right. Flip horizontally for left."}}
    pal = set()
    for r, (name, fn) in enumerate(ANIMALS):
        strip = Image.new("RGBA", (cols * W, H), (0, 0, 0, 0))
        seqs = [("idle", IDLE), ("walk", WALK)]
        col = 0
        for anim, seq in seqs:
            names = []
            for i, (dy, lp) in enumerate(seq):
                im = frame(fn, dy, lp)
                fname = f"{name}_{anim}_{i}"
                im.save(f"{root}/frames/{fname}.png")
                sheet.paste(im, (col * W, r * H)); strip.paste(im, (col * W, 0))
                atlas["frames"][fname] = {
                    "frame": {"x": col * W, "y": r * H, "w": W, "h": H},
                    "spriteSourceSize": {"x": 0, "y": 0, "w": W, "h": H},
                    "sourceSize": {"w": W, "h": H}, "rotated": False, "trimmed": False}
                names.append(fname)
                for p in im.getdata():
                    if p[3]:
                        pal.add(p[:3])
                col += 1
            atlas["animations"][f"{name}_{anim}"] = {"frames": names, "fps": 4 if anim == "idle" else 8, "loop": True}
        strip.save(f"{root}/strips/{name}_strip.png")
    sheet.save(f"{root}/spritesheet.png")
    sheet.resize((sheet.width * 6, sheet.height * 6), Image.NEAREST).save(f"{root}/preview_6x.png")
    json.dump(atlas, open(f"{root}/spritesheet.json", "w"), indent=2)
    with open(f"{root}/palette.gpl", "w") as f:
        f.write("GIMP Palette\nName: Pixel Animals\nColumns: 8\n#\n")
        for i, (r_, g_, b_) in enumerate(sorted(pal)):
            f.write(f"{r_:3d} {g_:3d} {b_:3d}  c{i}\n")
    open(f"{root}/README.txt", "w").write(f"""PIXEL ANIMALS PACK
{len(ANIMALS)} animals, {W}x{H} px, transparent PNG, facing right (flip for left).
Animals: {', '.join(n for n, _ in ANIMALS)}

spritesheet.png   all frames, one row per animal (row order above)
                  columns: idle_0, idle_1, walk_0..walk_3  (6 columns)
spritesheet.json  TexturePacker-style atlas + "animations" (frames, fps, loop)
frames/           every frame as its own PNG  (name_anim_index.png)
strips/           one horizontal strip per animal
palette.gpl       GIMP/Aseprite/Krita palette ({len(pal)} colors)
preview_6x.png    nearest-neighbour preview, not for use in game
make_animals.py   generator source (Python + Pillow) - tweak and re-run

Engine tips: set texture filtering to NEAREST/Point, no mipmaps.
Unity: Sprite Mode Multiple, Grid By Cell Size 24x24, Pixels Per Unit 16.
Godot: AnimatedSprite2D / Sprite2D Hframes=6 Vframes={len(ANIMALS)}, filter Nearest.
Phaser: load.atlas('animals','spritesheet.png','spritesheet.json').

License: CC0 - free for personal and commercial use, no credit required.
""")
    zname = "pixel_animals_pack.zip"
    with zipfile.ZipFile(zname, "w", zipfile.ZIP_DEFLATED) as z:
        for dp, _, fs in os.walk(root):
            for f in fs:
                p = os.path.join(dp, f)
                z.write(p, p)
        z.write(__file__, f"{root}/make_animals.py")
    print("done", zname, len(pal), "colors")


if __name__ == "__main__":
    main()
