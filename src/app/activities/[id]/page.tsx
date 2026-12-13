"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronUp,
  Code2,
  Flame,
  Gauge,
  HeartPulse,
  MessageSquareText,
  Pencil,
  RefreshCw,
  Timer,
  TrendingUp,
  X,
  Zap,
} from "lucide-react";
import type {
  UnifiedActivity,
  UnifiedPlannedWorkout,
} from "@/shared/schemas/domain";
import type { IcuIntervalRaw } from "@/server/integrations/icu/client";
import { EChartBox } from "@/components/charts/EChartBox";
import {
  formatDistanceKm,
  formatDuration,
  formatPace,
  formatSpeedKmh,
  getSportMeta,
} from "@/lib/format";

interface DetailResponse {
  activity: UnifiedActivity;
  matchedWorkout: UnifiedPlannedWorkout | null;
  icuMetrics: {
    maxPower: number | null;
    variabilityIndex: number | null;
    efficiencyFactor: number | null;
    workKj: number | null;
    trimp: number | null;
    lrBalance: number | null;
    polarizationIndex: number | null;
    rpe: number | null;
    feel: number | null;
    ftpAtActivity: number | null;
    wPrime: number | null;
    maxSpeedMps: number | null;
    avgTemp: number | null;
    description: string | null;
  };
  powerZonesLabeled: Array<{ id: string; secs: number }>;
  intervals: IcuIntervalRaw[];
}

