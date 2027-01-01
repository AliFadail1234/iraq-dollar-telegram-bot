import { BotConfig, GeneratedFile } from '../types/bot';
import { computeCronSchedule, formatArabic12Hour } from './cron';

export function renderPreviewMessage(
  config: BotConfig,
  period: 'morning' | 'evening'
): string {
  const localTime = period === 'morning' ? config.morningTime : config.eveningTime;
  const periodLabel = period === 'morning' ? 'النشرة الصباحية' : 'النشرة المسائية';
  const formattedTime = formatArabic12Hour(localTime);
  const sampleDate = 'الجمعة، 1 يناير 2027';

  const enabledMarkets = config.markets.filter((m) => m.enabled);
  const rateLines = enabledMarkets.map((m) => {
    const buyVal = period === 'evening' && !m.isOfficial ? bumpSample(m.sampleBuy, 250) : m.sampleBuy;
    const sellVal = period === 'evening' && !m.isOfficial ? bumpSample(m.sampleSell, 250) : m.sampleSell;
    const arrow = config.trackChanges && period === 'evening' && !m.isOfficial ? ' ▲' : config.trackChanges && period === 'morning' && !m.isOfficial ? ' —' : '';

    if (config.includeBothBuySell && !m.isOfficial) {
      return `• ${m.label}\n  الشراء: <code>${buyVal}</code> | البيع: <code>${sellVal}</code> د.ع${arrow}`;
    }
    return `• ${m.label}: <code>${sellVal}</code> د.ع${arrow}`;
  });

  const ratesBlock =
    rateLines.length > 0
      ? rateLines.join('\n')
      : '• لم يتم تفعيل أي سوق بعد.';

  const changeSummary = config.trackChanges
    ? period === 'evening'
      ? 'التغيّر مقارنة بالنشرة الصباحية: ارتفاع طفيف (+250 د.ع في بغداد).'
      : 'التغيّر مقارنة بالنشرة السابقة: استقرار نسبي في معظم البورصات.'
    : '';

  const footerText = config.showSourceLink
    ? `${config.messageFooter}\n<a href="${escapeHtml(config.sourceUrl)}">عرض الأسعار المباشرة</a>`
    : config.messageFooter;

  let output = config.messageTemplate
    .replaceAll('{title}', escapeHtml(config.messageTitle))
    .replaceAll('{period}', periodLabel)
    .replaceAll('{date}', sampleDate)
    .replaceAll('{time}', formattedTime)
    .replaceAll('{rates_block}', ratesBlock)
    .replaceAll('{change_summary}', changeSummary)
    .replaceAll('{footer}', footerText)
    .replaceAll('{source_url}', escapeHtml(config.sourceUrl));

  // Collapse 3+ consecutive blank lines cleanly
  output = output.replace(/\n{3,}/g, '\n\n').trim();
  return output;
}

