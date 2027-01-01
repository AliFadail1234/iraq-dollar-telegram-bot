"""
مستخرج أسعار صرف الدولار مقابل الدينار العراقي.
المصدر الافتراضي: https://iraqsm.com/fx?hl=ar-SA
"""

from __future__ import annotations

import json
import logging
import os
import re
from dataclasses import dataclass, asdict
from typing import Any

import requests
from bs4 import BeautifulSoup

logger = logging.getLogger(__name__)

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/131.0.0.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8",
    "Accept-Language": "ar-IQ,ar;q=0.9,en-US;q=0.8,en;q=0.7",
}

MIN_VALID_RATE = 100_000
MAX_VALID_RATE = 250_000

ARABIC_DIGITS_MAP = str.maketrans("٠١٢٣٤٥٦٧٨٩٬،", "0123456789,,")


@dataclass
class MarketRate:
    market_id: str
    label: str
    buy: int | None
    sell: int | None
    is_official: bool = False

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def normalize_digits(text: str) -> str:
    return text.translate(ARABIC_DIGITS_MAP)


def parse_rate_number(raw: str) -> int | None:
    cleaned = normalize_digits(raw)
    cleaned = re.sub(r"[^\d.]", "", cleaned)
    if not cleaned:
        return None
    try:
        if re.fullmatch(r"\d{3}\.\d{3}", cleaned):
            value = int(cleaned.replace(".", ""))
        else:
            value = int(float(cleaned))
        if MIN_VALID_RATE <= value <= MAX_VALID_RATE:
            return value
        if 100.0 <= value <= 250.0:
            scaled = int(round(float(cleaned) * 1000))
            if MIN_VALID_RATE <= scaled <= MAX_VALID_RATE:
                return scaled
    except ValueError:
        return None
    return None


def extract_numbers_in_range(text: str) -> list[int]:
    normalized = normalize_digits(text)
    candidates = re.findall(r"\b1\d{2}[,.]?\d{3}\b|\b2\d{2}[,.]?\d{3}\b", normalized)
    values: list[int] = []
    for item in candidates:
        num = parse_rate_number(item)
        if num is not None:
            values.append(num)
    return values


def _extract_from_json_recursive(obj: Any, markets: list[dict[str, Any]]) -> dict[str, MarketRate]:
    found: dict[str, MarketRate] = {}

    def walk(node: Any) -> None:
        if isinstance(node, dict):
            serialized = normalize_digits(json.dumps(node, ensure_ascii=False)).lower()
            nums_buy: int | None = None
            nums_sell: int | None = None

            for key, val in node.items():
                k = str(key).lower()
                if isinstance(val, (int, float, str)):
                    parsed = parse_rate_number(str(val))
                    if parsed is not None:
                        if any(tag in k for tag in ("buy", "bid", "شراء")):
                            nums_buy = parsed
                        elif any(tag in k for tag in ("sell", "ask", "بيع", "rate", "price", "value", "سعر")):
                            nums_sell = parsed

            if nums_buy is not None or nums_sell is not None:
                for m in markets:
                    if m["id"] in found:
                        continue
                    if any(kw.lower() in serialized for kw in m["keywords"]):
                        effective_sell = nums_sell if nums_sell is not None else nums_buy
                        effective_buy = nums_buy if nums_buy is not None else nums_sell
                        found[m["id"]] = MarketRate(
                            market_id=m["id"],
                            label=m["label"],
                            buy=effective_buy,
                            sell=effective_sell,
                            is_official=bool(m.get("is_official", False)),
                        )
                        break

            for val in node.values():
                if isinstance(val, (dict, list)):
                    walk(val)
        elif isinstance(node, list):
            for item in node:
                walk(item)

    walk(obj)
    return found


def _extract_from_text_lines(text: str, markets: list[dict[str, Any]]) -> dict[str, MarketRate]:
    found: dict[str, MarketRate] = {}
    lines = [line.strip() for line in normalize_digits(text).splitlines() if line.strip()]

    for i, line in enumerate(lines):
        low = line.lower()
        for m in markets:
            if m["id"] in found:
                continue
            if not any(kw.lower() in low for kw in m["keywords"]):
                continue

            window = " ".join(lines[i : i + 3])
            prices = extract_numbers_in_range(window)
            if not prices:
                continue

            if len(prices) >= 2:
                low_p, high_p = min(prices[0], prices[1]), max(prices[0], prices[1])
                if high_p - low_p <= 5_000:
                    buy_val, sell_val = low_p, high_p
                else:
                    buy_val, sell_val = prices[0], prices[0]
            else:
                buy_val = sell_val = prices[0]

            found[m["id"]] = MarketRate(
                market_id=m["id"],
                label=m["label"],
                buy=buy_val,
                sell=sell_val,
                is_official=bool(m.get("is_official", False)),
            )

    return found


