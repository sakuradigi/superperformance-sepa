#!/usr/bin/env python3
"""
Local static + Yahoo Finance quote proxy server for 超級績效 SEPA 標的研析系統.
Usage:
    python3 server.py [--port 8765]
"""

import argparse
import functools
import http.server
import json
import os
import re
import socketserver
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

SYMBOL_RE = re.compile(r"^[A-Za-z0-9.\-^]{1,20}$")


def moving_average(values: list[float], window: int) -> list[float | None]:
    """Compute simple moving average for each index."""
    result: list[float | None] = [None] * len(values)
    if len(values) < window:
        return result
    running_sum = sum(values[:window])
    result[window - 1] = running_sum / window
    for i in range(window, len(values)):
        running_sum += values[i] - values[i - window]
        result[i] = running_sum / window
    return result


def fetch_yahoo_quote(symbol: str) -> dict[str, Any]:
    """Fetch 15 months of daily data from Yahoo Finance and compute SEPA metrics."""
    encoded = urllib.parse.quote(symbol)
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{encoded}?range=15mo&interval=1d"
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36"
        },
    )
    with urllib.request.urlopen(req, timeout=10) as resp:
        raw = json.loads(resp.read().decode("utf-8"))

    chart = raw.get("chart", {})
    if chart.get("error"):
        raise ValueError(chart["error"].get("description") or "Yahoo Finance error")

    results = chart.get("result") or []
    if not results:
        raise ValueError(f"查無標的：{symbol}")

    item = results[0]
    meta = item.get("meta", {})
    quote = (item.get("indicators", {}).get("quote") or [{}])[0]
    closes_raw = quote.get("close") or []
    highs_raw = quote.get("high") or []
    lows_raw = quote.get("low") or []
    vols_raw = quote.get("volume") or []

    clean_closes: list[float] = []
    clean_highs: list[float] = []
    clean_lows: list[float] = []
    clean_vols: list[float] = []

    for c, h, l, v in zip(closes_raw, highs_raw, lows_raw, vols_raw):
        if c is not None:
            clean_closes.append(float(c))
            clean_highs.append(float(h) if h is not None else float(c))
            clean_lows.append(float(l) if l is not None else float(c))
            clean_vols.append(float(v) if v is not None else 0.0)

    if len(clean_closes) < 50:
        raise ValueError("歷史交易日數據不足 50 天，無法計算均線")

    ma50_arr = moving_average(clean_closes, 50)
    ma150_arr = moving_average(clean_closes, 150)
    ma200_arr = moving_average(clean_closes, 200)

    latest_price = clean_closes[-1]
    ma50 = ma50_arr[-1] or 0.0
    ma150 = ma150_arr[-1] or 0.0
    ma200 = ma200_arr[-1] or 0.0
    ma200_1m_ago = (ma200_arr[-22] if len(ma200_arr) >= 22 and ma200_arr[-22] is not None else ma200)

    lookback_52w = min(252, len(clean_closes))
    high52w = max(clean_highs[-lookback_52w:])
    low52w = min(clean_lows[-lookback_52w:])

    avg_vol_50 = sum(clean_vols[-50:]) / 50.0 if len(clean_vols) >= 50 else 1.0
    latest_vol = clean_vols[-1]
    vol_ratio = round(latest_vol / avg_vol_50, 2) if avg_vol_50 > 0 else 1.0

    tail = min(180, len(clean_closes))
    return {
        "symbol": meta.get("symbol", symbol),
        "shortName": meta.get("shortName") or meta.get("longName") or "",
        "currency": meta.get("currency", "USD"),
        "price": round(latest_price, 2),
        "ma50": round(ma50, 2),
        "ma150": round(ma150, 2),
        "ma200": round(ma200, 2),
        "ma200_1m_ago": round(ma200_1m_ago, 2),
        "high52w": round(high52w, 2),
        "low52w": round(low52w, 2),
        "volRatio": vol_ratio,
        "series": {
            "close": [round(x, 2) for x in clean_closes[-tail:]],
            "ma50": [round(x, 2) if x is not None else None for x in ma50_arr[-tail:]],
            "ma150": [round(x, 2) if x is not None else None for x in ma150_arr[-tail:]],
            "ma200": [round(x, 2) if x is not None else None for x in ma200_arr[-tail:]],
        },
    }


class SepaHandler(http.server.SimpleHTTPRequestHandler):
    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/api/quote":
            self.handle_quote(parsed.query)
            return
        super().do_GET()

    def do_POST(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/api/scan":
            self.handle_scan()
            return
        self.send_json(404, {"error": "Not found"})

    def handle_scan(self) -> None:
        try:
            scripts_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "scripts")
            if scripts_dir not in os.sys.path:
                os.sys.path.insert(0, scripts_dir)
            import scan_stocks  # type: ignore

            result = scan_stocks.run_scan()
            self.send_json(
                200,
                {
                    "updatedAt": result["updatedAt"],
                    "totalScanned": result["totalScanned"],
                    "summary": result["summary"],
                },
            )
        except Exception as exc:
            self.send_json(500, {"error": str(exc)})

    def handle_quote(self, query_string: str) -> None:
        params = urllib.parse.parse_qs(query_string)
        symbol = (params.get("symbol") or [""])[0].strip().upper()
        if not symbol or not SYMBOL_RE.match(symbol):
            self.send_json(400, {"error": "無效的股票代號格式"})
            return

        try:
            data = fetch_yahoo_quote(symbol)
            self.send_json(200, data)
        except urllib.error.HTTPError as exc:
            self.send_json(exc.code, {"error": f"Yahoo Finance 回應錯誤 ({exc.code})"})
        except Exception as exc:
            self.send_json(502, {"error": str(exc)})

    def send_json(self, status: int, payload: dict[str, Any]) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def main() -> None:
    parser = argparse.ArgumentParser(description="超級績效 SEPA 本地伺服器")
    parser.add_argument("--port", type=int, default=8765, help="監聽埠號 (預設 8765)")
    args = parser.parse_args()

    web_dir = os.path.dirname(os.path.abspath(__file__))
    handler = functools.partial(SepaHandler, directory=web_dir)

    socketserver.TCPServer.allow_reuse_address = True
    with socketserver.TCPServer(("127.0.0.1", args.port), handler) as httpd:
        print(f"SEPA 標的研析系統已啟動：http://127.0.0.1:{args.port}")
        print("按 Ctrl+C 停止伺服器")
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\n伺服器已停止。")


if __name__ == "__main__":
    main()
