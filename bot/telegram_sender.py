"""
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
                logger.info("Telegram message delivered (message_id=%s).", data["result"]["message_id"])
                return data
            raise RuntimeError(f"Telegram API error {response.status_code}: {data.get('description', data)}")
        except Exception as exc:
            last_error = exc
            logger.warning("Attempt %d/%d failed: %s", attempt, retries, exc)
            if attempt < retries:
                time.sleep(attempt * 2)

    raise RuntimeError(f"فشل إرسال الرسالة إلى تليجرام بعد {retries} محاولات: {last_error}")
