#!/usr/bin/env python3
import asyncio
import json
import re
import sys
import urllib.request

import websockets


def emit(payload):
    print(json.dumps(payload, ensure_ascii=False, separators=(",", ":")))


def human_reset(seconds):
    seconds = max(0, int(seconds))
    parts = []
    for label, unit_seconds in [("天", 86400), ("小时", 3600), ("分钟", 60), ("秒", 1)]:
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


async def cdp_evaluate(websocket_url, expression):
    async with websockets.connect(websocket_url, max_size=20 * 1024 * 1024) as ws:
        await ws.send(
            json.dumps(
                {
                    "id": 1,
                    "method": "Runtime.evaluate",
                    "params": {
                        "expression": expression,
                        "returnByValue": True,
                        "awaitPromise": True,
                    },
                }
            )
        )
        while True:
            message = json.loads(await ws.recv())
            if message.get("id") == 1:
                if "exceptionDetails" in message:
                    raise RuntimeError(message["exceptionDetails"].get("text", "Runtime.evaluate failed"))
                return message["result"]["result"].get("value", "")


def find_usage_page():
    with urllib.request.urlopen("http://127.0.0.1:9222/json", timeout=5) as response:
        pages = json.loads(response.read().decode("utf-8"))
    for page in pages:
        if page.get("type") == "page" and "/usage" in page.get("url", ""):
            return page
    for page in pages:
        if page.get("type") == "page" and "opencode.ai/workspace/" in page.get("url", ""):
            return page
    return None


async def main():
    page = find_usage_page()
    if not page:
        emit({"status": "error", "error": "no_opencode_page"})
        return 1

    if len(sys.argv) > 1:
        url = json.dumps(sys.argv[1])
        html = await cdp_evaluate(
            page["webSocketDebuggerUrl"],
            f"fetch({url}, {{credentials: 'include'}}).then(r => r.text())",
        )
    else:
        html = await cdp_evaluate(page["webSocketDebuggerUrl"], "document.documentElement.outerHTML")
    if "auth.opencode.ai" in html:
        emit({"status": "cookie_expired"})
        return 0

    rolling = extract_usage(html, "rollingUsage")
    weekly = extract_usage(html, "weeklyUsage")
    monthly = extract_usage(html, "monthlyUsage")
    if not all([rolling, weekly, monthly]):
        emit({"status": "parse_error"})
        return 1

    emit(
        {
            "rolling": rolling["usage"],
            "weekly": weekly["usage"],
            "monthly": monthly["usage"],
            "rolling_reset": human_reset(rolling["reset"]),
            "weekly_reset": human_reset(weekly["reset"]),
            "monthly_reset": human_reset(monthly["reset"]),
            "status": "ok" if all(x["status"] == "ok" for x in [rolling, weekly, monthly]) else "error",
        }
    )
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
