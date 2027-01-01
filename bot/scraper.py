"""
مستخرج أسعار صرف الدولار مقابل الدينار العراقي.
يستخدم curl_cffi (بصمة TLS/HTTP2 لمتصفح Chrome حقيقي) لتجاوز حجب Cloudflare على خوادم GitHub Actions،
مع سلسلة مصادر احتياطية وتقارير تشخيص دقيقة لكل مصدر.
"""

from __future__ import annotations

import json
import logging
import os
import re
import urllib.parse
import xml.etree.ElementTree as ET
from dataclasses import dataclass, asdict
from typing import Any

import requests
from bs4 import BeautifulSoup

try:
    from curl_cffi import requests as cffi_requests
except ImportError:
    cffi_requests = None  # type: ignore[assignment]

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


def smart_get(url: str, headers: dict[str, str] | None = None, timeout: int = 20) -> Any:
    """يجلب الرابط باستخدام curl_cffi ببصمة Chrome أولاً لتجاوز Cloudflare، ثم requests عند الحاجة."""
    req_headers = headers or HEADERS
    if cffi_requests is not None:
        try:
            return cffi_requests.get(
                url,
                headers=req_headers,
                impersonate="chrome",
                timeout=timeout,
                allow_redirects=True,
            )
        except Exception as exc:
            logger.warning("curl_cffi failed for %s (%s); falling back to requests.", url, exc)
    return requests.get(url, headers=req_headers, timeout=timeout, allow_redirects=True)


def is_cloudflare_challenge(response: Any) -> bool:
    headers_lower = {str(k).lower(): str(v).lower() for k, v in getattr(response, "headers", {}).items()}
    if headers_lower.get("cf-mitigated") == "challenge":
        return True
    status = getattr(response, "status_code", 0)
    if status in (403, 503):
        snippet = (getattr(response, "text", "") or "")[:2000].lower()
        if any(marker in snippet for marker in ("just a moment", "challenge-platform", "cf_chl_opt", "turnstile")):
            return True
    return False


def parse_rate_number(raw: Any) -> int | None:
    cleaned = normalize_digits(str(raw))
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
                    parsed = parse_rate_number(val)
                    if parsed is not None:
                        if any(tag in k for tag in ("buy", "bid", "شراء", "طلب")):
                            nums_buy = parsed
                        elif any(tag in k for tag in ("sell", "ask", "بيع", "عرض", "rate", "price", "value", "سعر")):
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

            if len(prices) >= 2 and abs(prices[0] - prices[1]) <= 5_000:
                buy_val, sell_val = min(prices[0], prices[1]), max(prices[0], prices[1])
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


def _extract_pashadollar(html: str, markets: list[dict[str, Any]]) -> dict[str, MarketRate]:
    """
    يدعم كلاً من:
    - جدول pashadollar.com/dollar (المحافظة | عرض | طلب)
    - قائمة pashadollar.com/ الرئيسية (sl-rows)
    - السعر الرسمي للبنك المركزي العراقي داخل HTML أو JSON-LD
    """
    soup = BeautifulSoup(html, "html.parser")
    found: dict[str, MarketRate] = {}

    # 1. جدول /dollar
    for tr in soup.find_all("tr"):
        cells = [normalize_digits(c.get_text(" ", strip=True)) for c in tr.find_all(["td", "th"])]
        if len(cells) < 2:
            continue
        name = cells[0].lower()
        nums = [n for n in (parse_rate_number(c) for c in cells[1:3]) if n is not None]
        if not nums:
            continue
        for m in markets:
            if m["id"] in found or m.get("is_official"):
                continue
            if any(kw.lower() in name for kw in m["keywords"]):
                sell_val = max(nums[0], nums[1]) if len(nums) >= 2 else nums[0]
                buy_val = min(nums[0], nums[1]) if len(nums) >= 2 else nums[0]
                found[m["id"]] = MarketRate(
                    market_id=m["id"],
                    label=m["label"],
                    buy=buy_val,
                    sell=sell_val,
                    is_official=False,
                )
                break

    # 2. قائمة li في الصفحة الرئيسية (sl-rows) كمسار احتياطي
    if len(found) < 2:
        for li in soup.find_all("li"):
            txt = normalize_digits(li.get_text(" ", strip=True))
            if len(txt) > 80:
                continue
            nums = extract_numbers_in_range(txt)
            if not nums:
                continue
            low = txt.lower()
            for m in markets:
                if m["id"] in found or m.get("is_official"):
                    continue
                if any(kw.lower() in low for kw in m["keywords"]):
                    found[m["id"]] = MarketRate(
                        market_id=m["id"],
                        label=m["label"],
                        buy=min(nums),
                        sell=max(nums),
                        is_official=False,
                    )
                    break

    # 3. السعر الرسمي للبنك المركزي العراقي (يعمل مع للبنك / البنك و JSON-LD)
    official_market = next((m for m in markets if m.get("is_official")), None)
    if official_market and official_market["id"] not in found:
        normalized_html = normalize_digits(html)
        match = re.search(r"المركزي العراقي[^0-9]{0,25}(\d{3}[,.]\d{3})", normalized_html)
        if match:
            official_val = parse_rate_number(match.group(1))
            if official_val is not None:
                found[official_market["id"]] = MarketRate(
                    market_id=official_market["id"],
                    label=official_market["label"],
                    buy=official_val,
                    sell=official_val,
                    is_official=True,
                )

    return found


