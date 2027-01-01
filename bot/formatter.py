"""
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
    source_label: str | None = None,
    source_link: str | None = None,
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
                f"• {label}\n  الشراء: <code>{format_number(rate.buy)}</code> | البيع: <code>{format_number(rate.sell)}</code> د.ع{arrow}"
            )
        else:
            value = rate.sell if rate.sell is not None else rate.buy
            lines.append(f"• {label}: <code>{format_number(value)}</code> د.ع{arrow}")

    rates_block = "\n".join(lines)
    if change_notes:
        change_summary = "التغيّر مقارنة بالنشرة السابقة: " + "، ".join(change_notes) + "."
    elif track_changes and previous_rates:
        change_summary = "التغيّر مقارنة بالنشرة السابقة: استقرار في الأسعار."
    else:
        change_summary = ""

    resolved_url = source_link or config.get("source_url", "https://iraqsm.com/fx?hl=ar-SA")
    resolved_label = source_label or "المصدر"
    base_footer = config.get("message_footer", "الأسعار لكل 100 دولار أمريكي")
    footer_text = html.escape(f"{base_footer} · {resolved_label}")
    if show_source_link:
        footer_text = f'{footer_text}\n<a href="{html.escape(resolved_url)}">عرض الأسعار المباشرة</a>'.strip()

    template = config.get(
        "message_template",
        "<b>{title}</b>\n{period} · {date} · الساعة {time}\n\n{rates_block}\n\n{change_summary}\n{footer}",
    )

    message = (
        template.replace("{title}", html.escape(config.get("message_title", "سعر صرف الدولار")))
        .replace("{period}", period_label)
        .replace("{date}", format_arabic_date(now))
        .replace("{time}", format_arabic_time(now))
        .replace("{rates_block}", rates_block)
        .replace("{change_summary}", change_summary)
        .replace("{footer}", footer_text)
        .replace("{source_url}", html.escape(resolved_url))
    )

    while "\n\n\n" in message:
        message = message.replace("\n\n\n", "\n\n")

    return message.strip(), is_silent
