"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { UnifiedDailyWellness } from "@/shared/schemas/domain";
import { getFormZone } from "@/shared/schemas/domain";
import { useGlobalFilters } from "@/components/layout/AppShell";
import { EChartBox } from "@/components/charts/EChartBox";
import { translateTrainingStatus } from "@/lib/format";

interface FitnessResponse {
  latest: UnifiedDailyWellness | null;
  wellnessSeries: UnifiedDailyWellness[];
  forecast: Array<{
    date: string;
    ctlFitness: number;
    atlFatigue: number;
    tsbForm: number;
    plannedLoad: number;
  }>;
  weeklyZones: Array<{
    weekStart: string;
    totalLoad: number;
    hrZonesMin: number[];
    powerZonesMin: number[];
  }>;
}

export default function FitnessPage() {
  const { days, sport } = useGlobalFilters();
  const [zoneMode, setZoneMode] = useState<"hr" | "power">("hr");
  const [zoneUnit, setZoneUnit] = useState<"minutes" | "percent">("minutes");

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("garmin_icu_fitness_zone_unit");
      if (saved === "minutes" || saved === "percent") setZoneUnit(saved);
    } catch {
      // ignore
    }
  }, []);

  const changeZoneUnit = (u: "minutes" | "percent") => {
    setZoneUnit(u);
    try {
      window.localStorage.setItem("garmin_icu_fitness_zone_unit", u);
    } catch {
      // ignore
    }
  };

  const { data, isLoading } = useQuery<FitnessResponse>({
    queryKey: ["fitness", Math.max(days, 30), sport],
    queryFn: () =>
      fetch(`/api/fitness?days=${Math.max(days, 30)}&sport=${sport}`).then(
        (r) => r.json()
      ),
  });

  const pmcFullOption = useMemo(() => {
    const s = data?.wellnessSeries ?? [];
    const f = data?.forecast ?? [];
    const dates = [...s.map((d) => d.date), ...f.map((d) => d.date)];
    const ctlActual = [...s.map((d) => d.ctlFitness), ...f.map(() => null)];
    const atlActual = [...s.map((d) => d.atlFatigue), ...f.map(() => null)];
    const ctlPred = [
      ...s.map((_, i) => (i === s.length - 1 ? s[i].ctlFitness : null)),
      ...f.map((d) => d.ctlFitness),
    ];
    const tsbAll = [...s.map((d) => d.tsbForm), ...f.map((d) => d.tsbForm)];

    return {
      backgroundColor: "transparent",
      tooltip: {
        trigger: "axis",
        backgroundColor: "#0f172a",
        borderColor: "#334155",
        textStyle: { color: "#e2e8f0", fontSize: 12 },
      },
      legend: { top: 0, left: "center", itemGap: 14, textStyle: { color: "#94a3b8", fontSize: 11 } },
      dataZoom: [
        { type: "inside", start: 0, end: 100 },
        {
          type: "slider",
          height: 18,
          bottom: 4,
          borderColor: "#1e293b",
          fillerColor: "rgba(6,182,212,0.18)",
          textStyle: { color: "#94a3b8" },
        },
      ],
      grid: { left: 44, right: 44, top: 48, bottom: 48 },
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
          nameTextStyle: { color: "#64748b", fontSize: 11 },
          splitLine: { lineStyle: { color: "rgba(148,163,184,0.08)" } },
          axisLabel: { color: "#94a3b8", fontSize: 11 },
        },
        {
          type: "value",
          name: "TSB",
          nameTextStyle: { color: "#64748b", fontSize: 11 },
          splitLine: { show: false },
          axisLabel: { color: "#94a3b8", fontSize: 11 },
        },
      ],
      series: [
        {
          name: "CTL 体能",
          type: "line",
          smooth: true,
          showSymbol: false,
          data: ctlActual,
          lineStyle: { color: "#06b6d4", width: 2.5 },
          itemStyle: { color: "#06b6d4" },
        },
        {
          name: "CTL 计划预测",
          type: "line",
          smooth: true,
          showSymbol: false,
          data: ctlPred,
          lineStyle: { color: "#06b6d4", width: 2, type: "dashed" },
          itemStyle: { color: "#06b6d4" },
        },
        {
          name: "ATL 疲劳",
          type: "line",
          smooth: true,
          showSymbol: false,
          data: atlActual,
          lineStyle: { color: "#a855f7", width: 2 },
          itemStyle: { color: "#a855f7" },
        },
        {
          name: "TSB 状态",
          type: "line",
          yAxisIndex: 1,
          smooth: true,
          showSymbol: false,
          data: tsbAll,
          lineStyle: { color: "#10b981", width: 1.5 },
          areaStyle: { color: "rgba(16,185,129,0.12)" },
        },
      ],
    };
  }, [data]);

  const zonesOption = useMemo(() => {
    const weeks = data?.weeklyZones ?? [];
    const labels = weeks.map((w) => w.weekStart.slice(5));
    const zoneNames =
      zoneMode === "hr"
        ? ["Z1 恢复", "Z2 有氧", "Z3 节奏", "Z4 阈值", "Z5 无氧"]
        : ["Z1", "Z2", "Z3", "Z4", "Z5", "Z6", "Z7"];
    const colors = [
      "#64748b",
      "#06b6d4",
      "#10b981",
      "#f59e0b",
      "#f43f5e",
      "#a855f7",
      "#ec4899",
    ];

    const weekRawArrays = weeks.map((w) =>
      zoneNames.map((_, idx) =>
        zoneMode === "hr" ? w.hrZonesMin[idx] ?? 0 : w.powerZonesMin[idx] ?? 0
      )
    );
    const weekTotals = weekRawArrays.map((arr) =>
      arr.reduce((sum, v) => sum + v, 0)
    );

    const isPct = zoneUnit === "percent";

    return {
      backgroundColor: "transparent",
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        backgroundColor: "#0f172a",
        borderColor: "#334155",
        textStyle: { color: "#e2e8f0", fontSize: 12 },
        formatter: (params: Array<{ dataIndex: number }>) => {
          const wIdx = params?.[0]?.dataIndex ?? 0;
          const week = weeks[wIdx];
          if (!week) return "";
          const raw = weekRawArrays[wIdx] ?? [];
          const total = weekTotals[wIdx] ?? 0;
          const lines = [
            `<div style="font-weight:700;margin-bottom:4px">周起始 ${week.weekStart} · 合计 ${Math.round(total)} 分钟</div>`,
          ];
          zoneNames.forEach((zName, zIdx) => {
            const mins = raw[zIdx] ?? 0;
            if (mins <= 0) return;
            const pct = total > 0 ? Math.round((mins / total) * 1000) / 10 : 0;
            lines.push(
              `<div style="display:flex;align-items:center;justify-content:space-between;gap:14px"><span><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${colors[zIdx]};margin-right:6px"></span>${zName}</span><b>${Math.round(mins)} 分钟 (${pct}%)</b></div>`
            );
          });
          return lines.join("");
        },
      },
      legend: { top: 0, textStyle: { color: "#94a3b8", fontSize: 11 } },
      grid: { left: 46, right: 16, top: 44, bottom: 26 },
      xAxis: {
        type: "category",
        data: labels,
        axisLine: { lineStyle: { color: "#334155" } },
        axisLabel: { color: "#94a3b8", fontSize: 11 },
      },
      yAxis: {
        type: "value",
        name: isPct ? "占比 (%)" : "分钟",
        max: isPct ? 100 : undefined,
        nameTextStyle: { color: "#64748b", fontSize: 11 },
        splitLine: { lineStyle: { color: "rgba(148,163,184,0.08)" } },
        axisLabel: {
          color: "#94a3b8",
          fontSize: 11,
          formatter: isPct ? "{value}%" : "{value}",
        },
      },
      series: zoneNames.map((name, idx) => ({
        name,
        type: "bar",
        stack: "zones",
        barMaxWidth: 26,
        itemStyle: { color: colors[idx] },
        data: weekRawArrays.map((arr, wIdx) => {
          const val = arr[idx] ?? 0;
          if (!isPct) return Math.round(val * 10) / 10;
          const total = weekTotals[wIdx] ?? 0;
          return total > 0 ? Math.round((val / total) * 1000) / 10 : 0;
        }),
      })),
    };
  }, [data, zoneMode, zoneUnit]);

  const thresholdOption = useMemo(() => {
    const s = data?.wellnessSeries ?? [];
    return {
      backgroundColor: "transparent",
      tooltip: {
        trigger: "axis",
        backgroundColor: "#0f172a",
        borderColor: "#334155",
        textStyle: { color: "#e2e8f0", fontSize: 12 },
      },
      legend: { top: 0, textStyle: { color: "#94a3b8", fontSize: 11 } },
      grid: { left: 42, right: 42, top: 34, bottom: 24 },
      xAxis: {
        type: "category",
        data: s.map((d) => d.date.slice(5)),
        axisLine: { lineStyle: { color: "#334155" } },
        axisLabel: { color: "#94a3b8", fontSize: 11 },
      },
      yAxis: [
        {
          type: "value",
          name: "eFTP (W)",
          min: (v: { min: number }) => Math.floor(v.min - 10),
          splitLine: { lineStyle: { color: "rgba(148,163,184,0.08)" } },
          axisLabel: { color: "#94a3b8", fontSize: 11 },
        },
        {
          type: "value",
          name: "VO2max",
          min: (v: { min: number }) => Math.floor(v.min - 3),
          splitLine: { show: false },
          axisLabel: { color: "#94a3b8", fontSize: 11 },
        },
      ],
      series: [
        {
          name: "ICU eFTP (W)",
          type: "line",
          step: "end",
          showSymbol: false,
          data: s.map((d) => d.eFtp),
          lineStyle: { color: "#f59e0b", width: 2.5 },
        },
        {
          name: "Garmin VO2max",
          type: "line",
          yAxisIndex: 1,
          smooth: true,
          showSymbol: false,
          data: s.map((d) => d.vo2Max),
          lineStyle: { color: "#10b981", width: 2 },
        },
      ],
    };
  }, [data]);

  const latest = data?.latest ?? null;
  const formZone = getFormZone(latest?.tsbForm ?? null);

  if (isLoading) {
    return <div className="h-96 animate-pulse rounded-2xl bg-slate-900/80" />;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold text-white">体能与训练负荷总览</h1>
          <p className="text-xs text-slate-400">
            融合 Intervals.icu 长期体能模型（PMC）与 Garmin 生理负荷聚焦
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span className="rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-slate-300">
            Garmin 状态：
            <strong className="ml-1 text-cyan-300">
              {translateTrainingStatus(latest?.garminTrainingStatus ?? "Unknown")}
            </strong>
          </span>
          <span
            className="rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 font-medium"
            style={{ color: formZone.color }}
          >
            {formZone.zhLabel} (TSB {latest?.tsbForm ?? "--"})
          </span>
        </div>
      </div>

      {/* Full Zoomable PMC */}
      <section className="rounded-2xl border border-slate-800/90 bg-[#0e1525] p-5">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white">
            完整 PMC 曲线与未来 14 天课表负荷预测
          </h2>
          <span className="text-xs text-slate-400">
            支持滚轮缩放与底部滑块拖拽
          </span>
        </div>
        <EChartBox option={pmcFullOption} height={330} />
      </section>

      {/* Weekly Time in Zones + eFTP / VO2max */}
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-800/90 bg-[#0e1525] p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-white">
                周训练区间时间分布（Time in Zones）
              </h2>
              <p className="text-xs text-slate-400">
                来自活动记录的按周区间汇总 · 支持时长与百分比占比切换
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <div className="komoot-segment-track flex rounded-xl p-0.5">
                <button
                  onClick={() => setZoneMode("hr")}
                  className={`rounded-lg px-2.5 py-1 transition ${
                    zoneMode === "hr"
                      ? "theme-btn-primary font-semibold"
                      : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  心率
                </button>
                <button
                  onClick={() => setZoneMode("power")}
                  className={`rounded-lg px-2.5 py-1 transition ${
                    zoneMode === "power"
                      ? "theme-btn-primary font-semibold"
                      : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  功率
                </button>
              </div>
              <div className="komoot-segment-track flex rounded-xl p-0.5">
                <button
                  onClick={() => changeZoneUnit("minutes")}
                  className={`rounded-lg px-2.5 py-1 transition ${
                    zoneUnit === "minutes"
                      ? "theme-btn-primary font-semibold"
                      : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  分钟
                </button>
                <button
                  onClick={() => changeZoneUnit("percent")}
                  className={`rounded-lg px-2.5 py-1 transition ${
                    zoneUnit === "percent"
                      ? "theme-btn-primary font-semibold"
                      : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  占比 %
                </button>
              </div>
            </div>
          </div>
          <EChartBox option={zonesOption} height={270} />
        </section>

        <section className="rounded-2xl border border-slate-800/90 bg-[#0e1525] p-5">
          <div className="mb-3">
            <h2 className="text-sm font-semibold text-white">
              关键体能基准演进（eFTP × VO2max）
            </h2>
            <p className="text-xs text-slate-400">
              Intervals.icu eFTP 估算与 Garmin VO2max 长期趋势对照
            </p>
          </div>
          <EChartBox option={thresholdOption} height={270} />
        </section>
      </div>
    </div>
  );
}
