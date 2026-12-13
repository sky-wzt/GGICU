"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type {
  UnifiedActivity,
  UnifiedDailyWellness,
  UnifiedPlannedWorkout,
} from "@/shared/schemas/domain";
import { formatDistanceKm, formatDuration } from "@/lib/format";

interface CalendarResponse {
  month: string;
  weeks: Array<{
    weekStart: string;
    days: Array<{
      date: string;
      inMonth: boolean;
      wellness: UnifiedDailyWellness | null;
      workouts: UnifiedPlannedWorkout[];
      activities: UnifiedActivity[];
    }>;
    summary: {
      plannedLoad: number;
      actualLoad: number;
      totalDurationSec: number;
      totalDistanceM: number;
      endCtl: number | null;
      endTsb: number | null;
    };
  }>;
}

function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

export default function CalendarPage() {
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));

  const { data, isLoading } = useQuery<CalendarResponse>({
    queryKey: ["calendar", month],
    queryFn: () => fetch(`/api/calendar?month=${month}`).then((r) => r.json()),
  });

  const weekdays = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold tracking-tight text-[var(--text-primary)]">
            训练日历与课表对照
          </h1>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            虚线卡片为 Intervals.icu 计划课表，实色卡片为已完成的实测活动，右上角圆点表示 Garmin 每日恢复状态
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setMonth((m) => shiftMonth(m, -1))}
            aria-label="上一月"
            className="glass-card flex h-9 w-9 items-center justify-center rounded-xl text-[var(--text-secondary)] transition hover:border-[var(--border-hover)]"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="min-w-24 text-center text-sm font-bold text-[var(--text-primary)] tabular-nums">
            {month}
          </span>
          <button
            onClick={() => setMonth((m) => shiftMonth(m, 1))}
            aria-label="下一月"
            className="glass-card flex h-9 w-9 items-center justify-center rounded-xl text-[var(--text-secondary)] transition hover:border-[var(--border-hover)]"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* High-Contrast Legend */}
      <div className="flex flex-wrap items-center gap-4 text-[11px] text-[var(--text-muted)]">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded border border-[#4f850d]/40 bg-[#eaf3dc] dark:border-[#7cc225]/50 dark:bg-[#7cc225]/25" />
          实测活动
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded border border-dashed border-violet-500/70 bg-violet-100 dark:border-violet-400/60 dark:bg-violet-500/20" />
          计划课表
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-emerald-500" /> 恢复良好
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-amber-500" /> 中等负荷
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-rose-500" /> 建议休整
        </span>
      </div>

      {isLoading ? (
        <div className="glass-card h-[560px] animate-pulse rounded-2xl" />
      ) : (
        <div className="glass-card overflow-x-auto rounded-2xl">
          <div className="min-w-[980px]">
            {/* Header Row */}
            <div className="grid grid-cols-8 border-b border-[var(--border-hairline)] bg-[var(--surface-inset)] text-xs font-semibold text-[var(--text-secondary)]">
              {weekdays.map((w) => (
                <div key={w} className="px-3 py-3 text-center">
                  {w}
                </div>
              ))}
              <div className="border-l border-[var(--border-hairline)] px-3 py-3 text-center text-[var(--accent-soft-text)]">
                周负荷汇总
              </div>
            </div>

            {/* Weeks */}
            <div className="divide-y divide-[var(--border-hairline)]">
              {(data?.weeks ?? []).map((week) => {
                const ratio =
                  week.summary.plannedLoad > 0
                    ? Math.min(
                        130,
                        Math.round(
                          (week.summary.actualLoad / week.summary.plannedLoad) *
                            100
                        )
                      )
                    : 0;
                return (
                  <div
                    key={week.weekStart}
                    className="grid grid-cols-8 divide-x divide-[var(--border-hairline)]"
                  >
                    {week.days.map((day) => {
                      const readiness = day.wellness?.trainingReadiness;
                      const dotColor =
                        readiness === null || readiness === undefined
                          ? "bg-stone-300 dark:bg-stone-600"
                          : readiness >= 70
                            ? "bg-emerald-500"
                            : readiness >= 50
                              ? "bg-amber-500"
                              : "bg-rose-500";

                      const isToday =
                        day.date === new Date().toISOString().slice(0, 10);

                      return (
                        <div
                          key={day.date}
                          className={`min-h-[132px] p-2.5 transition ${
                            isToday
                              ? "bg-[var(--accent-soft)]/55 ring-2 ring-inset ring-[var(--accent)]/60"
                              : day.inMonth
                                ? "bg-transparent hover:bg-black/[0.02] dark:hover:bg-white/[0.025]"
                                : "bg-black/[0.03] dark:bg-black/25"
                          }`}
                        >
                          <div className="mb-2 flex items-center justify-between text-[11px]">
                            <span className="flex items-center gap-1.5 font-semibold tabular-nums">
                              <span
                                className={
                                  isToday
                                    ? "font-bold text-[var(--accent-soft-text)]"
                                    : day.inMonth
                                      ? "text-[var(--text-secondary)]"
                                      : "text-[var(--text-muted)] opacity-60"
                                }
                              >
                                {day.date.slice(8)}
                              </span>
                              {isToday && (
                                <span className="theme-btn-primary rounded-md px-1.5 py-0.5 text-[9px] font-bold">
                                  今天
                                </span>
                              )}
                            </span>
                            {day.wellness && (
                              <span
                                title={`Garmin 准备度 ${readiness ?? "--"} · BB ${day.wellness.bodyBatteryHigh ?? "--"} · HRV ${day.wellness.hrvMs ?? "--"}ms`}
                                className="flex items-center gap-1 text-[10px] font-medium text-[var(--text-muted)] tabular-nums"
                              >
                                <span
                                  className={`h-2 w-2 rounded-full ${dotColor}`}
                                />
                                {day.wellness.hrvMs
                                  ? `${Math.round(day.wellness.hrvMs)}`
                                  : ""}
                              </span>
                            )}
                          </div>

                          <div className="space-y-1.5">
                            {/* Planned Workouts — High Contrast Dashed Violet */}
                            {day.workouts.map((wk) => (
                              <div
                                key={wk.id}
                                className="rounded-lg border border-dashed border-violet-500/60 bg-violet-50 px-2 py-1.5 text-[10.5px] dark:border-violet-400/50 dark:bg-violet-950/55"
                              >
                                <div className="truncate font-semibold text-violet-950 dark:text-violet-100">
                                  {wk.name}
                                </div>
                                <div className="mt-0.5 flex items-center justify-between font-medium text-violet-700 tabular-nums dark:text-violet-300">
                                  <span>计划 {wk.plannedLoadTss} TSS</span>
                                  <span>
                                    {wk.status === "MISSED"
                                      ? "未完成"
                                      : wk.compliancePct
                                        ? `${wk.compliancePct}%`
                                        : "待执行"}
                                  </span>
                                </div>
                              </div>
                            ))}

                            {/* Actual Merged Activities — High Contrast Komoot Moss Green */}
                            {day.activities.map((act) => (
                              <Link
                                key={act.id}
                                href={`/activities/${act.id}`}
                                className="block rounded-lg border border-[#4f850d]/35 bg-[#eaf3dc] px-2 py-1.5 text-[10.5px] transition hover:border-[#4f850d]/65 hover:bg-[#dfeccb] dark:border-[#7cc225]/40 dark:bg-[#7cc225]/18 dark:hover:bg-[#7cc225]/28"
                              >
                                <div className="truncate font-semibold text-[#1c2218] dark:text-[#f1f4ee]">
                                  {act.name}
                                </div>
                                <div className="mt-0.5 flex items-center justify-between font-medium text-[#396306] tabular-nums dark:text-[#b2eb68]">
                                  <span>
                                    {act.icuLoadTss ?? act.garminLoad ?? "--"}{" "}
                                    TSS
                                  </span>
                                  <span>{formatDuration(act.durationSec)}</span>
                                </div>
                              </Link>
                            ))}
                          </div>
                        </div>
                      );
                    })}

                    {/* Weekly Summary Column */}
                    <div className="flex flex-col justify-between bg-[var(--surface-inset)] p-3 text-[11px]">
                      <div>
                        <div className="flex items-center justify-between text-[var(--text-muted)]">
                          <span>实际 / 计划</span>
                          <span className="font-bold text-[var(--text-primary)] tabular-nums">
                            {week.summary.actualLoad} /{" "}
                            {week.summary.plannedLoad}
                          </span>
                        </div>
                        <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
                          <div
                            className={`h-full rounded-full transition-all ${
                              ratio >= 85 ? "bg-[#4f850d] dark:bg-[#7cc225]" : "bg-[#e86a17]"
                            }`}
                            style={{ width: `${Math.min(100, ratio)}%` }}
                          />
                        </div>
                      </div>

                      <div className="mt-3 space-y-1.5 text-[10.5px] text-[var(--text-muted)] tabular-nums">
                        <div className="flex justify-between">
                          <span>总时长</span>
                          <span className="font-semibold text-[var(--text-primary)]">
                            {formatDuration(week.summary.totalDurationSec)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>总距离</span>
                          <span className="font-semibold text-[var(--text-primary)]">
                            {formatDistanceKm(week.summary.totalDistanceM)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>周末 CTL/TSB</span>
                          <span className="font-semibold text-[var(--accent-soft-text)]">
                            {week.summary.endCtl ?? "--"} /{" "}
                            {week.summary.endTsb ?? "--"}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
