"use client";

import React, { createContext, useContext, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  QueryClient,
  QueryClientProvider,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  Activity,
  Award,
  Calendar,
  CheckCircle2,
  Compass,
  HeartPulse,
  LayoutDashboard,
  RefreshCw,
  Settings,
  TrendingUp,
} from "lucide-react";
import type { ProviderStatus } from "@/shared/schemas/domain";
import { formatRelativeTime } from "@/lib/format";
import { applyThemePrefs, loadThemePrefs } from "@/lib/themes";

interface GlobalFilterState {
  days: number;
  setDays: (d: number) => void;
  sport: string;
  setSport: (s: string) => void;
}

const GlobalFilterContext = createContext<GlobalFilterState>({
  days: 30,
  setDays: () => {},
  sport: "All",
  setSport: () => {},
});

export function useGlobalFilters() {
  return useContext(GlobalFilterContext);
}

const NAV_ITEMS = [
  { href: "/dashboard", label: "总览", icon: LayoutDashboard },
  { href: "/fitness", label: "体能与负荷", icon: TrendingUp },
  { href: "/wellness", label: "健康与恢复", icon: HeartPulse },
  { href: "/activities", label: "活动记录", icon: Activity },
  { href: "/routes", label: "轨迹", icon: Compass },
  { href: "/calendar", label: "训练日历", icon: Calendar },
  { href: "/annual-report", label: "年度报告", icon: Award },
  { href: "/settings", label: "设置", icon: Settings },
];

const RANGE_OPTIONS = [
  { label: "7D", value: 7 },
  { label: "30D", value: 30 },
  { label: "90D", value: 90 },
];

const SPORT_OPTIONS = [
  { label: "全部", value: "All" },
  { label: "骑行", value: "Ride" },
  { label: "跑步", value: "Run" },
  { label: "力量", value: "Strength" },
];

