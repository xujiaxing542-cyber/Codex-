#!/usr/bin/env python3
import json
import os
import re
import sys
import warnings

warnings.filterwarnings("ignore", message=r"urllib3 .*doesn't match a supported version!.*")
import requests


COOKIE_PATH = os.path.expanduser("~/.hermes/data/opencode_cookie.txt")
USAGE_URL = "https://opencode.ai/workspace/wrk_01KYMQA8FKD5YW60SZKEFHYPQ2/go"
USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/126.0.0.0 Safari/537.36"
)


def emit(payload):
    print(json.dumps(payload, ensure_ascii=False, separators=(",", ":")))


def human_reset(seconds):
    seconds = max(0, int(seconds))
    units = [
        ("天", 24 * 60 * 60),
        ("小时", 60 * 60),
        ("分钟", 60),
        ("秒", 1),
    ]

    parts = []
    for label, unit_seconds in units:
        value, seconds = divmod(seconds, unit_seconds)
        if value:
            parts.append(f"{value}{label}")
        if len(parts) == 2:
            break

    return "".join(parts) if parts else "0秒"


def normalize_number(value):
    number = float(value)
    return int(number) if number.is_integer() else number


def extract_usage(html, name):
    pattern = (
        rf"{re.escape(name)}:\$R\[\d+\]="
        r"\{[^{}]*status:\"(?P<status>[^\"]+)\""
        r"[^{}]*resetInSec:(?P<reset>\d+)"
        r"[^{}]*usagePercent:(?P<usage>\d+(?:\.\d+)?)"
        r"[^{}]*\}"
    )
    match = re.search(pattern, html)
    if not match:
        return None

    return {
        "status": match.group("status"),
        "reset": int(match.group("reset")),
        "usage": normalize_number(match.group("usage")),
    }


def main():
    try:
        with open(COOKIE_PATH, "r", encoding="utf-8") as cookie_file:
            cookie = cookie_file.read().strip()
    except OSError as exc:
        emit({"status": "error", "error": str(exc)})
        return 1

    headers = {
        "Cookie": cookie,
        "User-Agent": USER_AGENT,
    }

    try:
        response = requests.get(USAGE_URL, headers=headers, timeout=20)
        response.raise_for_status()
    except requests.RequestException as exc:
        emit({"status": "error", "error": str(exc)})
        return 1

    html = response.text
    if "auth.opencode.ai" in html:
        emit({"status": "cookie_expired"})
        return 0

    rolling = extract_usage(html, "rollingUsage")
    weekly = extract_usage(html, "weeklyUsage")
    monthly = extract_usage(html, "monthlyUsage")
    if not all([rolling, weekly, monthly]):
        emit({"status": "parse_error"})
        return 1

    status = "ok" if all(item["status"] == "ok" for item in [rolling, weekly, monthly]) else "error"
    emit(
        {
            "rolling": rolling["usage"],
            "weekly": weekly["usage"],
            "monthly": monthly["usage"],
            "rolling_reset": human_reset(rolling["reset"]),
            "weekly_reset": human_reset(weekly["reset"]),
            "monthly_reset": human_reset(monthly["reset"]),
            "status": status,
        }
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
