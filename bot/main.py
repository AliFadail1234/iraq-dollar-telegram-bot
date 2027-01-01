"""
نقطة الدخول الرئيسية لتشغيل بوت نشر سعر الدولار عبر GitHub Actions.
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

BOT_DIR = Path(__file__).resolve().parent
CONFIG_PATH = BOT_DIR / "config.json"
STATE_PATH = BOT_DIR / "state" / "last_rates.json"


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
        rates, source_label, source_link = scrape_dollar_rates(config)
        logger.info("تم استخراج %d سوق/سعر بنجاح من %s.", len(rates), source_label)

        previous_rates = load_previous_rates() if config.get("track_changes", True) else {}
        message, is_silent = format_telegram_message(
            rates,
            config,
            previous_rates,
            source_label=source_label,
            source_link=source_link,
        )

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
                    "<b>تنبيه: تعذر نشر نشرة سعر الدولار</b>\n"
                    f"السبب: <code>{str(exc)[:300]}</code>\n"
                    f"المصدر: {config.get('source_url')}"
                )
                send_telegram_message(bot_token, chat_id, error_msg, disable_notification=True, retries=1)
            except Exception:
                pass
        return 1


if __name__ == "__main__":
    sys.exit(main())
