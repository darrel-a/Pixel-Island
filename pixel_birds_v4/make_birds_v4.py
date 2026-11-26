#!/usr/bin/env python3
"""Pixel bird pack v4 - 96x96, lit/ramped shading, selective outlines.
Run: python make_birds_v4.py  ->  builds ./pixel_birds_v4/ and pixel_birds_v4.zip
"""
import json, math, os, shutil, sys, zipfile
from PIL import Image

S = 96
GROUND = 91  # last pixel row feet may occupy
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
            self.hx = [0, 0, 1, 1][i]
            self.fl = i / 4.0
        else:
            self.ph = i / 6.0
            s = abs(math.sin(2 * math.pi * self.ph))
            self.dy = -int(round(s))
            self.hd = 0
            self.tail = math.sin(2 * math.pi * self.ph)
            self.hop = -int(round(4 * s))
            self.blink = False
            self.hx = int(round(math.sin(2 * math.pi * self.ph)))
            self.fl = i / 6.0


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


# ====================================================================== birds (96px)
def eye_big(c, x, y, iris=None):
    """3x3 eye: highlight top-left, optional colored iris with vertical pupil."""
    for dx in range(3):
        for dy in range(3):
            c.det(x + dx, y + dy, iris if iris else BLK)
    if iris:
        c.det(x + 1, y + 1, BLK); c.det(x + 1, y + 2, BLK)
    c.det(x, y, WHT)


def feather_fan(c, ox, oy, a0, a1, n, length, r0, r1, rps, jitter=0.0):
    """Fan of tapered feathers radiating from (ox,oy); angles in degrees, y up."""
    for i in range(n):
        a = math.radians(a0 + (a1 - a0) * (i / max(1, n - 1)))
        L = length * (1 + jitter * (0.5 - (i % 2)))
        c.capsule(ox, oy, ox + L * math.cos(a), oy - L * math.sin(a), r0, r1, rps[i % len(rps)], sep=True)


def scallops(c, x0, x1, y0, y1, dx, dy_, rx, ry, rp, off=0, dither=0.0):
    """Rows of overlapping feather scallops (top rows first so lower rows overlap)."""
    row = 0
    y = y0
    while y <= y1:
        x = x0 + (dx / 2 if row % 2 else 0) + off
        while x <= x1:
            c.blob(x, y, rx * 1.4, ry * 1.5, [rp[2], rp[2], rp[2], rp[3]], dither=dither, new=True)
            x += dx
        y += dy_; row += 1


def hopleg(c, p, x, top, r, rp, hopx=3):
    if p.ph is None:
        fx, fy = x, GROUND - r
    else:
        fx, fy = x + hopx, GROUND - r + p.hop
    c.capsule(x, top, fx, fy, r * 1.1, r * 0.9, rp)
    c.blob(fx + 2, fy + r - 1.6, r * 2.3, 1.9, rp, dither=0.0)


def eagle(c, p):
    B, Bd, Bl = ramp((100, 64, 40)), ramp((72, 46, 30)), ramp((128, 86, 54))
    Wh, Yl, Yd = ramp((250, 248, 244)), ramp((246, 204, 64)), ramp((204, 154, 44))
    dy, hy, hx = p.dy, p.dy + p.hd, p.hx
    leg(c, p, 40, 80 + dy, 3.3, Yl, 0.0, stride=3, lift=6, pawrp=Yl)
    feather_fan(c, 36, 76 + dy, 232, 268, 5, 17, 3.4, 2.0, [Wh])
    c.blob(44, 56 + dy, 20, 26, B)
    scallops(c, 42, 62, 44, 76, 8, 6, 4.8, 3.4, Bl, dither=0.0)
    c.blob(38, 58 + dy, 13, 23, Bd, sep=True)
    scallops(c, 28, 46, 44, 80, 7, 6.5, 4.6, 3.4, ramp((92, 60, 38)))
    c.blob(35, 78 + dy, 6, 8, Bd, sep=True)
    c.blob(43, 80 + dy, 7, 6, B, sep=True)
    leg(c, p, 48, 80 + dy, 3.5, Yl, 0.5, stride=3, lift=6, pawrp=Yl, sep=True)
    c.blob(52, 38 + dy, 11, 9, Wh)
    c.blob(54 + hx, 28 + hy, 10.6, 9.6, Wh, sep=True)
    c.chain([(62 + hx, 28 + hy), (70 + hx, 29 + hy), (73 + hx, 35 + hy)], [5.2, 4.6, 2.6], Yl, sep=True)
    c.blob(72.5 + hx, 36.5 + hy, 1.8, 2.2, Yd, dither=0.0)
    c.capsule(57 + hx, 22.5 + hy, 65 + hx, 24 + hy, 1.6, 1.2, Yd, dither=0.0)
    c.det(66 + hx, 30 + hy, (140, 100, 30)); c.det(67 + hx, 30 + hy, (140, 100, 30))
    if p.blink:
        for k in range(3):
            c.det(59 + hx + k, 26 + hy, BLK)
    else:
        eye_big(c, 59 + hx, 25 + hy, (250, 232, 120))
    for tx in (-2, 0, 2):
        c.det(GROUND and 41 + tx, 92, (60, 40, 30)); c.det(51 + tx, 92, (60, 40, 30))


