import json
import os
import re
import time
import urllib.request
from pathlib import Path
from urllib.parse import urlparse, parse_qs, urlencode, urlunparse
from playwright.sync_api import sync_playwright

CATEGORIES_FILE = Path("categories.txt")
RAW_WORKER_URL = os.environ["WORKER_URL"].strip()
# Automatically strip accidental Markdown link formatting like [https://...](https://...)
m = re.search(r"https?://[^\s\)\]]+", RAW_WORKER_URL)
WORKER_URL = m.group(0) if m else RAW_WORKER_URL

SYNC_SECRET = os.environ["SYNC_SECRET"].strip()
PROXY_URL = os.environ.get("PROXY_URL", "").strip()

MAX_SUBCATEGORIES_PER_MAIN = 6
MAX_PAGES_PER_URL = 3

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

def apply_params(base_url: str, page_num: int = 1) -> str:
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
        document.querySelectorAll("a[href*='/skelbimai/']").forEach(a => {
            const href = a.href || "";
            if (!/-\d+\.html/.test(href)) return;
            const card = a.closest("li, article, div[class*='item'], div[class*='ad'], tr") || a.parentElement?.parentElement;
            if (!card) return;
            const text = card.innerText || "";
            const priceMatch = text.match(/(\d[\d\s]{0,6})\s*€/);
            if (!priceMatch) return;
            const price = parseInt(priceMatch[1].replace(/\s+/g, ""), 10);
            if (isNaN(price) || price <= 0) return;
            const lines = text.split("\n").map(l => l.trim()).filter(l => l.length > 3 && !l.includes("€"));
            const title = (a.innerText.trim().length > 4 ? a.innerText.trim() : lines[0]) || "Listing";
            results.push({ title: title.replace(/\s+/g, " ").trim(), price, url: href });
        });
        return results;
    }""")

def discover_subcategories(page, main_url: str):
    parsed_main = urlparse(main_url)
    main_path = parsed_main.path.rstrip("/")
    if "keywords=" in parsed_main.query or not main_path.startswith("/skelbimai/"):
        return []
    return page.evaluate("""(mainPath) => {
        const found = new Set();
        document.querySelectorAll("a[href*='/skelbimai/']").forEach(a => {
            try {
                const u = new URL(a.href);
                const p = u.pathname.replace(/\/$/, "");
                // Ignore numeric pagination paths like /vaizdo-plokstes/2
                if (p.startsWith(mainPath + "/") && !/\/\d+$/.test(p) && !p.endsWith(".html") && !u.search) {
                    found.add(u.origin + p + "/");
                }
            } catch (e) {}
        });
        return Array.from(found);
    }""", main_path)[:MAX_SUBCATEGORIES_PER_MAIN]

def upload_to_cloudflare(offers):
    if not offers:
        print("No offers collected; skipping upload.")
        return
    print(f"Uploading {len(offers)} offers to Cloudflare KV ({WORKER_URL})...")
    req = urllib.request.Request(
        WORKER_URL,
        data=json.dumps(offers, ensure_ascii=False).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {SYNC_SECRET}"
        },
        method="POST"
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        print("Cloudflare response:", resp.read().decode())

def main():
    main_urls = [
        l.strip() for l in CATEGORIES_FILE.read_text(encoding="utf-8").splitlines()
        if l.strip().startswith("http")
    ]
    all_offers, seen_urls, visited = [], set(), set()
    proxy_cfg = parse_proxy(PROXY_URL)

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=False, proxy=proxy_cfg)
        context = browser.new_context(
            locale="lt-LT",
            viewport={"width": 1366, "height": 768}
        )
        context.route("**/*", lambda route: route.abort() if route.request.resource_type in {"image", "stylesheet", "font", "media"} else route.continue_())
        page = context.new_page()

        queue = list(main_urls)
        idx = 0
        while idx < len(queue):
            base_url = queue[idx]
            idx += 1
            if base_url in visited:
                continue
            visited.add(base_url)

            if base_url in main_urls and "keywords=" not in base_url:
                try:
                    page.goto(base_url, wait_until="domcontentloaded", timeout=45000)
                    page.wait_for_timeout(3000)
                    for s in discover_subcategories(page, base_url):
                        if s not in visited and s not in queue:
                            queue.append(s)
                except Exception as e:
                    print(f"Subcategory discovery skipped: {e}")

            for page_num in range(1, MAX_PAGES_PER_URL + 1):
                target = apply_params(base_url, page_num=page_num)
                print(f"[{idx}/{len(queue)}] Page {page_num}: {target}")
                try:
                    page.goto(target, wait_until="domcontentloaded", timeout=45000)
                    page.wait_for_timeout(4000 if (idx == 1 and page_num == 1) else 2500)
                    items = extract_cards(page)
                    if not items:
                        break
                    for item in items:
                        if item["url"] not in seen_urls:
                            seen_urls.add(item["url"])
                            all_offers.append({
                                "id": f"sk-{len(all_offers)+1}",
                                "source": "skelbiu.lt",
                                "title": item["title"],
                                "price": item["price"],
                                "city": "LT",
                                "url": item["url"]
                            })
                    print(f"   -> Collected {len(all_offers)} unique offers")
                except Exception as e:
                    print(f"   -> Page error: {e}")
                    break
                time.sleep(1.5)

        browser.close()

    upload_to_cloudflare(all_offers)

if __name__ == "__main__":
    main()