function ShellInner({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const qc = useQueryClient();
  const { days, setDays, sport, setSport } = useGlobalFilters();
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  useEffect(() => {
    const prefs = loadThemePrefs();
    applyThemePrefs(prefs);
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onSysChange = () => {
      const current = loadThemePrefs();
      if (current.mode === "system") applyThemePrefs(current);
    };
    mq.addEventListener("change", onSysChange);
    return () => mq.removeEventListener("change", onSysChange);
  }, []);

  const { data: syncData } = useQuery<{ providers: ProviderStatus[] }>({
    queryKey: ["sync-status"],
    queryFn: () => fetch("/api/sync").then((r) => r.json()),
    refetchInterval: 60000,
  });

  const syncMutation = useMutation({
    mutationFn: () =>
      fetch("/api/sync", { method: "POST" }).then((r) => r.json()),
    onSuccess: (res) => {
      qc.invalidateQueries();
      setSyncNotice(
        `已同步 ${res.syncedActivities ?? 0} 条活动 · ${res.syncedWellness ?? 0} 天记录`
      );
      setTimeout(() => setSyncNotice(null), 3500);
    },
  });

  const providers = syncData?.providers ?? [];
  const garmin = providers.find((p) => p.provider === "garmin");
  const icu = providers.find((p) => p.provider === "icu");
  const isLive = garmin?.mode === "live" || icu?.mode === "live";

  const showRangeFilter =
    pathname === "/dashboard" ||
    pathname === "/fitness" ||
    pathname === "/wellness";
  const showSportFilter =
    pathname === "/dashboard" ||
    pathname === "/fitness" ||
    pathname === "/activities" ||
    pathname === "/routes";
  const activeNavTitle =
    NAV_ITEMS.find(
      (item) => pathname === item.href || pathname.startsWith(item.href + "/")
    )?.label ?? "Garmin × ICU";

  return (
    <div className="flex min-h-screen">
      {/* Komoot-Inspired Outdoor Sidebar */}
      <aside className="theme-shell hidden w-64 shrink-0 flex-col border-r lg:flex">
        <div className="flex h-16 items-center gap-3 px-5">
          <div className="theme-btn-primary flex h-9 w-9 items-center justify-center rounded-xl shadow-sm">
            <Compass className="h-5 w-5" />
          </div>
          <div>
            <div className="text-[15px] font-bold tracking-tight">
              Garmin × ICU
            </div>
            <div className="text-[10px] font-medium tracking-wider text-slate-400 uppercase">
              Outdoor Endurance
            </div>
          </div>
        </div>

        <nav className="flex-1 space-y-1 px-3 py-3">
          {NAV_ITEMS.map((item) => {
            const active =
              pathname === item.href || pathname.startsWith(item.href + "/");
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-[13.5px] font-medium transition-all ${
                  active
                    ? "theme-nav-active shadow-xs"
                    : "text-slate-400 hover:bg-black/[0.04] hover:text-slate-200 dark:hover:bg-white/[0.05]"
                }`}
              >
                <Icon className="h-[18px] w-[18px] shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        {/* Bottom Outdoor Status Card */}
        <div className="border-t border-slate-800 p-4">
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 px-3.5 py-3 text-[11px] text-slate-400">
            <div className="flex items-center justify-between">
              <span>数据源状态</span>
              <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-400">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                {isLive ? "实盘同步" : "演示数据"}
              </span>
            </div>
            <div className="mt-1.5 flex items-center justify-between">
              <span>Garmin 节点</span>
              <span className="font-medium text-slate-300">
                {garmin?.region === "global" ? "国际区 Global" : "中国区 CN"}
              </span>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Clean Komoot Top Bar */}
        <header className="theme-shell sticky top-0 z-20 flex h-16 shrink-0 flex-wrap items-center justify-between gap-3 border-b px-4 lg:px-6">
          {/* Mobile nav pills */}
          <div className="flex items-center gap-2 lg:hidden">
            <div className="flex gap-1 overflow-x-auto">
              {NAV_ITEMS.map((item) => {
                const active = pathname.startsWith(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`rounded-full px-3 py-1 text-xs whitespace-nowrap transition ${
                      active
                        ? "theme-nav-active font-medium"
                        : "text-slate-400"
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </div>
          </div>

          {/* Context-Aware Komoot Top Bar Filters */}
          <div className="hidden items-center gap-2.5 sm:flex">
            {showRangeFilter && (
              <div className="komoot-segment-track flex items-center rounded-xl p-1">
                {RANGE_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    onClick={() => setDays(opt.value)}
                    className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
                      days === opt.value
                        ? "komoot-segment-active"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}

            {showSportFilter && (
              <div className="komoot-segment-track flex items-center rounded-xl p-1">
                {SPORT_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    onClick={() => setSport(opt.value)}
                    className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
                      sport === opt.value
                        ? "komoot-segment-active"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}

            {!showRangeFilter && !showSportFilter && (
              <div className="text-sm font-bold tracking-tight text-[var(--text-primary)]">
                {activeNavTitle}
              </div>
            )}
          </div>

          {/* Right Status + Primary Pill Button */}
          <div className="flex items-center gap-2">
            {syncNotice && (
              <span className="hidden items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[11px] text-emerald-400 xl:inline-flex">
                <CheckCircle2 className="h-3.5 w-3.5" />
                {syncNotice}
              </span>
            )}

            <Link
              href="/settings"
              className="hidden items-center gap-1.5 rounded-full border border-slate-800 px-3 py-1 text-xs text-slate-400 transition hover:text-slate-200 md:flex"
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  garmin?.status === "error" ? "bg-rose-500" : "bg-emerald-500"
                }`}
              />
              <span>Garmin · {formatRelativeTime(garmin?.lastSyncedAt)}</span>
            </Link>

            <Link
              href="/settings"
              className="hidden items-center gap-1.5 rounded-full border border-slate-800 px-3 py-1 text-xs text-slate-400 transition hover:text-slate-200 md:flex"
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  icu?.status === "error" ? "bg-rose-500" : "bg-emerald-500"
                }`}
              />
              <span>ICU · {formatRelativeTime(icu?.lastSyncedAt)}</span>
            </Link>

            <button
              onClick={() => syncMutation.mutate()}
              disabled={syncMutation.isPending}
              className="theme-btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${
                  syncMutation.isPending ? "animate-spin" : ""
                }`}
              />
              {syncMutation.isPending ? "同步中..." : "立即同步"}
            </button>
          </div>
        </header>

        <main
          className={
            pathname === "/routes"
              ? "relative h-[calc(100vh-4rem)] w-full flex-1 overflow-hidden p-0"
              : "mx-auto w-full max-w-[1400px] flex-1 p-5 lg:p-7"
          }
        >
          {children}
        </main>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            refetchOnWindowFocus: false,
          },
        },
      })
  );
  const [days, setDays] = useState(30);
  const [sport, setSport] = useState("All");

  return (
    <QueryClientProvider client={queryClient}>
      <GlobalFilterContext.Provider value={{ days, setDays, sport, setSport }}>
        <ShellInner>{children}</ShellInner>
      </GlobalFilterContext.Provider>
    </QueryClientProvider>
  );
}
