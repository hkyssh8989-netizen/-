"""
Playwright 쇼핑 탐정
- 자동 접속을 막지 않는 쇼핑몰 5곳을 Playwright(크로미움)로 직접 열어서
  가격 · 배송비 · 도착(발송)일 · 별점 · 리뷰 수를 읽고, 화면을 캡처한다.
- 장바구니 · 로그인 · 결제는 하지 않는다. 페이지를 열고 읽기만 한다.

실행:  python 탐정_playwright.py
결과:  ../screenshots/playwright/*.png , 결과.md , 결과.json
"""
import json
import re
from datetime import datetime
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
SHOT_DIR = HERE.parent / "screenshots" / "playwright"
SHOT_DIR.mkdir(parents=True, exist_ok=True)


def find(pattern, text, group=1, default="확인 못 함"):
    """본문(text)에서 정규식으로 값을 찾는다. 못 찾으면 default."""
    m = re.search(pattern, text)
    return m.group(group).strip() if m else default


def crema_summary(page, url):
    """크리마(CREMA) 리뷰 창을 열어 별점 분포와 리뷰 수를 읽는다."""
    page.goto(url, wait_until="domcontentloaded", timeout=60000)
    page.wait_for_timeout(4000)
    t = page.inner_text("body")
    labels = ["아주 좋아요", "맘에 들어요", "보통이에요", "그냥 그래요", "별로예요"]
    counts = [int(find(rf"{lab}\n(\d+)", t, default="0")) for lab in labels]
    total = sum(counts)
    avg = round(sum(c * s for c, s in zip(counts, [5, 4, 3, 2, 1])) / total, 1) if total else None
    ads = len(re.findall(r"관리자 리뷰|#광고|#협찬|인플루언서 리뷰|스탭 리뷰", t))
    return {"별점": avg, "리뷰 수": total, "별점 분포": dict(zip(labels, counts)), "첫 페이지 광고·운영진 표시": ads}


# ---------------------------------------------------------------- 사이트별 조사

def lloyd(page):
    url = "https://www.lloydgift.com/productDetail/searchProductDetail?styleNo=PR202603300007052&brandCd=LL"
    page.goto(url, wait_until="domcontentloaded", timeout=60000)
    page.get_by_text("어썸 오벌 시계 – 블라썸 핑크").first.wait_for(timeout=20000)
    page.wait_for_timeout(2000)
    t = page.inner_text("body")
    page.evaluate("window.scrollTo(0, 120)")
    page.screenshot(path=SHOT_DIR / "P1_로이드공식몰_시계.png")
    r = {
        "물건": "시계 – 블라썸 핑크", "쇼핑몰": "로이드 공식몰", "링크": url,
        "가격": find(r"블라썸 핑크\nLL2G25803X\n([\d,]+원)", t),
        "배송비": find(r"배송정보\n(\S+)", t),
        "배송": find(r"일반배송\n([^\n]+)", t) + " / 오늘출발: " + find(r"오늘출발\n(\d시[^\n(*]+)", t),
    }
    r.update(crema_summary(page,
        "https://review9.cre.ma/v2/lloydgift.com/product_reviews/list_v3?product_code=PR202603300007052"
        "&widget_style=list_v3&install_method=hardcoded&locale=ko-KR&widget_id=2&app=0"))
    return r


def eland(page):
    url = "https://www.elandmall.co.kr/i/item?itemNo=2604352679&lowerVendNo=LV23036858"
    page.goto(url, wait_until="domcontentloaded", timeout=60000)
    page.get_by_text("즉시할인가").first.wait_for(timeout=20000)
    page.wait_for_timeout(2000)
    t = page.inner_text("body")
    page.evaluate("window.scrollTo(0, 120)")
    page.screenshot(path=SHOT_DIR / "P2_이랜드몰_시계.png")
    return {
        "물건": "시계 – 블라썸 핑크", "쇼핑몰": "이랜드몰", "링크": url,
        "가격": find(r"즉시할인가[^\n]*\n\s*([\d,]+원)", t),
        "배송비": find(r"배송비\s*\t?\s*([^\n]+)", t),
        "배송": "발송예정일 " + find(r"발송예정일[^\n]*?\t\s*([^\n]+)", t),
        "별점": find(r"고객리뷰\s*\n?\s*(\d(?:\.\d)?)점", t),
        "리뷰 수": find(r"리뷰\((\d+)\)", t),
    }


def samsung(page):
    url = "https://www.samsung.com/sec/smartphones/galaxy-z-fold8/buy/"
    page.goto(url, wait_until="domcontentloaded", timeout=60000)
    page.wait_for_timeout(6000)
    t = page.inner_text("body")
    page.screenshot(path=SHOT_DIR / "P3_삼성닷컴_폴드8.png")
    return {
        "물건": "폴드8 – 라벤더 256GB", "쇼핑몰": "삼성닷컴", "링크": url,
        "페이지 제목": page.title(),
        "가격": "기준가 " + find(r"기준가\n([\d,]+)", t) + "원 → 혜택가 " + find(r"혜택가\n([\d,]+)", t) + "원",
        "배송비": "일반배송비 표시 " + ("있음" if "무료배송" in t else "없음")
                  + " / 오늘보장 " + find(r"오늘보장\(배송\) : ([^\n]+)", t),
        "배송": "도착일 표시 " + ("있음" if re.search(r"\d+/\d+\s*\(.\)\s*도착", t) else "없음"),
        "별점": find(r"(\d\.\d)\n\(([\d,]+) ?건\)", t),
        "리뷰 수": find(r"(\d\.\d)\n\(([\d,]+) ?건\)", t, group=2),
        "이벤트 참여 리뷰 표시": t.count("#삼성전자이벤트"),
    }


