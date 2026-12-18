"""Nocturnal Census — 서울의 겨울밤 (museum poster)."""
import math
import random
import sys
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageChops

OUT = sys.argv[1]
FONTS = "C:/Users/LG/.claude/skills/canvas-design/canvas-fonts/"
WIN = "C:/Windows/Fonts/"

W, H = 2480, 3508          # A4 @ 300 dpi
SS = 2                     # supersampling
M = 150                    # outer margin
X0, X1 = M, W - M


def s(v):
    return int(round(v * SS))


# ── palette ────────────────────────────────────────────────────────────────
SKY_TOP = (5, 7, 15)
SKY_HOR = (21, 23, 38)
RIV_TOP = (9, 11, 21)
RIV_BOT = (5, 6, 12)
DARK_WIN = (25, 30, 46)
WARM_A = (236, 176, 98)
WARM_B = (252, 216, 156)
COOL = (176, 204, 236)
RED = (226, 64, 52)
INK = (206, 210, 222)
INK2 = (122, 130, 152)
RULE = (54, 60, 82)

rng = random.Random(1218)

# ── fonts ──────────────────────────────────────────────────────────────────
def vf(path, size, wght):
    f = ImageFont.truetype(path, s(size))
    f.set_variation_by_axes([wght])
    return f


def mono(size):
    return ImageFont.truetype(FONTS + "DMMono-Regular.ttf", s(size))


def krs(size, wght=300):
    return vf(WIN + "NotoSansKR-VF.ttf", size, wght)


def is_kr(ch):
    o = ord(ch)
    return 0xAC00 <= o <= 0xD7A3 or 0x3130 <= o <= 0x318F or ch in "—·°"


def runs(text):
    out, cur, kind = [], "", None
    for ch in text:
        k = is_kr(ch)
        if ch == " " and kind is not None:
            k = kind
        if kind is None or k == kind:
            cur += ch
            kind = k
        else:
            out.append((cur, kind))
            cur, kind = ch, k
    if cur:
        out.append((cur, kind))
    return out


def text_w(text, lf, kf, track=0):
    w = 0
    for seg, k in runs(text):
        f = kf if k else lf
        for ch in seg:
            w += f.getlength(ch) + s(track)
    return w - s(track)


BOXES = []  # text bounding boxes in SS px — snow keeps out of these


def draw_text(d, x, y, text, lf, kf, fill, track=0, align="l"):
    """x, y are final-px; y is the baseline."""
    w = text_w(text, lf, kf, track)
    px = s(x) - (w if align == "r" else w / 2 if align == "c" else 0)
    start = px
    for seg, k in runs(text):
        f = kf if k else lf
        for ch in seg:
            d.text((px, s(y)), ch, font=f, fill=fill, anchor="ls")
            px += f.getlength(ch) + s(track)
    asc = max(lf.getmetrics()[0], kf.getmetrics()[0])
    BOXES.append((start, s(y) - asc * 0.78, start + w, s(y) + asc * 0.22))
    return w / SS


def lerp(a, b, t):
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(3))


# ── canvas & atmosphere ────────────────────────────────────────────────────
HOR = 2240           # horizon (far embankment)
RIV_END = 2750       # river fades out here

img = Image.new("RGB", (s(W), s(H)), SKY_TOP)
d = ImageDraw.Draw(img)
for y in range(s(H)):
    fy = y / SS
    if fy <= HOR:
        t = (fy / HOR) ** 2.4
        c = lerp(SKY_TOP, SKY_HOR, t)
    else:
        t = min(1.0, (fy - HOR) / (RIV_END - HOR))
        c = lerp(RIV_TOP, RIV_BOT, t ** 0.7) if fy < RIV_END + 400 else RIV_BOT
        if fy > RIV_END:
            c = lerp(RIV_BOT, (4, 5, 10), min(1, (fy - RIV_END) / 700))
    d.line([(0, y), (s(W), y)], fill=c)