def fetch_from_iraqsm_api(api_url: str, api_key: str, markets: list[dict[str, Any]]) -> list[MarketRate]:
    logger.info("Fetching official iraqsm.com API: %s", api_url)
    headers = {
        **HEADERS,
        "Accept": "application/json",
        "Authorization": f"Bearer {api_key}",
        "X-API-Key": api_key,
    }
    resp = smart_get(api_url, headers=headers, timeout=20)
    if resp.status_code != 200:
        raise RuntimeError(f"HTTP {resp.status_code}: {(resp.text or '')[:120]}")
    data = resp.json()
    found = _extract_from_json_recursive(data, markets)

    if not found and isinstance(data, dict):
        inner = data.get("data", data)
        if isinstance(inner, dict):
            flat_sell = parse_rate_number(inner.get("sell") or inner.get("market") or inner.get("parallel") or "")
            flat_buy = parse_rate_number(inner.get("buy") or flat_sell or "")
            flat_official = parse_rate_number(inner.get("official") or inner.get("cbi") or "")
            baghdad = next((m for m in markets if m["id"] == "baghdad"), None)
            if baghdad and (flat_sell or flat_buy):
                found["baghdad"] = MarketRate(
                    market_id="baghdad",
                    label=baghdad["label"],
                    buy=flat_buy or flat_sell,
                    sell=flat_sell or flat_buy,
                    is_official=False,
                )
            official = next((m for m in markets if m.get("is_official")), None)
            if official and flat_official:
                found[official["id"]] = MarketRate(
                    market_id=official["id"],
                    label=official["label"],
                    buy=flat_official,
                    sell=flat_official,
                    is_official=True,
                )

    return [found[m["id"]] for m in markets if m["id"] in found]


def fetch_from_json_endpoint(api_url: str, markets: list[dict[str, Any]]) -> list[MarketRate]:
    logger.info("Fetching JSON endpoint: %s", api_url)
    resp = smart_get(api_url, headers={**HEADERS, "Accept": "application/json"}, timeout=20)
    if is_cloudflare_challenge(resp):
        raise RuntimeError(f"CF Challenge HTTP {resp.status_code}")
    if resp.status_code != 200:
        raise RuntimeError(f"HTTP {resp.status_code}")
    data = resp.json()
    found = _extract_from_json_recursive(data, markets)
    return [found[m["id"]] for m in markets if m["id"] in found]


def fetch_from_http(url: str, markets: list[dict[str, Any]], css_selector: str = "") -> list[MarketRate]:
    logger.info("Fetching HTML: %s", url)
    resp = smart_get(url, headers=HEADERS, timeout=20)
    if is_cloudflare_challenge(resp):
        raise RuntimeError(f"CF Challenge HTTP {resp.status_code}")
    if resp.status_code != 200:
        raise RuntimeError(f"HTTP {resp.status_code}")

    html = resp.text or ""
    if "pashadollar.com" in url:
        found = _extract_pashadollar(html, markets)
        if not found:
            raise RuntimeError(f"HTTP 200 len={len(html)} لكن لم يتم العثور على صفوف الأسعار")
        return [found[m["id"]] for m in markets if m["id"] in found]

    soup = BeautifulSoup(html, "html.parser")
    found = {}

    if css_selector:
        elements = soup.select(css_selector)
        if elements:
            combined_text = "\n".join(el.get_text(" ", strip=True) for el in elements)
            found.update(_extract_from_text_lines(combined_text, markets))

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

    if not found:
        raise RuntimeError(f"HTTP 200 len={len(html)} (0 أسواق مطابقة)")

    return [found[m["id"]] for m in markets if m["id"] in found]


