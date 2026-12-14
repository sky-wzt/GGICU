"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  ArrowRight,
  BatteryCharging,
  CalendarCheck,
  Flame,
  Heart,
  Moon,
  Sparkles,
  Zap,
} from "lucide-react";
import type {
  UnifiedActivity,
  UnifiedDailyWellness,
  UnifiedPlannedWorkout,
} from "@/shared/schemas/domain";
import { getFormZone } from "@/shared/schemas/domain";
import { useGlobalFilters } from "@/components/layout/AppShell";
import { EChartBox } from "@/components/charts/EChartBox";
import {
  formatDistanceKm,
  formatDuration,
  getSportMeta,
  translateHrvStatus,
  translateTrainingStatus,
} from "@/lib/format";

interface DashboardResponse {
  today: UnifiedDailyWellness | null;
  todayWorkout: UnifiedPlannedWorkout | null;
  wellnessSeries: UnifiedDailyWellness[];
  pmcForecast: Array<{
    date: string;
    ctlFitness: number;
    atlFatigue: number;
    tsbForm: number;
    plannedLoad: number;
  }>;
  recentActivities: UnifiedActivity[];
}

export default function DashboardPage() {
  const { days, sport } = useGlobalFilters();
  const [showForecast, setShowForecast] = useState(true);

  const { data, isLoading } = useQuery<DashboardResponse>({
    queryKey: ["dashboard", days, sport],
    queryFn: () =>
      fetch(`/api/dashboard?days=${days}&sport=${sport}`).then((r) => r.json()),
  });

  const today = data?.today ?? null;
  const formZone = getFormZone(today?.tsbForm ?? null);

  const pmcOption = useMemo(() => {
    const series = data?.wellnessSeries ?? [];
    const forecast = showForecast ? (data?.pmcForecast ?? []) : [];
    const dates = [
      ...series.map((w) => w.date.slice(5)),
      ...forecast.map((f) => f.date.slice(5)),
    ];

    const ctlActual = [
      ...series.map((w) => w.ctlFitness),
      ...forecast.map(() => null),
    ];
    const atlActual = [
      ...series.map((w) => w.atlFatigue),
      ...forecast.map(() => null),
    ];
    const tsbAll = [
      ...series.map((w) => w.tsbForm),
      ...forecast.map((f) => f.tsbForm),
    ];

    const ctlForecast = [
      ...series.map((_, idx) =>
        idx === series.length - 1 ? series[idx].ctlFitness : null
      ),
      ...forecast.map((f) => f.ctlFitness),
    ];

    return {
      backgroundColor: "transparent",
      tooltip: {
        trigger: "axis",
        backgroundColor: "#0f172a",
        borderColor: "#334155",
        textStyle: { color: "#e2e8f0", fontSize: 12 },
      },
      legend: {
        top: 0,
        left: "center",
        itemGap: 14,
        textStyle: { color: "#94a3b8", fontSize: 11 },
      },
      grid: { left: 42, right: 42, top: 48, bottom: 24 },
      xAxis: {
        type: "category",
        data: dates,
        axisLine: { lineStyle: { color: "#334155" } },
        axisLabel: { color: "#94a3b8", fontSize: 11 },
      },
      yAxis: [
        {
          type: "value",
          name: "CTL / ATL",
          nameGap: 12,
          nameTextStyle: { color: "#64748b", fontSize: 10 },
          splitLine: { lineStyle: { color: "rgba(148,163,184,0.08)" } },
          axisLabel: { color: "#94a3b8", fontSize: 11 },
        },
        {
          type: "value",
          name: "TSB",
          nameGap: 12,
          nameTextStyle: { color: "#64748b", fontSize: 10 },
          splitLine: { show: false },
          axisLabel: { color: "#94a3b8", fontSize: 11 },
        },
      ],
      series: [
        {
          name: "CTL 体能",
          type: "line",
          data: ctlActual,
          smooth: true,
          showSymbol: false,
          lineStyle: { color: "#06b6d4", width: 2.5 },
          itemStyle: { color: "#06b6d4" },
        },
        ...(showForecast
          ? [
              {
                name: "CTL 14日预测",
                type: "line",
                data: ctlForecast,
                smooth: true,
                showSymbol: false,
                lineStyle: { color: "#06b6d4", width: 2, type: "dashed" },
                itemStyle: { color: "#06b6d4" },
              },
            ]
          : []),
        {
          name: "ATL 疲劳",
          type: "line",
          data: atlActual,
          smooth: true,
          showSymbol: false,
          lineStyle: { color: "#a855f7", width: 2 },
          itemStyle: { color: "#a855f7" },
        },
        {
          name: "TSB 状态",
          type: "bar",
          yAxisIndex: 1,
          data: tsbAll,
          barMaxWidth: 8,
          itemStyle: {
            color: (params: { value: number }) =>
              params.value >= 0
                ? "rgba(16,185,129,0.45)"
                : params.value >= -25
                  ? "rgba(59,130,246,0.4)"
                  : "rgba(244,63,94,0.5)",
            borderRadius: [2, 2, 0, 0],
          },
        },
      ],
    };
  }, [data, showForecast]);

  const miniHrvOption = useMemo(() => {
    const s = (data?.wellnessSeries ?? []).slice(-14);
    return {
      grid: { left: 6, right: 6, top: 8, bottom: 6 },
      xAxis: { type: "category", show: false, data: s.map((d) => d.date) },
      yAxis: { type: "value", show: false, min: 40, max: 85 },
      tooltip: {
        trigger: "axis",
        backgroundColor: "#0f172a",
        borderColor: "#334155",
        textStyle: { color: "#e2e8f0", fontSize: 11 },
      },
      series: [
        {
          name: "HRV (ms)",
          type: "line",
          smooth: true,
          connectNulls: true,
          showSymbol: false,
          data: s.map((d) => d.hrvMs),
          lineStyle: { color: "#10b981", width: 2 },
          areaStyle: { color: "rgba(16,185,129,0.14)" },
        },
      ],
    };
  }, [data]);

  const miniRhrOption = useMemo(() => {
    const s = (data?.wellnessSeries ?? []).slice(-14);
    return {
      grid: { left: 6, right: 6, top: 8, bottom: 6 },
      xAxis: { type: "category", show: false, data: s.map((d) => d.date) },
      yAxis: { type: "value", show: false, min: 40, max: 62 },
      tooltip: {
        trigger: "axis",
        backgroundColor: "#0f172a",
        borderColor: "#334155",
        textStyle: { color: "#e2e8f0", fontSize: 11 },
      },
      series: [
        {
          name: "静息心率",
          type: "line",
          smooth: true,
          connectNulls: true,
          showSymbol: false,
          data: s.map((d) => d.restingHr),
          lineStyle: { color: "#f43f5e", width: 2 },
          areaStyle: { color: "rgba(244,63,94,0.14)" },
        },
      ],
    };
  }, [data]);

  const miniSleepOption = useMemo(() => {
    const s = (data?.wellnessSeries ?? []).slice(-14);
    return {
      grid: { left: 6, right: 6, top: 8, bottom: 6 },
      xAxis: { type: "category", show: false, data: s.map((d) => d.date) },
      yAxis: { type: "value", show: false, min: 0, max: 10 },
      tooltip: {
        trigger: "axis",
        backgroundColor: "#0f172a",
        borderColor: "#334155",
        textStyle: { color: "#e2e8f0", fontSize: 11 },
      },
      series: [
        {
          name: "睡眠时长(h)",
          type: "bar",
          barMaxWidth: 10,
          data: s.map((d) =>
            d.sleepDurationSec
              ? Math.round((d.sleepDurationSec / 3600) * 10) / 10
              : 0
          ),
          itemStyle: { color: "#818cf8", borderRadius: [3, 3, 0, 0] },
        },
      ],
    };
  }, [data]);

  const miniBbOption = useMemo(() => {
    const s = (data?.wellnessSeries ?? []).slice(-14);
    const lowBase = s.map((d) =>
      d.bodyBatteryHigh !== null && d.bodyBatteryLow !== null
        ? d.bodyBatteryLow
        : null
    );
    const rangeSpan = s.map((d) =>
      d.bodyBatteryHigh !== null && d.bodyBatteryLow !== null
        ? Math.max(4, d.bodyBatteryHigh - d.bodyBatteryLow)
        : null
    );
    return {
      grid: { left: 6, right: 6, top: 8, bottom: 6 },
      xAxis: { type: "category", show: false, data: s.map((d) => d.date) },
      yAxis: { type: "value", show: false, min: 0, max: 100 },
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        formatter: (params: Array<{ dataIndex: number }>) => {
          const idx = params?.[0]?.dataIndex ?? 0;
          const item = s[idx];
          if (!item) return "";
          if (item.bodyBatteryHigh === null && item.bodyBatteryLow === null) {
            return `${item.date}<br/>暂无电量数据`;
          }
          return `${item.date}<br/>峰值 <b>${item.bodyBatteryHigh ?? "--"}</b> · 谷值 <b>${item.bodyBatteryLow ?? "--"}</b>`;
        },
      },
      series: [
        {
          name: "_base",
          type: "bar",
          stack: "bb",
          silent: true,
          barMaxWidth: 10,
          itemStyle: { color: "transparent" },
          emphasis: { disabled: true },
          data: lowBase,
        },
        {
          name: "电量区间",
          type: "bar",
          stack: "bb",
          barMaxWidth: 10,
          data: rangeSpan,
          itemStyle: {
            borderRadius: [4, 4, 4, 4],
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
        },
      ],
    };
  }, [data]);

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="h-48 animate-pulse rounded-2xl bg-slate-900/80" />
          <div className="h-48 animate-pulse rounded-2xl bg-slate-900/80" />
        </div>
        <div className="h-80 animate-pulse rounded-2xl bg-slate-900/80" />
      </div>
    );
  }

  const lowAer = today?.garminLoadLowAerobic ?? 0;
  const highAer = today?.garminLoadHighAerobic ?? 0;
  const anaerobic = today?.garminLoadAnaerobic ?? 0;

  return (
    <div className="space-y-5">
      {/* Row 1: Dual Core Hero (Garmin Recovery + ICU/Garmin Form) */}
      <div className="grid gap-4 xl:grid-cols-2">
        {/* Left: Garmin Recovery & Readiness (Komoot Refined Card) */}
        <section className="glass-card flex flex-col justify-between rounded-2xl p-5">
          {(() => {
            const bbHigh = today?.bodyBatteryHigh ?? null;
            const bbLow = today?.bodyBatteryLow ?? null;
            const score = today?.trainingReadiness ?? bbHigh ?? 0;
            const sleepScore = today?.sleepScore ?? null;
            const stressAvg = today?.stressAvg ?? null;
            const hrvStatus = today?.hrvStatus ?? "Unknown";
            const hrvGood = hrvStatus === "Balanced";
            const hrvWarn = hrvStatus === "Low" || hrvStatus === "Unbalanced";

            const readinessMeta =
              score >= 75
                ? {
                    label: "状态充沛 · 适宜高强度",
                    cls: "bg-emerald-500/15 text-emerald-700 ring-1 ring-emerald-600/20 dark:bg-emerald-500/20 dark:text-emerald-300 dark:ring-emerald-400/25",
                  }
                : score >= 50
                  ? {
                      label: "恢复平稳 · 正常训练",
                      cls: "bg-sky-500/14 text-sky-700 ring-1 ring-sky-600/20 dark:bg-sky-500/20 dark:text-sky-300 dark:ring-sky-400/25",
                    }
                  : score > 0
                    ? {
                        label: "电量偏低 · 建议轻度恢复",
                        cls: "bg-amber-500/16 text-amber-800 ring-1 ring-amber-600/25 dark:bg-amber-500/20 dark:text-amber-300 dark:ring-amber-400/25",
                      }
                    : {
                        label: "等待同步",
                        cls: "bg-black/6 text-[var(--text-muted)] dark:bg-white/10",
                      };

            const stressPct = Math.max(0, Math.min(100, stressAvg ?? 0));

            return (
              <>
                {/* Header: Title + Status Pill */}
                <div className="mb-4 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)] ring-1 ring-[var(--border-hairline)]">
                      <BatteryCharging className="h-5 w-5" />
                    </span>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-[15px] font-bold tracking-tight text-[var(--text-primary)]">
                          恢复与身体状态
                        </h2>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${readinessMeta.cls}`}
                        >
                          {readinessMeta.label}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-[var(--text-muted)] tabular-nums">
                        Garmin 生理传感 · {today?.date ?? "--"}
                      </p>
                    </div>
                  </div>
                </div>

                {/* 4 Unified Recovery Metric + 14D Trend Cards */}
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-2 2xl:grid-cols-4">
                  {/* 1. Body Battery + 14D Range Bar */}
                  <Link
                    href="/wellness"
                    className="group flex flex-col justify-between rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-inset)] p-3 transition hover:border-[var(--border-hover)]"
                  >
                    <div>
                      <div className="flex items-center justify-between text-[11px] font-medium text-[var(--text-muted)]">
                        <span>身体电量</span>
                        <BatteryCharging className="h-3.5 w-3.5 text-sky-600 dark:text-cyan-400" />
                      </div>
                      <div className="mt-1.5 leading-tight">
                        <div className="text-xl font-extrabold tracking-tight text-[var(--text-primary)] tabular-nums">
                          {bbHigh ?? "--"}
                        </div>
                        <div className="text-xl font-extrabold tracking-tight text-[var(--text-primary)] tabular-nums">
                          {bbLow ?? "--"}
                        </div>
                      </div>
                      <div className="mt-1 flex items-center justify-between text-[10px] text-[var(--text-muted)] tabular-nums">
                        <span>14D 峰谷</span>
                        {bbHigh !== null && bbLow !== null ? (
                          <span>耗电 -{Math.max(0, bbHigh - bbLow)}</span>
                        ) : (
                          <span>--</span>
                        )}
                      </div>
                    </div>
                    <div className="mt-2">
                      <EChartBox option={miniBbOption} height={54} />
                    </div>
                  </Link>

                  {/* 2. Sleep Score & Duration + 14D Bar */}
                  <Link
                    href="/wellness"
                    className="group flex flex-col justify-between rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-inset)] p-3 transition hover:border-[var(--border-hover)]"
                  >
                    <div>
                      <div className="flex items-center justify-between text-[11px] font-medium text-[var(--text-muted)]">
                        <span>睡眠得分</span>
                        <Moon className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                      </div>
                      <div className="mt-1.5 flex items-baseline gap-1">
                        <span className="text-xl font-extrabold tracking-tight text-[var(--text-primary)] tabular-nums">
                          {sleepScore ?? "--"}
                        </span>
                        <span className="text-[11px] text-[var(--text-muted)]">
                          分
                        </span>
                      </div>
                      <div className="mt-1 text-[10px] text-[var(--text-muted)] tabular-nums">
                        时长 {formatDuration(today?.sleepDurationSec)}
                      </div>
                    </div>
                    <div className="mt-2">
                      <EChartBox option={miniSleepOption} height={54} />
                    </div>
                  </Link>

                  {/* 3. Nightly HRV + 14D Sparkline */}
                  <Link
                    href="/wellness"
                    className="group flex flex-col justify-between rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-inset)] p-3 transition hover:border-[var(--border-hover)]"
                  >
                    <div>
                      <div className="flex items-center justify-between text-[11px] font-medium text-[var(--text-muted)]">
                        <span>夜间 HRV</span>
                        <Zap className="h-3.5 w-3.5 text-[var(--accent-soft-text)]" />
                      </div>
                      <div className="mt-1.5 flex items-baseline gap-1">
                        <span className="text-xl font-extrabold tracking-tight text-[var(--text-primary)] tabular-nums">
                          {today?.hrvMs ?? "--"}
                        </span>
                        <span className="text-[11px] text-[var(--text-muted)]">
                          ms
                        </span>
                      </div>
                      <div className="mt-1 flex items-center justify-between gap-1">
                        <span
                          className={`inline-flex items-center gap-1 text-[10px] font-semibold ${
                            hrvGood
                              ? "text-emerald-700 dark:text-emerald-400"
                              : hrvWarn
                                ? "text-amber-700 dark:text-amber-400"
                                : "text-[var(--text-muted)]"
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              hrvGood
                                ? "bg-emerald-600 dark:bg-emerald-400"
                                : hrvWarn
                                  ? "bg-amber-600 dark:bg-amber-400"
                                  : "bg-current opacity-50"
                            }`}
                          />
                          {translateHrvStatus(hrvStatus)}
                        </span>
                        <span className="text-[10px] text-[var(--text-muted)] tabular-nums">
                          {today?.hrvBaselineLow ?? "--"}-{today?.hrvBaselineHigh ?? "--"}
                        </span>
                      </div>
                    </div>
                    <div className="mt-2">
                      <EChartBox option={miniHrvOption} height={54} />
                    </div>
                  </Link>

                  {/* 4. Resting HR & Stress + 14D Sparkline */}
                  <Link
                    href="/wellness"
                    className="group flex flex-col justify-between rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-inset)] p-3 transition hover:border-[var(--border-hover)]"
                  >
                    <div>
                      <div className="flex items-center justify-between text-[11px] font-medium text-[var(--text-muted)]">
                        <span>静息心率</span>
                        <Heart className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                      </div>
                      <div className="mt-1.5 flex items-baseline gap-1">
                        <span className="text-xl font-extrabold tracking-tight text-[var(--text-primary)] tabular-nums">
                          {today?.restingHr ?? "--"}
                        </span>
                        <span className="text-[11px] text-[var(--text-muted)]">
                          bpm
                        </span>
                      </div>
                      <div className="mt-1 flex items-center justify-between text-[10px] text-[var(--text-muted)] tabular-nums">
                        <span>日均压力 {stressAvg ?? "--"}</span>
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            stressPct <= 35
                              ? "bg-emerald-500"
                              : stressPct <= 60
                                ? "bg-amber-500"
                                : "bg-rose-500"
                          }`}
                        />
                      </div>
                    </div>
                    <div className="mt-2">
                      <EChartBox option={miniRhrOption} height={54} />
                    </div>
                  </Link>
                </div>
              </>
            );
          })()}
        </section>

        {/* Right: ICU + Garmin Fitness & Form */}
        <section className="glass-card flex flex-col justify-between rounded-2xl p-5">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-violet-500/15 text-violet-400 ring-1 ring-violet-500/30">
                <Flame className="h-4 w-4" />
              </span>
              <div>
                <h2 className="text-sm font-semibold text-white">
                  体能与训练状态
                </h2>
                <p className="text-[11px] text-slate-400">
                  Intervals.icu PMC × Garmin 状态融合
                </p>
              </div>
            </div>
            <span className="rounded-full border border-violet-500/30 bg-violet-500/10 px-3 py-1 text-xs font-medium text-violet-200">
              {formZone.zhLabel}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-2 2xl:grid-cols-4">
            <div className="rounded-xl border border-slate-800/80 bg-slate-950/55 p-3">
              <div className="text-[11px] text-slate-400">CTL 体能</div>
              <div className="mt-1 text-2xl font-bold text-cyan-300 tabular-nums">
                {today?.ctlFitness ?? "--"}
              </div>
              <div className="text-[11px] text-slate-400">
                周爬升{" "}
                {today?.rampRate !== null && today?.rampRate !== undefined
                  ? `${today.rampRate > 0 ? "+" : ""}${today.rampRate}`
                  : "--"}
              </div>
            </div>
            <div className="rounded-xl border border-slate-800/80 bg-slate-950/55 p-3">
              <div className="text-[11px] text-slate-400">ATL 疲劳</div>
              <div className="mt-1 text-2xl font-bold text-violet-300 tabular-nums">
                {today?.atlFatigue ?? "--"}
              </div>
              <div className="text-[11px] text-slate-500">
                {translateTrainingStatus(today?.garminTrainingStatus ?? "Unknown")}
              </div>
            </div>
            <div className="rounded-xl border border-slate-800/80 bg-slate-950/55 p-3">
              <div className="text-[11px] text-slate-400">TSB 状态</div>
              <div
                className="mt-1 text-2xl font-bold tabular-nums"
                style={{ color: formZone.color }}
              >
                {today?.tsbForm !== null && today?.tsbForm !== undefined
                  ? `${today.tsbForm > 0 ? "+" : ""}${today.tsbForm}`
                  : "--"}
              </div>
              <div className="text-[11px]" style={{ color: formZone.color }}>
                {formZone.label}
              </div>
            </div>
            <div className="rounded-xl border border-slate-800/80 bg-slate-950/55 p-3">
              <div className="text-[11px] text-slate-400">eFTP / VO2max</div>
              <div className="mt-1 text-2xl font-bold text-amber-300 tabular-nums">
                {today?.eFtp ?? "--"}
                <span className="ml-0.5 text-xs font-normal text-slate-400">
                  W
                </span>
              </div>
              <div className="text-[11px] text-slate-500">
                VO2max {today?.vo2Max ?? "--"}
              </div>
            </div>
          </div>

          {/* TSB Form Spectrum Bar */}
          {(() => {
            const tsb = today?.tsbForm ?? 0;
            const pct = Math.min(98, Math.max(2, ((tsb + 40) / 75) * 100));
            return (
              <div className="mt-3.5">
                <div className="relative h-2 w-full overflow-hidden rounded-full bg-gradient-to-r from-rose-500/80 via-emerald-500/80 via-55% to-amber-400/80">
                  <div
                    className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-slate-950 bg-white shadow"
                    style={{ left: `${pct}%` }}
                  />
                </div>
                <div className="mt-1 flex justify-between text-[10px] text-slate-500">
                  <span>过载 (&lt;-30)</span>
                  <span>最优 (-30~-10)</span>
                  <span>灰区 (-10~+5)</span>
                  <span>充沛 (+5~+25)</span>
                  <span>退训</span>
                </div>
              </div>
            );
          })()}
        </section>
      </div>

      {/* Today Planned Workout Banner */}
      {data?.todayWorkout && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-violet-500/25 bg-violet-500/10 px-4 py-3">
          <div className="flex items-center gap-3">
            <CalendarCheck className="h-5 w-5 text-violet-300" />
            <div>
              <div className="flex items-center gap-2 text-sm font-medium text-white">
                <span>今日计划课表：{data.todayWorkout.name}</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                    data.todayWorkout.status === "COMPLETED"
                      ? "bg-emerald-500/20 text-emerald-300"
                      : "bg-amber-500/20 text-amber-300"
                  }`}
                >
                  {data.todayWorkout.status === "COMPLETED"
                    ? `已完成 · 达成 ${data.todayWorkout.compliancePct ?? 100}%`
                    : "待完成"}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-slate-400">
                目标时长 {formatDuration(data.todayWorkout.plannedDurationSec)} ·
                预计负荷 {data.todayWorkout.plannedLoadTss} TSS · 来源
                Intervals.icu
              </p>
            </div>
          </div>
          <Link
            href="/calendar"
            className="inline-flex items-center gap-1 text-xs font-medium text-violet-300 hover:text-violet-200"
          >
            查看训练日历 <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      )}

      {/* Row 2: PMC Chart (70%) + Garmin 4-Week Load Focus (30%) */}
      <div className="grid gap-4 xl:grid-cols-12">
        <section className="rounded-2xl border border-slate-800/90 bg-[#0e1525] p-5 xl:col-span-8">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-white">
                体能与训练负荷趋势（PMC）
              </h3>
              <p className="text-xs text-slate-400">
                ICU 实际 CTL / ATL / TSB 与未来 14 天课表投影
              </p>
            </div>
            <div className="flex items-center gap-3">
              <label className="flex cursor-pointer items-center gap-1.5 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={showForecast}
                  onChange={(e) => setShowForecast(e.target.checked)}
                  className="rounded border-slate-600 bg-slate-800 accent-cyan-500"
                />
                叠加 14 日计划预测
              </label>
              <Link
                href="/fitness"
                className="text-xs text-cyan-400 hover:text-cyan-300"
              >
                深度分析 →
              </Link>
            </div>
          </div>
          <EChartBox option={pmcOption} height={270} />
        </section>

        <section className="flex flex-col justify-between rounded-2xl border border-slate-800/90 bg-[#0e1525] p-5 xl:col-span-4">
          <div>
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-white">
                  Garmin 4周负荷聚焦
                </h3>
                <p className="text-xs text-slate-400">
                  低有氧 / 高有氧 / 无氧达标分布
                </p>
              </div>
              <Sparkles className="h-4 w-4 text-cyan-400" />
            </div>

            <div className="space-y-4">
              {[
                {
                  label: "低有氧负荷 (Low Aerobic)",
                  value: lowAer,
                  target: 900,
                  range: "650 - 950",
                  barColor: "bg-cyan-400",
                  status: lowAer >= 650 ? "达标" : "偏低",
                },
                {
                  label: "高有氧负荷 (High Aerobic)",
                  value: highAer,
                  target: 850,
                  range: "600 - 900",
                  barColor: "bg-amber-400",
                  status: highAer >= 600 ? "达标" : "偏低",
                },
                {
                  label: "无氧负荷 (Anaerobic)",
                  value: anaerobic,
                  target: 350,
                  range: "150 - 350",
                  barColor: "bg-violet-400",
                  status: anaerobic >= 150 ? "达标" : "偏低",
                },
              ].map((item) => {
                const pct = Math.min(100, Math.round((item.value / item.target) * 100));
                return (
                  <div key={item.label}>
                    <div className="mb-1.5 flex items-center justify-between text-xs">
                      <span className="text-slate-300">{item.label}</span>
                      <span className="font-semibold text-white tabular-nums">
                        {item.value}{" "}
                        <span className="font-normal text-emerald-400">
                          ({item.status})
                        </span>
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className={`h-full rounded-full ${item.barColor}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="mt-1 text-[11px] text-slate-500">
                      建议目标带：{item.range}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mt-4 rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-xs text-slate-400">
            急性/慢性负荷比{" "}
            <span className="font-semibold text-white tabular-nums">
              {today?.garminLoadRatio ?? "--"}
            </span>
            （最优区间 0.80 – 1.30），当前训练节奏平稳。
          </div>
        </section>
      </div>

      {/* Row 3: Recent ICU Activity Feed */}
      <section className="overflow-hidden rounded-2xl border border-slate-800/90 bg-[#0e1525]">
        <div className="flex items-center justify-between px-5 pt-5 pb-3.5">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-violet-400" />
            <h3 className="text-sm font-semibold text-white">
              近期活动记录（Intervals.icu）
            </h3>
          </div>
          <Link
            href="/activities"
            className="inline-flex items-center gap-1 text-xs font-medium text-cyan-400 hover:text-cyan-300"
          >
            查看全部活动 <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="w-full overflow-x-auto">
          <table className="w-full min-w-[780px] border-collapse text-xs">
            <thead>
              <tr className="border-y border-slate-800 bg-slate-900/40 text-[11px] text-slate-400">
                <th className="w-[104px] py-2.5 pr-3 pl-5 text-left font-semibold whitespace-nowrap">
                  日期
                </th>
                <th className="min-w-[160px] max-w-[260px] px-3 py-2.5 text-left font-semibold whitespace-nowrap">
                  活动名称
                </th>
                <th className="w-[74px] px-2.5 py-2.5 text-center font-semibold whitespace-nowrap">
                  类型
                </th>
                <th className="px-3 py-2.5 text-right font-semibold whitespace-nowrap">
                  时长 / 距离
                </th>
                <th className="px-3 py-2.5 text-right font-semibold whitespace-nowrap">
                  Load / IF
                </th>
                <th className="px-3 py-2.5 text-right font-semibold whitespace-nowrap">
                  NP / 均心率
                </th>
                <th className="px-3 py-2.5 text-right font-semibold whitespace-nowrap">
                  解耦率
                </th>
                <th className="py-2.5 pr-5 pl-3 text-right font-semibold whitespace-nowrap">
                  课表达成
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {(data?.recentActivities ?? []).map((act) => {
                const sportMeta = getSportMeta(act.sportType);
                return (
                  <tr
                    key={act.id}
                    className="transition hover:bg-slate-800/35"
                  >
                    <td className="py-3 pr-3 pl-5 align-middle whitespace-nowrap text-slate-400 tabular-nums">
                      {act.date}
                    </td>
                    <td className="max-w-[260px] px-3 py-3 align-middle">
                      <Link
                        href={`/activities/${act.id}`}
                        title={act.name}
                        className="block truncate font-medium text-slate-100 hover:text-cyan-300"
                      >
                        {act.name}
                      </Link>
                    </td>
                    <td className="px-2.5 py-3 text-center align-middle whitespace-nowrap">
                      <span
                        className={`inline-block rounded-md border px-2 py-0.5 text-[11px] leading-tight ${sportMeta.bg} ${sportMeta.color}`}
                      >
                        {sportMeta.label}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-right align-middle whitespace-nowrap text-slate-300 tabular-nums">
                      <span>{formatDuration(act.durationSec)}</span>
                      {act.distanceM > 0 && (
                        <span className="ml-1.5 text-slate-500">
                          · {formatDistanceKm(act.distanceM)}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right align-middle whitespace-nowrap tabular-nums">
                      <span className="font-semibold text-violet-300">
                        {act.icuLoadTss ?? "--"}
                      </span>
                      {act.intensityFactor !== null && (
                        <span className="ml-1.5 text-slate-400">
                          / {act.intensityFactor.toFixed(2)}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right align-middle whitespace-nowrap text-slate-300 tabular-nums">
                      <span className="text-cyan-300">
                        {act.normalizedPower ? `${act.normalizedPower}W` : "--"}
                      </span>
                      <span className="mx-1 text-slate-600">/</span>
                      <span className="text-rose-300">
                        {act.avgHr ? `${act.avgHr} bpm` : "--"}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-right align-middle whitespace-nowrap tabular-nums">
                      {act.decouplingPct !== null ? (
                        <span
                          className={
                            Math.abs(act.decouplingPct) <= 5
                              ? "text-emerald-400"
                              : "text-amber-400"
                          }
                        >
                          {act.decouplingPct > 0 ? "+" : ""}
                          {act.decouplingPct.toFixed(1)}%
                        </span>
                      ) : (
                        <span className="text-slate-500">--</span>
                      )}
                    </td>
                    <td className="py-3 pr-5 pl-3 text-right align-middle whitespace-nowrap tabular-nums">
                      {act.compliancePct !== null ? (
                        <span
                          className={
                            act.compliancePct >= 85
                              ? "text-emerald-400"
                              : "text-amber-400"
                          }
                        >
                          {act.compliancePct}%
                        </span>
                      ) : (
                        <span className="text-slate-500">--</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
