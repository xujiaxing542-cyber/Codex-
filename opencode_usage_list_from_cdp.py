#!/usr/bin/env python3
import asyncio
import json
import re
import sys

import opencode_usage_from_cdp as cdp


USAGE_URL = "https://opencode.ai/workspace/wrk_01KYMQA8FKD5YW60SZKEFHYPQ2/usage"


def number(text):
    return None if text == "null" else int(text)


def parse_usage_list(html):
    pattern = re.compile(
        r"\{id:\"(?P<id>usg_[^\"]+)\""
        r",workspaceID:\"(?P<workspace>[^\"]+)\""
        r",timeCreated:\$R\[\d+\]=new Date\(\"(?P<time>[^\"]+)\"\)"
        r",timeUpdated:\$R\[\d+\]=new Date\(\"[^\"]+\"\)"
        r",timeDeleted:null"
        r",model:\"(?P<model>[^\"]+)\""
        r",provider:\"(?P<provider>[^\"]+)\""
        r",inputTokens:(?P<input>\d+)"
        r",outputTokens:(?P<output>\d+)"
        r",reasoningTokens:(?P<reasoning>\d+)"
        r",cacheReadTokens:(?P<cache_read>\d+)"
        r",cacheWrite5mTokens:(?P<cache_write_5m>null|\d+)"
        r",cacheWrite1hTokens:(?P<cache_write_1h>null|\d+)"
        r",cost:(?P<cost>\d+)"
        r",keyID:\"(?P<key>[^\"]+)\""
        r",sessionID:\"(?P<session>[^\"]*)\"",
    )
    entries = []
    for match in pattern.finditer(html):
        data = match.groupdict()
        cost_units = int(data["cost"])
        entries.append(
            {
                "id": data["id"],
                "workspace": data["workspace"],
                "time": data["time"],
                "model": data["model"],
                "provider": data["provider"],
                "input_tokens": int(data["input"]),
                "output_tokens": int(data["output"]),
                "reasoning_tokens": int(data["reasoning"]),
                "cache_read_tokens": int(data["cache_read"]),
                "cache_write_5m_tokens": number(data["cache_write_5m"]),
                "cache_write_1h_tokens": number(data["cache_write_1h"]),
                "cost": round(cost_units / 100_000_000, 8),
            }
        )
    return entries


def summarize(entries):
    by_model = {}
    totals = {
        "calls": len(entries),
        "input_tokens": 0,
        "output_tokens": 0,
        "reasoning_tokens": 0,
        "cache_read_tokens": 0,
        "cost": 0.0,
    }
    for entry in entries:
        model = entry["model"]
        model_summary = by_model.setdefault(
            model,
            {
                "calls": 0,
                "input_tokens": 0,
                "output_tokens": 0,
                "reasoning_tokens": 0,
                "cache_read_tokens": 0,
                "cost": 0.0,
            },
        )
        for key in totals:
            if key == "calls":
                continue
            totals[key] += entry[key]
            model_summary[key] += entry[key]
        model_summary["calls"] += 1

    totals["cost"] = round(totals["cost"], 6)
    for model_summary in by_model.values():
        model_summary["cost"] = round(model_summary["cost"], 6)
    return totals, by_model


async def main():
    url = sys.argv[1] if len(sys.argv) > 1 else USAGE_URL
    page = cdp.find_usage_page()
    html = await cdp.cdp_evaluate(
        page["webSocketDebuggerUrl"],
        f"fetch({json.dumps(url)}, {{credentials: 'include'}}).then(r => r.text())",
    )
    entries = parse_usage_list(html)
    if not entries:
        print(json.dumps({"status": "parse_error"}, ensure_ascii=False, separators=(",", ":")))
        return 1
    totals, by_model = summarize(entries)
    print(
        json.dumps(
            {
                "status": "ok",
                "workspace": entries[0]["workspace"],
                "entries": len(entries),
                "latest_time": entries[0]["time"],
                "oldest_time": entries[-1]["time"],
                "totals": totals,
                "by_model": by_model,
                "latest": entries[:5],
            },
            ensure_ascii=False,
            separators=(",", ":"),
        )
    )
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
