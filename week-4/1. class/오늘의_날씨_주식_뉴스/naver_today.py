"""네이버에서 오늘 날씨·주식·뉴스를 검색해 캡처하고 내용을 JSON으로 저장하는 Playwright 스크립트.

사용법 (이 폴더에서):
    python naver_today.py 캡처 data.json
"""
import sys, os, json
from playwright.sync_api import sync_playwright

shot_dir = sys.argv[1]   # 캡처 저장 폴더
data_path = sys.argv[2]  # 추출 데이터 json
os.makedirs(shot_dir, exist_ok=True)
data = {}


def snap(loc, name):
    loc.scroll_into_view_if_needed()
    loc.page.wait_for_timeout(1200)
    loc.screenshot(path=os.path.join(shot_dir, name))
    return name


def search(page, q):
    page.goto("https://search.naver.com/search.naver?query=" + q)
    page.wait_for_load_state("domcontentloaded")
    page.wait_for_timeout(3000)


with sync_playwright() as p:
    b = p.chromium.launch()
    page = b.new_page(viewport={"width": 1280, "height": 1700}, locale="ko-KR",
                      device_scale_factor=1.5)

    # 1) 날씨
    search(page, "오늘 날씨")
    card = page.locator(".cs_weather_new").first
    data["weather_url"] = page.url
    data["weather_text"] = card.inner_text()
    snap(page.locator(".weather_info").first, "01_날씨_현재.png")
    snap(card, "02_날씨_전체카드.png")

    # 2) 주식
    search(page, "오늘 주식")
    card = page.locator(".sc-npay-ssr").first
    data["stock_url"] = page.url
    data["stock_text"] = card.inner_text()
    snap(card, "03_주식_증권정보_1.png")
    try:
        nxt = card.locator("button[class*=next], a[class*=next], button:has-text('다음')").first
        if nxt.count() > 0:
            nxt.click()
            page.wait_for_timeout(1500)
            data["stock_text_page2"] = card.inner_text()
            snap(card, "04_주식_증권정보_2.png")
    except Exception as e:
        data["stock_page2_error"] = str(e)

    # 3) 뉴스 검색 결과
    search(page, "오늘 뉴스")
    sec = page.locator("#main_pack > section, #main_pack > div").filter(
        has=page.locator("h2", has_text="뉴스")).filter(
        has_not=page.locator("h2", has_text="관련")).first
    data["news_search_url"] = page.url
    data["news_search_text"] = sec.inner_text()
    snap(sec, "05_뉴스_검색결과.png")

    # 4) 네이버 뉴스 분야별 헤드라인
    data["headlines"] = {}
    for i, (code, name) in enumerate([("100", "정치"), ("101", "경제"), ("102", "사회"), ("105", "IT과학")]):
        page.goto("https://news.naver.com/section/" + code)
        page.wait_for_load_state("domcontentloaded")
        page.wait_for_timeout(2500)
        block = page.locator(".as_section_headline").first
        items = page.evaluate("""() => [...document.querySelectorAll('.as_section_headline .sa_item')].map(li => ({
            title: (li.querySelector('.sa_text_strong')||{}).innerText || '',
            press: (li.querySelector('.sa_text_press')||{}).innerText || '',
            lede: ((li.querySelector('.sa_text_lede')||{}).innerText || '').slice(0, 120),
            url: (li.querySelector('a.sa_text_title')||{}).href || ''
        }))""")
        data["headlines"][name] = {"url": page.url, "items": items}
        snap(block, f"{6 + i:02d}_헤드라인_{name}.png")

    b.close()

with open(data_path, "w", encoding="utf-8") as f:
    json.dump(data, f, ensure_ascii=False, indent=2)
print("DONE", sorted(os.listdir(shot_dir)))
