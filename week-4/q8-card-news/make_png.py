"""cards.html 의 카드 5장을 1080x1350 PNG로 cards/01.png ~ 05.png 에 저장한다."""
from pathlib import Path
from playwright.sync_api import sync_playwright

HERE = Path(__file__).parent
with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={"width": 1200, "height": 1500})
    page.goto((HERE / "cards.html").as_uri())
    page.wait_for_load_state("networkidle")
    page.evaluate("document.fonts.ready")
    for i in range(1, 6):
        out = HERE / "cards" / f"{i:02d}.png"
        out.parent.mkdir(exist_ok=True)
        page.locator(f"#card{i}").screenshot(path=str(out))
        print("saved", f"cards/{out.name}")
    browser.close()
