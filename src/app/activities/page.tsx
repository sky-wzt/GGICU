"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Activity, Clock, Flame, Mountain, Route, Search } from "lucide-react";
import type { UnifiedActivity } from "@/shared/schemas/domain";
import { useGlobalFilters } from "@/components/layout/AppShell";
import {
  formatDistanceKm,
  formatDuration,
  formatPace,
  formatSpeedKmh,
  getSportMeta,
} from "@/lib/format";

interface ActivitiesResponse {
  activities: UnifiedActivity[];
}

const RANGE_TABS = [
  { label: "全部时间", value: "all" },
  { label: "近 1 年", value: "365" },
  { label: "近 90 天", value: "90" },
  { label: "近 30 天", value: "30" },
];

export default function ActivitiesPage() {
  const { sport } = useGlobalFilters();
  const [range, setRange] = useState("all");
  const [keyword, setKeyword] = useState("");

  const { data, isLoading } = useQuery<ActivitiesResponse>({
    queryKey: ["activities", range, sport],
    queryFn: () =>
      fetch(`/api/activities?days=${range}&sport=${sport}`).then((r) =>
        r.json()
      ),
  });

  const activities = useMemo(() => {
    const raw = data?.activities ?? [];
    const q = keyword.trim().toLowerCase();
    if (!q) return raw;
    return raw.filter(
      (a) =>
        a.name.toLowerCase().includes(q) || a.date.includes(q)
    );
  }, [data, keyword]);

  const totals = useMemo(() => {
    let totalDur = 0;
    let totalDist = 0;
    let totalLoad = 0;
    let totalElev = 0;
    for (const a of activities) {
      totalDur += a.durationSec;
      totalDist += a.distanceM;
      totalLoad += a.icuLoadTss ?? 0;
      totalElev += a.elevationGainM ?? 0;
    }
    return { totalDur, totalDist, totalLoad, totalElev };
  }, [activities]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-white">
            活动记录（Intervals.icu）
          </h1>
          <p className="text-xs text-slate-400">
            已同步全部历史活动记录，点击任意活动进入完整功率/心率/间歇/区间深度看板
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[160px] flex-1 sm:flex-none">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="搜索名称或日期..."
              className="w-full rounded-lg border border-slate-800 bg-slate-900 py-1.5 pr-3 pl-8 text-xs text-slate-200 outline-none focus:border-cyan-500 sm:w-44"
            />
          </div>

          <div className="flex shrink-0 rounded-lg border border-slate-800 bg-slate-900 p-0.5 text-xs">
            {RANGE_TABS.map((t) => (
              <button
                key={t.value}
                onClick={() => setRange(t.value)}
                className={`rounded-md px-2.5 py-1 whitespace-nowrap transition ${
                  range === t.value
                    ? "bg-violet-500/25 text-violet-200"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <span className="shrink-0 rounded-full border border-violet-500/30 bg-violet-500/10 px-3 py-1 text-xs font-medium whitespace-nowrap text-violet-300 tabular-nums">
            共 {activities.length} 条
          </span>
        </div>
      </div>

      {/* Period Summary Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-800/90 bg-[#0e1525] p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>累计负荷 (Load)</span>
            <Flame className="h-4 w-4 text-violet-400" />
          </div>
          <div className="mt-1 text-2xl font-bold text-white tabular-nums">
            {Math.round(totals.totalLoad)}
            <span className="ml-1 text-xs font-normal text-slate-400">TSS</span>
          </div>
        </div>
        <div className="rounded-xl border border-slate-800/90 bg-[#0e1525] p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>累计时长</span>
            <Clock className="h-4 w-4 text-cyan-400" />
          </div>
          <div className="mt-1 text-2xl font-bold text-white tabular-nums">
            {formatDuration(totals.totalDur)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-800/90 bg-[#0e1525] p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>累计距离</span>
            <Route className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="mt-1 text-2xl font-bold text-white tabular-nums">
            {formatDistanceKm(totals.totalDist)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-800/90 bg-[#0e1525] p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>累计爬升</span>
            <Mountain className="h-4 w-4 text-amber-400" />
          </div>
          <div className="mt-1 text-2xl font-bold text-white tabular-nums">
            {Math.round(totals.totalElev).toLocaleString()}
            <span className="ml-1 text-xs font-normal text-slate-400">m</span>
          </div>
        </div>
      </div>

      {/* Activity Table */}
      <section className="overflow-hidden rounded-2xl border border-slate-800/90 bg-[#0e1525]">
        {isLoading ? (
          <div className="p-5">
            <div className="h-64 animate-pulse rounded-xl bg-slate-900/60" />
          </div>
        ) : activities.length === 0 ? (
          <div className="flex h-40 flex-col items-center justify-center gap-2 p-5 text-xs text-slate-400">
            <Activity className="h-6 w-6 text-slate-600" />
            <span>当前筛选条件下暂无活动记录</span>
          </div>
        ) : (
          <div className="w-full overflow-x-auto">
            <table className="w-full min-w-[960px] border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-900/40 text-[11px] text-slate-400">
                  <th className="w-[104px] py-3 pr-3 pl-5 text-left font-semibold whitespace-nowrap">
                    日期
                  </th>
                  <th className="min-w-[180px] max-w-[260px] px-3 py-3 text-left font-semibold whitespace-nowrap">
                    活动名称
                  </th>
                  <th className="w-[74px] px-2.5 py-3 text-center font-semibold whitespace-nowrap">
                    运动
                  </th>
                  <th className="px-3 py-3 text-right font-semibold whitespace-nowrap">
                    时长 / 距离
                  </th>
                  <th className="px-3 py-3 text-right font-semibold whitespace-nowrap">
                    爬升
                  </th>
                  <th className="px-3 py-3 text-right font-semibold whitespace-nowrap">
                    均速 / 配速
                  </th>
                  <th className="px-3 py-3 text-right font-semibold whitespace-nowrap">
                    Load / IF
                  </th>
                  <th className="px-3 py-3 text-right font-semibold whitespace-nowrap">
                    NP / 均功
                  </th>
                  <th className="px-3 py-3 text-right font-semibold whitespace-nowrap">
                    均心率 / 最大
                  </th>
                  <th className="px-3 py-3 text-right font-semibold whitespace-nowrap">
                    解耦率
                  </th>
                  <th className="px-3 py-3 text-right font-semibold whitespace-nowrap">
                    课表达成
                  </th>
                  <th className="w-[64px] py-3 pr-5 pl-2 text-right font-semibold whitespace-nowrap">
                    操作
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {activities.map((act) => {
                  const sportMeta = getSportMeta(act.sportType);
                  return (
                    <tr
                      key={act.id}
                      className="transition hover:bg-slate-800/40"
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
                      <td className="px-3 py-3 text-right align-middle whitespace-nowrap text-slate-300 tabular-nums">
                        {act.elevationGainM ? `${act.elevationGainM}m` : "--"}
                      </td>
                      <td className="px-3 py-3 text-right align-middle whitespace-nowrap text-slate-300 tabular-nums">
                        {act.sportType === "Run"
                          ? formatPace(act.avgSpeedMps)
                          : formatSpeedKmh(act.avgSpeedMps)}
                      </td>
                      <td className="px-3 py-3 text-right align-middle whitespace-nowrap tabular-nums">
                        <span className="font-semibold text-violet-300">
                          {act.icuLoadTss ?? "--"}
                        </span>
                        {act.intensityFactor !== null && (
                          <span className="ml-1 text-slate-400">
                            / {act.intensityFactor.toFixed(2)}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right align-middle whitespace-nowrap tabular-nums">
                        <span className="text-cyan-300">
                          {act.normalizedPower ? `${act.normalizedPower}W` : "--"}
                        </span>
                        {act.avgPower && (
                          <span className="ml-1 text-slate-500">
                            ({act.avgPower}W)
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right align-middle whitespace-nowrap tabular-nums">
                        <span className="text-rose-300">
                          {act.avgHr ?? "--"}
                        </span>
                        {act.maxHr && (
                          <span className="text-slate-500"> / {act.maxHr}</span>
                        )}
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
                      <td className="px-3 py-3 text-right align-middle whitespace-nowrap tabular-nums">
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
                      <td className="py-3 pr-5 pl-2 text-right align-middle whitespace-nowrap">
                        <Link
                          href={`/activities/${act.id}`}
                          className="inline-block rounded-md border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-0.5 text-[11px] font-medium text-cyan-300 transition hover:bg-cyan-500/20"
                        >
                          详情
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