function bumpSample(numStr: string, delta: number): string {
  const n = Number(numStr.replace(/,/g, ''));
  if (!Number.isFinite(n)) return numStr;
  return (n + delta).toLocaleString('en-US');
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

export function generateRepositoryFiles(config: BotConfig): GeneratedFile[] {
  const schedule = computeCronSchedule(
    config.timezone,
    config.morningTime,
    config.eveningTime
  );
  const needsPlaywright = config.scraperMode === 'smart';

  const cronLines = schedule.crons
    .map(
      (c) =>
        `    - cron: '${c.expression}' # ${c.label}: ${c.localTime} (${config.timezone}) = ${c.utcTime}`
    )
    .join('\n');

  const workflowYaml = `name: نشر أسعار الدولار على تليجرام

on:
  schedule:
${cronLines}
  workflow_dispatch: # يسمح بالتشغيل اليدوي التجريبي من تبويب Actions

permissions:
  contents: ${config.trackChanges ? 'write' : 'read'}

concurrency:
  group: dollar-telegram-bot
  cancel-in-progress: false

jobs:
  publish-rates:
    name: جلب الأسعار وإرسال النشرة
    runs-on: ubuntu-latest
    timeout-minutes: 10

    steps:
      - name: سحب ملفات المستودع
        uses: actions/checkout@v4

      - name: إعداد Python 3.12
        uses: actions/setup-python@v5
        with:
          python-version: '3.12'
          cache: 'pip'

      - name: تثبيت المكتبات المطلوبة
        run: |
          python -m pip install --upgrade pip
          pip install -r requirements.txt
${
  needsPlaywright
    ? `
      - name: حفظ نسخة مؤقتة لمتصفح Playwright
        id: playwright-cache
        uses: actions/cache@v4
        with:
          path: ~/.cache/ms-playwright
          key: playwright-\${{ runner.os }}-\${{ hashFiles('requirements.txt') }}

      - name: تثبيت متصفح Chromium لقراءة التحديثات المباشرة
        if: steps.playwright-cache.outputs.cache-hit != 'true'
        run: |
          playwright install chromium
          playwright install-deps chromium
        continue-on-error: false

      - name: تثبيت مكتبات النظام عند استخدام النسخة المخزنة
        if: steps.playwright-cache.outputs.cache-hit == 'true'
        run: playwright install-deps chromium
`
    : ''
}${
    config.trackChanges
      ? `
      - name: استعادة آخر نشرة أسعار للمقارنة
        uses: actions/cache/restore@v4
        with:
          path: state/last_rates.json
          key: dollar-rates-state-\${{ github.run_id }}
          restore-keys: |
            dollar-rates-state-
`
      : ''
  }
      - name: تشغيل البوت ونشر النشرة
        env:
          TELEGRAM_BOT_TOKEN: \${{ secrets.TELEGRAM_BOT_TOKEN }}
          TELEGRAM_CHAT_ID: \${{ secrets.TELEGRAM_CHAT_ID }}
          SOURCE_URL: \${{ secrets.CUSTOM_SOURCE_URL }}
          CUSTOM_API_URL: \${{ secrets.CUSTOM_API_URL }}
          DRY_RUN: "false"
        run: python -m src.main
${
  config.trackChanges
    ? `
      - name: حفظ الأسعار الحالية للمقارنة في النشرة القادمة
        if: success()
        uses: actions/cache/save@v4
        with:
          path: state/last_rates.json
          key: dollar-rates-state-\${{ github.run_id }}
`
    : ''
}`;

  const configJson = JSON.stringify(
    {
      repo_name: config.repoName,
      source_url: config.sourceUrl,
      custom_api_url: config.customApiUrl,
      css_selector: config.cssSelector,
      scraper_mode: config.scraperMode,
      timezone: config.timezone,
      schedule: {
        morning_local: schedule.morningLocal,
        evening_local: schedule.eveningLocal,
        morning_cron_utc: schedule.morningCron,
        evening_cron_utc: schedule.eveningCron,
      },
      include_both_buy_sell: config.includeBothBuySell,
      track_changes: config.trackChanges,
      send_on_error: config.sendOnError,
      show_source_link: config.showSourceLink,
      silent_night_post: config.silentNightPost,
      message_title: config.messageTitle,
      message_template: config.messageTemplate,
      message_footer: config.messageFooter,
      markets: config.markets.map((m) => ({
        id: m.id,
        label: m.label,
        keywords: m.keywords,
        enabled: m.enabled,
        is_official: Boolean(m.isOfficial),
      })),
    },
    null,
    2
  );

  const requirementsTxt = needsPlaywright
    ? `requests>=2.32.3
beautifulsoup4>=4.12.3
lxml>=5.3.0
python-dotenv>=1.0.1
playwright>=1.49.0
`
    : `requests>=2.32.3
beautifulsoup4>=4.12.3
lxml>=5.3.0
python-dotenv>=1.0.1
`;

  const envExample = `# انسخ هذا الملف إلى .env عند التجربة على جهازك فقط
# في GitHub أضف القيم داخل: Settings -> Secrets and variables -> Actions

TELEGRAM_BOT_TOKEN=123456789:ABCDEF_your_bot_token_here
TELEGRAM_CHAT_ID=@your_channel_username_or_numeric_id

# اختياري: لتجاوز الرابط الافتراضي في config.json
SOURCE_URL=${config.sourceUrl}
CUSTOM_API_URL=${config.customApiUrl}

# اجعلها true لطباعة الرسالة دون إرسالها إلى تليجرام
DRY_RUN=true
`;

  const gitignore = `__pycache__/
*.py[cod]
*$py.class
.env
.venv/
venv/
state/
debug_page.html
debug_screenshot.png
.DS_Store
`;

  const scraperPy = `"""
مستخرج أسعار صرف الدولار مقابل الدينار العراقي.
يدعم الموقع المباشر: ${config.sourceUrl}
يعمل بثلاث طبقات تلقائية:
1. قراءة رابط API مباشر (إن تم تحديده).
2. جلب HTML السريع وفحص البيانات المضمنة (__NEXT_DATA__ / JSON).
3. فتح الصفحة عبر Playwright Chromium والتقاط تحديثات XHR/JSON الحية.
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

# نطاق أسعار الصرف المتوقعة لكل 100 دولار أمريكي (للفصل بين الأسعار والأرقام الأخرى)
MIN_VALID_RATE = 100_000
MAX_VALID_RATE = 250_000

# تحويل الأرقام الهندية العربية (١٥٠٢٥٠) إلى أرقام قياسية (150250)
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
    cleaned = re.sub(r"[^\\d.]", "", cleaned)
    if not cleaned:
        return None
    try:
        # في العراق أحياناً يُكتب السعر 150.250 بدلاً من 150,250
        if re.fullmatch(r"\\d{3}\\.\\d{3}", cleaned):
            value = int(cleaned.replace(".", ""))
        else:
            value = int(float(cleaned))
        if MIN_VALID_RATE <= value <= MAX_VALID_RATE:
            return value
        # أحياناً يُنشر السعر بصيغة 150.25 (بالآلاف)
        if 100.0 <= value <= 250.0:
            scaled = int(round(float(cleaned) * 1000))
            if MIN_VALID_RATE <= scaled <= MAX_VALID_RATE:
                return scaled
    except ValueError:
        return None
    return None


def extract_numbers_in_range(text: str) -> list[int]:
    normalized = normalize_digits(text)
    candidates = re.findall(r"\\b1\\d{2}[,.]?\\d{3}\\b|\\b2\\d{2}[,.]?\\d{3}\\b", normalized)
    values: list[int] = []
    for item in candidates:
        num = parse_rate_number(item)
        if num is not None:
            values.append(num)
    return values


def _extract_from_json_recursive(obj: Any, markets: list[dict[str, Any]]) -> dict[str, MarketRate]:
    """يبحث داخل كائنات JSON (سواء من API أو __NEXT_DATA__) عن أسعار كل محافظة."""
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
                        # نتأكد أن القيمة قريبة من السعر الرسمي إذا كان السوق هو البنك المركزي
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
    """يقرأ النص الظاهر في الصفحة سطراً بسطر ويلتقط السعر المقابل لكل مدينة/بورصة."""
    found: dict[str, MarketRate] = {}
    lines = [line.strip() for line in normalize_digits(text).splitlines() if line.strip()]

    for i, line in enumerate(lines):
        low = line.lower()
        for m in markets:
            if m["id"] in found:
                continue
            if not any(kw.lower() in low for kw in m["keywords"]):
                continue

            # نبحث في السطر نفسه والسطرين التاليين (شائع في جداول وبطاقات المواقع العربية)
            window = " ".join(lines[i : i + 3])
            prices = extract_numbers_in_range(window)
            if not prices:
                continue

            if len(prices) >= 2:
                # غالباً السعر الأقل هو الشراء والأعلى هو البيع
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
    combined_text = "\\n".join(el.get_text(" ", strip=True) for el in elements)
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

    # فحص بيانات __NEXT_DATA__ إن كان الموقع مبنياً بـ Next.js
    next_script = soup.find("script", id="__NEXT_DATA__")
    if next_script and next_script.string:
        try:
            next_data = json.loads(next_script.string)
            for k, v in _extract_from_json_recursive(next_data, markets).items():
                found.setdefault(k, v)
        except json.JSONDecodeError:
            pass

    # فحص جميع وسوم JSON المضمنة
    for script in soup.find_all("script", attrs={"type": re.compile("json", re.I)}):
        if script.string:
            try:
                parsed = json.loads(script.string)
                for k, v in _extract_from_json_recursive(parsed, markets).items():
                    found.setdefault(k, v)
            except json.JSONDecodeError:
                continue

    # قراءة النص المرئي داخل الجداول والبطاقات
    if len(found) < max(1, len(markets) // 2):
        text = soup.get_text("\\n", strip=True)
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
    """يستخدم Chromium بدون واجهة مع domcontentloaded + فحص تدريجي + التقاط WebSocket/XHR."""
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
            page.goto(url, wait_until="domcontentloaded", timeout=60_000)
        except Exception as exc:
            logger.warning("Initial domcontentloaded warning: %s; trying commit fallback.", exc)
            page.goto(url, wait_until="commit", timeout=45_000)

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

        if not found and os.getenv("GITHUB_ACTIONS") == "true":
            with open("debug_page.html", "w", encoding="utf-8") as f:
                f.write((html or "")[:200_000])

        browser.close()

    return [found[m["id"]] for m in markets if m["id"] in found]


def scrape_dollar_rates(config: dict[str, Any]) -> list[MarketRate]:
    source_url = (os.getenv("SOURCE_URL") or config["source_url"]).strip()
    custom_api_url = (os.getenv("CUSTOM_API_URL") or config.get("custom_api_url") or "").strip()
    css_selector = (config.get("css_selector") or "").strip()
    mode = config.get("scraper_mode", "smart")
    enabled_markets = [m for m in config.get("markets", []) if m.get("enabled", True)]

    if not enabled_markets:
        raise ValueError("لا توجد أي أسواق مفعّلة في config.json.")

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
        "يرجى التحقق من رابط API المباشر أو المحدد (CSS Selector) في config.json."
    )
`;

  const formatterPy = `"""
تنسيق رسالة التليجرام العربية بصيغة HTML مع حساب الفارق عن النشرة السابقة.
"""

from __future__ import annotations

import html
from datetime import datetime
from typing import Any
from zoneinfo import ZoneInfo

from .scraper import MarketRate

ARABIC_DAYS = {
    0: "الإثنين",
    1: "الثلاثاء",
    2: "الأربعاء",
    3: "الخميس",
    4: "الجمعة",
    5: "السبت",
    6: "الأحد",
}

ARABIC_MONTHS = {
    1: "يناير",
    2: "فبراير",
    3: "مارس",
    4: "أبريل",
    5: "مايو",
    6: "يونيو",
    7: "يوليو",
    8: "أغسطس",
    9: "سبتمبر",
    10: "أكتوبر",
    11: "نوفمبر",
    12: "ديسمبر",
}


def format_number(value: int | None) -> str:
    if value is None:
        return "—"
    return f"{value:,}"


def format_arabic_time(now: datetime) -> str:
    period = "صباحاً" if now.hour < 12 else "مساءً"
    h12 = now.hour % 12 or 12
    return f"{h12:02d}:{now.minute:02d} {period}"


def format_arabic_date(now: datetime) -> str:
    day_name = ARABIC_DAYS[now.weekday()]
    month_name = ARABIC_MONTHS[now.month]
    return f"{day_name}، {now.day} {month_name} {now.year}"


def build_change_arrow(current: int | None, previous: int | None) -> str:
    if current is None or previous is None:
        return ""
    diff = current - previous
    if diff > 0:
        return f" ▲ (+{diff:,})"
    if diff < 0:
        return f" ▼ ({diff:,})"
    return " — (مستقر)"


def format_telegram_message(
    rates: list[MarketRate],
    config: dict[str, Any],
    previous_rates: dict[str, dict[str, Any]] | None = None,
) -> tuple[str, bool]:
    tz_name = config.get("timezone", "Asia/Baghdad")
    now = datetime.now(ZoneInfo(tz_name))
    period_label = "النشرة الصباحية" if now.hour < 12 else "النشرة المسائية"
    is_silent = bool(config.get("silent_night_post", False)) and now.hour >= 18

    include_both = bool(config.get("include_both_buy_sell", True))
    track_changes = bool(config.get("track_changes", True))
    show_source_link = bool(config.get("show_source_link", True))

    lines: list[str] = []
    change_notes: list[str] = []

    for rate in rates:
        prev = (previous_rates or {}).get(rate.market_id, {})
        prev_sell = prev.get("sell")
        arrow = ""
        if track_changes and not rate.is_official and isinstance(prev_sell, int):
            arrow = build_change_arrow(rate.sell, prev_sell)
            diff = (rate.sell or 0) - prev_sell
            if diff != 0 and rate.market_id == "baghdad":
                direction = "ارتفاع" if diff > 0 else "انخفاض"
                change_notes.append(f"{direction} {abs(diff):,} د.ع في بغداد")

        label = html.escape(rate.label)
        if include_both and not rate.is_official and rate.buy is not None and rate.sell is not None:
            lines.append(
                f"• {label}\\n  الشراء: <code>{format_number(rate.buy)}</code> | البيع: <code>{format_number(rate.sell)}</code> د.ع{arrow}"
            )
        else:
            value = rate.sell if rate.sell is not None else rate.buy
            lines.append(f"• {label}: <code>{format_number(value)}</code> د.ع{arrow}")

    rates_block = "\\n".join(lines)
    if change_notes:
        change_summary = "التغيّر مقارنة بالنشرة السابقة: " + "، ".join(change_notes) + "."
    elif track_changes and previous_rates:
        change_summary = "التغيّر مقارنة بالنشرة السابقة: استقرار في الأسعار."
    else:
        change_summary = ""

    source_url = config.get("source_url", "https://iraqsm.com/fx?hl=ar-SA")
    footer_text = html.escape(config.get("message_footer", ""))
    if show_source_link:
        footer_text = f'{footer_text}\\n<a href="{html.escape(source_url)}">عرض الأسعار المباشرة</a>'.strip()

    template = config.get(
        "message_template",
        "<b>{title}</b>\\n{period} · {date} · الساعة {time}\\n\\n{rates_block}\\n\\n{change_summary}\\n{footer}",
    )

    message = (
        template.replace("{title}", html.escape(config.get("message_title", "سعر صرف الدولار")))
        .replace("{period}", period_label)
        .replace("{date}", format_arabic_date(now))
        .replace("{time}", format_arabic_time(now))
        .replace("{rates_block}", rates_block)
        .replace("{change_summary}", change_summary)
        .replace("{footer}", footer_text)
        .replace("{source_url}", html.escape(source_url))
    )

    while "\\n\\n\\n" in message:
        message = message.replace("\\n\\n\\n", "\\n\\n")

    return message.strip(), is_silent
`;

  const telegramSenderPy = `"""
إرسال الرسائل إلى قناة أو مجموعة أو حساب عبر Telegram Bot API مع إعادة المحاولة.
"""

from __future__ import annotations

import logging
import time
import requests

logger = logging.getLogger(__name__)


def send_telegram_message(
    bot_token: str,
    chat_id: str,
    html_text: str,
    disable_notification: bool = False,
    retries: int = 3,
) -> dict:
    endpoint = f"https://api.telegram.org/bot{bot_token}/sendMessage"
    payload = {
        "chat_id": chat_id,
        "text": html_text[:4096],
        "parse_mode": "HTML",
        "disable_web_page_preview": True,
        "disable_notification": disable_notification,
    }

    last_error: Exception | None = None
    for attempt in range(1, retries + 1):
        try:
            response = requests.post(endpoint, json=payload, timeout=20)
            data = response.json()
            if response.status_code == 200 and data.get("ok"):
                logger.info("Telegram message delivered successfully (message_id=%s).", data["result"]["message_id"])
                return data
            raise RuntimeError(f"Telegram API error {response.status_code}: {data.get('description', data)}")
        except Exception as exc:
            last_error = exc
            logger.warning("Attempt %d/%d failed: %s", attempt, retries, exc)
            if attempt < retries:
                time.sleep(attempt * 2)

    raise RuntimeError(f"فشل إرسال الرسالة إلى تليجرام بعد {retries} محاولات: {last_error}")
`;

  const mainPy = `"""
نقطة الدخول الرئيسية لتشغيل بوت نشر سعر الدولار.
"""

from __future__ import annotations

import json
import logging
import os
import sys
from pathlib import Path

from dotenv import load_dotenv

from .formatter import format_telegram_message
from .scraper import scrape_dollar_rates
from .telegram_sender import send_telegram_message

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)s | %(message)s",
)
logger = logging.getLogger(__name__)

ROOT_DIR = Path(__file__).resolve().parent.parent
CONFIG_PATH = ROOT_DIR / "config.json"
STATE_PATH = ROOT_DIR / "state" / "last_rates.json"


def load_config() -> dict:
    with open(CONFIG_PATH, "r", encoding="utf-8") as f:
        return json.load(f)


def load_previous_rates() -> dict:
    if not STATE_PATH.exists():
        return {}
    try:
        with open(STATE_PATH, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {}


def save_current_rates(rates: list) -> None:
    STATE_PATH.parent.mkdir(parents=True, exist_ok=True)
    payload = {r.market_id: r.to_dict() for r in rates}
    with open(STATE_PATH, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)


def main() -> int:
    load_dotenv()
    config = load_config()

    dry_run = os.getenv("DRY_RUN", "false").lower() == "true"
    bot_token = os.getenv("TELEGRAM_BOT_TOKEN", "").strip()
    chat_id = os.getenv("TELEGRAM_CHAT_ID", "").strip()

    if not dry_run and (not bot_token or not chat_id):
        logger.error("يرجى ضبط TELEGRAM_BOT_TOKEN و TELEGRAM_CHAT_ID في GitHub Secrets.")
        return 1

    try:
        rates = scrape_dollar_rates(config)
        logger.info("تم استخراج %d سوق/سعر بنجاح.", len(rates))

        previous_rates = load_previous_rates() if config.get("track_changes", True) else {}
        message, is_silent = format_telegram_message(rates, config, previous_rates)

        if dry_run:
            print("=== DRY RUN PREVIEW ===")
            print(message)
            return 0

        send_telegram_message(
            bot_token=bot_token,
            chat_id=chat_id,
            html_text=message,
            disable_notification=is_silent,
        )

        if config.get("track_changes", True):
            save_current_rates(rates)

        return 0

    except Exception as exc:
        logger.exception("حدث خطأ أثناء تنفيذ النشرة.")
        if not dry_run and config.get("send_on_error", True) and bot_token and chat_id:
            try:
                error_msg = (
                    "<b>تنبيه: تعذر نشر نشرة سعر الدولار</b>\\n"
                    f"السبب: <code>{str(exc)[:300]}</code>\\n"
                    f"المصدر: {config.get('source_url')}"
                )
                send_telegram_message(bot_token, chat_id, error_msg, disable_notification=True, retries=1)
            except Exception:
                pass
        return 1


if __name__ == "__main__":
    sys.exit(main())
`;

  const initPy = `"""حزمة بوت نشر أسعار صرف الدولار عبر تليجرام و GitHub Actions."""
`;

  const readmeMd = `# ${config.repoName}

مستودع **GitHub Actions** متكامل مرتبط ببوت **تليجرام** لنشر أسعار صرف الدولار مقابل الدينار العراقي تلقائياً من الموقع:

- المصدر: \`${config.sourceUrl}\`
- المنطقة الزمنية: \`${config.timezone}\`
- مواعيد النشر اليومية:
${schedule.crons.map((c) => `  - **${c.label}**: الساعة \`${c.localTime}\` (${c.utcTime}) — \`${c.expression}\``).join('\n')}

