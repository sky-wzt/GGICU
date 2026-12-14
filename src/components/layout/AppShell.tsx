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
  const [isDesktopApp, setIsDesktopApp] = useState(false);

  useEffect(() => {
    const win = window as unknown as {
      desktopUpdater?: { isDesktop?: boolean };
    };
    if (win.desktopUpdater?.isDesktop) {
      setIsDesktopApp(true);
    }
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
  const activeNav =
    NAV_ITEMS.find(
      (item) => pathname === item.href || pathname.startsWith(item.href + "/")
    ) ?? NAV_ITEMS[0];
  const ActiveNavIcon = activeNav.icon;

  return (
    <div className="flex min-h-screen">
      {/* Komoot-Inspired Outdoor Sidebar */}
      <aside className="theme-shell hidden shrink-0 flex-col border-r lg:flex lg:w-56 xl:w-64">
        <div className="app-drag-region flex h-14 items-center gap-3 px-4 xl:px-5">
          <div className="theme-btn-primary app-no-drag flex h-8 w-8 shrink-0 items-center justify-center rounded-xl shadow-sm">
            <Compass className="h-[18px] w-[18px]" />
          </div>
          <div className="min-w-0">
            <div className="truncate text-[14.5px] font-bold tracking-tight">
              Garmin × ICU
            </div>
            <div className="truncate text-[10px] font-medium tracking-wider text-slate-400 uppercase">
              Outdoor Endurance
            </div>
          </div>
        </div>

        <nav className="flex-1 space-y-1 px-2.5 py-3 xl:px-3">
          {NAV_ITEMS.map((item) => {
            const active =
              pathname === item.href || pathname.startsWith(item.href + "/");
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13.5px] font-medium transition-all xl:px-3.5 ${
                  active
                    ? "theme-nav-active shadow-xs"
                    : "text-slate-400 hover:bg-black/[0.04] hover:text-slate-200 dark:hover:bg-white/[0.05]"
                }`}
              >
                <Icon className="h-[18px] w-[18px] shrink-0" />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </nav>

        {/* Bottom Outdoor Status Card */}
        <div className="border-t border-slate-800 p-3.5 xl:p-4">
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 px-3 py-2.5 text-[11px] text-slate-400">
            <div className="flex items-center justify-between gap-2">
              <span>数据源状态</span>
              <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-400">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                {isLive ? "实盘同步" : "演示数据"}
              </span>
            </div>
            <div className="mt-1.5 flex items-center justify-between gap-2">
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
        {/* Sleek Frosted-Glass Top Bar */}
        <header className="app-header-glass sticky top-0 z-20 shrink-0 border-b">
          <div
            className={`app-drag-region flex h-14 items-center justify-between gap-3 px-4 lg:px-6 ${
              isDesktopApp ? "pr-[144px] lg:pr-[152px]" : ""
            }`}
          >
            {/* Left: Page Title + Context-Aware Pill Filters */}
            <div className="app-no-drag flex min-w-0 items-center gap-2.5 sm:gap-3">
              <div className="flex shrink-0 items-center gap-2">
                <span className="theme-accent-soft flex h-7 w-7 items-center justify-center rounded-lg lg:hidden">
                  <Compass className="h-4 w-4" />
                </span>
                <ActiveNavIcon className="hidden h-4 w-4 shrink-0 text-[var(--accent)] lg:block" />
                <span className="truncate text-[14px] font-bold tracking-tight text-[var(--text-primary)]">
                  {activeNav.label}
                </span>
              </div>

              {(showRangeFilter || showSportFilter) && (
                <span className="hidden h-4 w-px bg-[var(--border-hover)] sm:inline-block" />
              )}

              <div className="hidden items-center gap-2 sm:flex">
                {showRangeFilter && (
                  <div className="komoot-segment-track flex items-center rounded-full p-0.5">
                    {RANGE_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        onClick={() => setDays(opt.value)}
                        className={`rounded-full px-2.5 py-1 text-[11.5px] font-semibold transition ${
                          days === opt.value
                            ? "komoot-segment-active"
                            : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                )}

                {showSportFilter && (
                  <div className="komoot-segment-track flex items-center rounded-full p-0.5">
                    {SPORT_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        onClick={() => setSport(opt.value)}
                        className={`rounded-full px-2.5 py-1 text-[11.5px] font-semibold transition ${
                          sport === opt.value
                            ? "komoot-segment-active"
                            : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Right: Unified Status Capsule + Sync Pill */}
            <div className="app-no-drag flex shrink-0 items-center gap-2">
              {syncNotice && (
                <span className="hidden items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-500 2xl:inline-flex">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {syncNotice}
                </span>
              )}

              <Link
                href="/settings"
                title={`Garmin: ${formatRelativeTime(garmin?.lastSyncedAt)} · ICU: ${formatRelativeTime(icu?.lastSyncedAt)}`}
                className="hidden items-center gap-2.5 rounded-full border border-[var(--border-hairline)] bg-[var(--surface-card)]/75 px-3 py-1.5 text-[11.5px] text-[var(--text-muted)] transition hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] md:inline-flex"
              >
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      garmin?.status === "error"
                        ? "bg-rose-500"
                        : "bg-emerald-500"
                    }`}
                  />
                  <span>Garmin</span>
                  <span className="hidden text-[11px] opacity-75 xl:inline">
                    · {formatRelativeTime(garmin?.lastSyncedAt)}
                  </span>
                </span>
                <span className="h-3 w-px bg-[var(--border-hairline)]" />
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      icu?.status === "error" ? "bg-rose-500" : "bg-emerald-500"
                    }`}
                  />
                  <span>ICU</span>
                  <span className="hidden text-[11px] opacity-75 xl:inline">
                    · {formatRelativeTime(icu?.lastSyncedAt)}
                  </span>
                </span>
              </Link>

              <button
                onClick={() => syncMutation.mutate()}
                disabled={syncMutation.isPending}
                className="theme-btn-primary inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition disabled:opacity-60"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${
                    syncMutation.isPending ? "animate-spin" : ""
                  }`}
                />
                <span>{syncMutation.isPending ? "同步中..." : "立即同步"}</span>
              </button>
            </div>
          </div>

          {/* Narrow Window / Mobile Horizontal Nav Strip */}
          <div className="flex items-center gap-1 overflow-x-auto border-t border-[var(--border-hairline)] px-4 py-1.5 lg:hidden">
            {NAV_ITEMS.map((item) => {
              const active =
                pathname === item.href || pathname.startsWith(item.href + "/");
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`rounded-full px-3 py-1 text-xs whitespace-nowrap transition ${
                    active
                      ? "theme-nav-active font-semibold"
                      : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </div>
        </header>

        <main
          className={
            pathname === "/routes"
              ? "relative h-[calc(100vh-3.5rem)] w-full flex-1 overflow-hidden p-0"
              : "mx-auto w-full max-w-[1440px] flex-1 p-4 sm:p-5 lg:p-6 xl:p-7"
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