def _extract_from_css_selector(soup: BeautifulSoup, selector: str, markets: list[dict[str, Any]]) -> dict[str, MarketRate]:
    if not selector:
        return {}
    elements = soup.select(selector)
    if not elements:
        return {}
    combined_text = "\n".join(el.get_text(" ", strip=True) for el in elements)
    return _extract_from_text_lines(combined_text, markets)


def fetch_from_api(api_url: str, markets: list[dict[str, Any]]) -> list[MarketRate]:
    logger.info("Fetching direct API endpoint: %s", api_url)
    resp = requests.get(api_url, headers=HEADERS, timeout=20)
    resp.raise_for_status()
    data = resp.json()
    found = _extract_from_json_recursive(data, markets)
    return [found[m["id"]] for m in markets if m["id"] in found]


def fetch_from_http(url: str, markets: list[dict[str, Any]], css_selector: str = "") -> list[MarketRate]:
    logger.info("Fetching HTML via HTTP: %s", url)
    resp = requests.get(url, headers=HEADERS, timeout=25)
    resp.raise_for_status()
    html = resp.text
    soup = BeautifulSoup(html, "lxml")

    found: dict[str, MarketRate] = {}

    if css_selector:
        found.update(_extract_from_css_selector(soup, css_selector, markets))

    next_script = soup.find("script", id="__NEXT_DATA__")
    if next_script and next_script.string:
        try:
            next_data = json.loads(next_script.string)
            for k, v in _extract_from_json_recursive(next_data, markets).items():
                found.setdefault(k, v)
        except json.JSONDecodeError:
            pass

    for script in soup.find_all("script", attrs={"type": re.compile("json", re.I)}):
        if script.string:
            try:
                parsed = json.loads(script.string)
                for k, v in _extract_from_json_recursive(parsed, markets).items():
                    found.setdefault(k, v)
            except json.JSONDecodeError:
                continue

    if len(found) < max(1, len(markets) // 2):
        text = soup.get_text("\n", strip=True)
        for k, v in _extract_from_text_lines(text, markets).items():
            found.setdefault(k, v)

    return [found[m["id"]] for m in markets if m["id"] in found]


def _try_parse_ws_payload(raw: Any, bucket: list[Any]) -> None:
    if isinstance(raw, bytes):
        try:
            text = raw.decode("utf-8", errors="ignore")
        except Exception:
            return
    else:
        text = str(raw)
    text = text.strip()
    if not text:
        return
    # يدعم Socket.IO مثل 42["fx", {...}] أو JSON مباشر
    json_start = min(
        (idx for idx in (text.find("{"), text.find("[")) if idx != -1),
        default=-1,
    )
    if json_start == -1:
        return
    try:
        payload = json.loads(text[json_start:])
        bucket.append(payload)
    except Exception:
        pass


def _extract_combined(
    captured_json: list[Any],
    html: str,
    rendered_text: str,
    markets: list[dict[str, Any]],
    css_selector: str,
) -> dict[str, MarketRate]:
    found: dict[str, MarketRate] = {}

    for payload in captured_json:
        for k, v in _extract_from_json_recursive(payload, markets).items():
            found.setdefault(k, v)

    if css_selector and html:
        soup = BeautifulSoup(html, "lxml")
        for k, v in _extract_from_css_selector(soup, css_selector, markets).items():
            found.setdefault(k, v)

    if rendered_text:
        for k, v in _extract_from_text_lines(rendered_text, markets).items():
            found.setdefault(k, v)

    return found


def fetch_with_playwright(url: str, markets: list[dict[str, Any]], css_selector: str = "") -> list[MarketRate]:
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        logger.warning("Playwright is not installed; skipping headless browser mode.")
        return []

    logger.info("Fetching live page with Playwright (domcontentloaded + polling): %s", url)
    captured_json: list[Any] = []
    html = ""
    rendered_text = ""
    found: dict[str, MarketRate] = {}

    with sync_playwright() as p:
        browser = p.chromium.launch(
            headless=True,
            args=["--disable-blink-features=AutomationControlled", "--no-sandbox"],
        )
        context = browser.new_context(
            locale="ar-IQ",
            user_agent=HEADERS["User-Agent"],
            viewport={"width": 1280, "height": 900},
        )
        page = context.new_page()

        def handle_response(response: Any) -> None:
            try:
                ct = response.headers.get("content-type", "")
                if "json" in ct.lower() and response.status == 200:
                    payload = response.json()
                    captured_json.append(payload)
            except Exception:
                pass

        def handle_websocket(ws: Any) -> None:
            try:
                ws.on("framereceived", lambda frame: _try_parse_ws_payload(frame, captured_json))
            except Exception:
                pass

        page.on("response", handle_response)
        page.on("websocket", handle_websocket)

        try:
            # نستخدم domcontentloaded بدلاً من networkidle لأن المواقع المباشرة تحدث كل ثوانٍ ولا تتوقف شبكتها أبداً
            page.goto(url, wait_until="domcontentloaded", timeout=60_000)
        except Exception as exc:
            logger.warning("Initial domcontentloaded warning: %s; trying commit fallback.", exc)
            page.goto(url, wait_until="commit", timeout=45_000)

        # انتظار تدريجي حتى تظهر الأسعار فعلياً (بحد أقصى 30 ثانية)
        max_attempts = 15
        for attempt in range(1, max_attempts + 1):
            page.wait_for_timeout(2000)
            try:
                rendered_text = page.inner_text("body")
                html = page.content()
            except Exception:
                continue

            found = _extract_combined(captured_json, html, rendered_text, markets, css_selector)
            if len(found) >= min(2, len(markets)):
                logger.info("Found %d market(s) on poll attempt %d; waiting briefly for remaining rates.", len(found), attempt)
                page.wait_for_timeout(2000)
                try:
                    rendered_text = page.inner_text("body")
                    html = page.content()
                    found = _extract_combined(captured_json, html, rendered_text, markets, css_selector)
                except Exception:
                    pass
                break

            if found and attempt >= 6:
                break

            logger.info("Poll attempt %d/%d: captured_json=%d, found=%d", attempt, max_attempts, len(captured_json), len(found))

        # حفظ تشخيص شامل عند عدم العثور على أي سعر
        if not found and os.getenv("GITHUB_ACTIONS") == "true":
            try:
                with open("debug_page.html", "w", encoding="utf-8") as f:
                    f.write((html or "")[:250_000])
                with open("debug_text.txt", "w", encoding="utf-8") as f:
                    f.write(
                        f"URL: {page.url}\n"
                        f"Title: {page.title()}\n"
                        f"Captured JSON payloads: {len(captured_json)}\n\n"
                        f"--- BODY TEXT ---\n{rendered_text[:50_000]}"
                    )
                page.screenshot(path="debug_screenshot.png", full_page=True)
            except Exception as dbg_exc:
                logger.warning("Failed to save debug files: %s", dbg_exc)

        browser.close()

    return [found[m["id"]] for m in markets if m["id"] in found]


def scrape_dollar_rates(config: dict[str, Any]) -> list[MarketRate]:
    source_url = (os.getenv("SOURCE_URL") or config["source_url"]).strip()
    custom_api_url = (os.getenv("CUSTOM_API_URL") or config.get("custom_api_url") or "").strip()
    css_selector = (config.get("css_selector") or "").strip()
    mode = config.get("scraper_mode", "smart")
    enabled_markets = [m for m in config.get("markets", []) if m.get("enabled", True)]

    if not enabled_markets:
        raise ValueError("لا توجد أي أسواق مفعّلة في bot/config.json.")

    if custom_api_url:
        try:
            rates = fetch_from_api(custom_api_url, enabled_markets)
            if rates:
                return rates
        except Exception as exc:
            logger.warning("Direct API fetch failed: %s", exc)
            if mode == "api":
                raise

    if mode in ("http", "smart"):
        try:
            rates = fetch_from_http(source_url, enabled_markets, css_selector)
            if len(rates) >= min(2, len(enabled_markets)):
                return rates
            logger.info("HTTP returned %d market(s); falling back to Playwright.", len(rates))
        except Exception as exc:
            logger.warning("HTTP fetch failed: %s", exc)
            if mode == "http":
                raise

    if mode == "smart":
        rates = fetch_with_playwright(source_url, enabled_markets, css_selector)
        if rates:
            return rates

    raise RuntimeError(
        f"تعذر استخراج أسعار الدولار من {source_url}. "
        "يرجى التحقق من ملفات التشخيص (scraper-debug) في تبويب Actions."
    )
