#!/usr/bin/env python3
"""Pixel animal pack v3 - 64x64, lit/ramped shading, selective outlines.
Run: python make_animals_v3.py  ->  builds ./pixel_animals_v3/ and pixel_animals_v3.zip
"""
import json, math, os, shutil, sys, zipfile
from PIL import Image

S = 64
GROUND = 61  # last pixel row feet may occupy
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
            self.hop = -int(round(4 * s))
            self.blink = False


def leg(c, p, x0, top, r, rp, phase, stride=5, lift=5, knee=0.0, pawrp=None, sep=False):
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
    c.blob(fx + 1, GROUND - l - 1.2, r * 1.15, 2.2, pawrp or rp, dither=0.0)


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


# ====================================================================== animals (64px)
def eye_big(c, x, y, iris=None):
    """3x3 eye: highlight top-left, optional colored iris with vertical pupil."""
    for dx in range(3):
        for dy in range(3):
            c.det(x + dx, y + dy, iris if iris else BLK)
    if iris:
        c.det(x + 1, y + 1, BLK); c.det(x + 1, y + 2, BLK)
    c.det(x, y, WHT)


def lion(c, p):
    F, Lt, Fr = ramp((210, 156, 86)), ramp((242, 216, 158)), ramp((168, 118, 62))
    Mn, Mn2 = ramp((128, 74, 40)), ramp((96, 54, 32))
    dy, hy = p.dy, p.dy + p.hd
    ts = p.tail * 2
    leg(c, p, 19, 44 + dy, 4.0, Fr, 0.0, knee=-3, pawrp=Fr)
    leg(c, p, 33, 44 + dy, 3.8, Fr, 0.5, pawrp=Fr)
    c.chain([(9, 34 + dy), (4 + ts, 40 + dy), (3 + ts * 1.4, 52 + dy)], [2.4, 1.9, 1.5], F, sep=True)
    c.blob(3 + ts * 1.4, 54 + dy, 3.4, 4.4, Mn, sep=True)
    c.blob(26, 38 + dy, 18.5, 10, F)
    c.blob(27, 46.5 + dy, 12, 3, Lt)
    c.blob(13, 40 + dy, 7.5, 8.5, F, sep=True)
    leg(c, p, 12, 46 + dy, 4.2, F, 0.5, knee=-3, pawrp=F, sep=True)
    leg(c, p, 37, 45 + dy, 4.2, F, 0.0, pawrp=F, sep=True)
    c.blob(37, 40 + dy, 8.5, 9, F)
    spikes(c, 44, 32 + hy, 12, 12, 35, 325, 30, 6, 7, [Mn, Mn2])
    c.blob(44, 32 + hy, 12, 12, Mn, dither=0.1)
    c.blob(41, 44 + hy, 6, 4, Mn, dither=0.1)
    c.blob(47, 33 + hy, 8.6, 8, F, sep=True)
    c.blob(41, 24 + hy, 3.2, 3.2, F, sep=True)
    c.det(41, 24 + hy, (232, 150, 140)); c.det(41, 25 + hy, (232, 150, 140))
    c.capsule(50, 36 + hy, 56, 37 + hy, 4.4, 3.6, Lt, sep=True)
    c.blob(50, 28 + hy, 3.2, 1.4, Fr, dither=0.0)
    if p.blink:
        for k in range(3):
            c.det(50 + k, 31 + hy, BLK)
    else:
        eye_big(c, 50, 30 + hy, (236, 176, 44))
    for dx in range(2):
        for dyy in range(2):
            c.det(57 + dx, 34 + dyy + hy, (120, 56, 66))
    for k in range(5):
        c.det(52 + k, 40 + hy, (130, 70, 60))
    c.det(56, 41 + hy, WHT)


