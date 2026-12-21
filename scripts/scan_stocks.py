#!/usr/bin/env python3
"""
Fetch daily OHLCV from Yahoo Finance for curated US & TW leading stocks,
compute Mark Minervini SEPA Trend Template (8 rules), IBD-style RS Rating,
and VCP volatility-tightness metrics, then write data/screener.json.
"""

from __future__ import annotations

import concurrent.futures
import datetime as dt
import json
import pathlib
import sys
import urllib.parse
import urllib.request
from typing import Any

# Curated high-liquidity universe: (symbol, display_name, market, sector)
UNIVERSE: list[tuple[str, str, str, str]] = [
    # US Market (45)
    ("NVDA", "NVIDIA", "US", "AI / 半導體"),
    ("AAPL", "Apple", "US", "消費電子"),
    ("MSFT", "Microsoft", "US", "雲端軟體"),
    ("META", "Meta Platforms", "US", "數位廣告 / AI"),
    ("AMZN", "Amazon", "US", "電商 / 雲端"),
    ("GOOGL", "Alphabet", "US", "搜尋 / AI"),
    ("AVGO", "Broadcom", "US", "網通晶片 / AI"),
    ("TSM", "TSMC ADR", "US", "晶圓代工"),
    ("AMD", "AMD", "US", "半導體"),
    ("PLTR", "Palantir", "US", "AI 軟體"),
    ("APP", "AppLovin", "US", "AI 廣告科技"),
    ("CRWD", "CrowdStrike", "US", "資安軟體"),
    ("PANW", "Palo Alto Networks", "US", "資安軟體"),
    ("NFLX", "Netflix", "US", "串流媒體"),
    ("LLY", "Eli Lilly", "US", "生技製藥"),
    ("COST", "Costco", "US", "量販零售"),
    ("GE", "GE Aerospace", "US", "航太工業"),
    ("VRT", "Vertiv", "US", "資料中心散熱/電力"),
    ("ANET", "Arista Networks", "US", "AI 高速網路"),
    ("MU", "Micron", "US", "記憶體"),
    ("ARM", "Arm Holdings", "US", "晶片架構"),
    ("NOW", "ServiceNow", "US", "企業雲端"),
    ("ISRG", "Intuitive Surgical", "US", "醫療機器人"),
    ("UBER", "Uber", "US", "平台經濟"),
    ("SPOT", "Spotify", "US", "串流媒體"),
    ("AXON", "Axon Enterprise", "US", "警用科技"),
    ("NET", "Cloudflare", "US", "雲端網路/資安"),
    ("COIN", "Coinbase", "US", "加密金融"),
    ("TSLA", "Tesla", "US", "電動車 / 自駕"),
    ("ORCL", "Oracle", "US", "資料庫 / 雲端"),
    ("IBM", "IBM", "US", "企業軟體 / AI"),
    ("JPM", "JPMorgan Chase", "US", "大型銀行"),
    ("GS", "Goldman Sachs", "US", "投資銀行"),
    ("V", "Visa", "US", "支付網路"),
    ("MA", "Mastercard", "US", "支付網路"),
    ("UNH", "UnitedHealth", "US", "醫療保險"),
    ("NVO", "Novo Nordisk", "US", "生技製藥"),
    ("SMCI", "Super Micro", "US", "AI 伺服器"),
    ("DELL", "Dell Technologies", "US", "AI 伺服器"),
    ("MRVL", "Marvell Technology", "US", "高速晶片"),
    ("KLAC", "KLA Corp", "US", "半導體設備"),
    ("LRCX", "Lam Research", "US", "半導體設備"),
    ("ASML", "ASML", "US", "微影設備"),
    ("QCOM", "Qualcomm", "US", "手機/邊緣 AI"),
    ("VST", "Vistra Corp", "US", "電力能源"),
    # TW Market (45)
    ("2330.TW", "台積電", "TW", "晶圓代工"),
    ("2454.TW", "聯發科", "TW", "IC 設計"),
    ("2317.TW", "鴻海", "TW", "AI 伺服器 / 組裝"),
    ("2382.TW", "廣達", "TW", "AI 伺服器"),
    ("2308.TW", "台達電", "TW", "電源 / 散熱"),
    ("3231.TW", "緯創", "TW", "AI 伺服器"),
    ("6669.TW", "緯穎", "TW", "AI 伺服器"),
    ("2345.TW", "智邦", "TW", "AI 高速交換器"),
    ("3017.TW", "奇鋐", "TW", "AI 散熱"),
    ("3661.TW", "世芯-KY", "TW", "ASIC 設計"),
    ("3034.TW", "聯詠", "TW", "驅動 IC"),
    ("2379.TW", "瑞昱", "TW", "網通 IC"),
    ("3711.TW", "日月光投控", "TW", "封測 / CoWoS"),
    ("2303.TW", "聯電", "TW", "成熟製程"),
    ("2357.TW", "華碩", "TW", "PC / AI 伺服器"),
    ("2376.TW", "技嘉", "TW", "AI 伺服器"),
    ("2383.TW", "台光電", "TW", "CCL 銅箔基板"),
    ("2404.TW", "漢唐", "TW", "無塵室工程"),
    ("3533.TW", "嘉澤", "TW", "高速連接器"),
    ("3653.TW", "健策", "TW", "均熱片 / 散熱"),
    ("2059.TW", "川湖", "TW", "伺服器導軌"),
    ("3037.TW", "欣興", "TW", "ABF 載板"),
    ("2368.TW", "金像電", "TW", "伺服器 PCB"),
    ("1513.TW", "中興電", "TW", "重電能源"),
    ("1519.TW", "華城", "TW", "重電變壓器"),
    ("2603.TW", "長榮", "TW", "貨櫃航運"),
    ("2609.TW", "陽明", "TW", "貨櫃航運"),
    ("2881.TW", "富邦金", "TW", "金融壽險"),
    ("2882.TW", "國泰金", "TW", "金融壽險"),
    ("2891.TW", "中信金", "TW", "金融銀行"),
    ("2327.TW", "國巨", "TW", "被動元件"),
    ("2301.TW", "光寶科", "TW", "電源管理"),
    ("2395.TW", "研華", "TW", "工業電腦"),
    ("2412.TW", "中華電", "TW", "電信防禦"),
    ("3008.TW", "大立光", "TW", "光學鏡頭"),
    ("6505.TW", "台塑化", "TW", "塑化能源"),
    ("5274.TWO", "信驊", "TW", "伺服器 BMC"),
    ("6488.TWO", "環球晶", "TW", "矽晶圓"),
    ("3293.TWO", "鈊象", "TW", "遊戲軟體"),
    ("8069.TWO", "元太", "TW", "電子紙"),
    ("3529.TWO", "力旺", "TW", "矽智財 IP"),
    ("6223.TWO", "旺矽", "TW", "探針卡 / 測試"),
    ("3131.TWO", "弘塑", "TW", "CoWoS 設備"),
    ("6187.TWO", "萬潤", "TW", "CoWoS 設備"),
    ("8299.TWO", "群聯", "TW", "NAND 控制晶片"),
]