---

## طريقة الرفع والتشغيل (خطوة بخطوة)

### 1. إنشاء مستودع جديد على GitHub ورفع الملفات
1. افتح GitHub وأنشئ مستودعاً جديداً (يمكن أن يكون **Public** للحصول على دقائق مجانية غير محدودة في GitHub Actions).
2. فك ضغط ملف الـ ZIP وارفع جميع الملفات والمجلدات **بما فيها المجلد المخفي \`.github/workflows/dollar-bot.yml\`**.
   - عبر سطر الأوامر:
     \`\`\`bash
     git init
     git add .
     git commit -m "إضافة بوت نشر سعر الدولار"
     git branch -M main
     git remote add origin https://github.com/YOUR_USERNAME/${config.repoName}.git
     git push -u origin main
     \`\`\`

### 2. إنشاء بوت تليجرام
1. ابحث عن \`@BotFather\` في تليجرام وأرسل الأمر \`/newbot\`.
2. اختر اسماً ومعرّفاً للبوت، ثم انسخ الـ **Bot Token** الذي سيظهر لك.
3. أضف البوت **مشرفاً (Admin)** داخل القناة أو المجموعة التي تريد النشر فيها.
4. للحصول على **Chat ID**:
   - للقناة العامة: \`@اسم_القناة\`
   - للقناة الخاصة أو المجموعة: أضف البوت وأرسل رسالة، ثم افتح:
     \`https://api.telegram.org/bot<YOUR_TOKEN>/getUpdates\`
     وستجد الرقم داخل \`chat.id\` (يبدأ عادة بـ \`-100\`).

### 3. إضافة المتغيرات السرية (Secrets)
داخل مستودع GitHub اذهب إلى:
**Settings → Secrets and variables → Actions → New repository secret**

وأضف المتغيّرَين التاليين:
| الاسم | القيمة |
| --- | --- |
| \`TELEGRAM_BOT_TOKEN\` | التوكن الذي حصلت عليه من BotFather |
| \`TELEGRAM_CHAT_ID\` | معرّف القناة أو المجموعة أو حسابك |

*(اختياري)* إذا اكتشفت رابط API مباشر من الموقع لاحقاً، يمكنك إضافته باسم \`CUSTOM_API_URL\` دون تعديل الكود.

### 4. التشغيل التجريبي الأول
1. افتح تبويب **Actions** داخل المستودع.
2. اختر **نشر أسعار الدولار على تليجرام**.
3. اضغط **Run workflow** للتأكد من وصول الرسالة فوراً إلى قناتك.

---

## التشغيل المحلي للتجربة (اختياري)
\`\`\`bash
python -m venv .venv
source .venv/bin/activate  # على ويندوز: .venv\\Scripts\\activate
pip install -r requirements.txt
${needsPlaywright ? 'playwright install chromium\n' : ''}cp .env.example .env
python -m src.main
\`\`\`

## ملاحظة حول دقة توقيت GitHub Actions
تعمل جدولة \`cron\` في GitHub Actions بتوقيت **UTC** وقد تتأخر أحياناً من 2 إلى 10 دقائق في أوقات الذروة العالمية. تم ضبط المواعيد أعلاه تلقائياً بما يقابل \`${schedule.morningLocal}\` صباحاً و \`${schedule.eveningLocal}\` مساءً بتوقيت \`${config.timezone}\`.
`;

  return [
    {
      path: '.github/workflows/dollar-bot.yml',
      language: 'yaml',
      description: 'ملف جدولة GitHub Actions لتشغيل البوت يومياً صباحاً ومساءً',
      content: workflowYaml,
    },
    {
      path: 'config.json',
      language: 'json',
      description: 'إعدادات المصدر والمواعيد والأسواق وقالب الرسالة',
      content: configJson,
    },
    {
      path: 'src/main.py',
      language: 'python',
      description: 'نقطة التشغيل الرئيسية وإدارة حالة المقارنة والتنبيهات',
      content: mainPy,
    },
    {
      path: 'src/scraper.py',
      language: 'python',
      description: 'مستخرج الأسعار الذكي (API + HTML + Playwright Chromium)',
      content: scraperPy,
    },
    {
      path: 'src/formatter.py',
      language: 'python',
      description: 'منسّق رسالة تليجرام العربية وحساب الفارق عن النشرة السابقة',
      content: formatterPy,
    },
    {
      path: 'src/telegram_sender.py',
      language: 'python',
      description: 'مرسل رسائل Telegram Bot API مع إعادة المحاولة التلقائية',
      content: telegramSenderPy,
    },
    {
      path: 'src/__init__.py',
      language: 'python',
      description: 'تهيئة حزمة Python',
      content: initPy,
    },
    {
      path: 'requirements.txt',
      language: 'text',
      description: 'مكتبات Python المطلوبة للتشغيل',
      content: requirementsTxt,
    },
    {
      path: '.env.example',
      language: 'env',
      description: 'نموذج متغيرات البيئة للتجربة المحلية فقط',
      content: envExample,
    },
    {
      path: '.gitignore',
      language: 'text',
      description: 'تجاهل الملفات السرية والمؤقتة عند الرفع إلى GitHub',
      content: gitignore,
    },
    {
      path: 'README.md',
      language: 'markdown',
      description: 'دليل الرفع والتشغيل وإضافة أسرار تليجرام باللغة العربية',
      content: readmeMd,
    },
  ];
}
