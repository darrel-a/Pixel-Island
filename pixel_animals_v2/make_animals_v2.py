#!/usr/bin/env python3
"""Pixel animal pack v2 - 48x48, lit/ramped shading, selective outlines.
Run: python make_animals_v2.py  ->  builds ./pixel_animals_v2/ and pixel_animals_v2.zip
"""
import json, math, os, shutil, sys, zipfile
from PIL import Image

S = 48
GROUND = 43  # last pixel row feet may occupy
LX, LY, LZ = -0.45, -0.65, 0.62
BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]
BLK = (24, 18, 30)
WHT = (255, 255, 255)


def lerp(a, b, t):
    return tuple(a[i] + (b[i] - a[i]) * t for i in range(3))


def c8(c):
    return tuple(max(0, min(255, int(round(v)))) for v in c)


def ramp(base):
    """4-step hue-shifted ramp: deep, shade, base, light."""
    b = tuple(base)
    deep = lerp(tuple(v * 0.42 for v in b), (34, 22, 70), 0.35)
    shade = lerp(tuple(v * 0.72 for v in b), (70, 50, 120), 0.16)
    light = lerp(tuple(min(255, v * 1.1) for v in b), (255, 238, 175), 0.30)
    return [c8(deep), c8(shade), c8(b), c8(light)]


class Cv:
    def __init__(self):
        self.cell = [[None] * S for _ in range(S)]
        self.pid = 0
        self.dets = []

    # -- shading
    def _idx(self, x, y, nx, ny, nz, dither):
        lum = (nx * LX + ny * LY + nz * LZ) * 0.9 + 0.1
        lum += (BAYER[y % 4][x % 4] / 16.0 - 0.5) * dither
        return 3 if lum > 0.68 else 2 if lum > 0.28 else 1 if lum > -0.22 else 0

    def _put(self, x, y, rp, idx, sep):
        if 0 <= x < S and 0 <= y < S:
            self.cell[y][x] = [rp, idx, self.pid, sep]

    def blob(self, cx, cy, rx, ry, rp, dither=0.07, sep=False, new=True, ymax=None, ymin=None):
        if new:
            self.pid += 1
        for y in range(int(cy - ry) - 1, int(cy + ry) + 2):
            if ymax is not None and y > ymax:
                continue
            if ymin is not None and y < ymin:
                continue
            for x in range(int(cx - rx) - 1, int(cx + rx) + 2):
                nx, ny = (x - cx) / rx, (y - cy) / ry
                d = nx * nx + ny * ny
                if d > 1.0:
                    continue
                self._put(x, y, rp, self._idx(x, y, nx, ny, math.sqrt(1 - d), dither), sep)

    def capsule(self, ax, ay, bx, by, r0, r1, rp, dither=0.07, sep=False, new=True):
        if new:
            self.pid += 1
        rm = max(r0, r1)
        x0, x1 = int(min(ax, bx) - rm) - 1, int(max(ax, bx) + rm) + 2
        y0, y1 = int(min(ay, by) - rm) - 1, int(max(ay, by) + rm) + 2
        vx, vy = bx - ax, by - ay
        L2 = vx * vx + vy * vy or 1e-9
        for y in range(y0, y1):
            for x in range(x0, x1):
                t = max(0.0, min(1.0, ((x - ax) * vx + (y - ay) * vy) / L2))
                px, py = ax + vx * t, ay + vy * t
                r = r0 + (r1 - r0) * t
                dx, dy = x - px, y - py
                d = (dx * dx + dy * dy) / (r * r)
                if d > 1.0:
                    continue
                self._put(x, y, rp, self._idx(x, y, dx / r, dy / r, math.sqrt(1 - d), dither), sep)

    def chain(self, pts, rs, rp, dither=0.07, sep=False):
        self.pid += 1
        for i in range(len(pts) - 1):
            rpi = rp[i] if isinstance(rp[0], list) else rp
            self.capsule(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], rs[i], rs[i + 1], rpi,
                         dither, sep, new=False)

    def tri(self, a, b, d, rp, idx=2, sep=False):
        self.pid += 1

        def s(p1, p2, p3):
            return (p1[0] - p3[0]) * (p2[1] - p3[1]) - (p2[0] - p3[0]) * (p1[1] - p3[1])
        xs = [a[0], b[0], d[0]]; ys = [a[1], b[1], d[1]]
        for y in range(int(min(ys)) - 1, int(max(ys)) + 2):
            for x in range(int(min(xs)) - 1, int(max(xs)) + 2):
                p = (x, y)
                d1, d2, d3 = s(p, a, b), s(p, b, d), s(p, d, a)
                if not ((d1 < 0 or d2 < 0 or d3 < 0) and (d1 > 0 or d2 > 0 or d3 > 0)):
                    self._put(x, y, rp, idx, sep)

    def det(self, x, y, c):
        self.dets.append((int(round(x)), int(round(y)), c))

    def eye(self, x, y, iris=None):
        """2x2 eye with a highlight."""
        base = iris or BLK
        self.det(x, y, WHT if iris is None else base)
        self.det(x + 1, y, BLK if iris is None else base)
        self.det(x, y + 1, BLK)
        self.det(x + 1, y + 1, BLK)

    # -- final render
    def render(self):
        g = self.cell

        def at(x, y):
            return g[y][x] if 0 <= x < S and 0 <= y < S else None
        # inner separation lines for flagged parts
        for y in range(S):
            for x in range(S):
                c = g[y][x]
                if c and c[3]:
                    for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                        n = at(x + dx, y + dy)
                        if n and n[2] < c[2]:
                            c.append("edge")
                            break
        out = [[None] * S for _ in range(S)]
        for y in range(S):
            for x in range(S):
                c = g[y][x]
                if c:
                    idx = 0 if (len(c) > 4) else c[1]
                    out[y][x] = c[0][idx]
        for y in range(S):
            for x in range(S):
                if g[y][x] is None:
                    for dx, dy in ((0, 1), (-1, 0), (1, 0), (0, -1)):
                        n = at(x + dx, y + dy)
                        if n:
                            col = lerp(tuple(v * 0.5 for v in n[0][0]), (18, 10, 28), 0.45)
                            out[y][x] = c8(col)
                            break
        for x, y, col in self.dets:
            if 0 <= x < S and 0 <= y < S and out[y][x] is not None:
                out[y][x] = col
        img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
        for y in range(S):
            for x in range(S):
                if out[y][x] is not None:
                    img.putpixel((x, y), out[y][x] + (255,))
        return img