def moving_average(values: list[float], window: int) -> list[float | None]:
    result: list[float | None] = [None] * len(values)
    if len(values) < window:
        return result
    running_sum = sum(values[:window])
    result[window - 1] = running_sum / window
    for i in range(window, len(values)):
        running_sum += values[i] - values[i - window]
        result[i] = running_sum / window
    return result


def pct_return(closes: list[float], lookback: int) -> float:
    if len(closes) <= lookback or closes[-1 - lookback] <= 0:
        return 0.0
    return (closes[-1] - closes[-1 - lookback]) / closes[-1 - lookback]


def fetch_stock_metrics(item: tuple[str, str, str, str]) -> dict[str, Any] | None:
    symbol, name, market, sector = item
    encoded = urllib.parse.quote(symbol)
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{encoded}?range=15mo&interval=1d"
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36"
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=12) as resp:
            raw = json.loads(resp.read().decode("utf-8"))
    except Exception:
        return None

    chart = raw.get("chart", {})
    results = chart.get("result") or []
    if not results or chart.get("error"):
        return None

    res = results[0]
    meta = res.get("meta", {})
    quote = (res.get("indicators", {}).get("quote") or [{}])[0]
    closes_raw = quote.get("close") or []
    highs_raw = quote.get("high") or []
    lows_raw = quote.get("low") or []
    vols_raw = quote.get("volume") or []

    closes: list[float] = []
    highs: list[float] = []
    lows: list[float] = []
    vols: list[float] = []

    for c, h, l, v in zip(closes_raw, highs_raw, lows_raw, vols_raw):
        if c is not None and c > 0:
            closes.append(float(c))
            highs.append(float(h) if h is not None else float(c))
            lows.append(float(l) if l is not None else float(c))
            vols.append(float(v) if v is not None else 0.0)

    if len(closes) < 200:
        return None

    ma50_arr = moving_average(closes, 50)
    ma150_arr = moving_average(closes, 150)
    ma200_arr = moving_average(closes, 200)

    price = closes[-1]
    ma50 = ma50_arr[-1] or 0.0
    ma150 = ma150_arr[-1] or 0.0
    ma200 = ma200_arr[-1] or 0.0
    ma200_1m_ago = ma200_arr[-22] if len(ma200_arr) >= 22 and ma200_arr[-22] is not None else ma200

    lookback_52w = min(252, len(closes))
    high52w = max(highs[-lookback_52w:])
    low52w = min(lows[-lookback_52w:])

    pct_above_low = ((price - low52w) / low52w * 100.0) if low52w > 0 else 0.0
    pct_below_high = ((high52w - price) / high52w * 100.0) if high52w > 0 else 100.0

    avg_vol_50 = sum(vols[-50:]) / 50.0 if len(vols) >= 50 else 1.0
    vol_ratio = round(vols[-1] / avg_vol_50, 2) if avg_vol_50 > 0 else 1.0

    # IBD-style weighted RS raw score
    r3 = pct_return(closes, 63)
    r6 = pct_return(closes, 126)
    r9 = pct_return(closes, 189)
    r12 = pct_return(closes, min(252, len(closes) - 1))
    rs_raw = 0.4 * r3 + 0.2 * r6 + 0.2 * r9 + 0.2 * r12

    # VCP volatility tightness proxy
    h20 = max(highs[-20:])
    l20 = min(lows[-20:])
    h60 = max(highs[-60:])
    l60 = min(lows[-60:])
    range_20_pct = ((h20 - l20) / price * 100.0) if price > 0 else 0.0
    range_60_pct = ((h60 - l60) / price * 100.0) if price > 0 else 0.0
    is_tight = range_20_pct <= 14.0 and range_20_pct < range_60_pct * 0.68

    return {
        "symbol": symbol,
        "name": name,
        "market": market,
        "sector": sector,
        "currency": meta.get("currency") or ("TWD" if market == "TW" else "USD"),
        "price": round(price, 2),
        "ma50": round(ma50, 2),
        "ma150": round(ma150, 2),
        "ma200": round(ma200, 2),
        "ma200_1m_ago": round(ma200_1m_ago, 2),
        "high52w": round(high52w, 2),
        "low52w": round(low52w, 2),
        "pctAboveLow": round(pct_above_low, 1),
        "pctBelowHigh": round(pct_below_high, 1),
        "volRatio": vol_ratio,
        "range20Pct": round(range_20_pct, 1),
        "range60Pct": round(range_60_pct, 1),
        "isTight": is_tight,
        "_rsRaw": rs_raw,
    }