function formatClock(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${m}:${String(s).padStart(2, "0")}`;
}

const FEEL_OPTIONS: Array<{
  value: number;
  label: string;
  activeCls: string;
}> = [
  {
    value: 1,
    label: "1 极佳",
    activeCls:
      "border-emerald-600/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  },
  {
    value: 2,
    label: "2 良好",
    activeCls:
      "border-sky-600/40 bg-sky-500/15 text-sky-700 dark:text-sky-300",
  },
  {
    value: 3,
    label: "3 一般",
    activeCls:
      "border-amber-600/40 bg-amber-500/15 text-amber-800 dark:text-amber-300",
  },
  {
    value: 4,
    label: "4 较差",
    activeCls:
      "border-orange-600/40 bg-orange-500/15 text-orange-800 dark:text-orange-300",
  },
  {
    value: 5,
    label: "5 很差",
    activeCls:
      "border-rose-600/40 bg-rose-500/15 text-rose-700 dark:text-rose-300",
  },
];

export default function ActivityDetailPage() {
  const params = useParams<{ id: string }>();
  const qc = useQueryClient();
  const [showRaw, setShowRaw] = useState(false);
  const [onlyWorkIntervals, setOnlyWorkIntervals] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState("");
  const [editFeel, setEditFeel] = useState<number | null>(null);
  const [editRpe, setEditRpe] = useState<number | null>(null);
  const [editDesc, setEditDesc] = useState("");
  const [saveToast, setSaveToast] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const { data, isLoading, isFetching } = useQuery<DetailResponse>({
    queryKey: ["activity-detail", params.id, refreshTick],
    queryFn: () =>
      fetch(
        `/api/activities/${params.id}${refreshTick > 0 ? "?refresh=1" : ""}`
      ).then((r) => r.json()),
  });

  const updateMutation = useMutation({
    mutationFn: async (payload: {
      name: string;
      feel: number | null;
      rpe: number | null;
      description: string;
    }) => {
      const res = await fetch(`/api/activities/${params.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        syncedToIcu?: boolean;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error || "保存失败");
      }
      return json;
    },
    onSuccess: (res) => {
      setSaveError(null);
      setEditOpen(false);
      setSaveToast(
        res.syncedToIcu
          ? "已实时同步更新至 Intervals.icu"
          : "已保存至本地记录"
      );
      window.setTimeout(() => setSaveToast(null), 3500);
      qc.invalidateQueries({ queryKey: ["activity-detail", params.id] });
      qc.invalidateQueries({ queryKey: ["activities"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      qc.invalidateQueries({ queryKey: ["calendar"] });
      qc.invalidateQueries({ queryKey: ["annual-report"] });
    },
    onError: (err) => {
      setSaveError(err instanceof Error ? err.message : "保存失败，请重试");
    },
  });

  const openEditModal = () => {
    if (!data?.activity) return;
    setEditName(data.activity.name);
    setEditFeel(data.icuMetrics?.feel ?? null);
    setEditRpe(data.icuMetrics?.rpe ?? null);
    setEditDesc(data.icuMetrics?.description ?? "");
    setSaveError(null);
    setEditOpen(true);
  };

  const act = data?.activity;
  const workout = data?.matchedWorkout;
  const m = data?.icuMetrics;
  const intervals = data?.intervals ?? [];

  // Track 1: Power + 30s Rolling Avg Power + Heart Rate (Zoomable)
  const powerHrChartOption = useMemo(() => {
    const streams = act?.streams ?? [];
    if (streams.length === 0) return null;
    const xLabels = streams.map((p) => formatClock(p.t));
    const hasPower = streams.some((p) => p.power !== null);

    // 5-point moving average (~30s smoothed power)
    const smoothPower = streams.map((_, idx) => {
      const slice = streams.slice(Math.max(0, idx - 2), idx + 3);
      const vals = slice
        .map((s) => s.power)
        .filter((v): v is number => v !== null);
      return vals.length > 0
        ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length)
        : null;
    });

    return {
      backgroundColor: "transparent",
      tooltip: {
        trigger: "axis",
        backgroundColor: "#0f172a",
        borderColor: "#334155",
        textStyle: { color: "#e2e8f0", fontSize: 12 },
      },
      legend: { top: 0, textStyle: { color: "#94a3b8", fontSize: 11 } },
      dataZoom: [
        { type: "inside", start: 0, end: 100 },
        {
          type: "slider",
          height: 18,
          bottom: 4,
          borderColor: "#1e293b",
          fillerColor: "rgba(168,85,247,0.18)",
          textStyle: { color: "#94a3b8" },
        },
      ],
      grid: { left: 44, right: 44, top: 34, bottom: 46 },
      xAxis: {
        type: "category",
        data: xLabels,
        axisLine: { lineStyle: { color: "#334155" } },
        axisLabel: { color: "#94a3b8", fontSize: 11 },
      },
      yAxis: [
        {
          type: "value",
          name: hasPower ? "功率 (W)" : "速度 (km/h)",
          splitLine: { lineStyle: { color: "rgba(148,163,184,0.08)" } },
          axisLabel: { color: "#94a3b8", fontSize: 11 },
        },
        {
          type: "value",
          name: "心率 (bpm)",
          min: (v: { min: number }) => Math.max(70, Math.floor(v.min - 10)),
          max: (v: { max: number }) => Math.ceil(v.max + 6),
          splitLine: { show: false },
          axisLabel: { color: "#94a3b8", fontSize: 11 },
        },
      ],
      series: [
        ...(hasPower
          ? [
              {
                name: "瞬时功率 (W)",
                type: "line",
                showSymbol: false,
                data: streams.map((p) => p.power),
                lineStyle: { color: "rgba(168,85,247,0.45)", width: 1 },
                areaStyle: { color: "rgba(168,85,247,0.12)" },
              },
              {
                name: "平滑功率 (W)",
                type: "line",
                smooth: true,
                showSymbol: false,
                data: smoothPower,
                lineStyle: { color: "#a855f7", width: 2.2 },
              },
            ]
          : [
              {
                name: "速度 (km/h)",
                type: "line",
                smooth: true,
                showSymbol: false,
                data: streams.map((p) =>
                  p.speedMps !== null
                    ? Math.round(p.speedMps * 3.6 * 10) / 10
                    : null
                ),
                lineStyle: { color: "#06b6d4", width: 2 },
                areaStyle: { color: "rgba(6,182,212,0.12)" },
              },
            ]),
        {
          name: "心率 (bpm)",
          type: "line",
          yAxisIndex: 1,
          smooth: true,
          showSymbol: false,
          data: streams.map((p) => p.hr),
          lineStyle: { color: "#f43f5e", width: 2 },
        },
      ],
    };
  }, [act]);

  // Track 2: Speed + Cadence + Altitude Profile
  const speedAltChartOption = useMemo(() => {
    const streams = act?.streams ?? [];
    if (streams.length === 0) return null;
    const xLabels = streams.map((p) => formatClock(p.t));

    return {
      backgroundColor: "transparent",
      tooltip: {
        trigger: "axis",
        backgroundColor: "#0f172a",
        borderColor: "#334155",
        textStyle: { color: "#e2e8f0", fontSize: 12 },
      },
      legend: { top: 0, textStyle: { color: "#94a3b8", fontSize: 11 } },
      grid: { left: 44, right: 44, top: 32, bottom: 26 },
      xAxis: {
        type: "category",
        data: xLabels,
        axisLine: { lineStyle: { color: "#334155" } },
        axisLabel: { color: "#94a3b8", fontSize: 11 },
      },
      yAxis: [
        {
          type: "value",
          name: "速度 / 踏频",
          splitLine: { lineStyle: { color: "rgba(148,163,184,0.08)" } },
          axisLabel: { color: "#94a3b8", fontSize: 11 },
        },
        {
          type: "value",
          name: "海拔 (m)",
          splitLine: { show: false },
          axisLabel: { color: "#94a3b8", fontSize: 11 },
        },
      ],
      series: [
        {
          name: "海拔 (m)",
          type: "line",
          yAxisIndex: 1,
          smooth: true,
          showSymbol: false,
          data: streams.map((p) => p.altitude),
          lineStyle: { color: "#64748b", width: 1.5 },
          areaStyle: { color: "rgba(100,116,139,0.22)" },
        },
        {
          name: "速度 (km/h)",
          type: "line",
          smooth: true,
          showSymbol: false,
          data: streams.map((p) =>
            p.speedMps !== null ? Math.round(p.speedMps * 3.6 * 10) / 10 : null
          ),
          lineStyle: { color: "#06b6d4", width: 2 },
        },
        {
          name: "踏频 / 步频",
          type: "line",
          smooth: true,
          showSymbol: false,
          data: streams.map((p) => p.cadence),
          lineStyle: { color: "#f59e0b", width: 1.6 },
        },
      ],
    };
  }, [act]);

  // Power Zones Chart
  const powerZoneOption = useMemo(() => {
    const zones = data?.powerZonesLabeled ?? [];
    if (zones.length === 0) return null;
    const totalSec = zones
      .filter((z) => z.id !== "SS")
      .reduce((s, z) => s + z.secs, 0);
    const colors: Record<string, string> = {
      Z1: "#64748b",
      Z2: "#06b6d4",
      Z3: "#10b981",
      Z4: "#f59e0b",
      Z5: "#f97316",
      Z6: "#f43f5e",
      Z7: "#a855f7",
      SS: "#eab308",
    };

    return {
      backgroundColor: "transparent",
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        backgroundColor: "#0f172a",
        borderColor: "#334155",
        textStyle: { color: "#e2e8f0", fontSize: 12 },
      },
      grid: { left: 46, right: 68, top: 10, bottom: 24 },
      xAxis: {
        type: "value",
        name: "分钟",
        splitLine: { lineStyle: { color: "rgba(148,163,184,0.08)" } },
        axisLabel: { color: "#94a3b8", fontSize: 11 },
      },
      yAxis: {
        type: "category",
        data: zones.map((z) => z.id),
        axisLine: { lineStyle: { color: "#334155" } },
        axisLabel: { color: "#cbd5e1", fontSize: 11 },
      },
      series: [
        {
          type: "bar",
          barMaxWidth: 16,
          label: {
            show: true,
            position: "right",
            color: "#94a3b8",
            fontSize: 11,
            formatter: (p: { dataIndex: number; value: number }) => {
              const sec = zones[p.dataIndex]?.secs ?? 0;
              const pct = totalSec > 0 ? Math.round((sec / totalSec) * 100) : 0;
              return `${p.value}m (${pct}%)`;
            },
          },
          data: zones.map((z) => ({
            value: Math.round((z.secs / 60) * 10) / 10,
            itemStyle: {
              color: colors[z.id] ?? "#38bdf8",
              borderRadius: [0, 4, 4, 0],
            },
          })),
        },
      ],
    };
  }, [data]);

  // HR Zones Chart
  const hrZoneOption = useMemo(() => {
    const hrs = act?.hrZonesSec ?? [];
    if (hrs.length === 0) return null;
    const totalSec = hrs.reduce((s, n) => s + n, 0);
    const palette = [
      "#64748b",
      "#06b6d4",
      "#10b981",
      "#eab308",
      "#f97316",
      "#f43f5e",
      "#a855f7",
    ];
    return {
      backgroundColor: "transparent",
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        backgroundColor: "#0f172a",
        borderColor: "#334155",
        textStyle: { color: "#e2e8f0", fontSize: 12 },
      },
      grid: { left: 46, right: 68, top: 10, bottom: 24 },
      xAxis: {
        type: "value",
        name: "分钟",
        splitLine: { lineStyle: { color: "rgba(148,163,184,0.08)" } },
        axisLabel: { color: "#94a3b8", fontSize: 11 },
      },
      yAxis: {
        type: "category",
        data: hrs.map((_, i) => `Z${i + 1}`),
        axisLine: { lineStyle: { color: "#334155" } },
        axisLabel: { color: "#cbd5e1", fontSize: 11 },
      },
      series: [
        {
          type: "bar",
          barMaxWidth: 16,
          label: {
            show: true,
            position: "right",
            color: "#94a3b8",
            fontSize: 11,
            formatter: (p: { dataIndex: number; value: number }) => {
              const sec = hrs[p.dataIndex] ?? 0;
              const pct = totalSec > 0 ? Math.round((sec / totalSec) * 100) : 0;
              return `${p.value}m (${pct}%)`;
            },
          },
          data: hrs.map((sec, i) => ({
            value: Math.round((sec / 60) * 10) / 10,
            itemStyle: {
              color: palette[i % palette.length],
              borderRadius: [0, 4, 4, 0],
            },
          })),
        },
      ],
    };
  }, [act]);

  if (isLoading || !act) {
    return (
      <div className="space-y-4">
        <div className="h-20 animate-pulse rounded-2xl bg-slate-900/80" />
        <div className="grid grid-cols-3 gap-3 lg:grid-cols-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-xl bg-slate-900/80" />
          ))}
        </div>
        <div className="h-80 animate-pulse rounded-2xl bg-slate-900/80" />
      </div>
    );
  }

  const sportMeta = getSportMeta(act.sportType);
  const visibleIntervals = onlyWorkIntervals
    ? intervals.filter((iv) => iv.type === "WORK")
    : intervals;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            href="/activities"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700 hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-semibold text-white">{act.name}</h1>
              <span
                className={`rounded-md border px-2 py-0.5 text-[11px] ${sportMeta.bg} ${sportMeta.color}`}
              >
                {sportMeta.label}
              </span>
              <span className="rounded-full border border-violet-500/30 bg-violet-500/10 px-2.5 py-0.5 text-[11px] text-violet-300">
                Intervals.icu · {act.icuActivityId ?? act.id}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-400">
              {act.date} · 活动当时 FTP {m?.ftpAtActivity ?? "--"}W
              {m?.avgTemp !== null && m?.avgTemp !== undefined
                ? ` · 气温 ${m.avgTemp.toFixed(1)}°C`
                : ""}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={openEditModal}
            className="theme-btn-primary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition"
          >
            <Pencil className="h-3.5 w-3.5" />
            编辑 ICU 信息
          </button>
          <button
            onClick={() => setRefreshTick((t) => t + 1)}
            disabled={isFetching}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-card)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`}
            />
            从 ICU 刷新曲线与间歇
          </button>
        </div>
      </div>

      {saveToast && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-600/25 bg-emerald-500/12 px-4 py-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
          <Check className="h-4 w-4 shrink-0" />
          {saveToast}
        </div>
      )}

      {/* Subjective Feel / RPE / Training Notes Strip */}
      {(m?.feel || m?.rpe || m?.description) && (
        <div className="glass-card flex flex-wrap items-start justify-between gap-3 rounded-2xl p-4 text-xs">
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <MessageSquareText className="h-3.5 w-3.5 text-[var(--accent-soft-text)]" />
              <span className="font-semibold text-[var(--text-primary)]">
                ICU 主观感受与训练笔记
              </span>
              {m?.feel !== null && m?.feel !== undefined && (
                <span className="rounded-full border border-emerald-600/25 bg-emerald-500/12 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                  感受{" "}
                  {FEEL_OPTIONS.find((f) => f.value === m.feel)?.label ??
                    `${m.feel}/5`}
                </span>
              )}
              {m?.rpe !== null && m?.rpe !== undefined && (
                <span className="rounded-full border border-amber-600/25 bg-amber-500/12 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300 tabular-nums">
                  RPE {m.rpe} / 10
                </span>
              )}
            </div>
            {m?.description && (
              <p className="whitespace-pre-wrap leading-relaxed text-[var(--text-secondary)]">
                {m.description}
              </p>
            )}
          </div>
          <button
            onClick={openEditModal}
            className="shrink-0 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-inset)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-muted)] transition hover:text-[var(--text-primary)]"
          >
            修改
          </button>
        </div>
      )}

      {/* Edit ICU Activity Info Modal */}
      {editOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
          onClick={() => !updateMutation.isPending && setEditOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-card)] p-5 shadow-2xl sm:p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between border-b border-[var(--border-hairline)] pb-3">
              <div>
                <h2 className="text-base font-bold text-[var(--text-primary)]">
                  编辑 Intervals.icu 活动信息
                </h2>
                <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                  保存后将实时同步至 Intervals.icu 云端与本地看板
                </p>
              </div>
              <button
                onClick={() => setEditOpen(false)}
                disabled={updateMutation.isPending}
                className="flex h-8 w-8 items-center justify-center rounded-xl text-[var(--text-muted)] transition hover:bg-[var(--surface-inset)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 text-xs">
              {/* Activity Name */}
              <div>
                <label className="mb-1.5 block font-semibold text-[var(--text-secondary)]">
                  活动名称
                </label>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  placeholder="输入本次训练名称"
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-inset)] px-3.5 py-2.5 text-sm font-medium text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                />
              </div>

              {/* Feel 1-5 */}
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="font-semibold text-[var(--text-secondary)]">
                    主观感受（Feel 1–5）
                  </label>
                  {editFeel !== null && (
                    <button
                      type="button"
                      onClick={() => setEditFeel(null)}
                      className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      清除
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-5 gap-1.5">
                  {FEEL_OPTIONS.map((opt) => {
                    const active = editFeel === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() =>
                          setEditFeel((prev) =>
                            prev === opt.value ? null : opt.value
                          )
                        }
                        className={`rounded-xl border px-2 py-2 text-center text-[11px] font-semibold transition ${
                          active
                            ? opt.activeCls
                            : "border-[var(--border-hairline)] bg-[var(--surface-inset)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* RPE 1-10 */}
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="font-semibold text-[var(--text-secondary)]">
                    主观疲劳度（RPE 1–10）
                  </label>
                  {editRpe !== null && (
                    <button
                      type="button"
                      onClick={() => setEditRpe(null)}
                      className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      清除
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-10 gap-1">
                  {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => {
                    const active = editRpe === n;
                    const activeTone =
                      n <= 3
                        ? "border-emerald-600/40 bg-emerald-500/18 text-emerald-700 dark:text-emerald-300"
                        : n <= 6
                          ? "border-sky-600/40 bg-sky-500/18 text-sky-700 dark:text-sky-300"
                          : n <= 8
                            ? "border-amber-600/40 bg-amber-500/18 text-amber-800 dark:text-amber-300"
                            : "border-rose-600/40 bg-rose-500/18 text-rose-700 dark:text-rose-300";
                    return (
                      <button
                        key={n}
                        type="button"
                        onClick={() =>
                          setEditRpe((prev) => (prev === n ? null : n))
                        }
                        className={`rounded-lg border py-1.5 text-center font-bold tabular-nums transition ${
                          active
                            ? activeTone
                            : "border-[var(--border-hairline)] bg-[var(--surface-inset)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        {n}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Description / Notes */}
              <div>
                <label className="mb-1.5 block font-semibold text-[var(--text-secondary)]">
                  训练笔记 / 备注
                </label>
                <textarea
                  rows={4}
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  placeholder="记录本次骑行体感、风向、补给策略或间歇执行情况..."
                  className="w-full resize-none rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-inset)] px-3.5 py-2.5 text-xs leading-relaxed text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                />
              </div>

              {saveError && (
                <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-300">
                  {saveError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditOpen(false)}
                  disabled={updateMutation.isPending}
                  className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-inset)] px-4 py-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={updateMutation.isPending || !editName.trim()}
                  onClick={() =>
                    updateMutation.mutate({
                      name: editName.trim(),
                      feel: editFeel,
                      rpe: editRpe,
                      description: editDesc,
                    })
                  }
                  className="theme-btn-primary inline-flex items-center gap-1.5 rounded-xl px-5 py-2 text-xs font-semibold transition disabled:opacity-50"
                >
                  {updateMutation.isPending ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Check className="h-3.5 w-3.5" />
                  )}
                  {updateMutation.isPending ? "正在同步..." : "保存到 Intervals.icu"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Matched Planned Workout Banner */}
      {workout && (
        <div className="rounded-xl border border-violet-500/30 bg-violet-500/10 p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-semibold text-violet-200">
              对应计划课表：{workout.name}
            </div>
            <div className="font-semibold text-emerald-300 tabular-nums">
              负荷达成率 {act.compliancePct ?? 100}%（实际{" "}
              {act.icuLoadTss ?? "--"} / 计划 {workout.plannedLoadTss} TSS）
            </div>
          </div>
          {workout.descriptionDsl && (
            <pre className="mt-2 whitespace-pre-wrap rounded-lg bg-slate-950/60 p-2.5 font-mono text-[11px] text-slate-300">
              {workout.descriptionDsl}
            </pre>
          )}
        </div>
      )}

      {/* Tier 1: Primary 6 Hero Telemetry Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <div className="rounded-xl border border-slate-800/90 bg-[#0e1525] p-4">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>时长 / 距离</span>
            <Timer className="h-3.5 w-3.5 text-cyan-400" />
          </div>
          <div className="mt-1.5 text-lg font-bold text-white tabular-nums">
            {formatDuration(act.durationSec)}
          </div>
          <div className="text-[11px] text-slate-400 tabular-nums">
            {formatDistanceKm(act.distanceM)} · 爬升 {act.elevationGainM ?? 0}m
          </div>
        </div>

        <div className="rounded-xl border border-slate-800/90 bg-[#0e1525] p-4">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>训练负荷 / IF</span>
            <Flame className="h-3.5 w-3.5 text-violet-400" />
          </div>
          <div className="mt-1.5 text-lg font-bold text-violet-300 tabular-nums">
            {act.icuLoadTss ?? "--"}
            <span className="ml-1 text-xs font-normal text-slate-400">TSS</span>
          </div>
          <div className="text-[11px] text-slate-400 tabular-nums">
            强度 IF {act.intensityFactor?.toFixed(2) ?? "--"} · TRIMP{" "}
            {m?.trimp ?? "--"}
          </div>
        </div>

        <div className="rounded-xl border border-slate-800/90 bg-[#0e1525] p-4">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>标准化功率 (NP)</span>
            <Zap className="h-3.5 w-3.5 text-amber-400" />
          </div>
          <div className="mt-1.5 text-lg font-bold text-amber-300 tabular-nums">
            {act.normalizedPower ? `${act.normalizedPower}W` : "--"}
          </div>
          <div className="text-[11px] text-slate-400 tabular-nums">
            均功 {act.avgPower ?? "--"}W · 峰值 {m?.maxPower ?? "--"}W
          </div>
        </div>

        <div className="rounded-xl border border-slate-800/90 bg-[#0e1525] p-4">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>心率 (均 / 最大)</span>
            <HeartPulse className="h-3.5 w-3.5 text-rose-400" />
          </div>
          <div className="mt-1.5 text-lg font-bold text-rose-300 tabular-nums">
            {act.avgHr ?? "--"}
            <span className="ml-0.5 text-xs font-normal text-slate-400">
              bpm
            </span>
          </div>
          <div className="text-[11px] text-slate-400 tabular-nums">
            最大 {act.maxHr ?? "--"} bpm
          </div>
        </div>

        <div className="rounded-xl border border-slate-800/90 bg-[#0e1525] p-4">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>效率因子 EF / VI</span>
            <TrendingUp className="h-3.5 w-3.5 text-emerald-400" />
          </div>
          <div className="mt-1.5 text-lg font-bold text-emerald-300 tabular-nums">
            {m?.efficiencyFactor ? m.efficiencyFactor.toFixed(2) : "--"}
          </div>
          <div className="text-[11px] text-slate-400 tabular-nums">
            波动指数 VI{" "}
            {m?.variabilityIndex ? m.variabilityIndex.toFixed(2) : "--"}
          </div>
        </div>

        <div className="rounded-xl border border-slate-800/90 bg-[#0e1525] p-4">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>做功 / 有氧解耦</span>
            <Gauge className="h-3.5 w-3.5 text-sky-400" />
          </div>
          <div className="mt-1.5 text-lg font-bold text-sky-300 tabular-nums">
            {m?.workKj ? `${Math.round(m.workKj)} kJ` : `${act.calories ?? "--"} kcal`}
          </div>
          <div className="text-[11px] text-slate-400 tabular-nums">
            解耦{" "}
            {act.decouplingPct !== null
              ? `${act.decouplingPct > 0 ? "+" : ""}${act.decouplingPct.toFixed(1)}%`
              : "--"}
          </div>
        </div>
      </div>

      {/* Tier 2: Secondary Telemetry Strip */}
      <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-slate-800/80 bg-slate-900/40 px-4 py-3 text-xs sm:grid-cols-3 lg:grid-cols-6">
        <div>
          <span className="text-slate-500">均速 / 极速</span>
          <div className="mt-0.5 font-medium text-slate-200 tabular-nums">
            {act.sportType === "Run"
              ? formatPace(act.avgSpeedMps)
              : formatSpeedKmh(act.avgSpeedMps)}
            {m?.maxSpeedMps ? ` / ${formatSpeedKmh(m.maxSpeedMps)}` : ""}
          </div>
        </div>
        <div>
          <span className="text-slate-500">平均踏频 / 步频</span>
          <div className="mt-0.5 font-medium text-slate-200 tabular-nums">
            {act.avgCadence ? `${Math.round(act.avgCadence)} rpm` : "--"}
          </div>
        </div>
        <div>
          <span className="text-slate-500">左右腿平衡 (L / R)</span>
          <div className="mt-0.5 font-medium text-slate-200 tabular-nums">
            {m?.lrBalance !== null && m?.lrBalance !== undefined
              ? `${m.lrBalance.toFixed(1)}% / ${(100 - m.lrBalance).toFixed(1)}%`
              : "--"}
          </div>
        </div>
        <div>
          <span className="text-slate-500">极化指数 (PI)</span>
          <div className="mt-0.5 font-medium text-slate-200 tabular-nums">
            {m?.polarizationIndex !== null && m?.polarizationIndex !== undefined
              ? m.polarizationIndex.toFixed(2)
              : "--"}
          </div>
        </div>
        <div>
          <span className="text-slate-500">卡路里消耗</span>
          <div className="mt-0.5 font-medium text-slate-200 tabular-nums">
            {act.calories ? `${act.calories} kcal` : "--"}
          </div>
        </div>
        <div>
          <span className="text-slate-500">主观 RPE / Feel</span>
          <div className="mt-0.5 font-medium text-slate-200 tabular-nums">
            RPE {m?.rpe ?? "--"} · Feel {m?.feel ?? "--"}
          </div>
        </div>
      </div>

      {/* Track 1: Power + Heart Rate Zoomable Stream */}
      <section className="rounded-2xl border border-slate-800/90 bg-[#0e1525] p-5">
        <div className="mb-2 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-white">
              功率与心率时间轴（支持缩放拖拽）
            </h2>
            <p className="text-xs text-slate-400">
              来自 Intervals.icu 原始秒级流数据（已降采样至 {act.streams.length}{" "}
              个平滑点）
            </p>
          </div>
        </div>
        {powerHrChartOption ? (
          <EChartBox option={powerHrChartOption} height={310} />
        ) : (
          <div className="flex h-40 items-center justify-center rounded-xl border border-dashed border-slate-800 text-xs text-slate-500">
            暂无曲线流数据
          </div>
        )}
      </section>

      {/* Track 2: Speed + Cadence + Altitude Profile */}
      {speedAltChartOption && (
        <section className="rounded-2xl border border-slate-800/90 bg-[#0e1525] p-5">
          <h2 className="mb-1 text-sm font-semibold text-white">
            速度 × 踏频 × 海拔剖面
          </h2>
          <p className="mb-2 text-xs text-slate-400">
            结合地形起伏观察输出节奏与踏频稳定性
          </p>
          <EChartBox option={speedAltChartOption} height={240} />
        </section>
      )}

      {/* Dual Zone Distributions: Power Zones + HR Zones */}
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-800/90 bg-[#0e1525] p-5">
          <h2 className="mb-2 text-sm font-semibold text-white">
            功率区间分布（Z1–Z7 & Sweet Spot）
          </h2>
          {powerZoneOption ? (
            <EChartBox option={powerZoneOption} height={260} />
          ) : (
            <div className="flex h-40 items-center justify-center text-xs text-slate-500">
              本次活动无功率区间数据
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-slate-800/90 bg-[#0e1525] p-5">
          <h2 className="mb-2 text-sm font-semibold text-white">
            心率区间分布（Z1–Z7）
          </h2>
          {hrZoneOption ? (
            <EChartBox option={hrZoneOption} height={260} />
          ) : (
            <div className="flex h-40 items-center justify-center text-xs text-slate-500">
              本次活动无心率区间数据
            </div>
          )}
        </section>
      </div>

      {/* ICU Detected Intervals Table */}
      <section className="rounded-2xl border border-slate-800/90 bg-[#0e1525] p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-white">
              间歇与分段分析（Intervals.icu 自动识别 · 共 {intervals.length} 段）
            </h2>
            <p className="text-xs text-slate-400">
              高亮展示主课间歇（WORK）与恢复段（RECOVERY）的功率、心率、左右平衡与负荷
            </p>
          </div>
          <label className="flex cursor-pointer items-center gap-1.5 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={onlyWorkIntervals}
              onChange={(e) => setOnlyWorkIntervals(e.target.checked)}
              className="rounded border-slate-600 bg-slate-800 accent-violet-500"
            />
            仅看主课间歇 (WORK)
          </label>
        </div>

        {visibleIntervals.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="pb-2.5">#</th>
                  <th className="pb-2.5">类型</th>
                  <th className="pb-2.5">时长 / 距离</th>
                  <th className="pb-2.5">均功 / NP</th>
                  <th className="pb-2.5">W/kg · %FTP</th>
                  <th className="pb-2.5">区间</th>
                  <th className="pb-2.5">心率 (均/最大)</th>
                  <th className="pb-2.5">踏频</th>
                  <th className="pb-2.5">左右平衡</th>
                  <th className="pb-2.5">Load</th>
                  <th className="pb-2.5 text-right">解耦率</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 tabular-nums">
                {visibleIntervals.map((iv, idx) => {
                  const isWork = iv.type === "WORK";
                  return (
                    <tr
                      key={iv.id ?? idx}
                      className={
                        isWork ? "bg-violet-500/5 hover:bg-violet-500/10" : "hover:bg-slate-800/30"
                      }
                    >
                      <td className="py-2.5 text-slate-400">#{idx + 1}</td>
                      <td className="py-2.5">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                            isWork
                              ? "bg-violet-500/20 text-violet-300"
                              : "bg-slate-800 text-slate-400"
                          }`}
                        >
                          {iv.label || (isWork ? "WORK" : "RECOVERY")}
                        </span>
                      </td>
                      <td className="py-2.5 text-slate-200">
                        {formatDuration(iv.moving_time ?? iv.elapsed_time)}
                        {iv.distance ? (
                          <span className="ml-1 text-slate-500">
                            · {formatDistanceKm(iv.distance)}
                          </span>
                        ) : null}
                      </td>
                      <td className="py-2.5">
                        <span className="font-semibold text-amber-300">
                          {iv.average_watts ? `${Math.round(iv.average_watts)}W` : "--"}
                        </span>
                        {iv.weighted_average_watts ? (
                          <span className="ml-1 text-slate-400">
                            / {Math.round(iv.weighted_average_watts)}W
                          </span>
                        ) : null}
                      </td>
                      <td className="py-2.5 text-slate-300">
                        {iv.average_watts_kg
                          ? `${iv.average_watts_kg.toFixed(2)}`
                          : "--"}
                        {iv.intensity ? (
                          <span className="ml-1 text-cyan-300">
                            · {Math.round(iv.intensity)}%
                          </span>
                        ) : null}
                      </td>
                      <td className="py-2.5 text-slate-300">
                        {iv.zone ? `Z${iv.zone}` : "--"}
                      </td>
                      <td className="py-2.5 text-rose-300">
                        {iv.average_heartrate
                          ? Math.round(iv.average_heartrate)
                          : "--"}
                        {iv.max_heartrate
                          ? ` / ${Math.round(iv.max_heartrate)}`
                          : ""}
                      </td>
                      <td className="py-2.5 text-slate-300">
                        {iv.average_cadence
                          ? `${Math.round(iv.average_cadence)}`
                          : "--"}
                      </td>
                      <td className="py-2.5 text-slate-300">
                        {iv.avg_lr_balance
                          ? `${iv.avg_lr_balance.toFixed(0)}/${(100 - iv.avg_lr_balance).toFixed(0)}`
                          : "--"}
                      </td>
                      <td className="py-2.5 font-medium text-violet-300">
                        {iv.training_load ? Math.round(iv.training_load) : "--"}
                      </td>
                      <td className="py-2.5 text-right text-slate-300">
                        {iv.decoupling !== null && iv.decoupling !== undefined
                          ? `${iv.decoupling > 0 ? "+" : ""}${iv.decoupling.toFixed(1)}%`
                          : "--"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="text-xs text-slate-500">暂无间歇分段数据</div>
        )}
      </section>

      {/* Collapsible Raw ICU JSON Drawer */}
      <section className="rounded-2xl border border-slate-800/90 bg-[#0e1525]">
        <button
          onClick={() => setShowRaw((v) => !v)}
          className="flex w-full items-center justify-between px-5 py-3.5 text-xs font-medium text-slate-300 hover:text-white"
        >
          <span className="inline-flex items-center gap-2">
            <Code2 className="h-4 w-4 text-violet-400" />
            Intervals.icu 原始字段快照
          </span>
          {showRaw ? (
            <ChevronUp className="h-4 w-4" />
          ) : (
            <ChevronDown className="h-4 w-4" />
          )}
        </button>
        {showRaw && (
          <div className="border-t border-slate-800 p-5">
            <pre className="max-h-72 overflow-auto rounded-xl bg-slate-950 p-3 font-mono text-[11px] text-slate-300">
              {JSON.stringify(act.rawIcu, null, 2) || "null"}
            </pre>
          </div>
        )}
      </section>
    </div>
  );
}