def macaw(c, p):
    R, Y, Bl, Wh = ramp((218, 44, 40)), ramp((250, 212, 56)), ramp((46, 102, 216)), ramp((250, 244, 234))
    Iv, Gy, Rd = ramp((238, 228, 204)), ramp((96, 96, 108)), ramp((172, 28, 34))
    dy, hy, hx = p.dy, p.dy + p.hd, p.hx
    sw = p.tail * 1.5
    leg(c, p, 36, 78 + dy, 2.3, Gy, 0.0, stride=3, lift=6, pawrp=Gy)
    c.chain([(30, 70 + dy), (24 + sw, 82 + dy), (21 + sw * 1.4, 88 + dy)], [6.4, 5.4, 4.6], R, sep=True)
    c.chain([(21.5 + sw * 1.4, 86 + dy), (20.5 + sw * 1.8, 92)], [4.8, 3.4], Bl, sep=True)
    c.blob(36, 58 + dy, 15, 22, R)
    c.blob(34, 48 + dy, 10, 9, Rd, sep=True)
    c.blob(33, 58 + dy, 9, 7, Y, sep=True)
    c.blob(32, 70 + dy, 8.6, 12, Bl, sep=True)
    scallops(c, 27, 38, 62, 76, 5, 4.4, 3.2, 2.4, ramp((60, 124, 232)))
    leg(c, p, 44, 78 + dy, 2.3, Gy, 0.5, stride=3, lift=6, pawrp=Gy, sep=True)
    c.blob(44 + hx, 30 + hy, 10.6, 10, R, sep=True)
    c.chain([(52 + hx, 38 + hy), (60 + hx, 41 + hy)], [3.4, 2.2], Gy, sep=True)
    c.chain([(52 + hx, 26 + hy), (61 + hx, 26 + hy), (65 + hx, 33 + hy), (61 + hx, 41 + hy)], [5.6, 5.4, 4.2, 2.4], Iv, sep=True)
    c.blob(48 + hx, 33 + hy, 6.2, 6, Wh, dither=0.04, sep=True)
    for k in range(5):
        c.det(44 + k * 2 + hx, 31 + hy, (190, 170, 160)); c.det(45 + k * 2 + hx, 35 + hy, (190, 170, 160))
    if p.blink:
        for k in range(3):
            c.det(47 + hx + k, 29 + hy, BLK)
    else:
        eye_big(c, 47 + hx, 27 + hy, (252, 246, 196))


