(() => {
  "use strict";

  const STORAGE_KEY = "sepa_watchlist_v1";
  const JOURNAL_KEY = "sepa_journal_v1";
  const THEME_KEY = "sepa_theme_v1";

  const PRESETS = {
    nvda: {
      tickerName: "NVDA (第二階段 VCP 典範)",
      currentPrice: 138.5,
      ma50: 128.2,
      ma150: 114.6,
      ma200: 103.4,
      ma200Prev: 96.8,
      high52w: 144.0,
      low52w: 62.5,
      rsRating: 94,
      vcpCount: "3",
      pivotProximity: "tight",
      breakoutVolRatio: 1.8,
      vcpProgressive: true,
      vcpVolDryUp: true,
      vcpBreakoutVol: true,
      epsYoY: 85,
      revYoY: 78,
      epsAccelerating: true,
      marginExpanding: true,
      hasCatalyst: true,
      currency: "USD",
      satelliteCapital: 10000,
      maxRiskPct: 1.0,
      entryPrice: 139.0,
      stopLossPrice: 130.5,
      targetPrice: 175.0,
    },
    tsmc: {
      tickerName: "2330.TW (多頭趨勢、等待收縮)",
      currentPrice: 1055,
      ma50: 1035,
      ma150: 968,
      ma200: 912,
      ma200Prev: 884,
      high52w: 1100,
      low52w: 580,
      rsRating: 82,
      vcpCount: "1",
      pivotProximity: "near",
      breakoutVolRatio: 1.0,
      vcpProgressive: false,
      vcpVolDryUp: false,
      vcpBreakoutVol: false,
      epsYoY: 36,
      revYoY: 31,
      epsAccelerating: true,
      marginExpanding: true,
      hasCatalyst: true,
      currency: "TWD",
      satelliteCapital: 300000,
      maxRiskPct: 1.0,
      entryPrice: 1085,
      stopLossPrice: 1015,
      targetPrice: 1280,
    },
    trap: {
      tickerName: "反面教材 (下降趨勢 / 價值陷阱)",
      currentPrice: 74.0,
      ma50: 81.5,
      ma150: 92.0,
      ma200: 98.4,
      ma200Prev: 102.1,
      high52w: 135.0,
      low52w: 71.0,
      rsRating: 22,
      vcpCount: "0",
      pivotProximity: "far",
      breakoutVolRatio: 0.8,
      vcpProgressive: false,
      vcpVolDryUp: false,
      vcpBreakoutVol: false,
      epsYoY: -18,
      revYoY: -9,
      epsAccelerating: false,
      marginExpanding: false,
      hasCatalyst: false,
      currency: "TWD",
      satelliteCapital: 300000,
      maxRiskPct: 1.0,
      entryPrice: 74.0,
      stopLossPrice: 64.0,
      targetPrice: 88.0,
    },
  };

  let liveSeries = null;
  let lastEvaluation = null;
  let screenerData = null;
  let screenerState = {
    market: "ALL",
    sortKey: "passedCount",
    sortDir: "desc",
  };

  const $ = (id) => document.getElementById(id);

  function num(id) {
    const val = parseFloat($(id).value);
    return Number.isFinite(val) ? val : 0;
  }

  function formatMoney(val, currency) {
    if (!Number.isFinite(val)) return "--";
    const prefix = currency === "USD" ? "$" : "NT$";
    const digits = currency === "USD" ? 2 : 0;
    return `${prefix}${val.toLocaleString("en-US", {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    })}`;
  }

  function readFormState() {
    return {
      tickerName: $("tickerName").value.trim() || "未命名標的",
      currentPrice: num("currentPrice"),
      ma50: num("ma50"),
      ma150: num("ma150"),
      ma200: num("ma200"),
      ma200Prev: num("ma200Prev"),
      high52w: num("high52w"),
      low52w: num("low52w"),
      rsRating: num("rsRating"),
      vcpCount: $("vcpCount").value,
      pivotProximity: $("pivotProximity").value,
      breakoutVolRatio: num("breakoutVolRatio"),
      vcpProgressive: $("vcpProgressive").checked,
      vcpVolDryUp: $("vcpVolDryUp").checked,
      vcpBreakoutVol: $("vcpBreakoutVol").checked,
      epsYoY: num("epsYoY"),
      revYoY: num("revYoY"),
      epsAccelerating: $("epsAccelerating").checked,
      marginExpanding: $("marginExpanding").checked,
      hasCatalyst: $("hasCatalyst").checked,
      currency: $("currency").value,
      satelliteCapital: num("satelliteCapital"),
      maxRiskPct: num("maxRiskPct"),
      entryPrice: num("entryPrice"),
      stopLossPrice: num("stopLossPrice"),
      targetPrice: num("targetPrice"),
    };
  }

  function applyFormState(data) {
    const textIds = ["tickerName", "vcpCount", "pivotProximity", "currency"];
    const numIds = [
      "currentPrice",
      "ma50",
      "ma150",
      "ma200",
      "ma200Prev",
      "high52w",
      "low52w",
      "rsRating",
      "breakoutVolRatio",
      "epsYoY",
      "revYoY",
      "satelliteCapital",
      "maxRiskPct",
      "entryPrice",
      "stopLossPrice",
      "targetPrice",
    ];
    const boolIds = [
      "vcpProgressive",
      "vcpVolDryUp",
      "vcpBreakoutVol",
      "epsAccelerating",
      "marginExpanding",
      "hasCatalyst",
    ];

    textIds.forEach((id) => {
      if (data[id] !== undefined) $(id).value = data[id];
    });
    numIds.forEach((id) => {
      if (data[id] !== undefined) $(id).value = data[id];
    });
    boolIds.forEach((id) => {
      if (data[id] !== undefined) $(id).checked = Boolean(data[id]);
    });
  }

  function evaluateTrendTemplate(d) {
    const hasBasic = d.currentPrice > 0 && d.ma50 > 0 && d.ma150 > 0 && d.ma200 > 0;
    const pctAboveLow = d.low52w > 0 ? ((d.currentPrice - d.low52w) / d.low52w) * 100 : 0;
    const pctBelowHigh = d.high52w > 0 ? ((d.high52w - d.currentPrice) / d.high52w) * 100 : 100;
    const ma200Slope = d.ma200Prev > 0 ? ((d.ma200 - d.ma200Prev) / d.ma200Prev) * 100 : 0;

    const checks = [
      {
        label: "1. 現價 > 150MA 且 > 200MA",
        pass: hasBasic && d.currentPrice > d.ma150 && d.currentPrice > d.ma200,
        detail: hasBasic ? `現價 ${d.currentPrice}` : "缺少均線",
        critical: true,
      },
      {
        label: "2. 150MA > 200MA",
        pass: hasBasic && d.ma150 > d.ma200,
        detail: `${d.ma150} vs ${d.ma200}`,
        critical: true,
      },
      {
        label: "3. 200MA 呈上升趨勢（高於 1 個月前）",
        pass: d.ma200 > 0 && d.ma200Prev > 0 && d.ma200 > d.ma200Prev,
        detail: `${ma200Slope >= 0 ? "+" : ""}${ma200Slope.toFixed(2)}%`,
        critical: true,
      },
      {
        label: "4. 50MA > 150MA 且 > 200MA",
        pass: hasBasic && d.ma50 > d.ma150 && d.ma50 > d.ma200,
        detail: `50MA ${d.ma50}`,
        critical: false,
      },
      {
        label: "5. 現價 > 50MA",
        pass: d.currentPrice > 0 && d.ma50 > 0 && d.currentPrice > d.ma50,
        detail: d.ma50 > 0 ? `${(((d.currentPrice - d.ma50) / d.ma50) * 100).toFixed(1)}%` : "--",
        critical: false,
      },
      {
        label: "6. 現價高於 52 週低點 ≥ 30%",
        pass: d.low52w > 0 && pctAboveLow >= 30,
        detail: `+${pctAboveLow.toFixed(1)}%`,
        critical: false,
      },
      {
        label: "7. 現價距離 52 週高點在 25% 內",
        pass: d.high52w > 0 && pctBelowHigh <= 25 && pctBelowHigh >= 0,
        detail: `-${pctBelowHigh.toFixed(1)}%`,
        critical: false,
      },
      {
        label: "8. RS 相對強度評級 ≥ 70",
        pass: d.rsRating >= 70,
        detail: `RS ${d.rsRating}`,
        critical: false,
      },
    ];

    const passedCount = checks.filter((c) => c.pass).length;
    const criticalFailed = checks.some((c) => c.critical && !c.pass);
    const score = Math.round((passedCount / 8) * 35);

    return { checks, passedCount, criticalFailed, score };
  }

  function evaluateVCP(d) {
    let score = 0;
    const count = parseInt(d.vcpCount, 10) || 0;
    if (count >= 3) score += 7;
    else if (count === 2) score += 5;
    else if (count === 1) score += 2;

    if (d.vcpProgressive) score += 6;
    if (d.vcpVolDryUp) score += 5;

    if (d.pivotProximity === "tight") score += 4;
    else if (d.pivotProximity === "near") score += 2;

    if (d.vcpBreakoutVol || d.breakoutVolRatio >= 1.4) score += 3;

    return { score: Math.min(25, score), count };
  }

  function evaluateFundamentals(d) {
    let score = 0;
    if (d.epsYoY >= 25) score += 6;
    else if (d.epsYoY >= 10) score += 3;

    if (d.revYoY >= 15) score += 4;
    else if (d.revYoY >= 5) score += 2;

    if (d.epsAccelerating) score += 4;
    if (d.marginExpanding) score += 3;
    if (d.hasCatalyst) score += 3;

    return { score: Math.min(20, score) };
  }

  function evaluateRisk(d) {
    const entry = d.entryPrice > 0 ? d.entryPrice : d.currentPrice;
    const stop = d.stopLossPrice;
    const target = d.targetPrice;
    const capital = d.satelliteCapital;
    const riskPct = d.maxRiskPct;

    let stopLossPct = 0;
    let riskPerShare = 0;
    let maxRiskAmount = (capital * riskPct) / 100;
    let shares = 0;
    let positionValue = 0;
    let positionPct = 0;
    let rMultiple = 0;
    let target2R = 0;
    let target3R = 0;
    let valid = false;

    if (entry > 0 && stop > 0 && entry > stop) {
      valid = true;
      riskPerShare = entry - stop;
      stopLossPct = (riskPerShare / entry) * 100;
      if (maxRiskAmount > 0) {
        shares = Math.floor(maxRiskAmount / riskPerShare);
        positionValue = shares * entry;
        positionPct = capital > 0 ? (positionValue / capital) * 100 : 0;
      }
      if (target > entry) {
        rMultiple = (target - entry) / riskPerShare;
      }
      target2R = entry + riskPerShare * 2;
      target3R = entry + riskPerShare * 3;
    }

    let score = 0;
    if (valid) {
      if (stopLossPct <= 8) score += 9;
      else if (stopLossPct <= 10) score += 5;
      else score += 1;

      if (rMultiple >= 3) score += 8;
      else if (rMultiple >= 2) score += 6;
      else if (rMultiple >= 1.5) score += 3;

      if (riskPct <= 1.5) score += 3;
      else if (riskPct <= 2.5) score += 1;
    }

    return {
      valid,
      entry,
      stop,
      stopLossPct,
      riskPerShare,
      maxRiskAmount,
      shares,
      positionValue,
      positionPct,
      rMultiple,
      target2R,
      target3R,
      score: Math.min(20, score),
    };
  }

  function computeVerdict(d, trend, vcp, fund, risk) {
    const total = trend.score + vcp.score + fund.score + risk.score;
    const advice = [];

    let level = "fail";
    let label = "🔴 不符合策略，建議避開";

    if (trend.criticalFailed) {
      level = "fail";
      label = "🔴 趨勢樣板核心失敗，嚴禁進場";
      advice.push("未處於第二階段上升趨勢（股價低於 150/200MA 或 200MA 下彎），屬於第四階段或築底期，應直接剔除。");
    } else if (total >= 78 && trend.passedCount >= 7 && (!risk.valid || risk.stopLossPct <= 8.5)) {
      level = "pass";
      label = "🟢 高度符合 A+ 標的";
    } else if (total >= 55 && trend.passedCount >= 5) {
      level = "watch";
      label = "🟡 列入觀察清單，等待完美買點";
    } else {
      level = "fail";
      label = "🔴 不符合策略，建議避開";
    }

    if (trend.passedCount < 8 && !trend.criticalFailed) {
      advice.push(`趨勢樣板通過 ${trend.passedCount}/8 項，需留意未通過項目是否影響強勢度。`);
    }
    if (d.pivotProximity === "extended") {
      advice.push("股價已追高延伸超過買點 5% 以上，切勿追價，應等待下一次緊緻拉回或築底。");
    } else if (vcp.count < 2 || !d.vcpProgressive) {
      advice.push("VCP 收縮次數不足或波動尚未逐次收斂，容易出現假突破洗盤，建議繼續觀察等待量縮。");
    }
    if (!d.epsAccelerating && d.epsYoY < 20) {
      advice.push("基本面爆發力尚不明顯，留意是否具備產業催化劑或法人買盤支撐。");
    }
    if (risk.valid) {
      if (risk.stopLossPct > 8) {
        advice.push(`目前停損幅度達 ${risk.stopLossPct.toFixed(1)}%，超過《超級績效》建議的 8% 上限，請縮小停損或等待更緊緻的進場點。`);
      }
      if (risk.rMultiple > 0 && risk.rMultiple < 2) {
        advice.push(`預估風報比僅 ${risk.rMultiple.toFixed(2)}R（低於 2R），潛在報酬不足以覆蓋長期停損磨損。`);
      }
      if (risk.positionPct > 25) {
        advice.push(`單筆部位占衛星資金 ${risk.positionPct.toFixed(1)}%（偏重），建議分批試單或限制單檔上限於 25% 內。`);
      }
    } else {
      advice.push("請填入有效的「預計買進價」與「預設停損價」，以利計算衛星部位股數與風報比。");
    }

    if (advice.length === 0) {
      advice.push("技術面、基本面與風控結構皆符合 SEPA 高勝率特徵；可依計畫於突破樞紐點時分批試單，並嚴格執行停損與 2R/3R 移動停利。");
    }

    return { total, level, label, advice };
  }

  function renderChecklist(checks) {
    const ul = $("trendChecklist");
    ul.textContent = "";
    checks.forEach((item) => {
      const li = document.createElement("li");
      li.className = item.pass ? "pass" : "fail";

      const labelSpan = document.createElement("span");
      labelSpan.textContent = `${item.pass ? "✅" : "❌"} ${item.label}`;

      const detailSpan = document.createElement("span");
      detailSpan.className = "check-badge";
      detailSpan.textContent = item.detail;

      li.appendChild(labelSpan);
      li.appendChild(detailSpan);
      ul.appendChild(li);
    });
  }

  function renderRiskMetrics(d, risk) {
    const stopEl = $("metricStopPct");
    const rEl = $("metricRMultiple");
    const sharesEl = $("metricShares");
    const posEl = $("metricPosition");
    const lossEl = $("metricMaxLoss");
    const partialEl = $("metricPartialTargets");

    if (!risk.valid) {
      [stopEl, rEl, sharesEl, posEl, lossEl, partialEl].forEach((el) => {
        el.textContent = "--";
        el.className = "metric-value";
      });
      return;
    }

    stopEl.textContent = `-${risk.stopLossPct.toFixed(2)}%`;
    stopEl.className = `metric-value ${risk.stopLossPct <= 8 ? "ok" : risk.stopLossPct <= 10 ? "warn" : "bad"}`;

    rEl.textContent = risk.rMultiple > 0 ? `${risk.rMultiple.toFixed(2)}R` : "--";
    rEl.className = `metric-value ${risk.rMultiple >= 2.5 ? "ok" : risk.rMultiple >= 1.8 ? "warn" : "bad"}`;

    sharesEl.textContent = `${risk.shares.toLocaleString("en-US")} 股`;
    sharesEl.className = "metric-value";

    posEl.textContent = `${formatMoney(risk.positionValue, d.currency)} (${risk.positionPct.toFixed(1)}%)`;
    posEl.className = `metric-value ${risk.positionPct <= 25 ? "ok" : "warn"}`;

    lossEl.textContent = formatMoney(risk.maxRiskAmount, d.currency);
    lossEl.className = "metric-value";

    partialEl.textContent = `${formatMoney(risk.target2R, d.currency)} / ${formatMoney(risk.target3R, d.currency)}`;
    partialEl.className = "metric-value";
  }

  function renderVerdictPanel(trend, vcp, fund, risk, verdict) {
    $("scoreTagTrend").textContent = `${trend.score} / 35`;
    $("scoreTagVcp").textContent = `${vcp.score} / 25`;
    $("scoreTagFund").textContent = `${fund.score} / 20`;
    $("scoreTagRisk").textContent = `${risk.score} / 20`;

    $("totalScore").textContent = String(verdict.total);
    const ring = $("scoreRing");
    ring.style.setProperty("--pct", String(verdict.total));
    const ringColor =
      verdict.level === "pass" ? "var(--emerald)" : verdict.level === "watch" ? "var(--amber)" : "var(--rose)";
    ring.style.setProperty("--ring-color", ringColor);

    const badge = $("verdictBadge");
    badge.textContent = verdict.label;
    badge.className = `verdict-badge ${
      verdict.level === "pass" ? "badge-pass" : verdict.level === "watch" ? "badge-watch" : "badge-fail"
    }`;

    const setBar = (textId, barId, val, max) => {
      $(textId).textContent = `${val} / ${max}`;
      $(barId).style.width = `${(val / max) * 100}%`;
      $(barId).style.backgroundColor = ringColor;
    };
    setBar("dimTrendText", "dimTrendBar", trend.score, 35);
    setBar("dimVcpText", "dimVcpBar", vcp.score, 25);
    setBar("dimFundText", "dimFundBar", fund.score, 20);
    setBar("dimRiskText", "dimRiskBar", risk.score, 20);

    const adviceUl = $("adviceList");
    adviceUl.textContent = "";
    verdict.advice.forEach((msg) => {
      const li = document.createElement("li");
      li.textContent = msg;
      adviceUl.appendChild(li);
    });
  }

  function renderTrendChart(d) {
    const canvas = $("trendChart");
    const ctx = canvas.getContext("2d");
    const isLight = document.documentElement.getAttribute("data-theme") === "light";
    const textColor = isLight ? "#334155" : "#cbd5e1";
    const gridColor = isLight ? "rgba(15, 23, 42, 0.08)" : "rgba(241, 245, 249, 0.08)";

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const pad = { top: 24, right: 70, bottom: 30, left: 20 };
    const plotW = w - pad.left - pad.right;
    const plotH = h - pad.top - pad.bottom;

    if (liveSeries && liveSeries.close && liveSeries.close.length > 10) {
      $("chartSubtitle").textContent = `${d.tickerName} 近 ${liveSeries.close.length} 個交易日走勢與 50 / 150 / 200 日均線`;
      const allVals = [
        ...liveSeries.close,
        ...liveSeries.ma50,
        ...liveSeries.ma150,
        ...liveSeries.ma200,
      ].filter((v) => Number.isFinite(v) && v > 0);
      const minV = Math.min(...allVals) * 0.96;
      const maxV = Math.max(...allVals) * 1.04;
      const range = maxV - minV || 1;

      const xOf = (i) => pad.left + (i / (liveSeries.close.length - 1)) * plotW;
      const yOf = (v) => pad.top + ((maxV - v) / range) * plotH;

      // Grid lines
      ctx.strokeStyle = gridColor;
      ctx.lineWidth = 1;
      ctx.font = "12px sans-serif";
      ctx.fillStyle = textColor;
      for (let i = 0; i <= 4; i++) {
        const y = pad.top + (i / 4) * plotH;
        const priceVal = maxV - (i / 4) * range;
        ctx.beginPath();
        ctx.moveTo(pad.left, y);
        ctx.lineTo(pad.left + plotW, y);
        ctx.stroke();
        ctx.fillText(priceVal.toFixed(1), pad.left + plotW + 8, y + 4);
      }

      const drawLine = (arr, color, width) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.beginPath();
        let started = false;
        arr.forEach((v, i) => {
          if (!Number.isFinite(v) || v <= 0) return;
          const x = xOf(i);
          const y = yOf(v);
          if (!started) {
            ctx.moveTo(x, y);
            started = true;
          } else {
            ctx.lineTo(x, y);
          }
        });
        ctx.stroke();
      };

      drawLine(liveSeries.ma200, "#f43f5e", 1.8);
      drawLine(liveSeries.ma150, "#f59e0b", 1.8);
      drawLine(liveSeries.ma50, "#10b981", 1.8);
      drawLine(liveSeries.close, "#38bdf8", 2.4);
      return;
    }

    // Fallback visual comparison diagram for manual/preset mode
    $("chartSubtitle").textContent = `${d.tickerName} 價格與均線結構階梯圖（手動/範例模式）`;
    const items = [
      { label: "52週低點", val: d.low52w, color: "#64748b" },
      { label: "200MA", val: d.ma200, color: "#f43f5e" },
      { label: "150MA", val: d.ma150, color: "#f59e0b" },
      { label: "50MA", val: d.ma50, color: "#10b981" },
      { label: "目前股價", val: d.currentPrice, color: "#38bdf8" },
      { label: "52週高點", val: d.high52w, color: "#a855f7" },
    ].filter((x) => x.val > 0);

    if (items.length === 0) return;
    const minV = Math.min(...items.map((x) => x.val)) * 0.9;
    const maxV = Math.max(...items.map((x) => x.val)) * 1.06;
    const range = maxV - minV || 1;

    ctx.strokeStyle = gridColor;
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = pad.top + (i / 4) * plotH;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(w - 20, y);
      ctx.stroke();
    }

    const colW = (w - 80) / items.length;
    ctx.font = "bold 13px sans-serif";
    ctx.textAlign = "center";

    items.forEach((item, idx) => {
      const cx = 50 + idx * colW + colW / 2;
      const barTop = pad.top + ((maxV - item.val) / range) * plotH;
      const barH = Math.max(8, pad.top + plotH - barTop);

      ctx.fillStyle = item.color;
      ctx.globalAlpha = 0.25;
      ctx.fillRect(cx - 26, barTop, 52, barH);
      ctx.globalAlpha = 1;
      ctx.fillRect(cx - 26, barTop, 52, 4);

      ctx.fillStyle = textColor;
      ctx.fillText(item.val.toFixed(1), cx, barTop - 8);
      ctx.fillText(item.label, cx, h - 10);
    });
    ctx.textAlign = "left";
  }

  function runEvaluation() {
    const d = readFormState();
    const trend = evaluateTrendTemplate(d);
    const vcp = evaluateVCP(d);
    const fund = evaluateFundamentals(d);
    const risk = evaluateRisk(d);
    const verdict = computeVerdict(d, trend, vcp, fund, risk);

    lastEvaluation = { d, trend, vcp, fund, risk, verdict };

    renderChecklist(trend.checks);
    renderRiskMetrics(d, risk);
    renderVerdictPanel(trend, vcp, fund, risk, verdict);
    renderTrendChart(d);
  }

  // Watchlist CRUD
  function loadWatchlist() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  function saveWatchlist(list) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  }

  function renderWatchlist() {
    const tbody = $("watchlistBody");
    const list = loadWatchlist();
    tbody.textContent = "";

    if (list.length === 0) {
      const tr = document.createElement("tr");
      const td = document.createElement("td");
      td.colSpan = 9;
      td.className = "empty-cell";
      td.textContent = "尚無追蹤標的，完成上方體檢後可點擊「儲存至追蹤清單」。";
      tr.appendChild(td);
      tbody.appendChild(tr);
      return;
    }

    list.forEach((item, idx) => {
      const tr = document.createElement("tr");

      const cells = [
        item.data.tickerName,
        `${item.data.currentPrice} / ${item.data.stopLossPrice || "--"}`,
        `${item.summary.trendPassed}/8`,
        `${item.summary.totalScore}`,
        item.summary.verdictLabel,
        `${item.summary.shares} 股`,
        item.summary.rMultiple > 0 ? `${item.summary.rMultiple.toFixed(2)}R` : "--",
        item.savedAt,
      ];

      cells.forEach((text) => {
        const td = document.createElement("td");
        td.textContent = text;
        tr.appendChild(td);
      });

      const actionTd = document.createElement("td");
      const loadBtn = document.createElement("button");
      loadBtn.type = "button";
      loadBtn.className = "btn btn-sm";
      loadBtn.textContent = "載入";
      loadBtn.addEventListener("click", () => {
        liveSeries = null;
        applyFormState(item.data);
        runEvaluation();
        window.scrollTo({ top: 0, behavior: "smooth" });
      });

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn btn-sm btn-danger";
      delBtn.style.marginLeft = "6px";
      delBtn.textContent = "刪除";
      delBtn.addEventListener("click", () => {
        const updated = loadWatchlist().filter((_, i) => i !== idx);
        saveWatchlist(updated);
        renderWatchlist();
      });

      actionTd.appendChild(loadBtn);
      actionTd.appendChild(delBtn);
      tr.appendChild(actionTd);
      tbody.appendChild(tr);
    });
  }

  function downloadFile(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function fetchLiveQuote(symbol) {
    const statusEl = $("quoteStatus");
    if (window.location.protocol === "file:") {
      statusEl.className = "quote-status status-warn";
      statusEl.textContent = "目前為離線 file:// 開啟模式。若要使用自動抓行情功能，請於終端機執行 python3 server.py 並開啟 http://127.0.0.1:8765。";
      return;
    }

    if (window.location.hostname.endsWith("github.io")) {
      statusEl.className = "quote-status status-warn";
      statusEl.textContent = "GitHub Pages 為純靜態託管模式，請直接使用上方快速範例或手動輸入數據；若需自動抓取 Yahoo Finance 行情，請於本機執行 python3 server.py。";
      return;
    }

    statusEl.className = "quote-status";
    statusEl.textContent = `正在向本機行情伺服器查詢 ${symbol} ...`;

    try {
      const resp = await fetch(`/api/quote?symbol=${encodeURIComponent(symbol)}`);
      const payload = await resp.json();
      if (!resp.ok || payload.error) {
        throw new Error(payload.error || `HTTP ${resp.status}`);
      }

      liveSeries = payload.series || null;
      applyFormState({
        tickerName: `${payload.symbol} (${payload.shortName || ""})`.trim(),
        currentPrice: payload.price,
        ma50: payload.ma50,
        ma150: payload.ma150,
        ma200: payload.ma200,
        ma200Prev: payload.ma200_1m_ago,
        high52w: payload.high52w,
        low52w: payload.low52w,
        breakoutVolRatio: payload.volRatio,
        currency: payload.currency === "TWD" ? "TWD" : "USD",
        entryPrice: payload.price,
        stopLossPrice: Number((payload.price * 0.93).toFixed(2)),
        targetPrice: Number((payload.price * 1.25).toFixed(2)),
      });
      runEvaluation();
      statusEl.className = "quote-status status-ok";
      statusEl.textContent = `已帶入 ${payload.symbol} 最新數據（現價 ${payload.price}，50日均量比 ${payload.volRatio}x）。請接續確認 RS 評級、VCP 與基本面。`;
    } catch (err) {
      statusEl.className = "quote-status status-err";
      statusEl.textContent = `無法取得行情（${err.message}）。請確認已執行 python3 server.py 且網路連線正常，或直接手動輸入數據。`;
    }
  }

  function switchToTab(tabId) {
    const btn = $(tabId);
    if (btn) btn.click();
  }

  function initTabs() {
    const tabs = document.querySelectorAll(".tab-btn");
    const panels = document.querySelectorAll(".tab-panel");

    tabs.forEach((btn) => {
      btn.addEventListener("click", () => {
        const targetId = btn.getAttribute("aria-controls");
        tabs.forEach((t) => {
          t.classList.remove("active");
          t.setAttribute("aria-selected", "false");
        });
        panels.forEach((p) => {
          p.classList.remove("active");
          p.hidden = true;
        });
        btn.classList.add("active");
        btn.setAttribute("aria-selected", "true");
        const targetPanel = $(targetId);
        targetPanel.classList.add("active");
        targetPanel.hidden = false;
      });
    });
  }

  function initTheme() {
    const saved = localStorage.getItem(THEME_KEY) || "dark";
    applyTheme(saved);

    $("themeToggle").addEventListener("click", () => {
      const current = document.documentElement.getAttribute("data-theme");
      const next = current === "light" ? "dark" : "light";
      applyTheme(next);
      localStorage.setItem(THEME_KEY, next);
      if (lastEvaluation) renderTrendChart(lastEvaluation.d);
    });
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    if (theme === "light") {
      $("themeIcon").textContent = "🌙";
      $("themeLabel").textContent = "深色模式";
    } else {
      $("themeIcon").textContent = "☀️";
      $("themeLabel").textContent = "淺色模式";
    }
  }

  function initEvents() {
    document.querySelectorAll("[data-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-preset]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        liveSeries = null;
        const key = btn.getAttribute("data-preset");
        if (PRESETS[key]) {
          applyFormState(PRESETS[key]);
          runEvaluation();
        }
      });
    });

    const inputs = document.querySelectorAll(
      "#panel-analyzer input:not(#quoteSymbolInput), #panel-analyzer select"
    );
    inputs.forEach((el) => {
      el.addEventListener("input", runEvaluation);
      el.addEventListener("change", runEvaluation);
    });

    $("quoteForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const sym = $("quoteSymbolInput").value.trim().toUpperCase();
      if (!sym) return;
      fetchLiveQuote(sym);
    });

    $("saveWatchlistBtn").addEventListener("click", () => {
      if (!lastEvaluation) return;
      const { d, trend, risk, verdict } = lastEvaluation;
      const list = loadWatchlist();
      list.unshift({
        data: d,
        summary: {
          trendPassed: trend.passedCount,
          totalScore: verdict.total,
          verdictLabel: verdict.label,
          shares: risk.shares,
          rMultiple: risk.rMultiple,
        },
        savedAt: new Date().toLocaleString("zh-TW", { hour12: false }),
      });
      saveWatchlist(list);
      renderWatchlist();
    });

    $("exportJsonBtn").addEventListener("click", () => {
      const list = loadWatchlist();
      downloadFile("sepa-watchlist.json", JSON.stringify(list, null, 2), "application/json");
    });

    $("exportCsvBtn").addEventListener("click", () => {
      const list = loadWatchlist();
      const header = ["標的", "現價", "停損價", "趨勢通過", "總分", "結論", "建議股數", "風報比", "儲存時間"];
      const rows = list.map((item) => [
        `"${String(item.data.tickerName).replace(/"/g, '""')}"`,
        item.data.currentPrice,
        item.data.stopLossPrice,
        `${item.summary.trendPassed}/8`,
        item.summary.totalScore,
        `"${item.summary.verdictLabel}"`,
        item.summary.shares,
        item.summary.rMultiple.toFixed(2),
        `"${item.savedAt}"`,
      ]);
      const csv = "\uFEFF" + [header.join(","), ...rows.map((r) => r.join(","))].join("\n");
      downloadFile("sepa-watchlist.csv", csv, "text/csv;charset=utf-8");
    });

    // Screener events
    document.querySelectorAll("[data-market]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-market]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        screenerState.market = btn.getAttribute("data-market") || "ALL";
        renderScreenerInsights();
        renderScreenerTable();
      });
    });

    ["filterStrategyMode", "filterRuleMode", "filterMinRs", "filterTightOnly", "filterSearch"].forEach((id) => {
      const el = $(id);
      if (el) {
        el.addEventListener("input", renderScreenerTable);
        el.addEventListener("change", renderScreenerTable);
      }
    });

    const logBtn = $("logToJournalBtn");
    if (logBtn) {
      logBtn.addEventListener("click", () => {
        if (!lastEvaluation) return;
        const { d, risk } = lastEvaluation;
        $("jSymbol").value = d.tickerName.split(" ")[0];
        $("jCurrency").value = d.currency;
        $("jDate").value = new Date().toISOString().slice(0, 10);
        $("jEntry").value = risk.entry || d.currentPrice || "";
        $("jStop").value = risk.stop || d.stopLossPrice || "";
        $("jShares").value = risk.shares > 0 ? risk.shares : 100;
        $("jExit").value = "";
        $("jNotes").value = `SEPA評分 ${lastEvaluation.verdict.total}/100`;
        switchToTab("tab-journal");
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    }

    initJournalEvents();

    document.querySelectorAll(".screener-table th.sortable").forEach((th) => {
      th.addEventListener("click", () => {
        const key = th.getAttribute("data-sort");
        if (!key) return;
        if (screenerState.sortKey === key) {
          screenerState.sortDir = screenerState.sortDir === "desc" ? "asc" : "desc";
        } else {
          screenerState.sortKey = key;
          screenerState.sortDir = key === "pctBelowHigh" || key === "range20Pct" ? "asc" : "desc";
        }
        renderScreenerTable();
      });
    });

    $("rescanBtn").addEventListener("click", triggerRescan);
  }

  async function loadScreenerData() {
    const statusEl = $("screenerStatus");
    if (window.location.protocol === "file:") {
      statusEl.className = "quote-status status-warn";
      statusEl.textContent = "目前為離線 file:// 開啟模式，瀏覽器安全性限制無法直接讀取 data/screener.json；請透過 GitHub Pages 網址或執行 python3 server.py 開啟。";
      return;
    }

    try {
      const resp = await fetch(`data/screener.json?t=${Date.now()}`);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      screenerData = await resp.json();
      enrichScreenerStocks();
      renderTrafficLight();
      updateScreenerKpis();
      renderScreenerInsights();
      renderScreenerTable();
      renderDualMomentum();
      statusEl.className = "quote-status";
      statusEl.textContent = "";
    } catch (err) {
      statusEl.className = "quote-status status-err";
      statusEl.textContent = `無法載入篩選資料（${err.message}）。`;
    }
  }

  function enrichScreenerStocks() {
    if (!screenerData || !Array.isArray(screenerData.stocks)) return;
    screenerData.stocks.forEach((s) => {
      s.dist50MaPct = s.ma50 > 0 ? ((s.price - s.ma50) / s.ma50) * 100 : 0;
      if (s.passedCount >= 7 && s.criticalPassed) {
        if (s.dist50MaPct <= 10 && s.pctBelowHigh <= 12 && s.range20Pct <= 16) {
          s.actionStatus = "actionable";
        } else {
          s.actionStatus = "extended";
        }
      } else if (s.passedCount >= 5 && s.criticalPassed) {
        s.actionStatus = "watch";
      } else {
        s.actionStatus = "avoid";
      }
    });
  }

  function buildPickCard(s, mode) {
    const item = document.createElement("div");
    item.className = "pick-item";

    const head = document.createElement("div");
    head.className = "pick-head";

    const title = document.createElement("strong");
    title.textContent = `${s.market === "US" ? "🇺🇸" : "🇹🇼"} ${s.symbol} ${s.name}`;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn btn-sm btn-primary";
    btn.textContent = "帶入體檢儀";
    btn.addEventListener("click", () => loadStockIntoAnalyzer(s));

    head.appendChild(title);
    head.appendChild(btn);

    const meta = document.createElement("div");
    meta.className = "pick-meta";
    meta.textContent = `${s.sector} ｜ RS ${s.rsRating} ｜ 50MA乖離 +${s.dist50MaPct.toFixed(1)}% ｜ 20日振幅 ${s.range20Pct.toFixed(1)}%`;

    const pills = document.createElement("div");
    pills.className = "plan-pills";

    const plan = document.createElement("div");
    plan.className = "pick-plan";

    if (mode === "actionable") {
      const stopByMa = Number((s.ma50 * 0.98).toFixed(2));
      const stopByPct = Number((s.price * 0.93).toFixed(2));
      const stopPrice = stopByMa < s.price && stopByMa > stopByPct ? stopByMa : stopByPct;
      const stopPct = ((s.price - stopPrice) / s.price) * 100;
      const pivot = s.pctBelowHigh <= 5 ? Math.max(s.price, s.high52w) : s.price;

      const statusBadge = document.createElement("span");
      statusBadge.className = "plan-pill plan-buy";
      statusBadge.textContent = "✅ 接近買點結構";

      const buyPill = document.createElement("span");
      buyPill.className = "plan-pill plan-buy";
      buyPill.textContent = `參考買點 ${formatMoney(pivot, s.currency)}`;

      const stopPill = document.createElement("span");
      stopPill.className = "plan-pill plan-stop";
      stopPill.textContent = `停損 ${formatMoney(stopPrice, s.currency)} (-${stopPct.toFixed(1)}%)`;

      pills.appendChild(statusBadge);
      pills.appendChild(buyPill);
      pills.appendChild(stopPill);

      let tactic = "緊盯樞紐點與放量訊號，突破時分批試單。";
      if (s.volRatio >= 1.4) {
        tactic = `量能已放大 (${s.volRatio.toFixed(2)}x)，可先以 1/2 目標部位試單，收盤站穩再補齊。`;
      } else if (s.volRatio < 0.8) {
        tactic = `目前量縮 (${s.volRatio.toFixed(2)}x)，設突破警報，待放量 ≥1.4x 過樞紐點再切入。`;
      }
      plan.textContent = tactic;
    } else {
      const waitBadge = document.createElement("span");
      waitBadge.className = "plan-pill plan-wait";
      waitBadge.textContent = "⏳ 已延伸・等回檔";
      pills.appendChild(waitBadge);

      plan.textContent = `已明顯脫離 50MA 或近 20 日振幅偏寬，若現在追價停損空間往往超過 8%；建議等待回測 50MA / 10–20 日均線且量縮收斂後再評估。`;
    }

    item.appendChild(head);
    item.appendChild(meta);
    item.appendChild(pills);
    item.appendChild(plan);
    return item;
  }

  function renderScreenerInsights() {
    if (!screenerData || !Array.isArray(screenerData.stocks)) return;
    const market = screenerState.market;
    const pool = market === "ALL" ? screenerData.stocks : screenerData.stocks.filter((s) => s.market === market);
    const total = pool.length || 1;
    const pass8 = pool.filter((s) => s.passAll8).length;
    const pass7 = pool.filter((s) => s.passedCount >= 7 && s.criticalPassed).length;
    const passRate = (pass8 / total) * 100;

    const banner = $("breadthSummary");
    banner.classList.remove("regime-bull", "regime-mixed", "regime-bear");

    let regimeTitle = "";
    let regimeDesc = "";
    let exposure = "";

    if (passRate >= 25) {
      banner.classList.add("regime-bull");
      regimeTitle = "📈 盤勢廣度：多頭順風期";
      exposure = "建議衛星曝險：50%–80%";
      regimeDesc = `目前 ${pool.length} 檔追蹤領頭羊中，有 ${pass8} 檔（${passRate.toFixed(1)}%）全數通過 8/8 鐵律，多頭架構健康，可依漸進曝險逐步放大部位。`;
    } else if (passRate >= 10) {
      banner.classList.add("regime-mixed");
      regimeTitle = "⚖️ 盤勢廣度：分化輪動期（少數強者領漲）";
      exposure = "建議衛星曝險：25%–50%";
      regimeDesc = `目前僅 ${pass8} 檔（${passRate.toFixed(1)}%）通過 8/8 鐵律、${pass7} 檔達 ≥7/8。屬於結構性輪動盤，切忌滿倉追高，只挑緊緻買點小部位試單。`;
    } else {
      banner.classList.add("regime-bear");
      regimeTitle = "🛡️ 盤勢廣度：弱勢修正 / 防禦期";
      exposure = "建議衛星曝險：0%–25%（現金為王）";
      regimeDesc = `僅 ${pass8} 檔（${passRate.toFixed(1)}%）通過 8/8 鐵律，代表多數領頭羊跌破關鍵均線。此時《超級績效》最高原則是保留衛星現金、等待下一次第二階段成形。`;
    }

    $("regimeTitle").textContent = regimeTitle;
    $("exposureBadge").textContent = exposure;
    $("regimeDesc").textContent = regimeDesc;

    // Hot sectors among >= 7/8
    const sectorCounts = {};
    pool
      .filter((s) => s.passedCount >= 7 && s.criticalPassed)
      .forEach((s) => {
        sectorCounts[s.sector] = (sectorCounts[s.sector] || 0) + 1;
      });
    const sortedSectors = Object.entries(sectorCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);

    const sectorsEl = $("hotSectors");
    sectorsEl.textContent = "";
    if (sortedSectors.length > 0) {
      sortedSectors.forEach(([sec, cnt]) => {
        const pill = document.createElement("span");
        pill.className = "sector-pill";
        pill.textContent = `🔥 ${sec} (${cnt})`;
        sectorsEl.appendChild(pill);
      });
    }

    // Bucket 1: Actionable
    const actionableEl = $("bucketActionable");
    actionableEl.textContent = "";
    const actionablePicks = pool.filter((s) => s.actionStatus === "actionable").slice(0, 4);
    if (actionablePicks.length === 0) {
      const p = document.createElement("p");
      p.className = "muted-text";
      p.textContent = "目前市場無同時滿足「≥7/8 鐵律＋低乖離＋振幅緊緻」的完美標的，建議保持耐心等待回檔收斂。";
      actionableEl.appendChild(p);
    } else {
      actionablePicks.forEach((s) => actionableEl.appendChild(buildPickCard(s, "actionable")));
    }

    // Bucket 2: Extended
    const extendedEl = $("bucketExtended");
    extendedEl.textContent = "";
    const extendedPicks = pool.filter((s) => s.actionStatus === "extended").slice(0, 4);
    if (extendedPicks.length === 0) {
      const p = document.createElement("p");
      p.className = "muted-text";
      p.textContent = "目前無過度延伸的領頭羊。";
      extendedEl.appendChild(p);
    } else {
      extendedPicks.forEach((s) => extendedEl.appendChild(buildPickCard(s, "extended")));
    }

    // Bucket 3: Notes & Defensive Warning
    const notesEl = $("bucketNotes");
    notesEl.textContent = "";
    const defensiveHits = pool.filter(
      (s) => s.passedCount >= 7 && /電信|防禦|金融|塑化|公用/.test(s.sector)
    );

    const notes = [];
    if (defensiveHits.length > 0) {
      const names = defensiveHits.map((s) => `${s.symbol} ${s.name}`).join("、");
      notes.push(`防禦/慢牛股提醒：${names} 雖符合技術面趨勢，但通常缺乏 Code 33（EPS 連續加速）爆發力，未必適合衛星帳戶追求高倍數風報比。`);
    }
    notes.push("買法紀律（漸進曝險）：突破當日先買目標部位的 1/3～1/2 試單，確認收盤站穩樞紐點且未跌破當日低點再補齊，避免演算法假突破洗盤。");
    notes.push("硬停損與移動停利：進場同時掛好 -5%～-7% 停損；獲利達 2R 可先減碼 1/3 並將剩餘部位停損移至成本價（保本單）。");
    notes.push("免責聲明：本系統僅依歷史價格與公開均線量化計算，不構成任何投資買賣建議，請自行確認財報日期與基本面催化劑。");

    notes.forEach((txt) => {
      const li = document.createElement("li");
      li.textContent = txt;
      notesEl.appendChild(li);
    });
  }

  function updateScreenerKpis() {
    if (!screenerData) return;
    const s = screenerData.summary || {};
    $("kpiUpdatedAt").textContent = screenerData.updatedAt || "--";
    $("kpiTotalScanned").textContent = `${screenerData.totalScanned || 0} 檔`;
    $("kpiUsPass").textContent = `${s.usPass8 || 0} 檔（≥7/8：${s.usPass7 || 0}）`;
    $("kpiTwPass").textContent = `${s.twPass8 || 0} 檔（≥7/8：${s.twPass7 || 0}）`;
  }

  function renderTrafficLight() {
    const container = $("marketTrafficLight");
    if (!container || !screenerData || !Array.isArray(screenerData.benchmarks)) return;
    container.textContent = "";
    screenerData.benchmarks.forEach((b) => {
      const card = document.createElement("div");
      card.className = `traffic-card status-${b.status}`;

      const head = document.createElement("div");
      head.className = "traffic-head";
      const title = document.createElement("strong");
      title.textContent = `${b.market === "US" ? "🇺🇸" : "🇹🇼"} ${b.symbol} (${b.name})`;
      const badge = document.createElement("span");
      badge.className = `rule-badge ${b.status === "bull" ? "rule-pass" : b.status === "caution" ? "rule-watch" : "rule-fail"}`;
      badge.textContent = b.statusLabel;
      head.appendChild(title);
      head.appendChild(badge);

      const meta = document.createElement("div");
      meta.className = "traffic-meta";
      meta.textContent = `現價 ${b.price} ｜ 50MA乖離 ${b.dist50MaPct >= 0 ? "+" : ""}${b.dist50MaPct}% ｜ 25日派發 ${b.distDays25} 天`;

      card.appendChild(head);
      card.appendChild(meta);
      container.appendChild(card);
    });
  }

  function loadStockIntoAnalyzer(stock) {
    liveSeries = stock.series || null;
    document.querySelectorAll("[data-preset]").forEach((b) => b.classList.remove("active"));
    applyFormState({
      tickerName: `${stock.symbol} (${stock.name})`,
      currentPrice: stock.price,
      ma50: stock.ma50,
      ma150: stock.ma150,
      ma200: stock.ma200,
      ma200Prev: stock.ma200_1m_ago,
      high52w: stock.high52w,
      low52w: stock.low52w,
      rsRating: stock.rsRating,
      breakoutVolRatio: stock.volRatio,
      vcpCount: stock.isTight ? "3" : "1",
      vcpProgressive: Boolean(stock.isTight),
      vcpVolDryUp: Boolean(stock.isTight && stock.volRatio < 0.9),
      vcpBreakoutVol: stock.volRatio >= 1.4,
      pivotProximity: stock.pctBelowHigh <= 5 ? "tight" : stock.pctBelowHigh <= 12 ? "near" : "far",
      currency: stock.market === "TW" ? "TWD" : "USD",
      entryPrice: stock.price,
      stopLossPrice: Number((stock.price * 0.93).toFixed(2)),
      targetPrice: Number((stock.price * 1.25).toFixed(2)),
    });
    runEvaluation();
    switchToTab("tab-analyzer");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function renderScreenerTable() {
    const tbody = $("screenerBody");
    if (!screenerData || !Array.isArray(screenerData.stocks)) return;

    const strategyMode = $("filterStrategyMode") ? $("filterStrategyMode").value : "sepa";
    const ruleMode = $("filterRuleMode").value;
    const minRs = parseInt($("filterMinRs").value, 10) || 0;
    const tightOnly = $("filterTightOnly").checked;
    const query = $("filterSearch").value.trim().toLowerCase();

    let rows = screenerData.stocks.filter((s) => {
      if (screenerState.market !== "ALL" && s.market !== screenerState.market) return false;
      if (strategyMode === "pullback") {
        if (!s.isPullback) return false;
      } else if (strategyMode === "ep") {
        if (!s.epSignal) return false;
      } else if (strategyMode === "twrev") {
        if (s.market !== "TW" || s.revYoY === null || s.revYoY === undefined || s.revYoY < 20) return false;
      } else {
        if (ruleMode === "all8" && !s.passAll8) return false;
        if (ruleMode === "pass7" && !(s.passedCount >= 7 && s.criticalPassed)) return false;
        if (ruleMode === "pass6" && s.passedCount < 6) return false;
      }
      if (s.rsRating < minRs) return false;
      if (tightOnly && !s.isTight) return false;
      if (query) {
        const hay = `${s.symbol} ${s.name} ${s.sector}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });

    const { sortKey, sortDir } = screenerState;
    rows.sort((a, b) => {
      const av = Number(a[sortKey]) || 0;
      const bv = Number(b[sortKey]) || 0;
      return sortDir === "desc" ? bv - av : av - bv;
    });

    tbody.textContent = "";
    if (rows.length === 0) {
      const tr = document.createElement("tr");
      const td = document.createElement("td");
      td.colSpan = 13;
      td.className = "empty-cell";
      td.textContent = "目前篩選條件下無符合標的，可試著切換策略模式或放寬條件。";
      tr.appendChild(td);
      tbody.appendChild(tr);
      return;
    }

    rows.forEach((s) => {
      const tr = document.createElement("tr");

      // Market
      const mktTd = document.createElement("td");
      const mktSpan = document.createElement("span");
      mktSpan.className = `mkt-badge ${s.market === "US" ? "mkt-us" : "mkt-tw"}`;
      mktSpan.textContent = s.market === "US" ? "🇺🇸 美股" : "🇹🇼 台股";
      mktTd.appendChild(mktSpan);
      tr.appendChild(mktTd);

      // Symbol + Name
      const nameTd = document.createElement("td");
      const strong = document.createElement("strong");
      strong.textContent = s.symbol;
      nameTd.appendChild(strong);
      nameTd.appendChild(document.createTextNode(` ${s.name}`));
      tr.appendChild(nameTd);

      // Sector
      const secTd = document.createElement("td");
      secTd.textContent = s.sector;
      tr.appendChild(secTd);

      // Price
      const priceTd = document.createElement("td");
      priceTd.textContent = formatMoney(s.price, s.currency);
      tr.appendChild(priceTd);

      // Trend Template count
      const ruleTd = document.createElement("td");
      const ruleSpan = document.createElement("span");
      ruleSpan.className = `rule-badge ${
        s.passAll8 ? "rule-pass" : s.passedCount >= 6 && s.criticalPassed ? "rule-watch" : "rule-fail"
      }`;
      ruleSpan.textContent = `${s.passedCount} / 8`;
      ruleTd.appendChild(ruleSpan);
      tr.appendChild(ruleTd);

      // RS Rating
      const rsTd = document.createElement("td");
      rsTd.textContent = `RS ${s.rsRating}`;
      if (s.rsRating >= 80) rsTd.style.color = "var(--emerald)";
      tr.appendChild(rsTd);

      // 50MA Distance
      const ma50Td = document.createElement("td");
      const dist = Number.isFinite(s.dist50MaPct) ? s.dist50MaPct : 0;
      ma50Td.textContent = `${dist >= 0 ? "+" : ""}${dist.toFixed(1)}%`;
      if (dist > 15) ma50Td.style.color = "var(--amber)";
      else if (dist >= 0 && dist <= 8) ma50Td.style.color = "var(--emerald)";
      tr.appendChild(ma50Td);

      // % below 52W High
      const highTd = document.createElement("td");
      highTd.textContent = `-${s.pctBelowHigh.toFixed(1)}%`;
      tr.appendChild(highTd);

      // 20D range + tight badge
      const tightTd = document.createElement("td");
      tightTd.textContent = `${s.range20Pct.toFixed(1)}%`;
      if (s.isTight) {
        const tBadge = document.createElement("span");
        tBadge.className = "tight-badge";
        tBadge.textContent = "🔥 緊緻";
        tightTd.appendChild(tBadge);
      }
      tr.appendChild(tightTd);

      // Volume ratio
      const volTd = document.createElement("td");
      volTd.textContent = `${s.volRatio.toFixed(2)}x`;
      if (s.volRatio >= 1.4) volTd.style.color = "var(--emerald)";
      tr.appendChild(volTd);

      // Signals & TW Revenue
      const sigTd = document.createElement("td");
      if (s.epSignal) {
        const ep = document.createElement("span");
        ep.className = "signal-tag sig-ep";
        ep.textContent = `⚡EP +${s.epSignal.gainPct}%`;
        sigTd.appendChild(ep);
      }
      if (s.isPullback) {
        const pb = document.createElement("span");
        pb.className = "signal-tag sig-pb";
        pb.textContent = "🧲拉回";
        sigTd.appendChild(pb);
      }
      if (s.revYoY !== null && s.revYoY !== undefined) {
        const rv = document.createElement("span");
        rv.className = "signal-tag sig-rev";
        rv.textContent = `營收 ${s.revYoY >= 0 ? "+" : ""}${s.revYoY}%`;
        sigTd.appendChild(rv);
      }
      if (sigTd.childNodes.length === 0) sigTd.textContent = "--";
      tr.appendChild(sigTd);

      // Action Status
      const stTd = document.createElement("td");
      const stSpan = document.createElement("span");
      if (s.actionStatus === "actionable") {
        stSpan.className = "rule-badge rule-pass";
        stSpan.textContent = "🟢 緊緻可觀察";
      } else if (s.actionStatus === "extended") {
        stSpan.className = "rule-badge rule-watch";
        stSpan.textContent = "🟡 延伸等回檔";
      } else if (s.actionStatus === "watch") {
        stSpan.className = "rule-badge rule-watch";
        stSpan.textContent = "⚪ 觀察築底";
      } else {
        stSpan.className = "rule-badge rule-fail";
        stSpan.textContent = "🔴 避開";
      }
      stTd.appendChild(stSpan);
      tr.appendChild(stTd);

      // Action
      const actTd = document.createElement("td");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-sm btn-primary";
      btn.textContent = "帶入體檢儀";
      btn.addEventListener("click", () => loadStockIntoAnalyzer(s));
      actTd.appendChild(btn);
      tr.appendChild(actTd);

      tbody.appendChild(tr);
    });
  }

  async function triggerRescan() {
    const statusEl = $("screenerStatus");
    if (window.location.hostname.endsWith("github.io") || window.location.protocol === "file:") {
      statusEl.className = "quote-status status-warn";
      statusEl.textContent = "線上靜態版由 GitHub Actions 每個交易日收盤後自動更新；若要立即即時掃描，請於本機執行 python3 server.py 後點擊此按鈕。";
      return;
    }

    const btn = $("rescanBtn");
    btn.disabled = true;
    btn.textContent = "掃描中...";
    statusEl.className = "quote-status";
    statusEl.textContent = "正在平行抓取美股與台股最新日線數據，約需 10–20 秒...";

    try {
      const resp = await fetch("/api/scan", { method: "POST" });
      const payload = await resp.json();
      if (!resp.ok || payload.error) throw new Error(payload.error || `HTTP ${resp.status}`);
      await loadScreenerData();
      statusEl.className = "quote-status status-ok";
      statusEl.textContent = `已完成重新掃描！共掃描 ${payload.totalScanned} 檔（更新時間：${payload.updatedAt}）。`;
    } catch (err) {
      statusEl.className = "quote-status status-err";
      statusEl.textContent = `重新掃描失敗：${err.message}`;
    } finally {
      btn.disabled = false;
      btn.textContent = "🔄 重新掃描行情";
    }
  }

  function renderDualMomentum() {
    if (!screenerData || !screenerData.dualMomentum) return;
    const dm = screenerData.dualMomentum;
    $("dmUpdatedAt").textContent = screenerData.updatedAt || "--";
    const banner = $("dmSignalBanner");
    banner.classList.remove("regime-bull", "regime-bear");

    if (dm.signal === "RISK_ON") {
      banner.classList.add("regime-bull");
      $("dmSignalTitle").textContent = "🟢 雙動能訊號：風險開啟（Risk-On）";
      $("dmRecommendBadge").textContent = `本月建議持有：${(dm.recommended || []).join(" / ")}`;
      $("dmSignalDesc").textContent = `領先風險資產過去 12 個月報酬超越美國短債 BIL（${dm.cashBenchmarkR12m}%），適合配置動能最強的前 1–2 檔 ETF。`;
    } else {
      banner.classList.add("regime-bear");
      $("dmSignalTitle").textContent = "🛡️ 雙動能訊號：避險防禦（Safe Haven）";
      $("dmRecommendBadge").textContent = "本月建議持有：BIL / 現金";
      $("dmSignalDesc").textContent = `目前所有風險資產 12 個月報酬皆落後短債 BIL（${dm.cashBenchmarkR12m}%），觸發絕對動能避險，建議退守現金或短債。`;
    }

    const tbody = $("dmTableBody");
    tbody.textContent = "";
    (dm.etfs || []).forEach((etf, idx) => {
      const tr = document.createElement("tr");
      const cells = [
        etf.isSafeHaven ? "基準" : `#${idx + 1}`,
        `${etf.symbol} ${etf.name}`,
        etf.category,
        `${etf.price}`,
        `${etf.r3m >= 0 ? "+" : ""}${etf.r3m}%`,
        `${etf.r6m >= 0 ? "+" : ""}${etf.r6m}%`,
        `${etf.r12m >= 0 ? "+" : ""}${etf.r12m}%`,
        `${etf.compositeScore >= 0 ? "+" : ""}${etf.compositeScore}`,
        etf.isSafeHaven ? "現金基準" : etf.beatsCash ? "✅ 勝過 BIL" : "❌ 落後 BIL",
      ];
      cells.forEach((txt, cIdx) => {
        const td = document.createElement("td");
        td.textContent = txt;
        if (cIdx >= 4 && cIdx <= 7) {
          td.style.color = txt.startsWith("-") ? "var(--rose)" : "var(--emerald)";
        }
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
  }

  // Trade Journal
  function loadJournal() {
    try {
      const raw = localStorage.getItem(JOURNAL_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  function saveJournal(list) {
    localStorage.setItem(JOURNAL_KEY, JSON.stringify(list));
  }

  function initJournalEvents() {
    const form = $("journalForm");
    if (!form) return;
    $("jDate").value = new Date().toISOString().slice(0, 10);

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const entry = parseFloat($("jEntry").value);
      const stop = parseFloat($("jStop").value);
      const shares = parseInt($("jShares").value, 10);
      const exitRaw = $("jExit").value.trim();
      const exit = exitRaw ? parseFloat(exitRaw) : null;
      if (!entry || !stop || !shares || entry <= stop) return;

      const list = loadJournal();
      list.unshift({
        id: Date.now(),
        symbol: $("jSymbol").value.trim().toUpperCase(),
        strategy: $("jStrategy").value,
        currency: $("jCurrency").value,
        date: $("jDate").value,
        entry,
        stop,
        shares,
        exit,
        notes: $("jNotes").value.trim(),
      });
      saveJournal(list);
      form.reset();
      $("jDate").value = new Date().toISOString().slice(0, 10);
      renderJournal();
    });

    $("exportJournalJsonBtn").addEventListener("click", () => {
      downloadFile("sepa-journal.json", JSON.stringify(loadJournal(), null, 2), "application/json");
    });

    $("exportJournalCsvBtn").addEventListener("click", () => {
      const list = loadJournal();
      const header = ["日期", "標的", "策略", "幣別", "進場價", "停損價", "出場價", "股數", "實現R值", "損益", "筆記"];
      const rows = list.map((t) => {
        const r = t.exit ? ((t.exit - t.entry) / (t.entry - t.stop)).toFixed(2) : "";
        const pnl = t.exit ? ((t.exit - t.entry) * t.shares).toFixed(2) : "";
        return [t.date, t.symbol, t.strategy, t.currency, t.entry, t.stop, t.exit ?? "", t.shares, r, pnl, `"${(t.notes || "").replace(/"/g, '""')}"`];
      });
      const csv = "\uFEFF" + [header.join(","), ...rows.map((r) => r.join(","))].join("\n");
      downloadFile("sepa-journal.csv", csv, "text/csv;charset=utf-8");
    });
  }

  function renderJournal() {
    const list = loadJournal();
    const tbody = $("journalBody");
    if (!tbody) return;
    tbody.textContent = "";

    const closed = list.filter((t) => Number.isFinite(t.exit) && t.exit > 0 && t.entry > t.stop);
    const rList = closed.map((t) => (t.exit - t.entry) / (t.entry - t.stop));
    const wins = rList.filter((r) => r > 0);
    const losses = rList.filter((r) => r <= 0);

    const winRate = closed.length > 0 ? (wins.length / closed.length) * 100 : 0;
    const avgWin = wins.length > 0 ? wins.reduce((a, b) => a + b, 0) / wins.length : 0;
    const avgLoss = losses.length > 0 ? Math.abs(losses.reduce((a, b) => a + b, 0) / losses.length) : 0;
    const expectancy = closed.length > 0 ? rList.reduce((a, b) => a + b, 0) / closed.length : 0;
    const totalR = rList.reduce((a, b) => a + b, 0);
    const disciplineBreach = rList.some((r) => r < -1.25);

    $("jKpiWinRate").textContent = closed.length > 0 ? `${closed.length} 筆 / ${winRate.toFixed(1)}%` : "0 筆 / --";
    $("jKpiPayoff").textContent = avgLoss > 0 ? `${avgWin.toFixed(2)}R / -${avgLoss.toFixed(2)}R` : `${avgWin.toFixed(2)}R / --`;
    $("jKpiExpectancy").textContent = closed.length > 0 ? `${expectancy >= 0 ? "+" : ""}${expectancy.toFixed(2)}R` : "--";
    $("jKpiExpectancy").className = `kpi-val ${expectancy >= 0 ? "ok" : ""}`;
    $("jKpiDiscipline").textContent = closed.length > 0 ? `${totalR >= 0 ? "+" : ""}${totalR.toFixed(2)}R (${disciplineBreach ? "⚠️ 有超額停損" : "✅ 嚴守紀律"})` : "尚無平倉";

    renderEquityChart(rList.slice().reverse());

    if (list.length === 0) {
      const tr = document.createElement("tr");
      const td = document.createElement("td");
      td.colSpan = 10;
      td.className = "empty-cell";
      td.textContent = "尚無交易紀錄，可從上方新增或從體檢儀「帶入交易日誌」。";
      tr.appendChild(td);
      tbody.appendChild(tr);
      return;
    }

    list.forEach((t) => {
      const tr = document.createElement("tr");
      const isClosed = Number.isFinite(t.exit) && t.exit > 0;
      const rVal = isClosed && t.entry > t.stop ? (t.exit - t.entry) / (t.entry - t.stop) : null;
      const pnl = isClosed ? (t.exit - t.entry) * t.shares : null;

      const cells = [
        t.date,
        t.symbol,
        t.strategy,
        `${t.entry} / ${t.stop}`,
        isClosed ? `${t.exit}` : "持倉中",
        `${t.shares}`,
        rVal !== null ? `${rVal >= 0 ? "+" : ""}${rVal.toFixed(2)}R` : "--",
        pnl !== null ? formatMoney(pnl, t.currency) : "--",
        t.notes || "--",
      ];
      cells.forEach((txt, idx) => {
        const td = document.createElement("td");
        td.textContent = txt;
        if ((idx === 6 || idx === 7) && rVal !== null) {
          td.style.color = rVal >= 0 ? "var(--emerald)" : "var(--rose)";
        }
        tr.appendChild(td);
      });

      const actTd = document.createElement("td");
      if (!isClosed) {
        const closeBtn = document.createElement("button");
        closeBtn.type = "button";
        closeBtn.className = "btn btn-sm btn-primary";
        closeBtn.textContent = "平倉";
        closeBtn.addEventListener("click", () => {
          const val = window.prompt(`請輸入 ${t.symbol} 的出場價格：`, String(t.entry));
          const px = parseFloat(val || "");
          if (Number.isFinite(px) && px > 0) {
            const updated = loadJournal().map((row) => (row.id === t.id ? { ...row, exit: px } : row));
            saveJournal(updated);
            renderJournal();
          }
        });
        actTd.appendChild(closeBtn);
      }

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn btn-sm btn-danger";
      delBtn.style.marginLeft = "6px";
      delBtn.textContent = "刪除";
      delBtn.addEventListener("click", () => {
        saveJournal(loadJournal().filter((row) => row.id !== t.id));
        renderJournal();
      });
      actTd.appendChild(delBtn);
      tr.appendChild(actTd);
      tbody.appendChild(tr);
    });
  }

  function renderEquityChart(rValues) {
    const canvas = $("equityChart");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const cum = [0];
    rValues.forEach((r) => cum.push(cum[cum.length - 1] + r));
    const minV = Math.min(...cum, -1);
    const maxV = Math.max(...cum, 2);
    const range = maxV - minV || 1;
    const pad = { top: 20, right: 50, bottom: 24, left: 30 };
    const plotW = w - pad.left - pad.right;
    const plotH = h - pad.top - pad.bottom;

    const zeroY = pad.top + ((maxV - 0) / range) * plotH;
    ctx.strokeStyle = "rgba(148, 163, 184, 0.35)";
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(pad.left, zeroY);
    ctx.lineTo(pad.left + plotW, zeroY);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    cum.forEach((v, i) => {
      const x = pad.left + (i / Math.max(1, cum.length - 1)) * plotW;
      const y = pad.top + ((maxV - v) / range) * plotH;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }

  document.addEventListener("DOMContentLoaded", () => {
    initTheme();
    initTabs();
    initEvents();
    // Default load NVDA preset
    const defaultBtn = document.querySelector('[data-preset="nvda"]');
    if (defaultBtn) defaultBtn.classList.add("active");
    applyFormState(PRESETS.nvda);
    runEvaluation();
    renderWatchlist();
    renderJournal();
    loadScreenerData();
  });
})();