def elephant(c, p):
    G, Dk, Fr = ramp((142, 148, 166)), ramp((98, 102, 122)), ramp((110, 114, 134))
    Ear, EarIn, Iv = ramp((178, 152, 164)), ramp((150, 112, 126)), ramp((242, 234, 208))
    dy, hy = p.dy, p.dy + p.hd
    sw = p.tail * 1.6
    leg(c, p, 17, 44 + dy, 5.6, Fr, 0.0, stride=3, lift=3, pawrp=Dk)
    leg(c, p, 31, 44 + dy, 5.6, Fr, 0.5, stride=3, lift=3, pawrp=Dk)
    c.chain([(8, 28 + dy), (5 + sw, 36 + dy), (4 + sw * 1.2, 45 + dy)], [1.7, 1.3, 1.1], Dk, sep=True)
    c.blob(4 + sw * 1.2, 47 + dy, 2.2, 3.2, Dk, sep=True)
    c.blob(27, 34 + dy, 19.5, 14, G)
    c.blob(28, 44 + dy, 13, 3.2, Fr)
    leg(c, p, 12, 44 + dy, 6.0, G, 0.5, stride=3, lift=3, pawrp=Dk, sep=True)
    leg(c, p, 38, 44 + dy, 6.0, G, 0.0, stride=3, lift=3, pawrp=Dk, sep=True)
    c.blob(40, 33 + dy, 9, 12, G)
    c.blob(46, 29 + hy, 9.5, 10, G, sep=True)
    pts = [(52, 33 + hy), (56, 41 + hy), (56.5 + sw * .3, 49 + hy), (53 + sw * .6, 56 + hy)]
    c.chain(pts, [5.2, 4.5, 3.7, 2.8], G, sep=True)
    for (wx, wy) in [(54, 38), (55, 41), (55, 44), (55, 47), (54, 50), (52, 53)]:
        for k in range(4):
            c.det(wx + k, wy + hy, (104, 108, 128))
    c.chain([(49, 38 + hy), (51, 44 + hy), (56, 46 + hy)], [1.9, 1.5, 0.7], Iv, dither=0.0, sep=True)
    c.blob(42, 30 + hy, 7.8, 10.8, Ear, sep=True)
    c.blob(42.5, 31.5 + hy, 5, 8, EarIn, dither=0.05)
    if p.blink:
        c.det(50, 26 + hy, BLK); c.det(51, 26 + hy, BLK)
    else:
        c.eye(50, 25 + hy)
    for fx in (11, 17, 31, 38):
        pass


def panda(c, p):
    W, Bk = ramp((246, 246, 250)), ramp((44, 42, 52))
    dy, hy = p.dy, p.dy + p.hd
    leg(c, p, 20, 44 + dy, 4.4, Bk, 0.0, stride=4, lift=4, pawrp=Bk)
    leg(c, p, 34, 44 + dy, 4.4, Bk, 0.5, stride=4, lift=4, pawrp=Bk)
    c.blob(8, 38 + dy, 3, 3, W, sep=True)
    c.blob(26, 40 + dy, 17.5, 12, W)
    c.blob(35, 40 + dy, 6.5, 11, Bk, dither=0.05)
    leg(c, p, 14, 46 + dy, 4.6, Bk, 0.5, stride=4, lift=4, pawrp=Bk, sep=True)
    leg(c, p, 38, 46 + dy, 4.6, Bk, 0.0, stride=4, lift=4, pawrp=Bk, sep=True)
    c.blob(37, 20 + hy, 3.6, 3.6, Bk, sep=True); c.blob(53, 20 + hy, 3.6, 3.6, Bk, sep=True)
    c.blob(45, 28 + hy, 10.4, 9.4, W, sep=True)
    c.blob(40.5, 29 + hy, 3.4, 4.2, Bk, dither=0.0); c.blob(49.5, 29 + hy, 3.4, 4.2, Bk, dither=0.0)
    if p.blink:
        for ex in (40, 49):
            c.det(ex, 29 + hy, (150, 150, 160)); c.det(ex + 1, 29 + hy, (150, 150, 160))
    else:
        for ex in (40, 49):
            c.det(ex, 28 + hy, WHT); c.det(ex + 1, 28 + hy, BLK); c.det(ex, 29 + hy, BLK); c.det(ex + 1, 29 + hy, BLK)
    c.blob(45, 33.5 + hy, 2.6, 1.8, Bk, dither=0.0)
    for k in range(3):
        c.det(44 + k, 37 + hy, (120, 80, 90))