def toucan(c, p):
    Bk, Wh, Yl = ramp((36, 34, 46)), ramp((252, 244, 178)), ramp((252, 216, 62))
    Or, Bu, Rd, Lg = ramp((246, 150, 40)), ramp((62, 172, 228)), ramp((220, 42, 50)), ramp((112, 142, 198))
    dy, hy, hx = p.dy, p.dy + p.hd, p.hx
    leg(c, p, 34, 78 + dy, 2.4, Lg, 0.0, stride=3, lift=6, pawrp=Lg)
    c.chain([(28, 68 + dy), (23, 82 + dy)], [5.8, 4.2], Bk, sep=True)
    c.blob(29, 73 + dy, 5, 3.6, Rd, sep=True)
    c.blob(36, 58 + dy, 14.6, 21, Bk)
    c.blob(32, 58 + dy, 8.6, 15, ramp((24, 24, 34)), sep=True)
    scallops(c, 26, 38, 48, 70, 5, 5, 3.4, 2.6, ramp((52, 50, 66)))
    c.blob(47, 50 + dy, 7.4, 11, Wh, sep=True)
    c.det(44, 62 + dy, (220, 60, 50)); c.det(45, 62 + dy, (220, 60, 50)); c.det(46, 62 + dy, (220, 60, 50))
    leg(c, p, 42, 78 + dy, 2.4, Lg, 0.5, stride=3, lift=6, pawrp=Lg, sep=True)
    c.blob(46 + hx, 30 + hy, 10, 9, Bk, sep=True)
    c.blob(52 + hx, 26 + hy, 5.4, 5.2, Bu, dither=0.0, sep=True)
    c.chain([(52 + hx, 35 + hy), (68 + hx, 39 + hy), (80 + hx, 43 + hy)], [4.6, 4.3, 3.0], Or, sep=True)
    c.chain([(52 + hx, 28 + hy), (68 + hx, 31 + hy), (82 + hx, 37 + hy)], [7.4, 6.6, 4.4], Yl, sep=True)
    c.chain([(79 + hx, 36 + hy), (85 + hx, 40 + hy)], [4.4, 3.0], Bk, sep=True)
    c.chain([(56 + hx, 27 + hy), (60 + hx, 28 + hy)], [5.6, 5.4], Rd, dither=0.04)
    if p.blink:
        for k in range(3):
            c.det(51 + hx + k, 26 + hy, BLK)
    else:
        eye_big(c, 51 + hx, 24 + hy, (250, 244, 200))


def peacock(c, p):
    Bl, Gn, Gd, Gy = ramp((26, 104, 210)), ramp((56, 154, 108)), ramp((30, 98, 76)), ramp((142, 142, 154))
    Gold, Teal = ramp((206, 164, 54)), ramp((44, 184, 172))
    dy, hy, hx = p.dy, p.dy + p.hd, p.hx
    sw = p.tail
    leg(c, p, 42, 76 + dy, 1.9, Gy, 0.0, stride=5, lift=8, pawrp=Gy)
    ox, oy = 38, 66 + dy
    n = 14
    tips = []
    for i in range(n):
        a = math.radians(100 + i * (205 - 100) / (n - 1))
        L = 34 + (4 if i % 2 else 0)
        tx = ox + L * math.cos(a) + sw * 0.9 * (i / n)
        ty = oy - L * math.sin(a)
        c.capsule(ox, oy, tx, ty, 2.4, 1.0, Gd, sep=True)
        tips.append((tx, ty))
    for (tx, ty) in tips:
        c.blob(tx, ty, 5.4, 6.4, Gold, dither=0.0, sep=True)
        c.blob(tx, ty, 4.2, 5.2, Bl, dither=0.0)
        c.blob(tx, ty, 2.6, 3.2, Teal, dither=0.0)
        c.det(tx, ty, BLK); c.det(tx, ty + 1, BLK)
    c.blob(46, 64 + dy, 12.6, 15, Bl)
    c.blob(42, 62 + dy, 8.4, 10.4, Gn, sep=True)
    scallops(c, 36, 48, 56, 70, 5, 4.4, 3.2, 2.4, Gd)
    leg(c, p, 50, 76 + dy, 1.9, Gy, 0.5, stride=5, lift=8, pawrp=Gy, sep=True)
    c.chain([(52, 54 + dy), (56, 38 + hy), (58 + hx, 26 + hy)], [7.2, 4.8, 3.8], Bl)
    c.blob(60 + hx, 21 + hy, 5.2, 4.8, Bl, sep=True)
    c.capsule(64 + hx, 22 + hy, 69 + hx, 24 + hy, 1.9, 1.1, Gy, sep=True)
    for (sx, sy, ex, ey) in [(60, 17, 58, 8), (61, 17, 63, 7), (60.5, 16.5, 61, 6)]:
        c.chain([(sx + hx, sy + hy), (ex + hx, ey + hy)], [0.8, 0.6], ramp((70, 70, 80)), dither=0.0)
        c.blob(ex + hx, ey + hy, 1.9, 1.9, Bl, dither=0.0)
    for k in range(4):
        c.det(61 + hx + k, 19 + hy, WHT)
    if p.blink:
        c.det(62 + hx, 21 + hy, BLK); c.det(63 + hx, 21 + hy, BLK)
    else:
        c.eye(62 + hx, 20 + hy)


