#!/usr/bin/env python3
import asyncio
import json
import sys

import opencode_usage_from_cdp as cdp


async def main():
    page = cdp.find_usage_page()
    if not page:
        print(json.dumps({"status": "error", "error": "no_opencode_page"}, ensure_ascii=False))
        return 1

    for url in sys.argv[1:]:
        expression = (
            f"fetch({json.dumps(url)}, {{credentials: 'include'}})"
            ".then(async r => ({url: r.url, status: r.status, type: r.headers.get('content-type'), "
            "text: (await r.text()).slice(0, 2000)}))"
        )
        result = await cdp.cdp_evaluate(page["webSocketDebuggerUrl"], expression)
        print(json.dumps({"input": url, "result": result}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
