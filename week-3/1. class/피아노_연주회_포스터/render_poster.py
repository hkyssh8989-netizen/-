"""Nocturne Ledger — 피아노 리사이틀 포스터 (가상 공연)
실행: python 피아노_연주회_포스터/render_poster.py
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageFilter

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
FONTS = ROOT / ".claude" / "skills" / "canvas-design" / "canvas-fonts"
WIN = Path("C:/Windows/Fonts")
PHOTO = ROOT / "피아노_스틸" / "01_seedream55_2.png"

W, H = 2400, 3400
M = 150  # outer margin

INK = (9, 11, 18)
GOLD = (201, 166, 108)
CREAM = (238, 229, 212)
MUTED = (150, 141, 124)


def font(path, size, var=None):
    f = ImageFont.truetype(str(path), size)
    if var:
        f.set_variation_by_name(var)
    return f


SERIF_KR = WIN / "NotoSerifKR-VF.ttf"
SANS_KR = WIN / "NotoSansKR-VF.ttf"
f_title = font(SERIF_KR, 250, "ExtraLight")
f_en = font(FONTS / "InstrumentSerif-Italic.ttf", 76)
f_mono = font(FONTS / "DMMono-Regular.ttf", 26)
f_mono_s = font(FONTS / "DMMono-Regular.ttf", 21)
f_name = font(SERIF_KR, 96, "Light")
f_name_en = font(FONTS / "Italiana-Regular.ttf", 44)
f_kr = font(SANS_KR, 34, "Light")
f_kr_s = font(SANS_KR, 27, "Light")
f_date = font(FONTS / "Jura-Light.ttf", 92)
f_prog = font(FONTS / "CrimsonPro-Italic.ttf", 36)
f_prog_r = font(FONTS / "CrimsonPro-Regular.ttf", 36)


def spaced(d, xy, text, f, fill, tracking=0, anchor="l"):
    """Draw text with letter-spacing. anchor: l / r / c (horizontal), baseline at y."""
    widths = [d.textlength(ch, font=f) for ch in text]
    total = sum(widths) + tracking * (len(text) - 1)
    x, y = xy
    if anchor == "r":
        x -= total
    elif anchor == "c":
        x -= total / 2
    for ch, w in zip(text, widths):
        d.text((x, y), ch, font=f, fill=fill, anchor="ls")
        x += w + tracking
    return total


def vgrad(h, stops):
    """Vertical alpha mask (L) from list of (pos 0..1, alpha 0..255), smoothstep between."""
    col = Image.new("L", (1, h))
    px = col.load()
    for y in range(h):
        t = y / (h - 1)
        for (p0, a0), (p1, a1) in zip(stops, stops[1:]):
            if p0 <= t <= p1:
                u = (t - p0) / (p1 - p0) if p1 > p0 else 0
                u = u * u * (3 - 2 * u)
                px[0, y] = int(a0 + (a1 - a0) * u)
                break
    return col.resize((W, h))


# ---------- photograph ----------
photo = Image.open(PHOTO).convert("RGB")
scale = W / photo.width
ph = photo.resize((W, round(photo.height * scale)), Image.LANCZOS)
top = 240  # crop offset: keeps spotlight beam, face lands on the golden section
canvas = ph.crop((0, top, W, top + H))

# subtle grade: cool the shadows a touch toward ink
ink_layer = Image.new("RGB", (W, H), INK)
canvas = Image.blend(canvas, ink_layer, 0.10)

# top veil for the title, bottom veil into ink for the ledger
veil = vgrad(H, [(0, 200), (0.16, 120), (0.30, 0), (0.58, 0), (0.70, 215), (0.78, 255), (1, 255)])
canvas = Image.composite(ink_layer, canvas, veil)

# faint film grain
grain = Image.effect_noise((W, H), 18).convert("RGB")
canvas = Image.blend(canvas, grain, 0.035)

d = ImageDraw.Draw(canvas)

# ---------- top ledger line ----------
y0 = M + 20
spaced(d, (M, y0), "PIANO RECITAL", f_mono, CREAM, tracking=9)
spaced(d, (W - M, y0), "SEOUL · MMXXVII", f_mono, CREAM, tracking=9, anchor="r")
d.line([(M, y0 + 30), (W - M, y0 + 30)], fill=GOLD, width=2)
spaced(d, (M, y0 + 72), "No. 20", f_mono_s, GOLD, tracking=6)
spaced(d, (W - M, y0 + 72), "C-SHARP MINOR — LENTO CON GRAN ESPRESSIONE", f_mono_s, MUTED, tracking=6, anchor="r")

# ---------- title ----------
ty = 640
spaced(d, (M - 12, ty), "마지막 녹턴", f_title, CREAM, tracking=18)
spaced(d, (M, ty + 130), "The Last Nocturne", f_en, GOLD, tracking=2)

# ---------- ledger block ----------
lx, rx = M, W - M
by = 2500
d.line([(lx, by), (rx, by)], fill=GOLD, width=2)

# pianist
spaced(d, (lx, by + 150), "서윤하", f_name, CREAM, tracking=22)
spaced(d, (lx, by + 222), "YOONHA SEO, piano", f_name_en, MUTED, tracking=6)

# date (right)
spaced(d, (rx, by + 150), "2027.01.23", f_date, CREAM, tracking=6, anchor="r")
spaced(d, (rx, by + 222), "SAT  ·  19:30", f_mono, GOLD, tracking=10, anchor="r")

# program + venue rows
py = by + 330
d.line([(lx, py - 52), (rx, py - 52)], fill=(60, 56, 50), width=1)
program = [
    ("F. CHOPIN", "Nocturne in C-sharp minor, Op. posth."),
    ("F. CHOPIN", "Ballade No. 4 in F minor, Op. 52"),
    ("R. SCHUMANN", "Kinderszenen, Op. 15"),
    ("S. RACHMANINOFF", "Prelude in B minor, Op. 32 No. 10"),
]
col2 = lx + 330
for i, (comp, work) in enumerate(program):
    yy = py + i * 56
    spaced(d, (lx, yy), comp, f_mono_s, GOLD, tracking=4)
    d.text((col2, yy), work, font=f_prog if i == 0 else f_prog_r, fill=CREAM if i == 0 else MUTED, anchor="ls")

# venue (right column, aligned to program rows)
spaced(d, (rx, py), "세종문화회관 체임버홀", f_kr, CREAM, tracking=4, anchor="r")
spaced(d, (rx, py + 56), "SEJONG CENTER · CHAMBER HALL", f_mono_s, MUTED, tracking=5, anchor="r")
spaced(d, (rx, py + 112), "R석 70,000  ·  S석 50,000", f_kr_s, MUTED, tracking=2, anchor="r")
spaced(d, (rx, py + 168), "전석 지정석 · 8세 이상 입장", f_kr_s, MUTED, tracking=2, anchor="r")

# ---------- 88-key ledger ----------
ky = 3110
kh = 70
whites = 52
kw = (rx - lx) / whites
# white-key note names starting at A0
names = ["A", "B", "C", "D", "E", "F", "G"]
for i in range(whites + 1):
    x = round(lx + i * kw)
    d.line([(x, ky), (x, ky + kh)], fill=(88, 78, 62), width=1)
d.line([(lx, ky), (rx, ky)], fill=(88, 78, 62), width=1)
d.line([(lx, ky + kh), (rx, ky + kh)], fill=(88, 78, 62), width=1)
# black keys sit after A, C, D, F, G
for i in range(whites - 1):
    n = names[i % 7]
    if n in ("A", "C", "D", "F", "G"):
        cx = lx + (i + 1) * kw
        bw = kw * 0.56
        is_csharp = n == "C"
        octave = (i + 5) // 7  # C-octave numbering from A0
        target = is_csharp and octave == 4  # the one C♯ the nocturne is built on
        fill = GOLD if target else (46, 43, 40)
        d.rectangle([round(cx - bw / 2), ky, round(cx + bw / 2), ky + kh * 0.6], fill=fill)
spaced(d, (lx, ky + kh + 42), "A0", f_mono_s, MUTED, tracking=4)
spaced(d, (rx, ky + kh + 42), "C8", f_mono_s, MUTED, tracking=4, anchor="r")
spaced(d, ((lx + rx) / 2, ky + kh + 42), "88  ·  ONE NOTE HELD", f_mono_s, MUTED, tracking=8, anchor="c")

out_png = HERE / "last_nocturne_poster.png"
canvas.save(out_png, optimize=True)
canvas.save(HERE / "last_nocturne_poster.pdf", resolution=300)
print("saved", out_png)