class Pose:
    def __init__(self, kind, i):
        if kind == "idle":
            self.ph = None
            self.dy = [0, 0, 1, 1][i]
            self.hd = [0, 1, 1, 0][i]
            self.tail = [0, 1, 0, -1][i]
            self.hop = [0, 0, 1, 1][i]
            self.blink = (i == 2)
        else:
            self.ph = i / 6.0
            s = abs(math.sin(2 * math.pi * self.ph))
            self.dy = -int(round(s))
            self.hd = 0
            self.tail = math.sin(2 * math.pi * self.ph)
            self.hop = -int(round(3 * s))
            self.blink = False


def leg(c, p, x0, top, r, rp, phase, stride=4, lift=4, knee=0.0, pawrp=None, sep=False):
    if p.ph is None:
        fx, l = x0, 0.0
    else:
        f = (p.ph + phase) % 1.0
        if f < 0.5:
            fx, l = x0 + stride * (1 - 4 * f), 0.0
        else:
            u = (f - 0.5) / 0.5
            fx, l = x0 + stride * (-1 + 2 * u), lift * math.sin(math.pi * u)
    fy = GROUND - l - r
    if knee:
        mx, my = (x0 + fx) / 2 + knee, (top + fy) / 2
        c.chain([(x0, top), (mx, my), (fx, fy)], [r * 1.1, r, r * 0.88], rp, sep=sep)
    else:
        c.capsule(x0, top, fx, fy, r * 1.1, r * 0.9, rp, sep=sep)
    c.blob(fx + 1, GROUND - l - 1, r * 1.15, 1.8, pawrp or rp, dither=0.0)


