"""1장(표지) 배경 그림 1장을 AI로 만든다 → images/cover-bg.png
키는 수업 폴더 맨 위 .env 의 openai 값을 쓴다 (gpt-image-2). 화면에 키를 찍지 않는다.
그림 속에는 글자를 넣지 않고, 글자는 모두 cards.html 에서 HTML 글자로 얹는다.
"""
import base64
import json
import urllib.request
from pathlib import Path

HERE = Path(__file__).parent
ENV = HERE.parent.parent / ".env"
key = next(l.split("=", 1)[1].strip() for l in ENV.read_text(encoding="utf-8").splitlines() if l.startswith("openai="))

prompt = (
    "Warm, cozy flat-lay illustration in soft gouache style, warm cream and beige palette with terracotta and "
    "honey-brown accents, soft morning sunlight, gentle paper grain texture. "
    "Composition for a vertical poster background: the TOP HALF is completely empty plain warm cream paper "
    "(no objects at all, leave it clean for a headline). "
    "In the BOTTOM HALF, arranged loosely on a cream linen tablecloth: a few curled blank paper receipts, "
    "a simple calculator with blank keys, a terracotta ceramic piggy bank, a cup of milk tea with steam, "
    "a small potted green plant, a pencil, a few round coins, and a sprig of dried flowers. "
    "Calm, tidy, friendly, end-of-year mood. "
    "Absolutely no text, no letters, no numbers, no symbols, no logos anywhere in the image; "
    "receipts and calculator keys are blank. No people, no hands."
)
req = urllib.request.Request(
    "https://api.openai.com/v1/images/generations",
    data=json.dumps({"model": "gpt-image-2", "prompt": prompt, "size": "1024x1536", "quality": "high", "n": 1}).encode(),
    headers={"Authorization": "Bearer " + key, "Content-Type": "application/json"},
)
with urllib.request.urlopen(req, timeout=300) as r:
    res = json.load(r)
out = HERE / "images" / "cover-bg.png"
out.parent.mkdir(exist_ok=True)
out.write_bytes(base64.b64decode(res["data"][0]["b64_json"]))
print("saved", out.relative_to(HERE))