# river surface — perspective hairlines
N_LINES = 46
for i in range(1, N_LINES):
    t = (i / N_LINES) ** 1.85
    y = HOR + 8 + t * (RIV_END - HOR - 8)
    a = 0.55 * (1 - t) ** 0.6 + 0.12
    c = lerp(RIV_TOP, (30, 35, 54), a)
    d.line([(s(X0), s(y)), (s(X1), s(y))], fill=c, width=1)

# ── towers: the census ─────────────────────────────────────────────────────
HOURS = ["22:00", "23:00", "00:00", "01:00", "02:00", "03:00", "04:00"]
P_LIT = [0.60, 0.45, 0.32, 0.205, 0.125, 0.068, 0.034]
P_COOL = [0.04, 0.06, 0.10, 0.15, 0.24, 0.34, 0.46]
ROWS = [64, 71, 58, 69, 76, 61, 67]
COLS = 9
WW, WH = 17, 9         # window
CP, RP = 26, 22        # column / row pitch
TW = (COLS - 1) * CP + WW
GAP = (X1 - X0 - 7 * TW) / 6

towers = []
for i in range(7):
    tx = X0 + i * (TW + GAP)
    rows = ROWS[i]
    top = HOR - 14 - (rows - 1) * RP - WH
    wins = []
    for r in range(rows):
        wy = HOR - 14 - r * RP - WH
        for unit in range(3):
            household = rng.random() < P_LIT[i]
            cool_house = rng.random() < P_COOL[i]
            for cc in range(3):
                c = unit * 3 + cc
                wx = tx + c * CP
                lit = household and rng.random() < (0.78 if cc != 1 else 0.62)
                kind = ("cool" if cool_house else "warm") if lit else "dark"
                wins.append((wx, wy, kind))
    towers.append(dict(x=tx, top=top, wins=wins,
                       lit=sum(1 for w in wins if w[2] != "dark")))

# reflections (drawn first, under nothing)
refl = Image.new("RGB", img.size, (0, 0, 0))
rd = ImageDraw.Draw(refl)
K = 0.315
MAXD = HOR - min(t["top"] for t in towers)
for t in towers:
    for wx, wy, kind in t["wins"]:
        if kind == "dark":
            continue
        dist = HOR - (wy + WH / 2)
        ry = HOR + 10 + dist * K
        fade = max(0.0, 1 - dist / MAXD) ** 1.35
        if ry > RIV_END - 6 or fade <= 0.02:
            continue
        base = COOL if kind == "cool" else lerp(WARM_A, WARM_B, rng.random())
        col = tuple(int(v * 0.62 * fade) for v in base)
        sway = math.sin(ry * 0.093 + t["x"] * 0.01) * 3.2
        pieces = 1 if rng.random() < 0.7 else 2
        span = WW * (1.0 + rng.random() * 0.55)
        x = wx + sway - (span - WW) / 2
        if pieces == 1:
            rd.rectangle([s(x), s(ry), s(x + span), s(ry + 2.4)], fill=col)
        else:
            cut = span * (0.35 + rng.random() * 0.3)
            rd.rectangle([s(x), s(ry), s(x + cut - 2), s(ry + 2.4)], fill=col)
            rd.rectangle([s(x + cut + 2), s(ry), s(x + span), s(ry + 2.4)], fill=col)

# streetlights along the far embankment
LAMP_Y = HOR - 5
lamps = []
x = X0 + 6
while x <= X1 - 6:
    lamps.append(x)
    x += 38.6
for lx in lamps:
    # broken vertical streak of dashes in the water
    y = HOR + 8
    k = 0
    while y < HOR + 150:
        f = (1 - (y - HOR) / 150) ** 2.0
        col = tuple(int(v * 0.30 * f) for v in (255, 196, 128))
        wdt = 2.4 + 1.6 * f
        sw = math.sin(y * 0.11 + lx * 0.07) * 1.6
        rd.rectangle([s(lx - wdt / 2 + sw), s(y), s(lx + wdt / 2 + sw), s(y + 1.6)], fill=col)
        y += 5.6 + k * 0.32
        k += 1

refl = refl.filter(ImageFilter.GaussianBlur(s(0.6)))
img = ImageChops.add(img, refl)
d = ImageDraw.Draw(img)

