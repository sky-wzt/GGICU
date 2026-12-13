"use client";

import React, { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, BatteryCharging, HeartPulse, Moon } from "lucide-react";
import type { UnifiedDailyWellness } from "@/shared/schemas/domain";
import { useGlobalFilters } from "@/components/layout/AppShell";
import { EChartBox } from "@/components/charts/EChartBox";
import { formatDuration, translateHrvStatus } from "@/lib/format";

interface EnrichedWellness extends UnifiedDailyWellness {
  hrv7dAvg: number | null;
  hiddenFatigueAlert: boolean;
}

interface WellnessResponse {
  latest: UnifiedDailyWellness | null;
  series: EnrichedWellness[];
}

export default function WellnessPage() {
  const { days } = useGlobalFilters();

  const { data, isLoading } = useQuery<WellnessResponse>({
    queryKey: ["wellness", days],
    queryFn: () => fetch(`/api/wellness?days=${days}`).then((r) => r.json()),
  });

  const series = data?.series ?? [];
  const latest = data?.latest ?? null;
  const alerts = series.filter((s) => s.hiddenFatigueAlert).slice(-3);

  const hrvOption = useMemo(() => {
    const dates = series.map((d) => d.date.slice(5));
    const bandBase = series.map((d) =>
      d.hrvBaselineLow !== null && d.hrvBaselineHigh !== null
        ? d.hrvBaselineLow
        : null
    );
    const bandSpan = series.map((d) =>
      d.hrvBaselineLow !== null && d.hrvBaselineHigh !== null
        ? Math.max(0, d.hrvBaselineHigh - d.hrvBaselineLow)
        : null
    );

    // Dynamic Y-axis bounds so baseline high (e.g. 97ms) is never clipped
    const hrvAllNums = series
      .flatMap((d) => [d.hrvMs, d.hrv7dAvg, d.hrvBaselineLow, d.hrvBaselineHigh])
      .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
    const hrvMin =
      hrvAllNums.length > 0
        ? Math.max(20, Math.floor((Math.min(...hrvAllNums) - 8) / 5) * 5)
        : 35;
    const hrvMax =
      hrvAllNums.length > 0
        ? Math.ceil((Math.max(...hrvAllNums) + 8) / 5) * 5
        : 105;

    const rhrNums = series
      .map((d) => d.restingHr)
      .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
    const rhrMin =
      rhrNums.length > 0 ? Math.max(30, Math.floor(Math.min(...rhrNums) - 4)) : 40;
    const rhrMax =
      rhrNums.length > 0 ? Math.ceil(Math.max(...rhrNums) + 4) : 65;

    const hrvLineData = series.map((d) => {
      if (d.hrvMs === null) return null;
      const belowBase =
        d.hrvBaselineLow !== null && d.hrvMs < d.hrvBaselineLow;
      return {
        value: d.hrvMs,
        itemStyle: belowBase
          ? { color: "#e86a17", borderColor: "#ffffff", borderWidth: 2 }
          : { color: "#0284c7", borderColor: "#ffffff", borderWidth: 1.8 },
      };
    });

    return {
      backgroundColor: "transparent",
      tooltip: {
        trigger: "axis",
        backgroundColor: "#0f172a",
        borderColor: "#334155",
        textStyle: { color: "#e2e8f0", fontSize: 12 },
        formatter: (params: Array<{ dataIndex: number }>) => {
          const idx = params?.[0]?.dataIndex ?? 0;
          const item = series[idx];
          if (!item) return "";
          const belowBase =
            item.hrvMs !== null &&
            item.hrvBaselineLow !== null &&
            item.hrvMs < item.hrvBaselineLow;
          const lines = [
            `<div style="font-weight:700;margin-bottom:4px">${item.date}</div>`,
          ];
          if (item.hrvMs !== null) {
            lines.push(
              `<div><span style="color:${belowBase ? "#e86a17" : "#0284c7"}">●</span> HRV：<b>${item.hrvMs} ms</b>${belowBase ? ' <span style="color:#e86a17">(低于基线)</span>' : ""}</div>`
            );
          }
          if (item.hrv7dAvg !== null) {
            lines.push(
              `<div><span style="color:#4f850d">●</span> HRV 7日均值：<b>${item.hrv7dAvg} ms</b></div>`
            );
          }
          if (item.hrvBaselineLow !== null && item.hrvBaselineHigh !== null) {
            lines.push(
              `<div><span style="color:#15803d">■</span> HRV基线区间：<b>${item.hrvBaselineLow} – ${item.hrvBaselineHigh} ms</b></div>`
            );
          }
          if (item.restingHr !== null) {
            lines.push(
              `<div><span style="color:#e11d48">◆</span> 静息心率：<b>${item.restingHr} bpm</b></div>`
            );
          }
          return lines.join("");
        },
      },
      legend: {
        top: 0,
        itemGap: 14,
        data: [
          "HRV基线区间",
          "基线上限",
          "基线下限",
          "HRV",
          "HRV 7日均值",
          "静息心率",
        ],
        textStyle: { color: "#94a3b8", fontSize: 11 },
      },
      grid: { left: 46, right: 46, top: 48, bottom: 26 },
      xAxis: {
        type: "category",
        data: dates,
        axisLine: { lineStyle: { color: "#334155" } },
        axisLabel: { color: "#94a3b8", fontSize: 11 },
      },
      yAxis: [
        {
          type: "value",
          name: "HRV (ms)",
          min: hrvMin,
          max: hrvMax,
          splitLine: { lineStyle: { color: "rgba(148,163,184,0.1)" } },
          axisLabel: { color: "#94a3b8", fontSize: 11 },
        },
        {
          type: "value",
          name: "RHR (bpm)",
          min: rhrMin,
          max: rhrMax,
          splitLine: { show: false },
          axisLabel: { color: "#94a3b8", fontSize: 11 },
        },
      ],
      series: [
        // Invisible base to lift the shaded HRV baseline band
        {
          name: "_hrv_band_base",
          type: "line",
          stack: "hrvBand",
          silent: true,
          showSymbol: false,
          connectNulls: true,
          lineStyle: { opacity: 0 },
          areaStyle: { opacity: 0 },
          data: bandBase,
        },
        {
          name: "HRV基线区间",
          type: "line",
          stack: "hrvBand",
          showSymbol: false,
          connectNulls: true,
          lineStyle: { width: 0 },
          itemStyle: { color: "#4f850d" },
          areaStyle: { color: "rgba(79,133,13,0.22)" },
          data: bandSpan,
        },
        {
          name: "基线上限",
          type: "line",
          connectNulls: true,
          showSymbol: false,
          data: series.map((d) => d.hrvBaselineHigh),
          itemStyle: { color: "#15803d" },
          lineStyle: { color: "#15803d", type: [5, 4], width: 1.8 },
        },
        {
          name: "基线下限",
          type: "line",
          connectNulls: true,
          showSymbol: false,
          data: series.map((d) => d.hrvBaselineLow),
          itemStyle: { color: "#d97706" },
          lineStyle: { color: "#d97706", type: [5, 4], width: 1.8 },
        },
        {
          name: "HRV",
          type: "line",
          smooth: 0.25,
          connectNulls: true,
          symbol: "circle",
          symbolSize: 8,
          data: hrvLineData,
          itemStyle: { color: "#0284c7" },
          lineStyle: { color: "#0284c7", width: 2.4 },
          z: 5,
        },
        {
          name: "HRV 7日均值",
          type: "line",
          smooth: true,
          connectNulls: true,
          showSymbol: false,
          data: series.map((d) => d.hrv7dAvg),
          itemStyle: { color: "#4f850d" },
          lineStyle: { color: "#4f850d", width: 3.2 },
          z: 6,
        },
        {
          name: "静息心率",
          type: "line",
          yAxisIndex: 1,
          smooth: true,
          connectNulls: true,
          symbol: "diamond",
          symbolSize: 6,
          data: series.map((d) => d.restingHr),
          itemStyle: { color: "#e11d48" },
          lineStyle: { color: "#e11d48", width: 2.2 },
          z: 4,
        },
      ],
    };
  }, [series]);

  const sleepOption = useMemo(() => {
    const dates = series.map((d) => d.date.slice(5));
    const toH = (sec: number | null) =>
      sec ? Math.round((sec / 3600) * 100) / 100 : 0;
    return {
      backgroundColor: "transparent",
      tooltip: {
        trigger: "axis",
        backgroundColor: "#0f172a",
        borderColor: "#334155",
        textStyle: { color: "#e2e8f0", fontSize: 12 },
      },
      legend: { top: 0, textStyle: { color: "#94a3b8", fontSize: 11 } },
      grid: { left: 40, right: 40, top: 34, bottom: 24 },
      xAxis: {
        type: "category",
        data: dates,
        axisLine: { lineStyle: { color: "#334155" } },
        axisLabel: { color: "#94a3b8", fontSize: 11 },
      },
      yAxis: [
        {
          type: "value",
          name: "小时",
          splitLine: { lineStyle: { color: "rgba(148,163,184,0.08)" } },
          axisLabel: { color: "#94a3b8", fontSize: 11 },
        },
        {
          type: "value",
          name: "得分",
          min: 40,
          max: 100,
          splitLine: { show: false },
          axisLabel: { color: "#94a3b8", fontSize: 11 },
        },
      ],
      series: [
        {
          name: "深睡",
          type: "bar",
          stack: "sleep",
          data: series.map((d) => toH(d.sleepDeepSec)),
          itemStyle: { color: "#4f46e5" },
        },
        {
          name: "REM",
          type: "bar",
          stack: "sleep",
          data: series.map((d) => toH(d.sleepRemSec)),
          itemStyle: { color: "#a855f7" },
        },
        {
          name: "浅睡",
          type: "bar",
          stack: "sleep",
          data: series.map((d) => toH(d.sleepLightSec)),
          itemStyle: { color: "#38bdf8" },
        },
        {
          name: "睡眠得分",
          type: "line",
          yAxisIndex: 1,
          smooth: true,
          showSymbol: false,
          data: series.map((d) => d.sleepScore),
          lineStyle: { color: "#fbbf24", width: 2 },
        },
      ],
    };
  }, [series]);

  const bbStressOption = useMemo(() => {
    const dates = series.map((d) => d.date.slice(5));
    const lowBase = series.map((d) =>
      d.bodyBatteryHigh !== null && d.bodyBatteryLow !== null
        ? d.bodyBatteryLow
        : null
    );
    const rangeSpan = series.map((d) =>
      d.bodyBatteryHigh !== null && d.bodyBatteryLow !== null
        ? Math.max(2, d.bodyBatteryHigh - d.bodyBatteryLow)
        : null
    );
    const highVals = series.map((d) => d.bodyBatteryHigh);
    const lowVals = series.map((d) => d.bodyBatteryLow);
    const stressVals = series.map((d) => d.stressAvg);

    return {
      backgroundColor: "transparent",
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        formatter: (params: Array<{ dataIndex: number }>) => {
          const idx = params?.[0]?.dataIndex ?? 0;
          const item = series[idx];
          if (!item) return "";
          const hi = item.bodyBatteryHigh;
          const lo = item.bodyBatteryLow;
          const drain =
            hi !== null && lo !== null ? Math.max(0, hi - lo) : null;
          const lines = [`<div style="font-weight:700;margin-bottom:4px">${item.date}</div>`];
          if (hi !== null || lo !== null) {
            lines.push(
              `<div>● 峰值电量：<b>${hi ?? "--"}</b> &nbsp; 谷值：<b>${lo ?? "--"}</b></div>`
            );
            if (drain !== null) {
              lines.push(`<div>● 日内消耗幅度：<b>-${drain}</b></div>`);
            }
          } else {
            lines.push(`<div style="opacity:0.65">当日暂无身体电量记录</div>`);
          }
          if (item.stressAvg !== null) {
            lines.push(`<div>● 日均压力：<b>${item.stressAvg}</b></div>`);
          }
          return lines.join("");
        },
      },
      legend: {
        top: 0,
        data: ["电量区间 (谷→峰)", "峰值电量", "谷值电量", "日均压力"],
        textStyle: { fontSize: 11 },
      },
      grid: { left: 40, right: 42, top: 46, bottom: 24 },
      xAxis: {
        type: "category",
        data: dates,
        axisLabel: { fontSize: 11 },
      },
      yAxis: [
        {
          type: "value",
          name: "电量",
          min: 0,
          max: 100,
          interval: 25,
          nameTextStyle: { fontSize: 10 },
          axisLabel: { fontSize: 11 },
        },
        {
          type: "value",
          name: "压力",
          min: 0,
          max: 100,
          interval: 25,
          nameTextStyle: { fontSize: 10 },
          splitLine: { show: false },
          axisLabel: { fontSize: 11 },
        },
      ],
      series: [
        // Invisible base to lift the floating range bar from bodyBatteryLow
        {
          name: "_bb_base",
          type: "bar",
          stack: "bbRange",
          silent: true,
          barMaxWidth: 16,
          itemStyle: { color: "transparent", borderColor: "transparent" },
          emphasis: { disabled: true },
          data: lowBase,
        },
        // Floating Capsule Range Bar (Low -> High)
        {
          name: "电量区间 (谷→峰)",
          type: "bar",
          stack: "bbRange",
          barMaxWidth: 16,
          data: rangeSpan,
          itemStyle: {
            borderRadius: [6, 6, 6, 6],
            color: {
              type: "linear",
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: [
                { offset: 0, color: "#0284c7" },
                { offset: 1, color: "#38bdf8" },
              ],
            },
          },
          label: {
            show: series.length <= 16,
            position: "top",
            fontSize: 10,
            fontWeight: 600,
            formatter: (p: { dataIndex: number }) => {
              const v = highVals[p.dataIndex];
              return v !== null ? String(v) : "";
            },
          },
        },
        // Peak connector line for quick trend reading
        {
          name: "峰值电量",
          type: "line",
          smooth: true,
          connectNulls: true,
          symbol: "circle",
          symbolSize: 6,
          data: highVals,
          itemStyle: { color: "#0369a1", borderColor: "#ffffff", borderWidth: 1.5 },
          lineStyle: { color: "#0284c7", width: 2 },
        },
        // Trough connector line (toggleable via legend)
        {
          name: "谷值电量",
          type: "line",
          smooth: true,
          connectNulls: true,
          symbol: "circle",
          symbolSize: 5,
          data: lowVals,
          itemStyle: { color: "#0d9488", borderColor: "#ffffff", borderWidth: 1.5 },
          lineStyle: { color: "#0d9488", width: 2 },
        },
        // Stress on independent right axis so it never obscures battery bars
        {
          name: "日均压力",
          type: "line",
          yAxisIndex: 1,
          smooth: true,
          connectNulls: true,
          symbol: "circle",
          symbolSize: 5,
          data: stressVals,
          itemStyle: { color: "#e86a17" },
          lineStyle: { color: "#e86a17", width: 2, type: "dashed" },
        },
      ],
    };
  }, [series]);

  if (isLoading) {
    return <div className="h-96 animate-pulse rounded-2xl bg-slate-900/80" />;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-white">每日健康与恢复</h1>
          <p className="text-xs text-slate-400">
            Garmin 睡眠分期 / HRV / Body Battery 与 Intervals.icu 主观疲劳交叉监测
          </p>
        </div>
        <div className="flex gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-emerald-300">
            <HeartPulse className="h-3.5 w-3.5" />
            HRV {latest?.hrvMs ?? "--"} ms ({translateHrvStatus(latest?.hrvStatus ?? "Unknown")})
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-indigo-300">
            <Moon className="h-3.5 w-3.5" />
            睡眠 {formatDuration(latest?.sleepDurationSec)}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-sky-600/25 bg-sky-500/12 px-3 py-1.5 font-semibold text-sky-700 dark:border-cyan-400/30 dark:bg-cyan-500/15 dark:text-cyan-200">
            <BatteryCharging className="h-3.5 w-3.5" />
            身体电量 {latest?.bodyBatteryHigh ?? "--"}
            {latest?.bodyBatteryLow !== null && latest?.bodyBatteryLow !== undefined
              ? ` / ${latest.bodyBatteryLow}`
              : ""}
          </span>
        </div>
      </div>

      {/* Hidden Fatigue Alert Banner */}
      {alerts.length > 0 && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div>
            <div className="font-semibold">
              主客观恢复偏离提醒（近 {days} 天检测到 {alerts.length} 次）
            </div>
            <p className="mt-0.5 text-amber-200/80">
              在 {alerts.map((a) => a.date).join("、")}，你的 ICU 主观感受评分良好，但 Garmin 客观 HRV 低于基线或压力偏高，建议安排低强度有氧或额外睡眠恢复。
            </p>
          </div>
        </div>
      )}

      {/* HRV + RHR */}
      <section className="rounded-2xl border border-slate-800/90 bg-[#0e1525] p-5">
        <h2 className="mb-1 text-sm font-semibold text-white">
          HRV
        </h2>
        <p className="mb-3 text-xs text-slate-400">
          HRV 持续跌破绿色基线下限且静息心率抬升时，通常早于主观疲劳出现过度训练信号
        </p>
        <EChartBox option={hrvOption} height={320} />
      </section>

      {/* Sleep & Body Battery */}
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-800/90 bg-[#0e1525] p-5">
          <h2 className="mb-1 text-sm font-semibold text-white">
            睡眠结构与得分（Garmin）
          </h2>
          <p className="mb-3 text-xs text-slate-400">
            深睡 / REM / 浅睡时长堆叠 + 综合睡眠得分
          </p>
          <EChartBox option={sleepOption} height={260} />
        </section>

        <section className="rounded-2xl border border-slate-800/90 bg-[#0e1525] p-5">
          <h2 className="mb-1 text-sm font-semibold text-white">
            Body Battery
          </h2>
          <p className="mb-3 text-xs text-slate-400">
            观察日间压力消耗与夜间充电恢复能力
          </p>
          <EChartBox option={bbStressOption} height={260} />
        </section>
      </div>
    </div>
  );
}
