/**
 * Lightweight Retina Canvas 2D charting utilities for WeChat Mini Program
 * Zero external dependencies — crisp Komoot-styled charts on iOS & Android
 */

function initCanvas(page, selector) {
  return new Promise((resolve) => {
    const query = wx.createSelectorQuery().in(page);
    query
      .select(selector)
      .fields({ node: true, size: true })
      .exec((res) => {
        if (!res || !res[0] || !res[0].node) {
          resolve(null);
          return;
        }
        const canvas = res[0].node;
        const width = res[0].width || 320;
        const height = res[0].height || 180;
        const dpr = wx.getWindowInfo ? wx.getWindowInfo().pixelRatio : 2;
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
        const ctx = canvas.getContext("2d");
        ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, width, height);
        resolve({ ctx, width, height });
      });
  });
}

function drawGridAndLabels(ctx, pad, w, h, minVal, maxVal, dates, ticks = 4) {
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;

  ctx.strokeStyle = "rgba(28, 34, 24, 0.08)";
  ctx.lineWidth = 1;
  ctx.fillStyle = "#6c7566";
  ctx.font = "10px -apple-system, sans-serif";
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";

  for (let i = 0; i <= ticks; i++) {
    const ratio = i / ticks;
    const y = pad.top + plotH * (1 - ratio);
    const val = minVal + (maxVal - minVal) * ratio;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(pad.left + plotW, y);
    ctx.stroke();
    ctx.fillText(String(Math.round(val)), pad.left - 6, y);
  }

  // X axis labels (start, mid, end)
  if (dates && dates.length > 0) {
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    const idxs =
      dates.length <= 3
        ? dates.map((_, i) => i)
        : [0, Math.floor((dates.length - 1) / 2), dates.length - 1];
    for (const idx of idxs) {
      const x =
        dates.length === 1
          ? pad.left + plotW / 2
          : pad.left + (idx / (dates.length - 1)) * plotW;
      ctx.fillText(String(dates[idx]).slice(5), x, pad.top + plotH + 6);
    }
  }
}

function drawSmoothLine(ctx, points, color, width = 2, dashed = false) {
  const valid = points.filter((p) => p !== null);
  if (valid.length === 0) return;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  if (dashed) ctx.setLineDash([4, 4]);

  ctx.beginPath();
  let started = false;
  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    if (!pt) {
      started = false;
      continue;
    }
    if (!started) {
      ctx.moveTo(pt.x, pt.y);
      started = true;
    } else {
      ctx.lineTo(pt.x, pt.y);
    }
  }
  ctx.stroke();
  ctx.restore();
}