def swan(c, p):
    W, Wd, Or, Bk = ramp((250, 250, 255)), ramp((216, 226, 242)), ramp((246, 150, 40)), ramp((38, 36, 46))
    dy, hy, hx = p.dy, p.dy + p.hd, p.hx
    sw = p.tail * 1.5
    leg(c, p, 36, 82 + dy, 3.0, Bk, 0.0, stride=4, lift=6, pawrp=Bk)
    c.chain([(18, 72 + dy), (8, 64 + dy)], [6, 1.3], W, sep=True)
    c.blob(40, 72 + dy, 26, 14, W)
    c.blob(57, 70 + dy, 9, 10, W)
    scallops(c, 24, 52, 64, 76, 8, 5, 5.2, 3.4, Wd, dither=0.0)
    leg(c, p, 48, 82 + dy, 3.0, Bk, 0.5, stride=4, lift=6, pawrp=Bk, sep=True)
    c.chain([(58, 66 + dy), (66 + sw * .3, 52 + dy), (60 + sw * .6, 38 + hy), (66 + sw, 22 + hy), (72 + hx, 15 + hy)],
            [8.4, 5.8, 4.8, 4.2, 3.8], W)
    c.blob(73 + hx, 14 + hy, 5.8, 5.2, W, sep=True)
    c.capsule(77 + hx, 15 + hy, 86 + hx, 18 + hy, 3.2, 2.2, Or, sep=True)
    c.blob(76 + hx, 12.5 + hy, 2.8, 2.6, Bk, dither=0.0)
    c.det(82 + hx, 16 + hy, (150, 80, 20)); c.det(83 + hx, 16 + hy, (150, 80, 20))
    c.capsule(75 + hx, 12 + hy, 78 + hx, 14 + hy, 1.6, 1.4, Bk, dither=0.0)
    if p.blink:
        c.det(74 + hx, 12 + hy, (150, 150, 170)); c.det(75 + hx, 12 + hy, (150, 150, 170))
    else:
        c.det(74 + hx, 11 + hy, WHT); c.det(74 + hx, 12 + hy, BLK); c.det(75 + hx, 12 + hy, BLK)


