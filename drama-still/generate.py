"""Seedream 5.5 (fal)로 드라마톤 스틸 생성.

사용:
  python generate.py --prompt-file prompt.txt --out 출력폴더/01_seedream [--size 2560x1440] [--n 1]
                     [--model bytedance/seedream/v5.5/text-to-image]

FAL_KEY는 환경변수 또는 현재 폴더부터 위로 올라가며 찾은 .env 의 FAL_KEY=... 줄에서 읽는다.
"""
import argparse, json, os, pathlib, sys, urllib.error, urllib.request

DEFAULT_MODEL = "bytedance/seedream/v5.5/text-to-image"


def load_key() -> str:
    if os.environ.get("FAL_KEY"):
        return os.environ["FAL_KEY"]
    for d in [pathlib.Path.cwd(), *pathlib.Path.cwd().parents]:
        env = d / ".env"
        if env.is_file():
            for line in env.read_text(encoding="utf-8").splitlines():
                if line.startswith("FAL_KEY="):
                    return line.split("=", 1)[1].strip()
    sys.exit("FAL_KEY를 찾지 못함: 환경변수나 .env 에 FAL_KEY=... 를 넣어 주세요.")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--prompt-file", required=True)
    ap.add_argument("--out", required=True, help="확장자 없는 출력 경로. 여러 장이면 _1, _2 가 붙음")
    ap.add_argument("--size", default="2560x1440", help="WxH 또는 landscape_16_9 같은 프리셋")
    ap.add_argument("--n", type=int, default=1)
    ap.add_argument("--model", default=DEFAULT_MODEL)
    a = ap.parse_args()

    prompt = pathlib.Path(a.prompt_file).read_text(encoding="utf-8")
    if "x" in a.size:
        w, h = map(int, a.size.lower().split("x"))
        size = {"width": w, "height": h}
    else:
        size = a.size
    body = {"prompt": prompt, "image_size": size, "num_images": a.n, "output_format": "png"}

    req = urllib.request.Request(
        f"https://fal.run/{a.model}",
        data=json.dumps(body).encode(),
        headers={"Authorization": f"Key {load_key()}", "Content-Type": "application/json"},
    )
    try:
        res = json.load(urllib.request.urlopen(req, timeout=600))
    except urllib.error.HTTPError as e:
        sys.exit(f"HTTP {e.code}: {e.read().decode()[:800]}")

    out = pathlib.Path(a.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    for i, img in enumerate(res["images"], 1):
        path = out.with_name(out.name + (f"_{i}" if len(res["images"]) > 1 else "") + ".png")
        urllib.request.urlretrieve(img["url"], path)
        print("saved", path)


if __name__ == "__main__":
    main()
