"""뉴스 하단 띠 그림을 만든다: python news_bar.py <출력 폴더>"""
import sys, pathlib
from PIL import Image, ImageDraw, ImageFont
out = pathlib.Path(sys.argv[1]); F = "C:/Windows/Fonts/malgunbd.ttf"
NAME = "냉장아재 (15세, 부엌 거주)"
LINES = ["", "제가 차갑다고요?", "반찬 쉴까 봐 그런 겁니다.", "억울해요."]
TOP, MID = 800, 904
f = lambda s: ImageFont.truetype(F, s)
for i, line in enumerate(LINES):
    im = Image.new("RGBA", (1920, 1080), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rectangle((0, TOP, 1920, MID), fill=(246, 247, 249, 255))
    d.rectangle((0, MID, 1920, 1080), fill=(14, 26, 54, 255))
    d.rectangle((0, TOP, 300, MID), fill=(208, 18, 27, 255))
    d.text((150, (TOP + MID) // 2), "단독", font=f(66), fill="white", anchor="mm")
    d.text((340, (TOP + MID) // 2), NAME, font=f(54), fill=(18, 24, 38, 255), anchor="lm")
    if line:
        d.text((960, (MID + 1080) // 2), line, font=f(76), fill="white", anchor="mm")
    im.save(out / f"bar{i}.png")