def assign_rs_and_evaluate(stocks: list[dict[str, Any]]) -> None:
    """Rank RS within each market (1-99) and evaluate all 8 Trend Template rules."""
    for market in ("US", "TW"):
        group = [s for s in stocks if s["market"] == market]
        group.sort(key=lambda x: x["_rsRaw"])
        n = len(group)
        for idx, s in enumerate(group):
            if n <= 1:
                s["rsRating"] = 50
            else:
                s["rsRating"] = max(1, min(99, round(1 + (idx / (n - 1)) * 98)))

    for s in stocks:
        s.pop("_rsRaw", None)
        c1 = s["price"] > s["ma150"] and s["price"] > s["ma200"]
        c2 = s["ma150"] > s["ma200"]
        c3 = s["ma200"] > s["ma200_1m_ago"]
        c4 = s["ma50"] > s["ma150"] and s["ma50"] > s["ma200"]
        c5 = s["price"] > s["ma50"]
        c6 = s["pctAboveLow"] >= 30.0
        c7 = 0.0 <= s["pctBelowHigh"] <= 25.0
        c8 = s["rsRating"] >= 70

        checks = [c1, c2, c3, c4, c5, c6, c7, c8]
        s["passedCount"] = sum(1 for c in checks if c)
        s["criticalPassed"] = bool(c1 and c2 and c3)
        s["passAll8"] = s["passedCount"] == 8


def run_scan(output_path: pathlib.Path | None = None) -> dict[str, Any]:
    root_dir = pathlib.Path(__file__).resolve().parent.parent
    if output_path is None:
        output_path = root_dir / "data" / "screener.json"
    output_path.parent.mkdir(parents=True, exist_ok=True)

    stocks: list[dict[str, Any]] = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        for res in pool.map(fetch_stock_metrics, UNIVERSE):
            if res is not None:
                stocks.append(res)

    assign_rs_and_evaluate(stocks)
    stocks.sort(key=lambda x: (-x["passedCount"], -x["rsRating"], x["pctBelowHigh"]))

    us_stocks = [s for s in stocks if s["market"] == "US"]
    tw_stocks = [s for s in stocks if s["market"] == "TW"]

    tz_tw = dt.timezone(dt.timedelta(hours=8))
    now_str = dt.datetime.now(tz_tw).strftime("%Y-%m-%d %H:%M (UTC+8)")

    payload = {
        "updatedAt": now_str,
        "totalScanned": len(stocks),
        "summary": {
            "usTotal": len(us_stocks),
            "usPass8": sum(1 for s in us_stocks if s["passAll8"]),
            "usPass7": sum(1 for s in us_stocks if s["passedCount"] >= 7 and s["criticalPassed"]),
            "twTotal": len(tw_stocks),
            "twPass8": sum(1 for s in tw_stocks if s["passAll8"]),
            "twPass7": sum(1 for s in tw_stocks if s["passedCount"] >= 7 and s["criticalPassed"]),
        },
        "stocks": stocks,
    }

    output_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return payload


if __name__ == "__main__":
    result = run_scan()
    s = result["summary"]
    print(
        f"Scanned {result['totalScanned']} stocks at {result['updatedAt']} | "
        f"US 8/8: {s['usPass8']}/{s['usTotal']} | TW 8/8: {s['twPass8']}/{s['twTotal']}"
    )
    if result["totalScanned"] == 0:
        sys.exit(1)