# glow layer for lit windows + lamps
glow = Image.new("RGB", img.size, (0, 0, 0))
gd = ImageDraw.Draw(glow)
for t in towers:
    for wx, wy, kind in t["wins"]:
        if kind == "dark":
            continue
        c = COOL if kind == "cool" else WARM_A
        gd.rectangle([s(wx - 2), s(wy - 2), s(wx + WW + 2), s(wy + WH + 2)], fill=c)
for lx in lamps:
    gd.ellipse([s(lx - 5), s(LAMP_Y - 5), s(lx + 5), s(LAMP_Y + 5)], fill=(255, 200, 130))
glow = glow.filter(ImageFilter.GaussianBlur(s(9)))
glow = glow.point(lambda v: int(v * 0.42))
img = ImageChops.screen(img, glow)
d = ImageDraw.Draw(img, "RGBA")

# embankment hairline
d.line([(s(X0), s(HOR)), (s(X1), s(HOR))], fill=(48, 54, 76), width=s(1))

# windows, crisp
for t in towers:
    for wx, wy, kind in t["wins"]:
        if kind == "dark":
            v = rng.randint(-4, 4)
            c = tuple(max(0, ch + v) for ch in DARK_WIN)
        elif kind == "cool":
            c = lerp(COOL, (214, 230, 248), rng.random() * 0.6)
        else:
            c = lerp(WARM_A, WARM_B, rng.random())
        d.rectangle([s(wx), s(wy), s(wx + WW) - 1, s(wy + WH) - 1], fill=c)

# lamps
for lx in lamps:
    d.ellipse([s(lx - 2.1), s(LAMP_Y - 2.1), s(lx + 2.1), s(LAMP_Y + 2.1)], fill=(255, 222, 170))

# the hairline tower in the gap — one red light
gx = towers[3]["x"] - GAP / 2
NT_TOP = 412
d.line([(s(gx), s(NT_TOP)), (s(gx), s(HOR - 1))], fill=(62, 70, 96), width=s(1.6))
d.rectangle([s(gx - 3.5), s(NT_TOP + 150), s(gx + 3.5), s(NT_TOP + 155)], fill=(62, 70, 96))
rglow = Image.new("RGB", img.size, (0, 0, 0))
ImageDraw.Draw(rglow).ellipse([s(gx - 9), s(NT_TOP - 9), s(gx + 9), s(NT_TOP + 9)], fill=RED)
rglow = rglow.filter(ImageFilter.GaussianBlur(s(8))).point(lambda v: int(v * 0.8))
img = ImageChops.screen(img, rglow)
d = ImageDraw.Draw(img, "RGBA")
d.ellipse([s(gx - 3.4), s(NT_TOP - 3.4), s(gx + 3.4), s(NT_TOP + 3.4)], fill=RED)

# ── typography ─────────────────────────────────────────────────────────────
M22, M24, M30 = mono(22), mono(24), mono(30)
K22, K24, K26 = krs(22), krs(24), krs(26)

# header
draw_text(d, X0, 182, "야간미술관 겨울 특별전", M24, K26, INK, track=1.5)
draw_text(d, X1, 182, "2026.12.19 — 2027.02.28", M24, K26, INK, track=1.5, align="r")
d.line([(s(X0), s(206)), (s(X1), s(206))], fill=RULE, width=s(1))
draw_text(d, X0, 250, "FIG. 1   북쪽 강변, 켜진 창의 수   22:00 — 04:00", M22, K22, INK2, track=1.2)
draw_text(d, X1, 250, "37.5326° N   126.9900° E   −11.4 °C", M22, K22, INK2, track=1.2, align="r")

# hour labels above each tower
for t, hr in zip(towers, HOURS):
    cx = t["x"] + TW / 2
    draw_text(d, cx, t["top"] - 34, hr, M22, K22, INK2, track=1.5, align="c")
    d.line([(s(cx), s(t["top"] - 22)), (s(cx), s(t["top"] - 10))], fill=RULE, width=s(1))

# the red light's quiet label
draw_text(d, gx + 16, NT_TOP + 7, "236.7 m", M22, K22, INK2, track=1.2)

