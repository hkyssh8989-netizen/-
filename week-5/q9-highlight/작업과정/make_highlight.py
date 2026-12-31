"""photos/ 사진과 captions.md 로 세로 영상 highlight.mp4 를 만든다. (Pillow + ffmpeg, AI 생성 없음)
실행: python make_highlight.py
"""
import re
import subprocess
from functools import lru_cache
from multiprocessing import Pool
from pathlib import Path

from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont

HERE = Path(__file__).resolve().parent.parent  # q9-highlight 폴더
W, H, FPS = 1080, 1920, 30
TITLE, PHOTO, END, FADE = 2.6, 2.7, 2.8, 0.5  # 초
SMALL, BIG = 0.76, 0.82   # 화면 대비 사진 크기: 항상 1보다 작아 사진이 잘리지 않는다
CENTER_Y = 830            # 사진 중심 높이 (아래에 자막 자리를 남긴다)
CAPTION_Y = 1755          # 자막 중심 높이
GOLD, WHITE = (255, 214, 102), (255, 255, 255)

md = (HERE / "captions.md").read_text(encoding="utf-8")
ROWS = re.findall(r"^\|\s*\d+\s*\|.*?\]\((photos/[^)]+)\)\s*\|\s*(.+?)\s*\|\s*$", md, re.M)
title_text = re.search(r"## 첫 화면 제목\s+\*\*(.+?)\*\*", md).group(1)
end_text = re.search(r"## 마지막 한마디\s+\*\*(.+?)\*\*", md).group(1)
N = len(ROWS)

# 장면: (시작, 끝, 사진 번호, 종류)
SCENES, t = [], 0.0
for kind, idx, dur in ([("title", 0, TITLE)] + [("photo", i, PHOTO) for i in range(N)]
                       + [("end", N - 1, END)]):
    SCENES.append((t, t + dur, idx, kind))
    t += dur - FADE
TOTAL = SCENES[-1][1]
FRAMES = round(TOTAL * FPS)


def font(size):
    f = ImageFont.truetype("C:/Windows/Fonts/NotoSansKR-VF.ttf", size)
    f.set_variation_by_axes([900])
    return f


def smooth(x):
    x = min(max(x, 0), 1)
    return x * x * (3 - 2 * x)


@lru_cache(None)
def photo(i):
    """흐린 배경과, 가장자리에 투명 여백을 둔 사진."""
    im = Image.open(HERE / ROWS[i][0]).convert("RGB")
    k = max(W / im.width, H / im.height) * 1.15
    bg = im.resize((round(im.width * k), round(im.height * k)))
    x, y = (bg.width - W) // 2, (bg.height - H) // 2
    bg = bg.crop((x, y, x + W, y + H)).filter(ImageFilter.GaussianBlur(45))
    bg = ImageEnhance.Brightness(bg).enhance(0.5)
    k = min(W / im.width, H / im.height) * BIG
    fg = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
    pad = Image.new("RGBA", (fg.width + 8, fg.height + 8), (*fg.getpixel((0, 0)), 0))
    pad.paste(fg, (4, 4))
    return bg, pad


@lru_cache(None)
def text_layer(kind, i):
    """[(글자, 크기, 색, 중심 y)] 를 그림자와 함께 투명 판에 그린다."""
    if kind == "title":
        words = title_text.split()
        lines = [(words[0], 210, GOLD, 690), (" ".join(words[1:-1]), 150, WHITE, 900),
                 (words[-1], 150, WHITE, 1080)]
    elif kind == "end":
        a, b = end_text.split(" ", 1)
        lines = [(a, 110, GOLD, 990), (b, 130, WHITE, 1150)]
    else:
        a, b = re.match(r"(.+?!)\s*(.+)", ROWS[i][1]).groups()
        lines = [(a, 100, GOLD, CAPTION_Y - 58), (b, 84, WHITE, CAPTION_Y + 62)]
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    shadow = Image.new("L", (W, H), 0)
    ds, dl = ImageDraw.Draw(shadow), ImageDraw.Draw(layer)
    for s, size, color, y in lines:
        while font(size).getlength(s) > W - 110:
            size -= 2
        ds.text((W / 2, y + 5), s, font=font(size), fill=230, anchor="mm", stroke_width=8)
        dl.text((W / 2, y), s, font=font(size), fill=color, anchor="mm",
                stroke_width=4, stroke_fill=(25, 18, 10))
    out = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    out.putalpha(shadow.filter(ImageFilter.GaussianBlur(9)))
    out = Image.alpha_composite(out, layer)
    box = out.getbbox()             # 글자가 있는 부분만 잘라 빠르게 붙인다
    return out.crop(box), box[:2]


def span(i):
    """같은 사진이 이어지는 구간 전체 (제목+1번, 7번+마지막은 한 번에 움직인다)."""
    ss = [s for s in SCENES if s[2] == i]
    return ss[0][0], ss[-1][1]


def render(scene, t):
    _, _, i, kind = scene
    bg, fg = photo(i)
    a, b = span(i)
    p = (t - a) / (b - a)
    if i % 2:                       # 홀수 번째는 다가가고 짝수 번째는 멀어진다
        p = 1 - p
    s = (SMALL + (BIG - SMALL) * p) / BIG
    # 소수점 위치까지 계산해 떨림 없이 확대/축소한다
    m = (1 / s, 0, fg.width / 2 * (1 - 1 / s), 0, 1 / s, fg.height / 2 * (1 - 1 / s))
    moved = fg.transform(fg.size, Image.AFFINE, m, Image.BICUBIC)
    im = bg.copy()
    im.paste(moved, ((W - fg.width) // 2, CENTER_Y - fg.height // 2), moved)
    if kind != "photo":
        im = ImageEnhance.Brightness(im).enhance(0.42 if kind == "title" else 0.6)
    return im


def put_text(im, scene, alpha):
    if alpha > 0:
        txt, pos = text_layer(scene[3], scene[2])
        im.paste(txt, pos, txt.getchannel("A").point(lambda v: round(v * alpha)))


def frame(n):
    t = n / FPS
    live = [s for s in SCENES if s[0] <= t < s[1]] or [SCENES[-1]]
    im = render(live[0], t)
    if len(live) > 1:
        x = (t - live[1][0]) / FADE
        im = Image.blend(im, render(live[1], t), smooth(x))
        # 자막끼리 겹치지 않게: 앞 자막이 다 사라진 뒤 다음 자막이 나타난다
        put_text(im, live[0], 1 - smooth(x * 2))
        put_text(im, live[1], smooth(x * 2 - 1))
    else:
        put_text(im, live[0], 1)
    if t > TOTAL - 0.4:             # 끝은 살짝 어두워지며 마무리
        im = ImageEnhance.Brightness(im).enhance(max(0, (TOTAL - t) / 0.4))
    return im.tobytes()


if __name__ == "__main__":
    assert N == 7, f"captions.md 에서 사진 {N}장을 찾았어요"
    cmd = ["ffmpeg", "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "rgb24",
           "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
           "-vf", "scale=out_color_matrix=bt709:out_range=tv",
           "-c:v", "libx264", "-preset", "fast", "-crf", "18", "-pix_fmt", "yuv420p",
           "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
           "-movflags", "+faststart", str(HERE / "highlight.mp4")]
    ff = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    with Pool(6) as pool:
        for data in pool.imap(frame, range(FRAMES), chunksize=6):
            ff.stdin.write(data)
    ff.stdin.close()
    if ff.wait():
        raise SystemExit("ffmpeg 실패")
    print(f"완료: {TOTAL:.1f}초, {FRAMES}프레임")