def spikes(c, cx, cy, rx, ry, a0, a1, n, length, base, rps):
    for i in range(n):
        th = math.radians(a0 + (a1 - a0) * i / (n - 1))
        bx, by = cx + rx * math.cos(th), cy - ry * math.sin(th)
        nx, ny = math.cos(th) / rx, -math.sin(th) / ry
        nn = math.hypot(nx, ny); nx, ny = nx / nn, ny / nn
        tx, ty = bx + nx * length, by + ny * length
        qx, qy = -ny, nx
        a = (bx - qx * base / 2 - nx * 2, by - qy * base / 2 - ny * 2)
        b = (bx + qx * base / 2 - nx * 2, by + qy * base / 2 - ny * 2)
        lit = nx * LX + ny * LY
        c.tri(a, b, (tx, ty), rps[i % len(rps)], idx=3 if lit > 0.55 else 2 if lit > -0.2 else 1)


# ====================================================================== animals
def wolf(c, p):
    F, Dk, Lt, Fr = ramp((124, 130, 148)), ramp((74, 78, 98)), ramp((200, 205, 218)), ramp((92, 96, 118))
    dy, hy = p.dy, p.dy + p.hd
    ts = p.tail * 1.6
    leg(c, p, 14, 30 + dy, 2.5, Fr, 0.0, knee=-2)
    leg(c, p, 28, 30 + dy, 2.4, Fr, 0.5)
    c.chain([(11, 22 + dy), (6 + ts, 28 + dy), (4 + ts * 1.5, 36 + dy)], [3.4, 3.1, 1.5], F, sep=True)
    c.blob(22, 25 + dy, 13.5, 8, F)
    c.blob(20, 19.5 + dy, 10, 3.2, ramp((104, 110, 130)), dither=0.1)
    c.blob(23, 31 + dy, 9.5, 3, Lt)
    leg(c, p, 12, 30 + dy, 2.7, F, 0.5, knee=-2, sep=True)
    leg(c, p, 31, 30 + dy, 2.6, F, 0.0, sep=True)
    c.blob(31, 27 + dy, 6.5, 7, F)
    c.chain([(30, 24 + dy), (36, 19 + hy)], [6, 5], F)
    c.chain([(40, 13 + hy), (41.5, 8 + hy)], [2.3, 0.7], Dk, sep=True)
    c.blob(39, 18 + hy, 5.6, 5, F, sep=True)
    c.chain([(36.5, 13 + hy), (35.5, 7 + hy)], [2.6, 0.7], F, sep=True)
    c.capsule(41, 19.5 + hy, 46, 20.5 + hy, 2.8, 1.8, F, sep=True)
    c.capsule(40.5, 22 + hy, 45, 22.6 + hy, 1.7, 1.3, Lt)
    c.blob(37, 22 + hy, 3, 2.3, Lt)
    c.eye(42, 16 + hy, (244, 196, 60)) if not p.blink else [c.det(42, 17 + hy, BLK), c.det(43, 17 + hy, BLK)]
    c.det(46, 19 + hy, BLK); c.det(46, 20 + hy, BLK)
    c.det(36, 8 + hy, (230, 170, 180))