# census row
draw_text(d, X0, 2826, "켜진 창   LIT WINDOWS", M22, K22, INK2, track=1.2)
lx = X1
for label, sw in [("눈", "snow"), ("꺼진 창", "dark"), ("화면 빛", "cool"), ("전등", "warm")]:
    w = draw_text(d, lx, 2826, label, M22, K22, INK2, align="r")
    lx -= w + 14
    sq = 13
    if sw == "snow":
        d.ellipse([s(lx - 8), s(2826 - 12), s(lx - 2), s(2826 - 6)], fill=INK)
        lx -= 8
    else:
        c = {"dark": (52, 60, 84), "cool": COOL, "warm": WARM_B}[sw]
        d.rectangle([s(lx - sq), s(2826 - 13), s(lx), s(2826 - 13 + sq * 0.6)], fill=c)
        lx -= sq
    lx -= 40
for t in towers:
    cx = t["x"] + TW / 2
    draw_text(d, cx, 2880, f"{t['lit']:03d}", M30, K26, INK, track=3, align="c")

d.line([(s(X0), s(2926)), (s(X1), s(2926))], fill=RULE, width=s(1))

# title block
TITLE = vf(WIN + "NotoSerifKR-VF.ttf", 232, 200)
draw_text(d, X0 - 8, 3166, "서울의 겨울밤", TITLE, TITLE, INK, track=6)
print("title top", (s(3166)-TITLE.getbbox("서울의 겨울밤", anchor="ls")[1]*-1)/SS if False else 3166+TITLE.getbbox("서울의 겨울밤", anchor="ls")[1]/SS, "bottom", 3166+TITLE.getbbox("서울의 겨울밤", anchor="ls")[3]/SS)
EN = ImageFont.truetype(FONTS + "InstrumentSerif-Italic.ttf", s(66))
print("en top", 3284+EN.getbbox("Seoul", anchor="ls")[1]/SS)
draw_text(d, X0, 3284, "Seoul, a Winter Night", EN, EN, INK, track=1)
draw_text(d, X0, 3358, "눈 내리는 밤, 하나씩 꺼지는 창을 세다.", M24, K24, INK2, track=1.5)

ry = 3078
for line in ["야간 개장   18:00 — 24:00", "제1전시실   GALLERY ONE", "매일 개관   OPEN EVERY NIGHT"]:
    draw_text(d, X1, ry, line, M22, K22, INK, track=1.4, align="r")
    ry += 44
draw_text(d, X1, 3358, "MUSEUM OF THE NIGHT, SEOUL", M22, K22, INK2, track=2.4, align="r")

# ── snow, last, keeping out of type ────────────────────────────────────────
snow = Image.new("RGBA", img.size, (0, 0, 0, 0))
sd = ImageDraw.Draw(snow)
PAD = s(12)
boxes = [(a - PAD, b - PAD, c + PAD, e + PAD) for a, b, c, e in BOXES]
CELL = 33
y = 290
while y < 2880:
    x = 6
    while x < W - 6:
        fx = x + rng.random() * CELL
        fy = y + rng.random() * CELL
        if fy > 2880 or fx > W - 8:
            x += CELL
            continue
        depth = rng.random() ** 2.2           # most flakes are far & small
        r = 0.7 + depth * 2.9
        a = int(40 + depth * 150)
        if fy > HOR:                          # snow thins over the water
            a = int(a * max(0.0, 1 - (fy - HOR) / (2880 - HOR)) ** 0.8)
        X, Y = s(fx), s(fy)
        if a > 8 and not any(b[0] <= X <= b[2] and b[1] <= Y <= b[3] for b in boxes):
            sd.ellipse([X - s(r), Y - s(r), X + s(r), Y + s(r)], fill=(232, 238, 250, a))
        x += CELL
    y += CELL
img = img.convert("RGBA")
img = Image.alpha_composite(img, snow).convert("RGB")

final = img.resize((W, H), Image.LANCZOS)
final.save(OUT + ".png", dpi=(300, 300))
final.save(OUT + ".pdf", resolution=300)
print("lit:", [t["lit"] for t in towers], "boxes:", len(BOXES))
