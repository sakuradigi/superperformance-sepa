#!/usr/bin/env python3
"""
Multi-strategy SEPA scanner:
1. Benchmarks Market Timing Traffic Light (SPY, QQQ, ^TWII, 0050.TW)
2. Dual Momentum ETF Rotation (SPY, QQQ, 0050.TW, VEA, GLD, TLT vs BIL)
3. ~120 US & TW stocks:
   - 8 Trend Template rules
   - Benchmark-relative RS Rating (1-99)
   - VCP tightness, Pullback to 20/50MA, Episodic Pivot (EP)
   - TWSE OpenAPI monthly revenue YoY
   - 120-day compact OHLC/MA series for qualified candidates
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

USER_AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36"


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


def fetch_yahoo_ohlcv(symbol: str) -> dict[str, Any] | None:
    encoded = urllib.parse.quote(symbol)
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{encoded}?range=15mo&interval=1d"
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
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
    timestamps = res.get("timestamp") or []
    quote = (res.get("indicators", {}).get("quote") or [{}])[0]
    opens_raw = quote.get("open") or []
    closes_raw = quote.get("close") or []
    highs_raw = quote.get("high") or []
    lows_raw = quote.get("low") or []
    vols_raw = quote.get("volume") or []

    dates: list[str] = []
    opens: list[float] = []
    closes: list[float] = []
    highs: list[float] = []
    lows: list[float] = []
    vols: list[float] = []

    for idx, (o, c, h, l, v) in enumerate(zip(opens_raw, closes_raw, highs_raw, lows_raw, vols_raw)):
        if c is not None and c > 0:
            ts = timestamps[idx] if idx < len(timestamps) else 0
            d_str = dt.datetime.fromtimestamp(ts, dt.timezone.utc).strftime("%Y-%m-%d") if ts else ""
            dates.append(d_str)
            opens.append(float(o) if o is not None else float(c))
            closes.append(float(c))
            highs.append(float(h) if h is not None else float(c))
            lows.append(float(l) if l is not None else float(c))
            vols.append(float(v) if v is not None else 0.0)

    if len(closes) < 60:
        return None

    return {
        "currency": meta.get("currency", "USD"),
        "dates": dates,
        "opens": opens,
        "closes": closes,
        "highs": highs,
        "lows": lows,
        "vols": vols,
    }


def fetch_twse_monthly_revenue() -> dict[str, dict[str, Any]]:
    """Fetch TWSE listed monthly revenue (t187ap05_L). Returns {code: {revYoY, revCumYoY, revMonth}}."""
    url = "https://openapi.twse.com.tw/v1/opendata/t187ap05_L"
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    mapping: dict[str, dict[str, Any]] = {}
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            rows = json.loads(resp.read().decode("utf-8"))
        for row in rows:
            code = str(row.get("公司代號") or "").strip()
            if not code:
                continue
            yoy_raw = row.get("營業收入-去年同月增減(%)")
            cum_raw = row.get("累計營業收入-前期比較增減(%)")
            ym = str(row.get("資料年月") or "").strip()
            try:
                rev_yoy = round(float(yoy_raw), 1) if yoy_raw not in (None, "", "-") else None
            except ValueError:
                rev_yoy = None
            try:
                cum_yoy = round(float(cum_raw), 1) if cum_raw not in (None, "", "-") else None
            except ValueError:
                cum_yoy = None
            if rev_yoy is not None or cum_yoy is not None:
                mapping[code] = {"revYoY": rev_yoy, "revCumYoY": cum_yoy, "revMonth": ym}
    except Exception:
        return {}
    return mapping


def analyze_benchmark(item: dict[str, Any], data: dict[str, Any] | None) -> dict[str, Any] | None:
    if not data or len(data["closes"]) < 200:
        return None
    closes = data["closes"]
    vols = data["vols"]
    ma50_arr = moving_average(closes, 50)
    ma200_arr = moving_average(closes, 200)

    price = closes[-1]
    ma50 = ma50_arr[-1] or 0.0
    ma200 = ma200_arr[-1] or 0.0
    ma200_prev = ma200_arr[-22] if len(ma200_arr) >= 22 and ma200_arr[-22] is not None else ma200
    dist50 = ((price - ma50) / ma50 * 100.0) if ma50 > 0 else 0.0

    # Distribution days in last 25 trading sessions: close drop >= 0.2% on higher volume than prior day
    dist_days = 0
    start_idx = max(1, len(closes) - 25)
    for i in range(start_idx, len(closes)):
        chg = (closes[i] - closes[i - 1]) / closes[i - 1]
        if chg <= -0.002 and vols[i] > vols[i - 1] and vols[i - 1] > 0:
            dist_days += 1

    if price > ma50 and price > ma200 and dist_days <= 4:
        status = "bull"
        status_label = "🟢 多頭順風"
    elif price >= ma200:
        status = "caution"
        status_label = "🟡 震盪警戒"
    else:
        status = "bear"
        status_label = "🔴 空頭防禦"

    return {
        "symbol": item["symbol"],
        "name": item["name"],
        "market": item["market"],
        "price": round(price, 2),
        "ma50": round(ma50, 2),
        "ma200": round(ma200, 2),
        "ma200Rising": ma200 > ma200_prev,
        "dist50MaPct": round(dist50, 1),
        "distDays25": dist_days,
        "status": status,
        "statusLabel": status_label,
        "_r3": pct_return(closes, 63),
        "_r6": pct_return(closes, 126),
        "_r9": pct_return(closes, 189),
        "_r12": pct_return(closes, min(252, len(closes) - 1)),
    }


def analyze_dual_momentum(etf_cfg: list[dict[str, Any]], ohlcv_map: dict[str, dict[str, Any] | None]) -> dict[str, Any]:
    rows: list[dict[str, Any]] = []
    bil_r12 = 0.0
    for item in etf_cfg:
        data = ohlcv_map.get(item["symbol"])
        if not data or len(data["closes"]) < 130:
            continue
        closes = data["closes"]
        r3 = pct_return(closes, 63) * 100.0
        r6 = pct_return(closes, 126) * 100.0
        r12 = pct_return(closes, min(252, len(closes) - 1)) * 100.0
        score = 0.5 * r6 + 0.5 * r12
        if item.get("isSafeHaven"):
            bil_r12 = r12
        rows.append(
            {
                "symbol": item["symbol"],
                "name": item["name"],
                "category": item["category"],
                "isSafeHaven": bool(item.get("isSafeHaven")),
                "price": round(closes[-1], 2),
                "r3m": round(r3, 1),
                "r6m": round(r6, 1),
                "r12m": round(r12, 1),
                "compositeScore": round(score, 1),
            }
        )

    risk_assets = [r for r in rows if not r["isSafeHaven"]]
    risk_assets.sort(key=lambda x: -x["compositeScore"])
    safe_assets = [r for r in rows if r["isSafeHaven"]]

    top1 = risk_assets[0] if risk_assets else None
    risk_on = bool(top1 and top1["r12m"] > bil_r12)

    for r in rows:
        r["beatsCash"] = r["r12m"] > bil_r12

    ranked = risk_assets + safe_assets
    return {
        "signal": "RISK_ON" if risk_on else "SAFE_HAVEN",
        "cashBenchmarkR12m": round(bil_r12, 1),
        "recommended": [r["symbol"] for r in risk_assets[:2]] if risk_on else ["BIL"],
        "etfs": ranked,
    }


def detect_ep_signal(dates: list[str], opens: list[float], closes: list[float], lows: list[float], vols: list[float], avg_vol_50: float) -> dict[str, Any] | None:
    """Scan last 15 trading days for Episodic Pivot (gap/surge >= 8% on >= 2.2x 50d avg volume)."""
    if avg_vol_50 <= 0 or len(closes) < 20:
        return None
    latest_price = closes[-1]
    start = max(1, len(closes) - 15)
    for i in range(len(closes) - 1, start - 1, -1):
        prev_c = closes[i - 1]
        if prev_c <= 0:
            continue
        day_gain = (closes[i] - prev_c) / prev_c
        gap_open = (opens[i] - prev_c) / prev_c
        vol_ratio = vols[i] / avg_vol_50
        if (day_gain >= 0.08 or (gap_open >= 0.06 and day_gain >= 0.05)) and vol_ratio >= 2.2:
            if latest_price >= lows[i] * 0.98:
                return {
                    "date": dates[i] if i < len(dates) else "",
                    "gainPct": round(day_gain * 100.0, 1),
                    "volRatio": round(vol_ratio, 2),
                    "low": round(lows[i], 2),
                }
    return None


def analyze_stock(
    item: dict[str, Any],
    data: dict[str, Any] | None,
    bench_returns: dict[str, dict[str, float]],
    twse_rev: dict[str, dict[str, Any]],
) -> dict[str, Any] | None:
    if not data or len(data["closes"]) < 200:
        return None

    closes = data["closes"]
    opens = data["opens"]
    highs = data["highs"]
    lows = data["lows"]
    vols = data["vols"]
    dates = data["dates"]

    ma20_arr = moving_average(closes, 20)
    ma50_arr = moving_average(closes, 50)
    ma150_arr = moving_average(closes, 150)
    ma200_arr = moving_average(closes, 200)

    price = closes[-1]
    ma20 = ma20_arr[-1] or 0.0
    ma50 = ma50_arr[-1] or 0.0
    ma150 = ma150_arr[-1] or 0.0
    ma200 = ma200_arr[-1] or 0.0
    ma200_1m_ago = ma200_arr[-22] if len(ma200_arr) >= 22 and ma200_arr[-22] is not None else ma200

    lookback_52w = min(252, len(closes))
    high52w = max(highs[-lookback_52w:])
    low52w = min(lows[-lookback_52w:])

    pct_above_low = ((price - low52w) / low52w * 100.0) if low52w > 0 else 0.0
    pct_below_high = ((high52w - price) / high52w * 100.0) if high52w > 0 else 100.0
    dist_20ma = ((price - ma20) / ma20 * 100.0) if ma20 > 0 else 0.0
    dist_50ma = ((price - ma50) / ma50 * 100.0) if ma50 > 0 else 0.0

    avg_vol_50 = sum(vols[-50:]) / 50.0 if len(vols) >= 50 else 1.0
    vol_ratio = round(vols[-1] / avg_vol_50, 2) if avg_vol_50 > 0 else 1.0

    # Benchmark-relative weighted RS raw score
    b_key = "SPY" if item["market"] == "US" else "^TWII"
    b_ret = bench_returns.get(b_key, {"r3": 0.0, "r6": 0.0, "r9": 0.0, "r12": 0.0})
    r3 = pct_return(closes, 63) - b_ret["r3"]
    r6 = pct_return(closes, 126) - b_ret["r6"]
    r9 = pct_return(closes, 189) - b_ret["r9"]
    r12 = pct_return(closes, min(252, len(closes) - 1)) - b_ret["r12"]
    rs_raw = 0.4 * r3 + 0.2 * r6 + 0.2 * r9 + 0.2 * r12

    h20, l20 = max(highs[-20:]), min(lows[-20:])
    h60, l60 = max(highs[-60:]), min(lows[-60:])
    range_20_pct = ((h20 - l20) / price * 100.0) if price > 0 else 0.0
    range_60_pct = ((h60 - l60) / price * 100.0) if price > 0 else 0.0
    is_tight = range_20_pct <= 14.0 and range_20_pct < range_60_pct * 0.68

    ep_signal = detect_ep_signal(dates, opens, closes, lows, vols, avg_vol_50)

    # TWSE Monthly Revenue lookup
    rev_info = {}
    if item["market"] == "TW":
        code = item["symbol"].split(".")[0]
        rev_info = twse_rev.get(code, {})

    tail = min(120, len(closes))
    series = {
        "dates": dates[-tail:],
        "close": [round(x, 2) for x in closes[-tail:]],
        "ma20": [round(x, 2) if x is not None else None for x in ma20_arr[-tail:]],
        "ma50": [round(x, 2) if x is not None else None for x in ma50_arr[-tail:]],
        "ma150": [round(x, 2) if x is not None else None for x in ma150_arr[-tail:]],
        "ma200": [round(x, 2) if x is not None else None for x in ma200_arr[-tail:]],
    }

    return {
        "symbol": item["symbol"],
        "name": item["name"],
        "market": item["market"],
        "sector": item["sector"],
        "currency": data["currency"] or ("TWD" if item["market"] == "TW" else "USD"),
        "price": round(price, 2),
        "ma20": round(ma20, 2),
        "ma50": round(ma50, 2),
        "ma150": round(ma150, 2),
        "ma200": round(ma200, 2),
        "ma200_1m_ago": round(ma200_1m_ago, 2),
        "high52w": round(high52w, 2),
        "low52w": round(low52w, 2),
        "pctAboveLow": round(pct_above_low, 1),
        "pctBelowHigh": round(pct_below_high, 1),
        "dist20MaPct": round(dist_20ma, 1),
        "dist50MaPct": round(dist_50ma, 1),
        "volRatio": vol_ratio,
        "range20Pct": round(range_20_pct, 1),
        "range60Pct": round(range_60_pct, 1),
        "isTight": is_tight,
        "epSignal": ep_signal,
        "revYoY": rev_info.get("revYoY"),
        "revCumYoY": rev_info.get("revCumYoY"),
        "revMonth": rev_info.get("revMonth"),
        "_rsRaw": rs_raw,
        "_series": series,
    }


def finalize_stocks(stocks: list[dict[str, Any]]) -> None:
    for market in ("US", "TW"):
        group = [s for s in stocks if s["market"] == market]
        group.sort(key=lambda x: x["_rsRaw"])
        n = len(group)
        for idx, s in enumerate(group):
            s["rsRating"] = 50 if n <= 1 else max(1, min(99, round(1 + (idx / (n - 1)) * 98)))

    for s in stocks:
        s.pop("_rsRaw", None)
        series = s.pop("_series", None)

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

        # Pullback to 20/50MA detector
        near_20 = -1.5 <= s["dist20MaPct"] <= 4.0
        near_50 = -1.0 <= s["dist50MaPct"] <= 4.5
        s["isPullback"] = bool(
            s["passedCount"] >= 7
            and s["criticalPassed"]
            and (near_20 or near_50)
            and s["volRatio"] <= 1.15
            and s["pctBelowHigh"] >= 2.0
        )

        # Keep 120-day chart series for qualified / interesting stocks to keep JSON compact
        if s["passedCount"] >= 6 or s["isPullback"] or s["epSignal"] is not None:
            s["series"] = series


def run_scan(output_path: pathlib.Path | None = None) -> dict[str, Any]:
    root_dir = pathlib.Path(__file__).resolve().parent.parent
    universe_path = root_dir / "data" / "universe.json"
    if output_path is None:
        output_path = root_dir / "data" / "screener.json"
    output_path.parent.mkdir(parents=True, exist_ok=True)

    universe = json.loads(universe_path.read_text(encoding="utf-8"))
    bench_cfg = universe.get("benchmarks", [])
    etf_cfg = universe.get("dualMomentumEtfs", [])
    stock_cfg = universe.get("stocks", [])

    all_symbols = list(
        {item["symbol"] for item in (bench_cfg + etf_cfg + stock_cfg)}
    )

    ohlcv_map: dict[str, dict[str, Any] | None] = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        futures = {pool.submit(fetch_yahoo_ohlcv, sym): sym for sym in all_symbols}
        for fut in concurrent.futures.as_completed(futures):
            sym = futures[fut]
            try:
                ohlcv_map[sym] = fut.result()
            except Exception:
                ohlcv_map[sym] = None

    twse_rev = fetch_twse_monthly_revenue()

    benchmarks: list[dict[str, Any]] = []
    bench_returns: dict[str, dict[str, float]] = {}
    for b in bench_cfg:
        res = analyze_benchmark(b, ohlcv_map.get(b["symbol"]))
        if res:
            bench_returns[b["symbol"]] = {
                "r3": res.pop("_r3"),
                "r6": res.pop("_r6"),
                "r9": res.pop("_r9"),
                "r12": res.pop("_r12"),
            }
            benchmarks.append(res)

    dual_momentum = analyze_dual_momentum(etf_cfg, ohlcv_map)

    stocks: list[dict[str, Any]] = []
    for item in stock_cfg:
        res = analyze_stock(item, ohlcv_map.get(item["symbol"]), bench_returns, twse_rev)
        if res:
            stocks.append(res)

    finalize_stocks(stocks)
    stocks.sort(key=lambda x: (-x["passedCount"], -x["rsRating"], x["pctBelowHigh"]))

    us_stocks = [s for s in stocks if s["market"] == "US"]
    tw_stocks = [s for s in stocks if s["market"] == "TW"]

    tz_tw = dt.timezone(dt.timedelta(hours=8))
    now_str = dt.datetime.now(tz_tw).strftime("%Y-%m-%d %H:%M (UTC+8)")

    payload = {
        "updatedAt": now_str,
        "totalScanned": len(stocks),
        "benchmarks": benchmarks,
        "dualMomentum": dual_momentum,
        "summary": {
            "usTotal": len(us_stocks),
            "usPass8": sum(1 for s in us_stocks if s["passAll8"]),
            "usPass7": sum(1 for s in us_stocks if s["passedCount"] >= 7 and s["criticalPassed"]),
            "twTotal": len(tw_stocks),
            "twPass8": sum(1 for s in tw_stocks if s["passAll8"]),
            "twPass7": sum(1 for s in tw_stocks if s["passedCount"] >= 7 and s["criticalPassed"]),
            "pullbackCount": sum(1 for s in stocks if s["isPullback"]),
            "epCount": sum(1 for s in stocks if s["epSignal"] is not None),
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
        f"US 8/8: {s['usPass8']}/{s['usTotal']} | TW 8/8: {s['twPass8']}/{s['twTotal']} | "
        f"Pullback: {s['pullbackCount']} | EP: {s['epCount']} | "
        f"DM Signal: {result['dualMomentum']['signal']} ({result['dualMomentum']['recommended']})"
    )
    if result["totalScanned"] == 0:
        sys.exit(1)
