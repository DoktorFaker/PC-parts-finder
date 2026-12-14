import json
import os
import re
import time
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import urlparse, parse_qs, urlencode, urlunparse
from playwright.sync_api import sync_playwright

RAW_WORKER_URL = os.environ["WORKER_URL"].strip()
m = re.search(r"https?://[^\s\)\]]+", RAW_WORKER_URL)
WORKER_URL = m.group(0) if m else RAW_WORKER_URL

SYNC_SECRET = os.environ["SYNC_SECRET"].strip()
PROXY_URL = os.environ.get("PROXY_URL", "").strip()

MAX_PAGES_PER_URL = 3

# Individual PC hardware components only (no full PC builds or consoles)
SEARCH_QUERIES = [
    "https://www.skelbiu.lt/skelbimai/?keywords=vaizdo+plokste&category_id=322",
    "https://www.skelbiu.lt/skelbimai/?keywords=procesorius&category_id=322",
    "https://www.skelbiu.lt/skelbimai/?keywords=pagrindine+plokste&category_id=322",
    "https://www.skelbiu.lt/skelbimai/?keywords=operatyvioji+atmintis&category_id=322",
    "https://www.skelbiu.lt/skelbimai/?keywords=maitinimo+blokas&category_id=322",
    "https://www.skelbiu.lt/skelbimai/?keywords=rtx",
    "https://www.skelbiu.lt/skelbimai/?keywords=ryzen",
    "https://www.skelbiu.lt/skelbimai/?keywords=ddr5",
]

# Reject full PCs, laptops, consoles, and accessories
EXCLUDE_PATTERN = re.compile(
    r"\b("
    r"stacionarus|zaidimu\s+kompiuter|žaidimų\s+kompiuter|gaming\s+pc|kompiuterio\s+komplekt|"
    r"pilnas\s+kompiuter|nesiojamas|nešiojamas|laptop|macbook|monitorius|"
    r"ps3|ps4|ps5|playstation|xbox|nintendo|switch|steam\s*deck|rog\s*ally|"
    r"konsol[eė]|pultelis|vairas|vr\s+akiniai|oculus|quest\s*[23]"
    r")\b",
    re.IGNORECASE
)


def parse_proxy(proxy_str: str):
    if not proxy_str:
        return None
    p = urlparse(proxy_str)
    cfg = {"server": f"{p.scheme}://{p.hostname}:{p.port}"}
    if p.username:
        cfg["username"] = p.username
    if p.password:
        cfg["password"] = p.password
    return cfg


def build_page_url(base_url: str, page_num: int = 1) -> str:
    parsed = urlparse(base_url)
    params = parse_qs(parsed.query)
    if page_num > 1:
        params["page"] = [str(page_num)]
    elif "page" in params:
        del params["page"]
    return urlunparse(parsed._replace(query=urlencode(params, doseq=True)))


def extract_cards(page):
    return page.evaluate(r"""() => {
        const results = [];
        const seenLinks = new Set();

        document.querySelectorAll("a[href*='/skelbimai/']").forEach(a => {
            const href = a.href || "";
            if (!/-\d+\.html/.test(href) || seenLinks.has(href)) return;

            // Walk up to find the outer listing row that contains BOTH the price and the thumbnail <img>
            let row = a.closest("li.simpleAds, li[class*='item'], article, tr, div[class*='item-row'], div[class*='ad-item']");
            if (!row || !row.querySelector("img")) {
                let el = a.parentElement;
                for (let depth = 0; depth < 5 && el; depth++) {
                    const txt = el.innerText || "";
                    if (txt.includes("€") && el.querySelector("img")) {
                        row = el;
                        break;
                    }
                    el = el.parentElement;
                }
            }
            if (!row) row = a.closest("li, article, div, tr") || a.parentElement;
            if (!row) return;

            const text = row.innerText || "";
            const priceMatch = text.match(/(\d[\d\s]{0,6})\s*€/);
            if (!priceMatch) return;

            const price = parseInt(priceMatch[1].replace(/\s+/g, ""), 10);
            if (isNaN(price) || price <= 0) return;

            const lines = text.split("\n").map(l => l.trim()).filter(l => l.length > 3 && !l.includes("€"));
            const title = (a.innerText.trim().length > 4 ? a.innerText.trim() : lines[0]) || "Listing";

            // Extract real thumbnail URL (prefer skelbiu CDN images over tiny UI icons)
            let img = "";
            const imgs = row.querySelectorAll("img");
            for (const imgEl of imgs) {
                const candidates = [
                    imgEl.getAttribute("data-src"),
                    imgEl.getAttribute("data-original"),
                    imgEl.getAttribute("data-lazy"),
                    imgEl.getAttribute("data-srcset")?.split(" ")[0],
                    imgEl.getAttribute("srcset")?.split(" ")[0],
                    imgEl.getAttribute("src"),
                    imgEl.currentSrc
                ];
                for (let c of candidates) {
                    if (!c) continue;
                    c = c.trim();
                    if (
                        c.startsWith("data:") ||
                        c.includes("blank") ||
                        c.includes("placeholder") ||
                        c.includes("pixel") ||
                        c.includes("/svg/") ||
                        c.endsWith(".svg") ||
                        c.includes("logo") ||
                        c.includes("icon")
                    ) continue;
                    if (c.startsWith("//")) c = "https:" + c;
                    if (c.startsWith("/")) c = window.location.origin + c;
                    if (c.startsWith("http")) {
                        img = c;
                        break;
                    }
                }
                if (img) break;
            }

            if (!img) {
                const bgEl = row.querySelector("[style*='background-image']");
                if (bgEl) {
                    const bgMatch = (bgEl.style.backgroundImage || "").match(/url\(["']?(.*?)["']?\)/);
                    if (bgMatch && bgMatch[1] && !bgMatch[1].startsWith("data:")) {
                        img = bgMatch[1].startsWith("//") ? "https:" + bgMatch[1] : bgMatch[1];
                    }
                }
            }

            seenLinks.add(href);
            results.push({
                title: title.replace(/\s+/g, " ").trim(),
                price,
                url: href,
                image: img
            });
        });
        return results;
    }""")


