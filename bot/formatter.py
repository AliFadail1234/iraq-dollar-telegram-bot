"""
تنسيق رسالة التليجرام العربية المطابقة تماماً للقالب المطلوب.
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
    return f"{h12}:{now.minute:02d} {period}"


def format_arabic_date(now: datetime) -> str:
    day_name = ARABIC_DAYS[now.weekday()]
    month_name = ARABIC_MONTHS[now.month]
    return f"{day_name} | {now.day} {month_name} {now.year}"


def build_change_arrow(current: int | None, previous: int | None) -> str:
    if current is None or previous is None:
        return ""
    diff = current - previous
    if diff > 0:
        return f" ▲ (+{diff:,})"
    if diff < 0:
        return f" ▼ ({diff:,})"
    return " —"


def format_telegram_message(
    rates: list[MarketRate],
    config: dict[str, Any],
    previous_rates: dict[str, dict[str, Any]] | None = None,
    source_label: str | None = None,
    source_link: str | None = None,
) -> tuple[str, bool]:
    tz_name = config.get("timezone", "Asia/Baghdad")
    now = datetime.now(ZoneInfo(tz_name))
    period_label = "التحديث الصباحي" if now.hour < 12 else "التحديث المسائي"
    is_silent = bool(config.get("silent_night_post", False)) and now.hour >= 18

    track_changes = bool(config.get("track_changes", False))
    show_source_link = bool(config.get("show_source_link", False))

    local_blocks: list[str] = []
    official_value: int | None = None
    change_notes: list[str] = []

    for rate in rates:
        if rate.is_official:
            official_value = rate.sell if rate.sell is not None else rate.buy
            continue

        prev = (previous_rates or {}).get(rate.market_id, {})
        prev_sell = prev.get("sell")
        arrow = ""
        if track_changes and isinstance(prev_sell, int):
            arrow = build_change_arrow(rate.sell, prev_sell)
            diff = (rate.sell or 0) - prev_sell
            if diff != 0 and rate.market_id == "baghdad":
                direction = "ارتفاع" if diff > 0 else "انخفاض"
                change_notes.append(f"{direction} {abs(diff):,} د.ع في بغداد")

        label = html.escape(rate.label)
        buy_text = format_number(rate.buy if rate.buy is not None else rate.sell)
        sell_text = format_number(rate.sell if rate.sell is not None else rate.buy)
        local_blocks.append(
            f"🏙️ <b>{label}</b>\n"
            f"🔹 الشراء: <code>{buy_text}</code> د.ع\n"
            f"🔹 البيع: <code>{sell_text}</code> د.ع{arrow}"
        )

    rates_block = "\n\n".join(local_blocks) if local_blocks else "لا توجد أسعار متاحة حالياً."
    official_text = f"<code>{format_number(official_value)}</code>"

    if change_notes:
        change_summary = "التغيّر مقارنة بالنشرة السابقة: " + "، ".join(change_notes) + "."
    elif track_changes and previous_rates:
        change_summary = "التغيّر مقارنة بالنشرة السابقة: استقرار في الأسعار."
    else:
        change_summary = ""

    resolved_url = source_link or config.get("source_url", "https://iraqsm.com/fx?hl=ar-SA")
    footer_base = html.escape(config.get("message_footer", "الأسعار أعلاه لكل 100 دولار أمريكي.\n📢 تابعونا لمعرفة آخر تحديثات أسعار صرف الدولار في العراق."))
    if show_source_link:
        resolved_label = html.escape(source_label or "المصدر")
        footer_text = f'{footer_base}\n<a href="{html.escape(resolved_url)}">{resolved_label}</a>'
    else:
        footer_text = footer_base

    channel_handle = html.escape(config.get("channel_handle", "@yt_ab3"))

    default_template = (
        "💵 <b>{title}</b>\n"
        "📅 {date}\n"
        "🕚 {period} | {time}\n"
        "━━━━━━━━━━━━━━━━━━\n"
        "📍 <b>أسعار البورصات المحلية</b>\n\n"
        "{rates_block}\n"
        "━━━━━━━━━━━━━━━━━━\n"
        "🏦 <b>السعر الرسمي – البنك المركزي العراقي</b>\n"
        "💰 {official_rate} دينار لكل 100 دولار\n"
        "━━━━━━━━━━━━━━━━━━\n"
        "📊 {footer}\n"
        "{channel_handle}"
    )

    template = config.get("message_template", default_template)

    message = (
        template.replace("{title}", html.escape(config.get("message_title", "نشرة أسعار صرف الدولار مقابل الدينار العراقي")))
        .replace("{period}", period_label)
        .replace("{date}", format_arabic_date(now))
        .replace("{time}", format_arabic_time(now))
        .replace("{rates_block}", rates_block)
        .replace("{official_rate}", official_text)
        .replace("{change_summary}", change_summary)
        .replace("{footer}", footer_text)
        .replace("{channel_handle}", channel_handle)
        .replace("{source_url}", html.escape(resolved_url))
    )

    while "\n\n\n" in message:
        message = message.replace("\n\n\n", "\n\n")

    return message.strip(), is_silent