def giraffe(c, p):
    F, Pt, Lt, Dk = ramp((238, 190, 76)), ramp((166, 102, 42)), ramp((250, 226, 162)), ramp((96, 58, 30))
    Lg = ramp((206, 156, 60))
    dy, hy = p.dy, p.dy + p.hd
    leg(c, p, 12, 41 + dy, 2.4, Lg, 0.0, stride=4, lift=6, knee=-2, pawrp=Dk)
    leg(c, p, 29, 41 + dy, 2.4, Lg, 0.5, stride=4, lift=6, pawrp=Dk)
    c.chain([(8, 31 + dy), (5 + p.tail, 38 + dy), (4 + p.tail * 1.4, 46 + dy)], [1.2, 0.9, 0.8], Dk, sep=True)
    c.blob(4 + p.tail * 1.4, 48 + dy, 1.8, 3, Dk)
    c.blob(21, 35 + dy, 14.5, 8.5, F)
    c.blob(21, 41 + dy, 9, 2, Lt)
    for (px_, py_, rx, ry) in [(13, 32, 3.2, 2.6), (20, 30, 3.6, 2.6), (27, 35, 3.2, 3.2), (17, 37, 3, 2.6), (11, 38, 2.4, 2.2), (24, 40, 2.6, 1.8)]:
        c.blob(px_, py_ + dy, rx, ry, Pt, dither=0.0)
    leg(c, p, 10, 41 + dy, 2.6, F, 0.5, stride=4, lift=6, knee=-2, pawrp=Dk, sep=True)
    leg(c, p, 31, 41 + dy, 2.6, F, 0.0, stride=4, lift=6, pawrp=Dk, sep=True)
    c.chain([(29, 32 + dy), (34, 23 + hy), (37, 14 + hy)], [5.6, 4.4, 3.5], F, sep=True)
    for (px_, py_, rx, ry) in [(32, 28, 2.4, 2.6), (35, 21, 2.2, 2.4), (36, 16, 1.8, 2)]:
        c.blob(px_, py_ + hy, rx, ry, Pt, dither=0.0)
    for k in range(6):
        c.det(31 + k // 2, 26 - k * 2 + hy, Dk[1])
    c.chain([(37.5, 8 + hy), (36.5, 4 + hy)], [1.0, 1.0], Dk, dither=0.0)
    c.blob(36.5, 3.5 + hy, 1.8, 1.8, Dk, dither=0.0)
    c.capsule(35, 10 + hy, 31, 8 + hy, 1.9, 0.9, F, sep=True)
    c.blob(39, 11 + hy, 4.6, 3.8, F, sep=True)
    c.capsule(41, 12 + hy, 46, 13.5 + hy, 3.2, 2.8, Lt, sep=True)
    if p.blink:
        c.det(40, 10 + hy, BLK); c.det(41, 10 + hy, BLK)
    else:
        c.eye(40, 9 + hy)
    c.det(47, 13 + hy, BLK); c.det(47, 14 + hy, BLK)


def croc(c, p):
    G, Dk, Lt, Fr = ramp((92, 142, 66)), ramp((56, 96, 50)), ramp((208, 220, 134)), ramp((74, 116, 56))
    dy, sw = p.dy + 6, p.tail * 2
    for (sx, st) in [(8, 46.5), (14, 42.5), (20, 39.8), (26, 37.8), (32, 35.8), (38, 35.3), (44, 35.8)]:
        c.tri((sx - 2.2, st + 2.5 + dy), (sx + 2.2, st + 2.5 + dy), (sx, st - 3 + dy), Dk, idx=2)
    leg(c, p, 22, 48 + dy, 3.0, Fr, 0.0, stride=3, lift=4, pawrp=Fr)
    leg(c, p, 44, 48 + dy, 3.0, Fr, 0.5, stride=3, lift=4, pawrp=Fr)
    pts = [(3, 51 + dy + sw), (10, 48 + dy + sw * .4), (20, 45 + dy), (32, 43 + dy), (42, 42 + dy), (51, 43 + dy), (59, 45 + dy)]
    c.chain(pts, [1.3, 3, 5.2, 7.2, 7.2, 5, 2.6], G)
    c.chain([(14, 48 + dy), (24, 48.5 + dy), (36, 48.5 + dy), (46, 47.5 + dy)], [1.6, 2.4, 2.8, 2.6], Lt, dither=0.04)
    leg(c, p, 18, 48 + dy, 3.3, G, 0.5, stride=3, lift=4, pawrp=G, sep=True)
    leg(c, p, 40, 48 + dy, 3.3, G, 0.0, stride=3, lift=4, pawrp=G, sep=True)
    c.chain([(44, 47 + dy), (52, 48 + dy), (59, 48 + dy)], [2.6, 2.1, 1.3], Lt, sep=True)
    c.blob(51, 37.5 + dy, 3.0, 2.8, G, sep=True)
    for k in range(2):
        c.det(50 + k, 37 + dy, (236, 196, 50)); c.det(50 + k, 38 + dy, BLK)
    for k in range(13):
        c.det(46 + k, 46 + dy, (36, 60, 40))
    for tx in (49, 52, 55, 58):
        c.det(tx, 47 + dy, WHT)
    c.det(59, 43 + dy, BLK); c.det(59, 42 + dy, BLK)


def flamingo(c, p):
    Pk, Dp, Lt = ramp((246, 142, 170)), ramp((228, 100, 132)), ramp((254, 192, 208))
    Be, Bt = ramp((252, 218, 208)), ramp((52, 42, 54))
    dy, hy = p.dy, p.dy + p.hd
    if p.ph is None:
        c.capsule(27, 42 + dy, 27, GROUND - 1.3, 1.5, 1.2, Dp)
        c.blob(29, GROUND - 1, 3.4, 1.8, Dp, dither=0.0)
        c.chain([(32, 42 + dy), (35, 51 + dy), (29, 53 + dy)], [1.5, 1.2, 1.0], Dp)
    else:
        leg(c, p, 26, 42 + dy, 1.3, Dp, 0.0, stride=5, lift=7, knee=-2, pawrp=Dp)
        leg(c, p, 31, 42 + dy, 1.3, Dp, 0.5, stride=5, lift=7, knee=-2, pawrp=Dp)
    c.chain([(16, 33 + dy), (9, 38 + dy)], [3.6, 1.2], Pk, sep=True)
    c.blob(27, 35 + dy, 13, 8.5, Pk)
    c.blob(26, 34 + dy, 8.8, 5.6, Lt, dither=0.04, sep=True)
    c.blob(15, 38 + dy, 4, 2.2, Bt, dither=0.0)
    c.chain([(35, 32 + dy), (41, 25 + hy), (36, 17 + hy), (41, 10 + hy)], [3.8, 2.9, 2.5, 2.4], Pk)
    c.blob(44, 9 + hy, 3.7, 3.3, Pk, sep=True)
    c.chain([(45, 10 + hy), (50, 11 + hy), (53, 14.5 + hy)], [2.5, 2.3, 1.4], Be, sep=True)
    c.chain([(52, 13 + hy), (54.5, 16.5 + hy)], [1.5, 0.9], Bt, dither=0.0)
    if p.blink:
        c.det(45, 8 + hy, BLK)
    else:
        c.eye(44, 7 + hy)


def rhino(c, p):
    G, Dk, Fr, Hn = ramp((134, 138, 150)), ramp((92, 96, 110)), ramp((104, 108, 122)), ramp((206, 200, 178))
    dy, hy = p.dy, p.dy + p.hd
    leg(c, p, 14, 44 + dy, 5.0, Fr, 0.0, stride=3, lift=3, pawrp=Dk)
    leg(c, p, 28, 44 + dy, 5.0, Fr, 0.5, stride=3, lift=3, pawrp=Dk)
    c.chain([(6, 32 + dy), (4 + p.tail, 42 + dy)], [1.4, 1.0], Dk, sep=True)
    c.blob(4 + p.tail, 44 + dy, 2, 3, Dk)
    c.blob(25, 38 + dy, 20, 12, G)
    c.blob(34, 36 + dy, 5, 10, ramp((116, 120, 134)), dither=0.04, sep=True)
    c.blob(13, 37 + dy, 5.5, 8, ramp((116, 120, 134)), dither=0.04, sep=True)
    c.blob(26, 47 + dy, 14, 3, Fr)
    leg(c, p, 10, 44 + dy, 5.4, G, 0.5, stride=3, lift=3, pawrp=Dk, sep=True)
    leg(c, p, 33, 44 + dy, 5.4, G, 0.0, stride=3, lift=3, pawrp=Dk, sep=True)
    c.chain([(40, 33 + dy), (46, 37 + hy)], [8, 7.5], G)
    c.blob(42, 30 + hy, 2.4, 3.6, G, sep=True)
    c.chain([(53, 36 + hy), (57, 25 + hy)], [3.4, 0.8], Hn, dither=0.04, sep=True)
    c.chain([(49, 31.5 + hy), (51.5, 25.5 + hy)], [2.4, 0.7], Hn, dither=0.04, sep=True)
    c.blob(47, 38 + hy, 8.6, 7.6, G, sep=True)
    c.capsule(51, 40 + hy, 56, 43 + hy, 5.0, 3.8, G, sep=True)
    if p.blink:
        c.det(49, 36 + hy, BLK); c.det(50, 36 + hy, BLK)
    else:
        c.eye(49, 34 + hy)
    c.det(57, 42 + hy, BLK); c.det(57, 43 + hy, BLK)
    for k in range(5):
        c.det(52 + k, 46 + hy, (84, 88, 104))


def penguin(c, p):
    Bk, Wt, Or, Yl = ramp((46, 50, 80)), ramp((246, 246, 252)), ramp((250, 160, 44)), ramp((252, 204, 90))
    if p.ph is None:
        dx, l1, l2, dy = 0, 0.0, 0.0, p.dy
    else:
        s = math.sin(2 * math.pi * p.ph)
        dx = int(round(s * 1.5)); dy = p.dy
        l1, l2 = max(0.0, s) * 4, max(0.0, -s) * 4
    c.blob(25 + dx, GROUND - 1 - l1, 5.6, 2.3, Or, dither=0.0); c.blob(40 + dx, GROUND - 1 - l2, 5.6, 2.3, Or, dither=0.0)
    sw = p.tail
    c.chain([(18 + dx, 28 + dy), (14 + dx - sw, 43 + dy)], [4.6, 3.2], Bk, sep=True)
    c.chain([(46 + dx, 28 + dy), (50 + dx + sw, 43 + dy)], [4.6, 3.2], Bk, sep=True)
    c.blob(32 + dx, 36 + dy, 16, 22, Bk)
    c.blob(32 + dx, 40 + dy, 11.5, 17.5, Wt)
    c.blob(32 + dx, 24 + dy + p.hd, 7.5, 4, Yl, dither=0.04)
    c.blob(32 + dx, 16 + dy + p.hd, 10.4, 9.4, Bk, sep=True)
    c.tri((28.5 + dx, 18 + dy + p.hd), (35.5 + dx, 18 + dy + p.hd), (32 + dx, 26 + dy + p.hd), Or, idx=2, sep=True)
    if p.blink:
        for ex in (26, 37):
            c.det(ex + dx, 14 + dy + p.hd, (150, 150, 170)); c.det(ex + 1 + dx, 14 + dy + p.hd, (150, 150, 170))
    else:
        eye_big(c, 25 + dx, 12 + dy + p.hd); eye_big(c, 36 + dx, 12 + dy + p.hd)


ANIMALS = [("lion", lion), ("elephant", elephant), ("panda", panda), ("giraffe", giraffe),
           ("croc", croc), ("flamingo", flamingo), ("rhino", rhino), ("penguin", penguin)]

N_IDLE, N_WALK = 4, 6


def frame(fn, kind, i):
    c = Cv(); fn(c, Pose(kind, i)); return c.render()


def main(only=None):
    root = "pixel_animals_v3"
    shutil.rmtree(root, ignore_errors=True)
    os.makedirs(f"{root}/frames"); os.makedirs(f"{root}/strips")
    cols = N_IDLE + N_WALK
    animals = [a for a in ANIMALS if only is None or a[0] in only]
    sheet = Image.new("RGBA", (cols * S, len(animals) * S), (0, 0, 0, 0))
    atlas = {"frames": {}, "animations": {}, "meta": {
        "app": "make_animals_v3.py", "image": "spritesheet.png", "format": "RGBA8888",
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
    sheet.resize((sheet.width * 2, sheet.height * 2), Image.NEAREST).save(f"{root}/preview_2x.png")
    json.dump(atlas, open(f"{root}/spritesheet.json", "w"), indent=2)
    with open(f"{root}/palette.gpl", "w") as f:
        f.write("GIMP Palette\nName: Pixel Animals v3\nColumns: 8\n#\n")
        for i, (a, b, c_) in enumerate(sorted(pal)):
            f.write(f"{a:3d} {b:3d} {c_:3d}  c{i}\n")
    open(f"{root}/README.txt", "w").write(f"""PIXEL ANIMALS PACK v3
{len(animals)} animals, {S}x{S} px, transparent PNG, facing right (flip for left).
Animals (row order): {', '.join(n for n, _ in animals)}

spritesheet.png   all frames, one row per animal, {cols} columns:
                  idle_0..idle_{N_IDLE-1} (4 fps), walk_0..walk_{N_WALK-1} (9 fps)
spritesheet.json  TexturePacker-style atlas + "animations" (frames, fps, loop)
frames/           every frame as its own PNG (name_anim_index.png)
strips/           one horizontal strip per animal
palette.gpl       {len(pal)} colors (GIMP / Aseprite / Krita)
preview_2x.png    nearest-neighbour preview, not for use in game
make_animals_v3.py  generator source (Python + Pillow)

Feet rest near the bottom of the frame (row {GROUND} of {S}), so aligning the frame
bottom to the ground works for every animal.
Engine tips: Nearest/Point filtering, no mipmaps.
Unity: Sprite Mode Multiple, Grid By Cell Size {S}x{S}, Pixels Per Unit 16.
Godot: Sprite2D/AnimatedSprite2D, Hframes={cols} Vframes={len(animals)}, filter Nearest.
Phaser: load.atlas('animals','spritesheet.png','spritesheet.json').

License: CC0 - free for personal and commercial use, no credit required.
""")
    shutil.copy(__file__, f"{root}/make_animals_v3.py")
    zname = "pixel_animals_v3.zip"
    with zipfile.ZipFile(zname, "w", zipfile.ZIP_DEFLATED) as z:
        for dp, _, fs in os.walk(root):
            for f in fs:
                p = os.path.join(dp, f); z.write(p, p)
    print("done", zname, len(pal), "colors")


if __name__ == "__main__":
    main(sys.argv[1:] or None)