def stag(c, p):
    F, Dk, Lt, Fr = ramp((178, 124, 70)), ramp((120, 78, 46)), ramp((238, 220, 190)), ramp((140, 96, 56))
    Bone = ramp((220, 196, 152))
    dy, hy = p.dy, p.dy + p.hd
    leg(c, p, 11, 27 + dy, 1.7, Fr, 0.0, stride=4, lift=5, knee=-2, pawrp=Dk)
    leg(c, p, 28, 27 + dy, 1.7, Fr, 0.5, lift=5, pawrp=Dk)
    c.blob(7.5, 21 + dy, 2.2, 3, Lt, sep=True)
    c.blob(21, 23 + dy, 12.5, 6.8, F)
    c.blob(21, 28 + dy, 9, 2.4, Lt)
    for (sx, sy) in [(14, 19), (19, 18), (24, 19), (17, 23), (22, 22), (27, 22)]:
        c.det(sx, sy + dy, (246, 232, 206)); c.det(sx + 1, sy + dy, (246, 232, 206))
    leg(c, p, 9, 27 + dy, 1.8, F, 0.5, knee=-2, pawrp=Dk, sep=True)
    leg(c, p, 30, 27 + dy, 1.8, F, 0.0, pawrp=Dk, sep=True)
    c.chain([(29, 21 + dy), (36, 11 + hy)], [4.8, 3.2], F)
    c.chain([(35, 9 + hy), (31, 6 + hy)], [2.2, 0.8], Dk, sep=True)
    # antlers
    c.chain([(37, 7 + hy), (36, 3.5 + hy)], [1.3, 0.9], Bone, dither=0.0)
    c.chain([(36.6, 5.5 + hy), (40, 4 + hy)], [1.0, 0.7], Bone, dither=0.0)
    c.chain([(36.2, 4.6 + hy), (33, 3.4 + hy)], [1.0, 0.7], Bone, dither=0.0)
    c.blob(39, 10 + hy, 4.4, 3.5, F, sep=True)
    c.capsule(40, 11.5 + hy, 45, 13.5 + hy, 2.8, 2.0, F, sep=True)
    c.blob(40, 14 + hy, 3.3, 1.8, Lt)
    c.eye(40, 9 + hy) if not p.blink else c.det(40, 10 + hy, BLK)
    c.det(46, 13 + hy, BLK); c.det(46, 14 + hy, BLK)


