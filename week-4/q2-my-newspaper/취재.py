"""「나만의 일보」 취재 스크립트 — Playwright로 네이버에 직접 들어가 날씨·시세·동물 뉴스를 모은다.

사용법 (이 폴더에서):
    python 취재.py
결과: 취재.json (모은 내용), 캡처/ (화면 캡처)
"""
import os, re, json
from datetime import datetime, timezone, timedelta
from urllib.parse import quote
from playwright.sync_api import sync_playwright

KST = timezone(timedelta(hours=9))
HERE = os.path.dirname(os.path.abspath(__file__))
SHOT = os.path.join(HERE, "캡처")
os.makedirs(SHOT, exist_ok=True)

# 경기도 전체를 보려고 북부·남부·동부·서부 도시를 고루 골랐다
CITIES = ["수원", "고양", "용인", "성남", "화성", "평택", "의정부", "파주", "포천", "양평"]
STOCKS = [("삼성전자", "005930"), ("SK하이닉스", "000660")]
# 네이버 뉴스 검색(동물·고양이·동물원, 최신순)에서 고른 기사 3개 — 첫 번째가 머리기사
NEWS = [
    "https://n.news.naver.com/mnews/article/056/0012319467?sid=104",
    "https://n.news.naver.com/mnews/article/057/0001984023?sid=104",
    "https://n.news.naver.com/mnews/article/029/0003066139?sid=102",
]


def now():
    return datetime.now(KST).strftime("%Y-%m-%d %H:%M:%S")


def search_url(q):
    return "https://search.naver.com/search.naver?query=" + quote(q)


def lines(text):
    return [t.strip() for t in text.split("\n") if t.strip()]


def parse_day(ls, label):
    """주간예보 글자에서 '오늘'/'내일' 하루치(오전·오후 날씨, 강수확률, 최저·최고)를 뽑는다."""
    for i, t in enumerate(ls):
        if t == label and i + 1 < len(ls) and re.match(r"\d+\.\d+\.$", ls[i + 1]):
            chunk = []
            for t2 in ls[i + 2:]:
                chunk.append(t2)
                if len(chunk) > 3 and chunk[-2] == "최고기온":
                    break
            pct = [c for c in chunk if c.endswith("%")]
            cond = [c for c in chunk if not c.endswith("%") and c not in ("오전", "오후", "최저기온", "최고기온")
                    and not c.endswith("°")]
            temps = [c.replace("°", "").strip() for c in chunk if c.endswith("°")]
            return {"date": ls[i + 1], "am": cond[0] if cond else "", "pm": cond[1] if len(cond) > 1 else "",
                    "rain_am": pct[0] if pct else "", "rain_pm": pct[1] if len(pct) > 1 else "",
                    "min": temps[0] if temps else "", "max": temps[1] if len(temps) > 1 else ""}
    return {}


def go(page, url):
    page.goto(url)
    page.wait_for_load_state("domcontentloaded")
    page.wait_for_timeout(3000)


data = {"collected_at": now(), "weather": [], "stocks": [], "crypto": {}, "news": []}

with sync_playwright() as p:
    b = p.chromium.launch()
    page = b.new_page(viewport={"width": 1280, "height": 1700}, locale="ko-KR", device_scale_factor=1.5)

    # 1) 날씨 — 경기도 전체 + 도시 10곳
    for city in ["경기도"] + CITIES:
        q = "경기도 날씨" if city == "경기도" else f"경기도 {city} 날씨"
        url = search_url(q)
        go(page, url)
        card = page.locator(".cs_weather_new").first
        text = card.inner_text()
        ls = lines(text)
        cur = re.search(r"현재 온도\s*\n?\s*(-?[\d.]+)°", text)
        cond = ls[ls.index("오늘의 날씨") + 1] if "오늘의 날씨" in ls else ""
        base = next((t for t in ls if t.endswith("기준")), "")
        data["weather"].append({"city": city, "query": q, "url": url, "base": base, "checked_at": now(),
                                "now_temp": cur.group(1) if cur else "", "now_cond": cond,
                                "today": parse_day(ls, "오늘"), "tomorrow": parse_day(ls, "내일")})
        if city == "경기도":
            card.screenshot(path=os.path.join(SHOT, "01_날씨_경기도.png"))

    # 2) 주식 시세
    for i, (name, code) in enumerate(STOCKS):
        q = f"{name} 주가"
        go(page, search_url(q))
        card = page.locator("#main_pack section, #main_pack div").filter(has_text="증권정보").filter(
            has_text=code).last
        text = card.inner_text()
        ls = lines(text)
        price = next((t for t in ls if re.match(r"^[\d,]+원$", t)), "")
        stamp = next((t for t in ls if t.startswith("KRX")), "")
        nxt = next((t for t in ls if t.startswith("NXT")), "")
        j = ls.index(nxt) if nxt in ls else -1
        data["stocks"].append({"name": name, "code": code, "price": price, "krx_stamp": stamp,
                               "nxt": nxt, "nxt_change": " ".join(ls[j + 1:j + 4]) if j >= 0 else "",
                               "checked_at": now(), "search_url": search_url(q),
                               "url": f"https://finance.naver.com/item/main.naver?code={code}"})
        card.screenshot(path=os.path.join(SHOT, f"{2 + i:02d}_시세_{name}.png"))

    # 3) 비트코인
    q = "비트코인 시세"
    go(page, search_url(q))
    card = page.locator("#main_pack section, #main_pack div").filter(has_text="가상자산 정보").first
    text = card.inner_text()
    ls = lines(text)
    k = ls.index("상승") if "상승" in ls else (ls.index("하락") if "하락" in ls else -1)
    data["crypto"] = {"name": "비트코인", "price": next((t for t in ls if re.match(r"^[\d,]+원$", t)), ""),
                      "direction": ls[k] if k >= 0 else "", "change": ls[k + 1] if k >= 0 else "",
                      "global": next((t for t in ls if t.startswith("글로벌")), ""),
                      "stamp": next((t for t in ls if re.match(r"^\d+\.\d+\. \d+:\d+$", t)), ""),
                      "exchange": "업비트", "checked_at": now(), "search_url": search_url(q),
                      "url": "https://m.stock.naver.com/crypto/UPBIT/BTC"}
    card.screenshot(path=os.path.join(SHOT, "04_시세_비트코인.png"))

    # 4) 뉴스 기사
    for i, url in enumerate(NEWS):
        go(page, url)
        g = lambda sel: (page.locator(sel).first.inner_text().strip() if page.locator(sel).count() else "")
        body = g("#dic_area")
        data["news"].append({"url": url, "title": g("#title_area"),
                             "press": page.locator(".media_end_head_top_logo img").first.get_attribute("alt") or "",
                             "time": g(".media_end_head_info_datestamp_time"),
                             # 기사 본문은 저작권이 있어서 앞부분 120자만 남긴다 (전문은 링크로)
                             "lede": re.sub(r"\s+", " ", body)[:120]})
        page.locator(".media_end_head").first.screenshot(path=os.path.join(SHOT, f"{5 + i:02d}_뉴스_{i + 1}.png"))

    b.close()

with open(os.path.join(HERE, "취재.json"), "w", encoding="utf-8") as f:
    json.dump(data, f, ensure_ascii=False, indent=2)
print("DONE", data["collected_at"], sorted(os.listdir(SHOT)))