def rooster(c, p):
    Or, Dk, Gr, Yl = ramp((208, 106, 44)), ramp((40, 50, 66)), ramp((40, 124, 98)), ramp((248, 202, 62))
    Rd, Gd, Wr = ramp((220, 38, 46)), ramp((246, 172, 46)), ramp((178, 66, 30))
    dy, hy, hx = p.dy, p.dy + p.hd, p.hx
    sw = p.tail
    leg(c, p, 40, 76 + dy, 2.5, Yl, 0.0, stride=5, lift=8, pawrp=Yl)
    for i, a in enumerate(range(105, 170, 15)):
        L = 30 + (2 if i % 2 else 0)
        ar = math.radians(a)
        c.capsule(30, 58 + dy, 30 + L * math.cos(ar) + sw * i * .3, 58 + dy - L * math.sin(ar), 3.8, 1.2, [Dk, Gr][i % 2], sep=True)
    c.chain([(28, 56 + dy), (14, 46 + dy), (11 + sw, 28 + dy)], [4.2, 3.4, 1.6], Gr, sep=True)
    c.blob(42, 62 + dy, 18, 17, Or)
    c.blob(54, 66 + dy, 9.4, 14, Dk, sep=True)
    c.blob(40, 62 + dy, 13, 11, Wr, sep=True)
    scallops(c, 32, 46, 56, 70, 6, 5, 3.8, 2.8, ramp((196, 82, 36)))
    spikes(c, 52, 46 + hy, 9, 10, 50, 215, 12, 4.5, 4.4, [Gd, Or])
    c.blob(52, 46 + hy, 9, 10, Gd, sep=True)
    leg(c, p, 50, 76 + dy, 2.7, Yl, 0.5, stride=5, lift=8, pawrp=Yl, sep=True)
    c.blob(59 + hx, 33 + hy, 6.8, 6.6, Or, sep=True)
    for (cx_, cy_) in [(55, 25), (58, 23), (61, 25), (58, 27)]:
        c.blob(cx_ + hx, cy_ + hy, 3.0, 3.2, Rd, dither=0.04, sep=True)
    c.blob(64 + hx, 41 + hy, 2.4, 4, Rd, sep=True)
    c.tri((64 + hx, 30 + hy), (72 + hx, 34 + hy), (64 + hx, 37 + hy), Yl, idx=2, sep=True)
    if p.blink:
        for k in range(3):
            c.det(61 + hx + k, 31 + hy, BLK)
    else:
        eye_big(c, 61 + hx, 29 + hy, (250, 190, 60))


def hummingbird(c, p):
    G, Gl, Rd = ramp((42, 170, 110)), ramp((126, 214, 152)), ramp((224, 44, 78))
    Wg, Wf, Dk = ramp((184, 204, 226)), ramp((142, 164, 196)), ramp((48, 42, 54))
    t = p.fl
    b = int(round(2 * math.sin(2 * math.pi * t)))
    ang = 35 + 55 * math.sin(2 * math.pi * t)
    # far wing
    a = 180 - (ang - 14)
    feather_fan(c, 38, 47 + b, a - 9, a + 9, 5, 30, 4.4, 1.2, [Wf])
    feather_fan(c, 28, 63 + b, 200, 232, 3, 16, 3.2, 1.4, [Dk, G])
    c.chain([(26, 62 + b), (40, 53 + b), (50, 45 + b)], [3.4, 6.8, 6.8], G)
    c.blob(42, 56 + b, 5.6, 3.8, Gl, dither=0.04)
    c.blob(54, 39 + b, 5.8, 5.4, G, sep=True)
    c.blob(52, 48 + b, 4.4, 3.8, Rd, dither=0.04, sep=True)
    c.chain([(59, 39 + b), (82, 43 + b)], [1.6, 0.7], Dk, dither=0.0, sep=True)
    # near wing
    a = 180 - ang
    feather_fan(c, 44, 48 + b, a - 11, a + 11, 6, 32, 5.2, 1.2, [Wg, Wf], jitter=0.12)
    c.det(56, 37 + b, WHT); c.det(57, 37 + b, BLK); c.det(56, 38 + b, BLK); c.det(57, 38 + b, BLK)
    c.det(46, 58 + b, (60, 50, 60)); c.det(47, 59 + b, (60, 50, 60))


def cardinal(c, p):
    R, Rd, Mk = ramp((210, 40, 46)), ramp((152, 28, 40)), ramp((32, 26, 36))
    Or, Lg, Rl = ramp((248, 164, 104)), ramp((200, 152, 142)), ramp((232, 74, 70))
    dy = p.hop if p.ph is not None else p.dy
    hy, hx = dy + p.hd, p.hx
    hopleg(c, p, 34, 78 + dy, 1.7, Lg)
    c.chain([(28, 72 + dy), (17, 88 + dy)], [5.4, 3.2], Rd, sep=True)
    c.blob(40, 62 + dy, 14.8, 17, R)
    c.blob(42, 70 + dy, 8, 7, Rl, dither=0.04)
    c.blob(35, 60 + dy, 9.4, 13.4, Rd, sep=True)
    scallops(c, 30, 40, 52, 70, 5, 4.6, 3.4, 2.6, ramp((172, 34, 44)))
    hopleg(c, p, 44, 78 + dy, 1.7, Lg)
    c.tri((43, 40 + hy), (46, 17 + hy), (58, 32 + hy), R, idx=2, sep=True)
    c.blob(50 + hx, 38 + hy, 9.2, 8.8, R, sep=True)
    c.blob(57 + hx, 41 + hy, 4.8, 4.4, Mk, dither=0.0, sep=True)
    c.chain([(58 + hx, 39 + hy), (67 + hx, 43 + hy)], [4.4, 2.0], Or, sep=True)
    if p.blink:
        c.det(54 + hx, 38 + hy, (110, 80, 90)); c.det(55 + hx, 38 + hy, (110, 80, 90))
    else:
        c.det(54 + hx, 37 + hy, WHT); c.det(55 + hx, 38 + hy, (230, 220, 220))


