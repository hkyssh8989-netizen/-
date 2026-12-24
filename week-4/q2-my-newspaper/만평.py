"""머리기사(특별 비서가 된 고양이)를 웃기게 그린 만평 1장을 만든다 → 만평.png
키는 수업 폴더 맨 위 .env 의 openai 값을 쓴다 (gpt-image-2). (화면에 키를 찍지 않음)
"""
import os, json, base64, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ENV = os.path.join(HERE, "..", "..", ".env")
key = next(l.split("=", 1)[1].strip() for l in open(ENV, encoding="utf-8") if l.startswith("openai="))

prompt = (
    "A single-panel newspaper editorial cartoon, black ink line art with light gray wash and a little red accent, "
    "hand-drawn cross-hatching, classic Korean newspaper manpyeong style, humorous and warm. "
    "Scene: a mayor's office. A smug little Siamese kitten wearing a tiny necktie sits in a big leather office chair "
    "behind a large wooden desk, proudly stamping a tall pile of documents with its paw (paw-print stamps everywhere). "
    "A mug of milk and a ball of yarn on the desk. A blank nameplate on the desk. "
    "On the left, only a human arm in a suit sleeve enters the frame, holding a small 'ADOPT ME' poster that is being "
    "ignored; no human face or body is visible at all. A cardboard box with the flap open lies discarded in the corner. "
    "Through the window, a small city skyline. No text, no letters, no words anywhere except the tiny English 'ADOPT ME'. "
    "No real people, no faces of humans."
)
req = urllib.request.Request(
    "https://api.openai.com/v1/images/generations",
    data=json.dumps({"model": "gpt-image-2", "prompt": prompt, "size": "1536x1024", "quality": "high", "n": 1}).encode(),
    headers={"Authorization": "Bearer " + key, "Content-Type": "application/json"},
)
with urllib.request.urlopen(req, timeout=300) as r:
    res = json.load(r)
with open(os.path.join(HERE, "만평.png"), "wb") as f:
    f.write(base64.b64decode(res["data"][0]["b64_json"]))
print("saved 만평.png")