def fetch_last_resort_open_sources(markets: list[dict[str, Any]]) -> list[MarketRate]:
    """
    مصادر مفتوحة تماماً بدون Cloudflare كخيار أخير:
    - open.er-api.com للسعر الرسمي (USD/IQD)
    - Google News RSS لأحدث عنوان موثّق لسعر الدولار في بغداد/الكفاح
    """
    found: dict[str, MarketRate] = {}

    # 1. السعر الرسمي من open.er-api.com
    official_market = next((m for m in markets if m.get("is_official")), None)
    if official_market:
        try:
            resp = smart_get("https://open.er-api.com/v6/latest/USD", timeout=15)
            if resp.status_code == 200:
                rate_1 = resp.json().get("rates", {}).get("IQD")
                if rate_1:
                    per_100 = int(round(float(rate_1) * 100))
                    if MIN_VALID_RATE <= per_100 <= MAX_VALID_RATE:
                        found[official_market["id"]] = MarketRate(
                            market_id=official_market["id"],
                            label=official_market["label"],
                            buy=per_100,
                            sell=per_100,
                            is_official=True,
                        )
        except Exception as exc:
            logger.warning("open.er-api failed: %s", exc)

    # 2. سعر بغداد من أحدث عنوان موثّق عبر Google News RSS
    baghdad_market = next((m for m in markets if m["id"] == "baghdad"), None)
    if baghdad_market:
        try:
            q = urllib.parse.quote("سعر صرف الدولار في بغداد الكفاح")
            rss_url = f"https://news.google.com/rss/search?q={q}&hl=ar&gl=IQ&ceid=IQ:ar"
            resp = smart_get(rss_url, timeout=15)
            if resp.status_code == 200:
                root = ET.fromstring(resp.text)
                for item in root.findall(".//item")[:8]:
                    title = normalize_digits(item.findtext("title") or "")
                    if any(kw in title for kw in ("بغداد", "الكفاح", "الحارثية")):
                        nums = extract_numbers_in_range(title)
                        if nums:
                            found["baghdad"] = MarketRate(
                                market_id="baghdad",
                                label=f"{baghdad_market['label']} (آخر خبر)",
                                buy=min(nums),
                                sell=max(nums),
                                is_official=False,
                            )
                            break
        except Exception as exc:
            logger.warning("Google News RSS fallback failed: %s", exc)

    return [found[m["id"]] for m in markets if m["id"] in found]


def scrape_dollar_rates(config: dict[str, Any]) -> tuple[list[MarketRate], str, str]:
    """يعيد (قائمة الأسعار، اسم المصدر، رابط المصدر) أو يرفع استثناءً يتضمن تفاصيل كل محاولة."""
    source_url = (os.getenv("SOURCE_URL") or config["source_url"]).strip()
    iraqsm_api_url = (config.get("iraqsm_api_url") or "https://iraqsm.com/api/v1/fx").strip()
    iraqsm_api_key = (os.getenv("IRAQSM_API_KEY") or "").strip()
    custom_api_url = (os.getenv("CUSTOM_API_URL") or config.get("custom_api_url") or "").strip()
    fallback_url = (config.get("fallback_url") or "https://pashadollar.com/dollar").strip()
    css_selector = (config.get("css_selector") or "").strip()
    enabled_markets = [m for m in config.get("markets", []) if m.get("enabled", True)]

    if not enabled_markets:
        raise ValueError("لا توجد أي أسواق مفعّلة في bot/config.json.")

    errors: list[str] = []

    # 1. واجهة iraqsm.com الرسمية (إذا تم ضبط IRAQSM_API_KEY)
    if iraqsm_api_key:
        try:
            rates = fetch_from_iraqsm_api(iraqsm_api_url, iraqsm_api_key, enabled_markets)
            if rates:
                return rates, "iraqsm.com (API الرسمي)", source_url
        except Exception as exc:
            errors.append(f"iraqsm_api: {exc}")

    # 2. رابط API مخصص
    if custom_api_url:
        try:
            rates = fetch_from_json_endpoint(custom_api_url, enabled_markets)
            if rates:
                return rates, custom_api_url, source_url
        except Exception as exc:
            errors.append(f"custom_api: {exc}")

    # 3. ملف البيانات المفتوح من iraqsm.com عبر curl_cffi
    try:
        rates = fetch_from_json_endpoint("https://iraqsm.com/data/fx.json", enabled_markets)
        if rates:
            return rates, "iraqsm.com (بيانات مباشرة)", source_url
    except Exception as exc:
        errors.append(f"iraqsm_json: {exc}")

    # 4. صفحة iraqsm.com/fx عبر curl_cffi
    try:
        rates = fetch_from_http(source_url, enabled_markets, css_selector)
        if len(rates) >= min(2, len(enabled_markets)):
            return rates, "iraqsm.com", source_url
    except Exception as exc:
        errors.append(f"iraqsm_html: {exc}")

    # 5. pashadollar.com/dollar عبر curl_cffi (جميع المحافظات + البنك المركزي)
    for label, fb_url in (("pashadollar/dollar", fallback_url), ("pashadollar/home", "https://pashadollar.com/")):
        if not fb_url:
            continue
        try:
            rates = fetch_from_http(fb_url, enabled_markets)
            if rates:
                return rates, "pashadollar.com (مباشر)", fb_url
        except Exception as exc:
            errors.append(f"{label}: {exc}")

    # 6. خيار أخير مفتوح بدون Cloudflare (البنك المركزي + أحدث خبر لبورصة بغداد)
    open_rates = fetch_last_resort_open_sources(enabled_markets)
    if open_rates:
        return open_rates, "مصادر مفتوحة (er-api + أخبار العراق)", "https://open.er-api.com"

    detail = " | ".join(errors)[:260]
    raise RuntimeError(f"فشلت جميع المصادر: {detail}")
