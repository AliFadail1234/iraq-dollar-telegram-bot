"""
مستخرج أسعار صرف الدولار مقابل الدينار العراقي.
يدعم:
1. واجهة iraqsm.com الرسمية (/api/v1/fx) عند إضافة السر IRAQSM_API_KEY.
2. رابط API مخصص (CUSTOM_API_URL) إن وجد.
3. سحب HTML المباشر من المصدر الأساسي مع اكتشاف حجب Cloudflare فورياً.
4. مصدر احتياطي حيّ ومفتوح بدون Cloudflare (pashadollar.com/dollar) لكل المحافظات + السعر الرسمي.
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


def is_cloudflare_challenge(response: requests.Response) -> bool:
    if response.headers.get("cf-mitigated", "").lower() == "challenge":
        return True
    if response.status_code in (403, 503):
        snippet = response.text[:1500].lower()
        if "just a moment" in snippet or "challenge-platform" in snippet or "cf_chl_opt" in snippet:
            return True
    return False


def parse_rate_number(raw: str) -> int | None:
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
                    parsed = parse_rate_number(str(val))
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


def _extract_pashadollar_table(html: str, markets: list[dict[str, Any]]) -> dict[str, MarketRate]:
    """
    محلل دقيق لجدول https://pashadollar.com/dollar:
    أعمدة الجدول: المحافظة | عرض (بيع) | طلب (شراء)
    كما يستخرج السعر الرسمي للبنك المركزي العراقي من نفس الصفحة.
    """
    soup = BeautifulSoup(html, "html.parser")
    found: dict[str, MarketRate] = {}

    for tr in soup.find_all("tr"):
        cells = [normalize_digits(c.get_text(" ", strip=True)) for c in tr.find_all(["td", "th"])]
        if len(cells) < 2:
            continue
        name = cells[0].lower()
        nums: list[int] = []
        for cell in cells[1:3]:
            val = parse_rate_number(cell)
            if val is not None:
                nums.append(val)
        if not nums:
            continue

        for m in markets:
            if m["id"] in found or m.get("is_official"):
                continue
            if any(kw.lower() in name for kw in m["keywords"]):
                if len(nums) >= 2:
                    # في جدول pashadollar: العمود الأول (عرض/بيع)، العمود الثاني (طلب/شراء)
                    sell_val = max(nums[0], nums[1])
                    buy_val = min(nums[0], nums[1])
                else:
                    sell_val = buy_val = nums[0]
                found[m["id"]] = MarketRate(
                    market_id=m["id"],
                    label=m["label"],
                    buy=buy_val,
                    sell=sell_val,
                    is_official=False,
                )
                break

    # استخراج السعر الرسمي للبنك المركزي العراقي (يعمل مع النص أو JSON-LD أو صيغة للبنك المركزي)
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
    resp = requests.get(api_url, headers=headers, timeout=20)
    resp.raise_for_status()
    data = resp.json()
    found = _extract_from_json_recursive(data, markets)

    # دعم الهيكل البسيط في حال أعادت الـ API قيماً مسطحة مثل baghdad/buy/sell/official
    if not found and isinstance(data, dict):
        inner = data.get("data", data)
        if isinstance(inner, dict):
            flat_sell = parse_rate_number(str(inner.get("sell") or inner.get("market") or inner.get("parallel") or ""))
            flat_buy = parse_rate_number(str(inner.get("buy") or flat_sell or ""))
            flat_official = parse_rate_number(str(inner.get("official") or inner.get("cbi") or ""))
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


def fetch_from_api(api_url: str, markets: list[dict[str, Any]]) -> list[MarketRate]:
    logger.info("Fetching direct API endpoint: %s", api_url)
    resp = requests.get(api_url, headers=HEADERS, timeout=20)
    if is_cloudflare_challenge(resp):
        raise RuntimeError("API محمي بتحدي Cloudflare.")
    resp.raise_for_status()
    data = resp.json()
    found = _extract_from_json_recursive(data, markets)
    return [found[m["id"]] for m in markets if m["id"] in found]


def fetch_from_http(url: str, markets: list[dict[str, Any]], css_selector: str = "") -> list[MarketRate]:
    logger.info("Fetching HTML via HTTP: %s", url)
    resp = requests.get(url, headers=HEADERS, timeout=20)
    if is_cloudflare_challenge(resp):
        raise RuntimeError(f"الموقع {url} محمي بتحدي Cloudflare أمام خوادم GitHub Actions.")
    resp.raise_for_status()
    html = resp.text
    soup = BeautifulSoup(html, "html.parser")

    found: dict[str, MarketRate] = {}

    if "pashadollar.com" in url:
        found.update(_extract_pashadollar_table(html, markets))
        if found:
            return [found[m["id"]] for m in markets if m["id"] in found]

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

    return [found[m["id"]] for m in markets if m["id"] in found]


def scrape_dollar_rates(config: dict[str, Any]) -> tuple[list[MarketRate], str, str]:
    """
    يعيد (قائمة الأسعار، اسم المصدر المستخدم، رابط المصدر المستخدم).
    """
    source_url = (os.getenv("SOURCE_URL") or config["source_url"]).strip()
    iraqsm_api_url = (config.get("iraqsm_api_url") or "https://iraqsm.com/api/v1/fx").strip()
    iraqsm_api_key = (os.getenv("IRAQSM_API_KEY") or "").strip()
    custom_api_url = (os.getenv("CUSTOM_API_URL") or config.get("custom_api_url") or "").strip()
    fallback_url = (config.get("fallback_url") or "https://pashadollar.com/dollar").strip()
    css_selector = (config.get("css_selector") or "").strip()
    enabled_markets = [m for m in config.get("markets", []) if m.get("enabled", True)]

    if not enabled_markets:
        raise ValueError("لا توجد أي أسواق مفعّلة في bot/config.json.")

    # 1. واجهة iraqsm.com الرسمية (تعمل بدون Cloudflare عند توفير IRAQSM_API_KEY)
    if iraqsm_api_key:
        try:
            rates = fetch_from_iraqsm_api(iraqsm_api_url, iraqsm_api_key, enabled_markets)
            if rates:
                return rates, "iraqsm.com (API الرسمي)", source_url
        except Exception as exc:
            logger.warning("iraqsm.com API failed: %s", exc)

    # 2. رابط API مخصص
    if custom_api_url:
        try:
            rates = fetch_from_api(custom_api_url, enabled_markets)
            if rates:
                return rates, custom_api_url, source_url
        except Exception as exc:
            logger.warning("Custom API fetch failed: %s", exc)

    # 3. محاولة السحب المباشر من المصدر الأساسي (مع اكتشاف فوري لـ Cloudflare)
    try:
        rates = fetch_from_http(source_url, enabled_markets, css_selector)
        if len(rates) >= min(2, len(enabled_markets)):
            return rates, "iraqsm.com", source_url
    except Exception as exc:
        logger.warning("Primary source fetch skipped: %s", exc)

    # 4. المصدر الاحتياطي المباشر بدون Cloudflare (جميع المحافظات + السعر الرسمي)
    if fallback_url:
        try:
            rates = fetch_from_http(fallback_url, enabled_markets)
            if rates:
                logger.info("Successfully extracted %d market(s) from fallback source %s", len(rates), fallback_url)
                return rates, "pashadollar.com (مباشر)", fallback_url
        except Exception as exc:
            logger.warning("Fallback source failed: %s", exc)

    raise RuntimeError(
        "تعذر جلب الأسعار من المصدر الأساسي (محمي بـ Cloudflare) ومن المصدر الاحتياطي. "
        "يمكنك إضافة مفتاح مجاني من iraqsm.com/developers باسم IRAQSM_API_KEY في GitHub Secrets."
    )