def upload_to_cloudflare(offers):
    if not offers:
        print("No offers collected; skipping upload.")
        return
    with_images = sum(1 for o in offers if o.get("image"))
    print(f"Uploading {len(offers)} offers ({with_images} with images) to Cloudflare KV ({WORKER_URL})...")
    req = urllib.request.Request(
        WORKER_URL,
        data=json.dumps(offers, ensure_ascii=False).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {SYNC_SECRET}",
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
        },
        method="POST"
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            print("Cloudflare response:", resp.read().decode())
    except urllib.error.HTTPError as e:
        body = e.read().decode(errors="replace")
        print(f"Cloudflare HTTP {e.code} error body: {body}")
        raise


def main():
    all_offers, seen_urls = [], set()
    proxy_cfg = parse_proxy(PROXY_URL)

    with sync_playwright() as p:
        browser = p.chromium.launch(
            headless=False,
            proxy=proxy_cfg,
            args=["--disable-blink-features=AutomationControlled"]
        )
        context = browser.new_context(
            locale="lt-LT",
            viewport={"width": 1366, "height": 768},
            user_agent="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
        )
        context.add_init_script("Object.defineProperty(navigator, 'webdriver', {get: () => undefined})")
        context.route("**/*", lambda route: route.abort() if route.request.resource_type in {"image", "font", "media"} else route.continue_())
        page = context.new_page()

        try:
            page.goto("https://www.skelbiu.lt/", wait_until="domcontentloaded", timeout=45000)
            page.wait_for_timeout(3000)
            page.evaluate("""() => {
                const btn = document.querySelector("#onetrust-accept-btn-handler, button[id*='accept']");
                if (btn) btn.click();
            }""")
            page.wait_for_timeout(1000)
        except Exception as e:
            print(f"Homepage warmup note: {e}")

        for idx, base_url in enumerate(SEARCH_QUERIES, start=1):
            for page_num in range(1, MAX_PAGES_PER_URL + 1):
                target = build_page_url(base_url, page_num=page_num)
                print(f"[{idx}/{len(SEARCH_QUERIES)}] Page {page_num}: {target}")
                try:
                    resp = page.goto(target, wait_until="domcontentloaded", referer="https://www.skelbiu.lt/", timeout=45000)
                    status = resp.status if resp else "no-resp"
                    page.wait_for_timeout(2500)
                    final_url = page.url

                    if urlparse(final_url).path.rstrip("/") == "":
                        print("   -> Redirected to homepage; skipping.")
                        break

                    page.evaluate("""async () => {
                        for (let y = 0; y < document.body.scrollHeight; y += 500) {
                            window.scrollTo(0, y);
                            await new Promise(r => setTimeout(r, 150));
                        }
                    }""")
                    page.wait_for_timeout(1200)
                    items = extract_cards(page)
                    if not items:
                        break

                    for item in items:
                        # Individual PC parts price sanity check (€10 to €2,200)
                        if item["price"] < 10 or item["price"] > 2200:
                            continue
                        # Filter out full PC builds, laptops, and consoles
                        if EXCLUDE_PATTERN.search(item["title"]) or EXCLUDE_PATTERN.search(item["url"]):
                            continue
                        if item["url"] not in seen_urls:
                            seen_urls.add(item["url"])
                            all_offers.append({
                                "id": f"sk-{len(all_offers)+1}",
                                "source": "skelbiu.lt",
                                "title": item["title"],
                                "price": item["price"],
                                "city": "LT",
                                "url": item["url"],
                                "image": item["image"],
                                "imageUrl": item["image"],
                                "thumbnail": item["image"]
                            })
                    print(f"   -> HTTP {status} | Unique PC parts so far: {len(all_offers)}")
                except Exception as e:
                    print(f"   -> Page error: {e}")
                    break
                time.sleep(1.5)

        browser.close()

    upload_to_cloudflare(all_offers)


if __name__ == "__main__":
    main()