ANIMALS = [("eagle", eagle), ("macaw", macaw), ("toucan", toucan), ("peacock", peacock),
           ("swan", swan), ("rooster", rooster), ("hummingbird", hummingbird), ("cardinal", cardinal)]

N_IDLE, N_WALK = 4, 6


def frame(fn, kind, i):
    c = Cv(); fn(c, Pose(kind, i)); return c.render()


def main(only=None):
    root = "pixel_birds_v4"
    shutil.rmtree(root, ignore_errors=True)
    os.makedirs(f"{root}/frames"); os.makedirs(f"{root}/strips")
    cols = N_IDLE + N_WALK
    animals = [a for a in ANIMALS if only is None or a[0] in only]
    sheet = Image.new("RGBA", (cols * S, len(animals) * S), (0, 0, 0, 0))
    atlas = {"frames": {}, "animations": {}, "meta": {
        "app": "make_birds_v4.py", "image": "spritesheet.png", "format": "RGBA8888",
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
    sheet.resize((sheet.width, sheet.height), Image.NEAREST).save(f"{root}/preview_1x.png")
    json.dump(atlas, open(f"{root}/spritesheet.json", "w"), indent=2)
    with open(f"{root}/palette.gpl", "w") as f:
        f.write("GIMP Palette\nName: Pixel Birds v4\nColumns: 8\n#\n")
        for i, (a, b, c_) in enumerate(sorted(pal)):
            f.write(f"{a:3d} {b:3d} {c_:3d}  c{i}\n")
    open(f"{root}/README.txt", "w").write(f"""PIXEL BIRDS PACK v4
{len(animals)} animals, {S}x{S} px, transparent PNG, facing right (flip for left).
Animals (row order): {', '.join(n for n, _ in animals)}

spritesheet.png   all frames, one row per animal, {cols} columns:
                  idle_0..idle_{N_IDLE-1} (4 fps), walk_0..walk_{N_WALK-1} (9 fps)
spritesheet.json  TexturePacker-style atlas + "animations" (frames, fps, loop)
frames/           every frame as its own PNG (name_anim_index.png)
strips/           one horizontal strip per animal
palette.gpl       {len(pal)} colors (GIMP / Aseprite / Krita)
preview_1x.png    nearest-neighbour preview, not for use in game
make_birds_v4.py  generator source (Python + Pillow)

Feet rest near the bottom of the frame (row {GROUND} of {S}), so aligning the frame
bottom to the ground works for every animal.
Engine tips: Nearest/Point filtering, no mipmaps.
Unity: Sprite Mode Multiple, Grid By Cell Size {S}x{S}, Pixels Per Unit 16.
Godot: Sprite2D/AnimatedSprite2D, Hframes={cols} Vframes={len(animals)}, filter Nearest.
Phaser: load.atlas('animals','spritesheet.png','spritesheet.json').

License: CC0 - free for personal and commercial use, no credit required.
""")
    shutil.copy(__file__, f"{root}/make_birds_v4.py")
    zname = "pixel_birds_v4.zip"
    with zipfile.ZipFile(zname, "w", zipfile.ZIP_DEFLATED) as z:
        for dp, _, fs in os.walk(root):
            for f in fs:
                p = os.path.join(dp, f); z.write(p, p)
    print("done", zname, len(pal), "colors")


if __name__ == "__main__":
    main(sys.argv[1:] or None)