def danawa(page):
    url = "https://prod.danawa.com/info/?pcode=122720341"
    page.goto(url, wait_until="domcontentloaded", timeout=60000)
    page.wait_for_timeout(5000)
    t = page.inner_text("body")
    if "Access Denied" in page.title():
        # 다나와는 자동 프로그램 접속을 막는다. 우회하지 않고 막혔다고만 기록한다.
        return {"물건": "폴드8 – 라벤더 256GB", "쇼핑몰": "다나와 (가격비교)", "링크": url,
                "차단": "Access Denied — 사이트가 자동 프로그램(Playwright) 접속을 막음. 우회하지 않음."}
    page.screenshot(path=SHOT_DIR / "P4_다나와_폴드8.png")
    malls = re.findall(r"\n([\d,]+)\n원\n무료배송\n(?:최대 \d+개월\n)?([^\n]+?) [\d,]+원", t)
    return {
        "물건": "폴드8 – 라벤더 256GB", "쇼핑몰": "다나와 (가격비교)", "링크": url,
        "가격": "최저가 " + find(r"최저가\n([\d,]+)\n원", t) + "원",
        "배송비": "최저가 판매처 무료배송" if re.search(r"최저가\n[\d,]+\n원\n무료배송", t) else "확인 못 함",
        "쇼핑몰별 최저가": [f"{name} {price}원" for price, name in malls[:6]],
        "별점": find(r"쇼핑몰 상품리뷰\n(\d\.\d)점", t),
        "리뷰 수": find(r"쇼핑몰 상품리뷰\n\d\.\d점 \(([\d,]+)\)", t),
    }


def discovery(page):
    url = "https://www.discovery-expedition.com/product-detail/DXSH3111N-BRS"
    page.goto(url, wait_until="domcontentloaded", timeout=60000)
    page.get_by_text("쿠폰가").first.wait_for(timeout=20000)
    page.wait_for_timeout(2000)
    t = page.inner_text("body")
    page.screenshot(path=SHOT_DIR / "P5_디스커버리공식몰_브릭.png")
    r = {
        "물건": "브릭 – 브라운", "쇼핑몰": "디스커버리 공식몰", "링크": url,
        # 쿠폰가 뒤에는 보통 공백이 아닌 특수 공백(\xa0)이 있어서 \s 로 찾는다
        "가격": find(r"\n([\d,]+원)\n+쿠폰가", t) + " → 쿠폰가 " + find(r"쿠폰가\s*([\d,]+원)", t),
        "배송비": find(r"배송비\n([^\n]+)", t),
        "배송": "재입고 알림 표시 " + ("있음(일부 사이즈 품절 가능)" if "재입고 알림" in t else "없음"),
    }
    r.update(crema_summary(page,
        "https://review9.cre.ma/v2/discovery-expepdition.com/product_reviews/list_v3?product_code=DXSH3111N-BRS"
        "&widget_id=10&widget_style=list_v3&install_method=hardcoded&locale=ko-KR&app=0"))
    return r


# ---------------------------------------------------------------- 실행

def main():
    results = []
    with sync_playwright() as p:
        browser = p.chromium.launch()            # 화면 없이(headless) 크로미움 실행
        ctx = browser.new_context(viewport={"width": 1440, "height": 1100}, locale="ko-KR")
        page = ctx.new_page()
        for job in (lloyd, eland, samsung, danawa, discovery):
            try:
                r = job(page)
                r["결과"] = "차단됨" if "차단" in r else "성공"
            except Exception as e:                # 한 곳이 실패해도 나머지는 계속
                r = {"쇼핑몰": job.__name__, "결과": f"실패: {type(e).__name__}: {str(e)[:120]}"}
            print(json.dumps(r, ensure_ascii=False))
            results.append(r)
        browser.close()

    (HERE / "결과.json").write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding="utf-8")

    lines = [f"# Playwright 조사 결과\n", f"- 실행 시각: {datetime.now():%Y-%m-%d %H:%M}",
             "- 도구: Playwright (Python, 크로미움 headless) · 장바구니·로그인·결제 안 함\n"]
    for r in results:
        lines.append(f"## {r.get('물건', '')} · {r['쇼핑몰']}")
        for k, v in r.items():
            if k in ("물건", "쇼핑몰"):
                continue
            lines.append(f"- {k}: {', '.join(v) if isinstance(v, list) else v}")
        lines.append("")
    (HERE / "결과.md").write_text("\n".join(lines), encoding="utf-8")


if __name__ == "__main__":
    main()