async function drawPmcChart(page, selector, series, forecast = []) {
  const env = await initCanvas(page, selector);
  if (!env) return;
  const { ctx, width, height } = env;
  const all = [
    ...series.map((w) => ({
      date: w.date,
      ctl: w.ctlFitness,
      atl: w.atlFatigue,
      tsb: w.tsbForm,
      isForecast: false,
    })),
    ...forecast.map((f) => ({
      date: f.date,
      ctl: f.ctlFitness,
      atl: null,
      tsb: f.tsbForm,
      isForecast: true,
    })),
  ];
  if (all.length === 0) return;

  const vals = [];
  for (const item of all) {
    if (item.ctl !== null && item.ctl !== undefined) vals.push(item.ctl);
    if (item.atl !== null && item.atl !== undefined) vals.push(item.atl);
  }
  const minV = Math.max(0, Math.floor((Math.min(...vals, 20) - 8) / 10) * 10);
  const maxV = Math.ceil((Math.max(...vals, 60) + 10) / 10) * 10;

  const pad = { top: 14, right: 14, bottom: 24, left: 32 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  drawGridAndLabels(
    ctx,
    pad,
    width,
    height,
    minV,
    maxV,
    all.map((d) => d.date)
  );

  const toX = (i) =>
    all.length === 1 ? pad.left + plotW / 2 : pad.left + (i / (all.length - 1)) * plotW;
  const toY = (v) => pad.top + plotH * (1 - (v - minV) / Math.max(1, maxV - minV));

  // TSB bars (scaled around bottom-to-mid band)
  const tsbZeroY = pad.top + plotH * 0.72;
  const barW = Math.max(2, Math.min(6, (plotW / Math.max(1, all.length)) * 0.55));
  for (let i = 0; i < all.length; i++) {
    const tsb = all[i].tsb;
    if (tsb === null || tsb === undefined) continue;
    const h = Math.min(plotH * 0.25, Math.abs(tsb) * 1.1);
    ctx.fillStyle =
      tsb >= 0
        ? "rgba(16, 185, 129, 0.32)"
        : tsb >= -25
          ? "rgba(59, 130, 246, 0.28)"
          : "rgba(225, 29, 72, 0.35)";
    const x = toX(i) - barW / 2;
    const y = tsb >= 0 ? tsbZeroY - h : tsbZeroY;
    ctx.fillRect(x, y, barW, h);
  }

  // ATL line
  const atlPts = all.map((d, i) =>
    !d.isForecast && d.atl !== null ? { x: toX(i), y: toY(d.atl) } : null
  );
  drawSmoothLine(ctx, atlPts, "#7c3aed", 1.8, false);

  // CTL actual line
  const ctlPts = all.map((d, i) =>
    !d.isForecast && d.ctl !== null ? { x: toX(i), y: toY(d.ctl) } : null
  );
  drawSmoothLine(ctx, ctlPts, "#0891b2", 2.4, false);

  // CTL forecast dashed line
  if (forecast.length > 0 && series.length > 0) {
    const startIdx = series.length - 1;
    const fcPts = all.map((d, i) =>
      i >= startIdx && d.ctl !== null ? { x: toX(i), y: toY(d.ctl) } : null
    );
    drawSmoothLine(ctx, fcPts, "#0891b2", 2, true);
  }
}

async function drawHrvChart(page, selector, series) {
  const env = await initCanvas(page, selector);
  if (!env || !series || series.length === 0) return;
  const { ctx, width, height } = env;

  const vals = [];
  for (const d of series) {
    if (d.hrvMs !== null) vals.push(d.hrvMs);
    if (d.hrvBaselineLow !== null) vals.push(d.hrvBaselineLow);
    if (d.hrvBaselineHigh !== null) vals.push(d.hrvBaselineHigh);
  }
  const minV = Math.max(15, Math.floor((Math.min(...vals, 40) - 8) / 5) * 5);
  const maxV = Math.ceil((Math.max(...vals, 85) + 8) / 5) * 5;

  const pad = { top: 14, right: 14, bottom: 24, left: 32 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  drawGridAndLabels(
    ctx,
    pad,
    width,
    height,
    minV,
    maxV,
    series.map((d) => d.date)
  );

  const toX = (i) =>
    series.length === 1 ? pad.left + plotW / 2 : pad.left + (i / (series.length - 1)) * plotW;
  const toY = (v) => pad.top + plotH * (1 - (v - minV) / Math.max(1, maxV - minV));

  // Green baseline band polygon
  const bandIdxs = [];
  for (let i = 0; i < series.length; i++) {
    if (series[i].hrvBaselineLow !== null && series[i].hrvBaselineHigh !== null) {
      bandIdxs.push(i);
    }
  }
  if (bandIdxs.length >= 2) {
    ctx.save();
    ctx.fillStyle = "rgba(16, 185, 129, 0.16)";
    ctx.beginPath();
    bandIdxs.forEach((idx, k) => {
      const x = toX(idx);
      const y = toY(series[idx].hrvBaselineHigh);
      if (k === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    for (let k = bandIdxs.length - 1; k >= 0; k--) {
      const idx = bandIdxs[k];
      ctx.lineTo(toX(idx), toY(series[idx].hrvBaselineLow));
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Baseline high & low dashed lines
  drawSmoothLine(
    ctx,
    series.map((d, i) => (d.hrvBaselineHigh !== null ? { x: toX(i), y: toY(d.hrvBaselineHigh) } : null)),
    "rgba(5, 150, 105, 0.55)",
    1.2,
    true
  );
  drawSmoothLine(
    ctx,
    series.map((d, i) => (d.hrvBaselineLow !== null ? { x: toX(i), y: toY(d.hrvBaselineLow) } : null)),
    "rgba(217, 119, 6, 0.55)",
    1.2,
    true
  );

  // 7d avg smooth line
  drawSmoothLine(
    ctx,
    series.map((d, i) => (d.hrv7dAvg !== null && d.hrv7dAvg !== undefined ? { x: toX(i), y: toY(d.hrv7dAvg) } : null)),
    "#4f850d",
    2.2,
    false
  );

  // Nightly HRV line + dots
  const hrvPts = series.map((d, i) => (d.hrvMs !== null ? { x: toX(i), y: toY(d.hrvMs) } : null));
  drawSmoothLine(ctx, hrvPts, "#0284c7", 1.8, false);
  for (let i = 0; i < series.length; i++) {
    const pt = hrvPts[i];
    if (!pt) continue;
    const isLow =
      series[i].hrvBaselineLow !== null && series[i].hrvMs < series[i].hrvBaselineLow;
    ctx.fillStyle = isLow ? "#d97706" : "#0284c7";
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, isLow ? 3.2 : 2.3, 0, Math.PI * 2);
    ctx.fill();
  }
}

async function drawBodyBatteryChart(page, selector, series) {
  const env = await initCanvas(page, selector);
  if (!env || !series || series.length === 0) return;
  const { ctx, width, height } = env;

  const pad = { top: 14, right: 14, bottom: 24, left: 32 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  drawGridAndLabels(
    ctx,
    pad,
    width,
    height,
    0,
    100,
    series.map((d) => d.date)
  );

  const toX = (i) =>
    series.length === 1 ? pad.left + plotW / 2 : pad.left + (i / (series.length - 1)) * plotW;
  const toY = (v) => pad.top + plotH * (1 - Math.max(0, Math.min(100, v)) / 100);

  const barW = Math.max(4, Math.min(12, (plotW / Math.max(1, series.length)) * 0.58));

  // Floating range capsules (low -> high)
  for (let i = 0; i < series.length; i++) {
    const d = series[i];
    if (d.bodyBatteryHigh === null || d.bodyBatteryLow === null) continue;
    const x = toX(i) - barW / 2;
    const yTop = toY(d.bodyBatteryHigh);
    const yBot = toY(d.bodyBatteryLow);
    const h = Math.max(4, yBot - yTop);
    const grad = ctx.createLinearGradient(0, yTop, 0, yBot);
    grad.addColorStop(0, "#0284c7");
    grad.addColorStop(1, "#38bdf8");
    ctx.fillStyle = grad;
    const r = Math.min(4, barW / 2);
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(x, yTop, barW, h, r) : ctx.rect(x, yTop, barW, h);
    ctx.fill();
  }

  // Stress dashed orange line
  drawSmoothLine(
    ctx,
    series.map((d, i) => (d.stressAvg !== null ? { x: toX(i), y: toY(d.stressAvg) } : null)),
    "#e86a17",
    1.8,
    true
  );
}

async function drawSleepChart(page, selector, series) {
  const env = await initCanvas(page, selector);
  if (!env || !series || series.length === 0) return;
  const { ctx, width, height } = env;

  const pad = { top: 14, right: 14, bottom: 24, left: 32 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  drawGridAndLabels(
    ctx,
    pad,
    width,
    height,
    0,
    10,
    series.map((d) => d.date)
  );

  const toX = (i) =>
    series.length === 1 ? pad.left + plotW / 2 : pad.left + (i / (series.length - 1)) * plotW;
  const toY = (hrs) => pad.top + plotH * (1 - Math.max(0, Math.min(10, hrs)) / 10);
  const barW = Math.max(4, Math.min(12, (plotW / Math.max(1, series.length)) * 0.58));

  for (let i = 0; i < series.length; i++) {
    const d = series[i];
    const hrs = d.sleepDurationSec ? d.sleepDurationSec / 3600 : 0;
    if (hrs <= 0) continue;
    const x = toX(i) - barW / 2;
    const yTop = toY(hrs);
    const yBot = toY(0);
    ctx.fillStyle = "#6366f1";
    ctx.fillRect(x, yTop, barW, Math.max(2, yBot - yTop));
  }
}

module.exports = {
  drawPmcChart,
  drawHrvChart,
  drawBodyBatteryChart,
  drawSleepChart,
};