def owl(c, p):
    B, Dk, Bl = ramp((140, 100, 66)), ramp((96, 64, 42)), ramp((234, 210, 170))
    Y, Or, Fc = ramp((246, 206, 52)), ramp((238, 140, 40)), ramp((240, 222, 188))
    dy = p.hop
    c.blob(20, 42 + dy, 3.4, 1.7, Or, dither=0.0); c.blob(28, 42 + dy, 3.4, 1.7, Or, dither=0.0)
    wsw = 1 if p.ph is not None and p.hop < 0 else 0
    c.blob(24, 28 + dy, 11.5, 13, B)
    c.blob(24, 31 + dy, 7.5, 9.5, Bl)
    for (yy) in (26, 30, 34, 38):
        for xx in range(19 + (yy // 4) % 2 * 2, 30, 4):
            c.det(xx, yy + dy, (176, 134, 94)); c.det(xx + 1, yy + 1 + dy, (176, 134, 94)); c.det(xx + 2, yy + dy, (176, 134, 94))
    c.chain([(13, 22 + dy - wsw * 2), (11.5, 36 + dy - wsw)], [5, 3], Dk, sep=True)
    c.chain([(35, 22 + dy - wsw * 2), (36.5, 36 + dy - wsw)], [5, 3], Dk, sep=True)
    c.chain([(14.5, 10 + dy), (13.5, 3 + dy)], [2.8, 0.8], B, sep=True)
    c.chain([(33.5, 10 + dy), (34.5, 3 + dy)], [2.8, 0.8], B, sep=True)
    c.blob(24, 15 + dy, 11.5, 9, B, sep=True)
    c.blob(19, 15 + dy, 6, 6, Fc, dither=0.04); c.blob(29, 15 + dy, 6, 6, Fc, dither=0.04)
    if p.blink:
        for ex in (19, 29):
            c.det(ex - 2, 15 + dy, BLK); c.det(ex - 1, 15 + dy, BLK); c.det(ex, 15 + dy, BLK); c.det(ex + 1, 15 + dy, BLK); c.det(ex + 2, 15 + dy, BLK)
    else:
        c.blob(19, 15 + dy, 3.6, 3.6, Y, dither=0.0, new=True); c.blob(29, 15 + dy, 3.6, 3.6, Y, dither=0.0)
        for ex in (19, 29):
            c.det(ex, 15 + dy, BLK); c.det(ex + 1, 15 + dy, BLK); c.det(ex, 16 + dy, BLK); c.det(ex + 1, 16 + dy, BLK)
            c.det(ex - 1, 14 + dy, WHT)
    c.tri((22, 17 + dy), (26, 17 + dy), (24, 22 + dy), Or, idx=2)


def bear(c, p):
    F, Dk, Lt, Fr = ramp((126, 84, 52)), ramp((84, 54, 36)), ramp((204, 160, 112)), ramp((98, 64, 40))
    dy, hy = p.dy, p.dy + p.hd
    leg(c, p, 12, 31 + dy, 4.2, Fr, 0.0, stride=3, lift=3, pawrp=Dk)
    leg(c, p, 29, 31 + dy, 4.0, Fr, 0.5, stride=3, lift=3, pawrp=Dk)
    c.blob(8, 25 + dy, 2.5, 2.5, F, sep=True)
    c.blob(22, 26 + dy, 15.5, 11, F)
    c.blob(29, 21 + dy, 8.5, 8.5, F)
    c.blob(24, 35 + dy, 11, 3, Fr)
    leg(c, p, 17, 32 + dy, 4.5, F, 0.5, stride=3, lift=3, pawrp=Dk, sep=True)
    leg(c, p, 34, 32 + dy, 4.2, F, 0.0, stride=3, lift=3, pawrp=Dk, sep=True)
    c.blob(31, 14 + hy, 3, 3, F, sep=True)
    c.blob(37, 14 + hy, 3, 3, F, sep=True)
    c.blob(35.5, 20 + hy, 6.8, 6.2, F, sep=True)
    c.blob(40, 23 + hy, 4, 3.2, Lt, sep=True)
    c.det(32, 14 + hy, (176, 118, 90)); c.det(38, 14 + hy, (176, 118, 90))
    c.eye(36, 18 + hy) if not p.blink else c.det(36, 19 + hy, BLK)
    c.det(43, 22 + hy, BLK); c.det(43, 23 + hy, BLK); c.det(42, 22 + hy, BLK)


def hedgehog(c, p):
    Q1, Q2 = ramp((110, 84, 64)), ramp((70, 52, 46))
    Dome, Fc = ramp((88, 66, 56)), ramp((222, 186, 146))
    dy = p.dy
    leg(c, p, 17, 38 + dy, 2.3, ramp((200, 164, 126)), 0.5, stride=2, lift=2)
    leg(c, p, 31, 38 + dy, 2.3, ramp((200, 164, 126)), 0.0, stride=2, lift=2)
    spikes(c, 21, 30 + dy, 15, 12, 25, 215, 26, 5.5, 5.5, [Q1, Q2])
    c.blob(21, 30 + dy, 14.5, 11.5, Dome, dither=0.1)
    for i, (qx, qy) in enumerate([(11, 22), (16, 19), (22, 18), (27, 20), (13, 27), (19, 25), (25, 25), (31, 25), (15, 32), (21, 30), (28, 30)]):
        c.det(qx, qy + dy, (150, 120, 92)); c.det(qx + 1, qy + 1 + dy, (150, 120, 92))
    c.blob(22, 39 + dy, 10, 2.6, Fc, dither=0.0)
    leg(c, p, 13, 38 + dy, 2.5, Fc, 0.0, stride=2, lift=2, sep=True)
    leg(c, p, 27, 38 + dy, 2.5, Fc, 0.5, stride=2, lift=2, sep=True)
    c.blob(34, 28 + dy, 2.8, 3, Fc, sep=True)
    c.blob(35, 34 + dy, 6.8, 5.8, Fc, sep=True)
    c.capsule(38, 35.5 + dy, 45, 37.5 + dy, 3.6, 2.0, Fc, sep=True)
    c.det(34, 28 + dy, (230, 140, 150))
    c.eye(39, 32 + dy) if not p.blink else c.det(39, 33 + dy, BLK)
    c.det(46, 37 + dy, BLK); c.det(46, 38 + dy, BLK); c.det(45, 37 + dy, BLK)


def squirrel(c, p):
    B, T, Lt = ramp((216, 110, 50)), ramp((196, 92, 42)), ramp((246, 224, 188))
    Tl = ramp((236, 150, 84)); Ac = ramp((130, 84, 48)); Acc = ramp((92, 58, 34))
    dy = p.hop
    sw = p.tail
    pts = [(15, 38 + dy), (9 + sw * .5, 31 + dy), (7 + sw, 21 + dy), (11 + sw * 1.4, 11 + dy), (18 + sw * 1.6, 7 + dy)]
    c.chain(pts, [3, 5, 6, 5.5, 3.5], T, sep=True)
    c.chain([(pts[1][0] + 2, pts[1][1] - 2), (pts[2][0] + 2, pts[2][1]), (pts[3][0] + 2, pts[3][1] + 1)], [1.6, 1.8, 1.6], Tl, dither=0.1)
    c.blob(18, 42 + dy, 5, 2, B, dither=0.0); c.blob(27, 42 + dy, 4.2, 2, B, dither=0.0)
    c.blob(21, 32 + dy, 8.5, 10.5, B)
    c.blob(23, 34 + dy, 5, 7.5, Lt)
    c.chain([(25, 11 + dy), (24, 5 + dy)], [2.6, 1.1], B, sep=True)
    c.chain([(29.5, 11 + dy), (30.5, 5 + dy)], [2.4, 1.0], B, sep=True)
    c.blob(27, 17 + dy, 7.2, 6.6, B, sep=True)
    c.blob(32, 19.5 + dy, 3.4, 2.7, Lt, sep=True)
    c.det(25, 7 + dy, (230, 150, 140))
    c.eye(28, 15 + dy) if not p.blink else c.det(28, 16 + dy, BLK)
    c.det(35, 18 + dy, BLK); c.det(35, 19 + dy, BLK)
    c.blob(32, 29 + dy, 2.6, 3.2, Ac, dither=0.05, sep=True)
    c.blob(32, 26.5 + dy, 2.7, 1.6, Acc, dither=0.05)
    c.capsule(25, 26 + dy, 30, 28.5 + dy, 2.2, 1.8, B, sep=True)


def raccoon(c, p):
    G, Dk, Lt, Fr = ramp((120, 122, 136)), ramp((54, 52, 64)), ramp((228, 228, 234)), ramp((92, 94, 108))
    dy, hy = p.dy, p.dy + p.hd
    leg(c, p, 14, 31 + dy, 2.9, ramp((60, 58, 70)), 0.0, stride=3, lift=3)
    leg(c, p, 29, 31 + dy, 2.8, ramp((60, 58, 70)), 0.5, stride=3, lift=3)
    sw = p.tail * 1.5
    pts = [(11, 24 + dy), (7 + sw * .6, 27 + dy), (5 + sw, 31 + dy), (4 + sw * 1.2, 35 + dy), (4.5 + sw * 1.4, 39 + dy)]
    c.chain(pts, [4.4, 4.5, 4.4, 4.0, 3.0], [G, Dk, G, Dk], sep=True)
    c.blob(22, 27 + dy, 12.5, 8, G)
    c.blob(20, 21 + dy, 9, 3, ramp((100, 102, 118)), dither=0.1)
    c.blob(23, 32 + dy, 8, 2.4, Lt)
    leg(c, p, 12, 31 + dy, 3.0, Dk, 0.5, stride=3, lift=3, sep=True)
    leg(c, p, 32, 31 + dy, 3.0, Dk, 0.0, stride=3, lift=3, sep=True)
    c.chain([(30, 25 + dy), (35, 22 + hy)], [5.5, 4.8], G)
    c.blob(34, 15.5 + hy, 2.6, 3.2, G, sep=True); c.blob(41, 15.5 + hy, 2.6, 3.2, G, sep=True)
    c.blob(38, 22 + hy, 7.2, 6, G, sep=True)
    c.blob(41, 25 + hy, 5, 3.6, Lt, dither=0.04)
    c.capsule(41, 25.5 + hy, 46, 26.5 + hy, 2.8, 1.8, Lt, sep=True)
    c.capsule(34, 21 + hy, 44, 21 + hy, 2.4, 2.4, Dk, dither=0.0)
    c.det(35, 15 + hy, (236, 220, 224)); c.det(41, 15 + hy, (236, 220, 224))
    if p.blink:
        c.det(40, 21 + hy, (170, 170, 180)); c.det(41, 21 + hy, (170, 170, 180))
    else:
        c.det(40, 20 + hy, WHT); c.det(41, 20 + hy, (240, 230, 190)); c.det(40, 21 + hy, BLK); c.det(41, 21 + hy, BLK)
    c.det(46, 25 + hy, BLK); c.det(46, 26 + hy, BLK)


def boar(c, p):
    F, Dk, Pk, Fr = ramp((122, 96, 82)), ramp((72, 54, 52)), ramp((176, 128, 118)), ramp((92, 70, 62))
    Iv = ramp((240, 232, 206))
    dy, hy = p.dy, p.dy + p.hd
    leg(c, p, 13, 31 + dy, 3.0, Fr, 0.0, stride=3, lift=3, pawrp=ramp((46, 36, 38)))
    leg(c, p, 30, 31 + dy, 3.0, Fr, 0.5, stride=3, lift=3, pawrp=ramp((46, 36, 38)))
    spikes(c, 22, 25 + dy, 14, 9, 35, 150, 12, 3.6, 3.4, [Dk, F])
    c.chain([(9, 22 + dy), (6, 25 + dy), (6 + p.tail, 30 + dy)], [1.3, 1.1, 0.8], Dk, sep=True)
    c.blob(22, 26 + dy, 14.5, 9, F)
    c.blob(30, 22 + dy, 9, 8, F)
    c.blob(20, 20 + dy, 10, 3, ramp((80, 62, 56)), dither=0.1)
    c.blob(23, 32 + dy, 9, 2.4, Fr)
    leg(c, p, 17, 32 + dy, 3.2, F, 0.5, stride=3, lift=3, pawrp=ramp((46, 36, 38)), sep=True)
    leg(c, p, 33, 32 + dy, 3.2, F, 0.0, stride=3, lift=3, pawrp=ramp((46, 36, 38)), sep=True)
    c.tri((30, 20 + hy), (32, 14 + hy), (35, 20 + hy), Dk, sep=True)
    c.blob(34.5, 25 + hy, 7, 6.4, F, sep=True)
    c.capsule(38, 27 + hy, 43, 29.5 + hy, 4.2, 3.4, Pk, sep=True)
    c.chain([(39, 31 + hy), (43, 26 + hy)], [1.2, 0.5], Iv, dither=0.0, sep=True)
    c.chain([(35, 31 + hy), (38, 27.5 + hy)], [1.0, 0.5], Iv, dither=0.0)
    c.eye(35, 22 + hy) if not p.blink else c.det(35, 23 + hy, BLK)
    c.det(43, 28 + hy, BLK); c.det(43, 29 + hy, BLK)
    c.det(32, 17 + hy, (150, 100, 100))


ANIMALS = [("wolf", wolf), ("stag", stag), ("owl", owl), ("bear", bear),
           ("hedgehog", hedgehog), ("squirrel", squirrel), ("raccoon", raccoon), ("boar", boar)]
N_IDLE, N_WALK = 4, 6


def frame(fn, kind, i):
    c = Cv(); fn(c, Pose(kind, i)); return c.render()


def main(only=None):
    root = "pixel_animals_v2"
    shutil.rmtree(root, ignore_errors=True)
    os.makedirs(f"{root}/frames"); os.makedirs(f"{root}/strips")
    cols = N_IDLE + N_WALK
    animals = [a for a in ANIMALS if only is None or a[0] in only]
    sheet = Image.new("RGBA", (cols * S, len(animals) * S), (0, 0, 0, 0))
    atlas = {"frames": {}, "animations": {}, "meta": {
        "app": "make_animals_v2.py", "image": "spritesheet.png", "format": "RGBA8888",
        "size": {"w": sheet.width, "h": sheet.height}, "frame_size": {"w": S, "h": S}, "scale": 1,
        "note": "Facing right. Flip horizontally for left."}}
    pal = set()
    for r, (name, fn) in enumerate(animals):
        strip = Image.new("RGBA", (cols * S, S), (0, 0, 0, 0))
        col = 0
        for kind, n in (("idle", N_IDLE), ("walk", N_WALK)):
            names = []
            for i in range(n):
                im = frame(fn, kind, i)
                fname = f"{name}_{kind}_{i}"
                im.save(f"{root}/frames/{fname}.png")
                sheet.paste(im, (col * S, r * S)); strip.paste(im, (col * S, 0))
                atlas["frames"][fname] = {"frame": {"x": col * S, "y": r * S, "w": S, "h": S},
                                          "spriteSourceSize": {"x": 0, "y": 0, "w": S, "h": S},
                                          "sourceSize": {"w": S, "h": S}, "rotated": False, "trimmed": False}
                names.append(fname)
                for px in im.getdata():
                    if px[3]:
                        pal.add(px[:3])
                col += 1
            atlas["animations"][f"{name}_{kind}"] = {"frames": names, "fps": 4 if kind == "idle" else 9, "loop": True}
        strip.save(f"{root}/strips/{name}_strip.png")
    sheet.save(f"{root}/spritesheet.png")
    sheet.resize((sheet.width * 3, sheet.height * 3), Image.NEAREST).save(f"{root}/preview_3x.png")
    json.dump(atlas, open(f"{root}/spritesheet.json", "w"), indent=2)
    with open(f"{root}/palette.gpl", "w") as f:
        f.write("GIMP Palette\nName: Pixel Animals v2\nColumns: 8\n#\n")
        for i, (a, b, c_) in enumerate(sorted(pal)):
            f.write(f"{a:3d} {b:3d} {c_:3d}  c{i}\n")
    open(f"{root}/README.txt", "w").write(f"""PIXEL ANIMALS PACK v2
{len(animals)} animals, {S}x{S} px, transparent PNG, facing right (flip for left).
Animals (row order): {', '.join(n for n, _ in animals)}

spritesheet.png   all frames, one row per animal, {cols} columns:
                  idle_0..idle_{N_IDLE-1} (4 fps), walk_0..walk_{N_WALK-1} (9 fps)
spritesheet.json  TexturePacker-style atlas + "animations" (frames, fps, loop)
frames/           every frame as its own PNG (name_anim_index.png)
strips/           one horizontal strip per animal
palette.gpl       {len(pal)} colors (GIMP / Aseprite / Krita)
preview_3x.png    nearest-neighbour preview, not for use in game
make_animals_v2.py  generator source (Python + Pillow)

Feet rest on the bottom of the frame (row 43 of 48), so aligning the frame
bottom to the ground works for every animal.
Engine tips: Nearest/Point filtering, no mipmaps.
Unity: Sprite Mode Multiple, Grid By Cell Size 48x48, Pixels Per Unit 16.
Godot: Sprite2D/AnimatedSprite2D, Hframes={cols} Vframes={len(animals)}, filter Nearest.
Phaser: load.atlas('animals','spritesheet.png','spritesheet.json').

License: CC0 - free for personal and commercial use, no credit required.
""")
    shutil.copy(__file__, f"{root}/make_animals_v2.py")
    zname = "pixel_animals_v2.zip"
    with zipfile.ZipFile(zname, "w", zipfile.ZIP_DEFLATED) as z:
        for dp, _, fs in os.walk(root):
            for f in fs:
                p = os.path.join(dp, f); z.write(p, p)
    print("done", zname, len(pal), "colors")


if __name__ == "__main__":
    main(sys.argv[1:] or None)
