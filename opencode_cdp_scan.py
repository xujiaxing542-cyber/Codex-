#!/usr/bin/env python3
import asyncio
import json
import re
import sys

import opencode_usage_from_cdp as cdp


async def main():
    page = cdp.find_usage_page()
    url = sys.argv[1]
    expression = f"fetch({json.dumps(url)}, {{credentials: 'include'}}).then(r => r.text())"
    html = await cdp.cdp_evaluate(page["webSocketDebuggerUrl"], expression)
    terms = [
        "rollingUsage",
        "weeklyUsage",
        "monthlyUsage",
        "resetInSec",
        "usagePercent",
        "usage.list",
        "cost",
        "input",
        "output",
    ]
    result = {"length": len(html), "contains": {term: term in html for term in terms}}
    for term in terms:
        index = html.find(term)
        if index != -1:
            result[f"around_{term}"] = html[max(0, index - 250) : index + 750]
    result["usage_objects_count"] = len(re.findall(r"\{id:\"usg_", html))
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    asyncio.run(main())
