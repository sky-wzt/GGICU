"use client";

import React, { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  AlertTriangle,
  ArrowUpCircle,
  Check,
  CheckCircle2,
  Copy,
  Database,
  Download,
  HardDrive,
  History,
  KeyRound,
  Monitor,
  Moon,
  Palette,
  RefreshCw,
  RotateCw,
  ShieldCheck,
  SlidersHorizontal,
  Stethoscope,
  Sun,
  Unplug,
  XCircle,
} from "lucide-react";
import type { AppSettings, ProviderStatus } from "@/shared/schemas/domain";
import {
  ACCENT_PRESETS,
  applyThemePrefs,
  DEFAULT_THEME_PREFS,
  loadThemePrefs,
  type AccentId,
  type AppearanceMode,
  type DensityId,
  type ThemePreferences,
} from "@/lib/themes";

interface SettingsResponse {
  settings: AppSettings;
  providers: ProviderStatus[];
}

interface DiagnosticsResponse {
  version: string;
  runtime: {
    nodeVersion: string;
    platform: string;
    osRelease: string;
    dataDir: string;
    dbSizeMb: number;
  };
  counts: {
    activities: number;
    wellnessDays: number;
    gpsRoutes: number;
    plannedWorkouts: number;
  };
  providers: ProviderStatus[];
  changelog: Array<{
    version: string;
    title: string;
    date: string;
    items: string[];
  }>;
}

interface DiagnosticCheckItem {
  id: string;
  label: string;
  status: "ok" | "warn" | "error";
  latencyMs: number;
  detail: string;
}

interface DesktopUpdaterState {
  status:
    | "idle"
    | "checking"
    | "available"
    | "not-available"
    | "downloading"
    | "downloaded"
    | "error";
  currentVersion: string;
  availableVersion: string | null;
  releaseNotes: string | null;
  progress: number;
  message: string;
}

interface DesktopUpdaterBridge {
  isDesktop: boolean;
  getState: () => Promise<DesktopUpdaterState>;
  checkForUpdates: () => Promise<DesktopUpdaterState>;
  downloadUpdate: () => Promise<DesktopUpdaterState>;
  quitAndInstall: () => Promise<void>;
  onStatus: (cb: (s: DesktopUpdaterState) => void) => () => void;
}

declare global {
  interface Window {
    desktopUpdater?: DesktopUpdaterBridge;
  }
}

type SettingsTab = "appearance" | "connections" | "sync" | "diagnostics";

function ModePreviewThumbnail({ mode }: { mode: AppearanceMode }) {
  if (mode === "light") {
    return (
      <div className="flex h-20 w-full overflow-hidden rounded-lg border border-stone-200 bg-[#f4f3ee]">
        <div className="w-1/4 border-r border-stone-200 bg-white p-1.5">
          <div className="mb-1.5 h-2 w-6 rounded bg-[#4f850d]" />
          <div className="mb-1 h-2 w-full rounded bg-[#eaf3dc]" />
          <div className="mb-1 h-1.5 w-3/4 rounded bg-stone-200" />
          <div className="h-1.5 w-2/3 rounded bg-stone-200" />
        </div>
        <div className="flex-1 p-2">
          <div className="mb-2 flex justify-between">
            <div className="h-2 w-12 rounded bg-stone-300" />
            <div className="h-2 w-6 rounded-full bg-[#4f850d]" />
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <div className="h-9 rounded-md bg-white shadow-xs ring-1 ring-stone-200/80" />
            <div className="h-9 rounded-md bg-white shadow-xs ring-1 ring-stone-200/80" />
          </div>
        </div>
      </div>
    );
  }
  if (mode === "dark") {
    return (
      <div className="flex h-20 w-full overflow-hidden rounded-lg border border-white/10 bg-[#121512]">
        <div className="w-1/4 border-r border-white/10 bg-[#171b17] p-1.5">
          <div className="mb-1.5 h-2 w-6 rounded bg-[#7cc225]" />
          <div className="mb-1 h-2 w-full rounded bg-[#7cc225]/25" />
          <div className="mb-1 h-1.5 w-3/4 rounded bg-white/15" />
          <div className="h-1.5 w-2/3 rounded bg-white/15" />
        </div>
        <div className="flex-1 p-2">
          <div className="mb-2 flex justify-between">
            <div className="h-2 w-12 rounded bg-white/15" />
            <div className="h-2 w-6 rounded-full bg-[#7cc225]" />
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <div className="h-9 rounded-md bg-[#1b201b] ring-1 ring-white/10" />
            <div className="h-9 rounded-md bg-[#1b201b] ring-1 ring-white/10" />
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="relative flex h-20 w-full overflow-hidden rounded-lg border border-stone-400/40">
      <div className="flex w-1/2 bg-[#f4f3ee] p-2">
        <div className="w-full space-y-1.5">
          <div className="h-2 w-10 rounded bg-[#4f850d]/80" />
          <div className="h-10 rounded-md bg-white ring-1 ring-stone-200" />
        </div>
      </div>
      <div className="flex w-1/2 bg-[#121512] p-2">
        <div className="w-full space-y-1.5">
          <div className="h-2 w-10 rounded bg-[#7cc225]/80" />
          <div className="h-10 rounded-md bg-[#1b201b] ring-1 ring-white/10" />
        </div>
      </div>
    </div>
  );
}

export default function SettingsPage() {
  const qc = useQueryClient();
  const { data } = useQuery<SettingsResponse>({
    queryKey: ["settings"],
    queryFn: () => fetch("/api/settings").then((r) => r.json()),
  });

  const [activeTab, setActiveTab] = useState<SettingsTab>("appearance");
  const [themePrefs, setThemePrefs] =
    useState<ThemePreferences>(DEFAULT_THEME_PREFS);

  // Garmin Personal API form
  const [garminLabel, setGarminLabel] = useState("");
  const [garminRegion, setGarminRegion] = useState<"cn" | "global">("global");
  const [garminApiKey, setGarminApiKey] = useState("");

  // ICU form
  const [icuAthleteId, setIcuAthleteId] = useState("");
  const [icuApiKey, setIcuApiKey] = useState("");

  // Preferences
  const [prefs, setPrefs] = useState<AppSettings | null>(null);
  const [diagChecks, setDiagChecks] = useState<DiagnosticCheckItem[] | null>(
    null
  );
  const [diagCheckedAt, setDiagCheckedAt] = useState<string | null>(null);
  const [copiedReport, setCopiedReport] = useState(false);
  const [isDesktopApp, setIsDesktopApp] = useState(false);
  const [updaterState, setUpdaterState] = useState<DesktopUpdaterState | null>(
    null
  );
  const [message, setMessage] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  useEffect(() => {
    const bridge = window.desktopUpdater;
    if (!bridge?.isDesktop) return;
    setIsDesktopApp(true);
    bridge.getState().then(setUpdaterState).catch(() => {});
    const unsub = bridge.onStatus((s) => setUpdaterState(s));
    return unsub;
  }, []);

  const { data: diagData, refetch: refetchDiag } = useQuery<DiagnosticsResponse>({
    queryKey: ["diagnostics"],
    queryFn: () => fetch("/api/diagnostics").then((r) => r.json()),
    enabled: activeTab === "diagnostics",
  });

  const runDiagnostics = useMutation({
    mutationFn: () =>
      fetch("/api/diagnostics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "ping" }),
      }).then((r) => r.json()),
    onSuccess: (res: {
      ok?: boolean;
      checkedAt?: string;
      checks?: DiagnosticCheckItem[];
    }) => {
      setDiagChecks(res.checks ?? []);
      setDiagCheckedAt(res.checkedAt ?? new Date().toISOString());
      refetchDiag();
      showMsg(
        res.ok ? "ok" : "err",
        res.ok
          ? "全面诊断完成：所有核心服务连通正常"
          : "诊断完成：发现部分异常项，请查看下方详情"
      );
    },
    onError: () => showMsg("err", "诊断请求执行失败"),
  });

  const vacuumDb = useMutation({
    mutationFn: () =>
      fetch("/api/diagnostics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "vacuum" }),
      }).then((r) => r.json()),
    onSuccess: (res: {
      beforeMb?: number;
      afterMb?: number;
      durationMs?: number;
    }) => {
      refetchDiag();
      showMsg(
        "ok",
        `数据库整理完成（${res.beforeMb ?? 0} MB → ${res.afterMb ?? 0} MB，耗时 ${res.durationMs ?? 0} ms）`
      );
    },
    onError: () => showMsg("err", "数据库整理失败"),
  });

  const handleCopyDiagReport = async () => {
    if (!diagData) return;
    const report = {
      app: "Garmin × Intervals.icu Dashboard",
      version: diagData.version,
      runtime: diagData.runtime,
      counts: diagData.counts,
      checkedAt: diagCheckedAt,
      checks: diagChecks ?? [],
    };
    try {
      await navigator.clipboard.writeText(JSON.stringify(report, null, 2));
      setCopiedReport(true);
      window.setTimeout(() => setCopiedReport(false), 2500);
    } catch {
      showMsg("err", "剪贴板写入失败");
    }
  };

  useEffect(() => {
    setThemePrefs(loadThemePrefs());
  }, []);

  useEffect(() => {
    if (data?.settings && !prefs) {
      setPrefs(data.settings);
    }
  }, [data, prefs]);

  const updateTheme = (patch: Partial<ThemePreferences>) => {
    const next = { ...themePrefs, ...patch };
    setThemePrefs(next);
    applyThemePrefs(next);
  };

  const showMsg = (type: "ok" | "err", text: string) => {
    setMessage({ type, text });
    setTimeout(() => setMessage(null), 4500);
  };

  const garminConnect = useMutation({
    mutationFn: () =>
      fetch("/api/auth/garmin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          personalApiKey: garminApiKey,
          region: garminRegion,
          label: garminLabel || undefined,
          verifyLive: true,
        }),
      }).then((r) => r.json()),
    onSuccess: (res) => {
      if (res.error) showMsg("err", res.error);
      else {
        showMsg("ok", `Garmin Personal API 已验证并加密保存：${res.accountLabel}`);
        setGarminApiKey("");
        qc.invalidateQueries();
      }
    },
  });

  const garminDisconnect = useMutation({
    mutationFn: () =>
      fetch("/api/auth/garmin", { method: "DELETE" }).then((r) => r.json()),
    onSuccess: () => {
      showMsg("ok", "已断开 Garmin 连接");
      qc.invalidateQueries();
    },
  });

  const icuConnect = useMutation({
    mutationFn: () =>
      fetch("/api/auth/icu", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          athleteId: icuAthleteId,
          apiKey: icuApiKey,
          verifyLive: true,
        }),
      }).then((r) => r.json()),
    onSuccess: (res) => {
      if (res.error) showMsg("err", res.error);
      else {
        showMsg("ok", `Intervals.icu 已验证并绑定：${res.accountLabel}`);
        setIcuApiKey("");
        qc.invalidateQueries();
      }
    },
  });

  const icuDisconnect = useMutation({
    mutationFn: () =>
      fetch("/api/auth/icu", { method: "DELETE" }).then((r) => r.json()),
    onSuccess: () => {
      showMsg("ok", "已断开 Intervals.icu 连接");
      qc.invalidateQueries();
    },
  });

  const savePrefs = useMutation({
    mutationFn: (next: AppSettings) =>
      fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(next),
      }).then((r) => r.json()),
    onSuccess: (res) => {
      if (res.error) showMsg("err", res.error);
      else {
        showMsg("ok", "同步与字段融合规则已保存");
        qc.invalidateQueries({ queryKey: ["settings"] });
      }
    },
  });

  const resetDemo = useMutation({
    mutationFn: () =>
      fetch("/api/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ forceDemoReset: true }),
      }).then((r) => r.json()),
    onSuccess: () => {
      showMsg("ok", "已重置演示数据");
      qc.invalidateQueries();
    },
  });

  const garminStatus = data?.providers.find((p) => p.provider === "garmin");
  const icuStatus = data?.providers.find((p) => p.provider === "icu");

  const tabs: Array<{
    id: SettingsTab;
    label: string;
    desc: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      id: "appearance",
      label: "外观与主题",
      desc: "深浅模式、强调色与密度",
      icon: Palette,
    },
    {
      id: "connections",
      label: "账号与数据源",
      desc: "Garmin 与 Intervals.icu",
      icon: ShieldCheck,
    },
    {
      id: "sync",
      label: "同步与偏好",
      desc: "主源优先级与缓存管理",
      icon: SlidersHorizontal,
    },
    {
      id: "diagnostics",
      label: "更新与诊断",
      desc: "版本日志、连通性与库体检",
      icon: Stethoscope,
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-white">设置</h1>
        <p className="mt-0.5 text-xs text-slate-400">
          自定义客户端外观体验，统一管理双平台凭证与同步策略
        </p>
      </div>

      {message && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs ${
            message.type === "ok"
              ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-300"
              : "border-rose-500/30 bg-rose-500/15 text-rose-300"
          }`}
        >
          {message.text}
        </div>
      )}

      {/* Desktop-App Split Settings Layout (红果短剧助手 / Chrome 桌面设置风格) */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left Settings Sub-Nav */}
        <div className="space-y-1.5 lg:col-span-3">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-3 text-left transition ${
                  active
                    ? "theme-nav-active font-semibold"
                    : "glass-card border-transparent bg-transparent text-slate-400 hover:bg-slate-800/30"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs">{tab.label}</div>
                  <div className="truncate text-[10px] opacity-75">
                    {tab.desc}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Right Content Pane */}
        <div className="space-y-4 lg:col-span-9">
          {activeTab === "appearance" && (
            <>
              {/* 1. Appearance Mode with Visual Desktop Thumbnails */}
              <section className="glass-card rounded-2xl p-5">
                <div className="mb-4">
                  <h2 className="text-sm font-semibold text-white">显示模式</h2>
                  <p className="mt-0.5 text-xs text-slate-400">
                    选择浅色、深色或跟随操作系统自动切换（图表与日历将实时联动适配）
                  </p>
                </div>

                <div className="grid gap-3.5 sm:grid-cols-3">
                  {(
                    [
                      { id: "light", label: "浅色模式", icon: Sun },
                      { id: "dark", label: "深色模式", icon: Moon },
                      { id: "system", label: "跟随系统", icon: Monitor },
                    ] as const
                  ).map((item) => {
                    const Icon = item.icon;
                    const active = themePrefs.mode === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => updateTheme({ mode: item.id })}
                        className={`group rounded-xl border p-3 text-left transition ${
                          active
                            ? "border-[var(--accent)] ring-2 ring-[var(--accent-soft)]"
                            : "border-slate-800 hover:border-slate-700"
                        }`}
                      >
                        <ModePreviewThumbnail mode={item.id} />
                        <div className="mt-2.5 flex items-center justify-between">
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-white">
                            <Icon className="h-3.5 w-3.5 text-slate-400" />
                            {item.label}
                          </span>
                          {active && (
                            <span className="theme-btn-primary flex h-4 w-4 items-center justify-center rounded-full">
                              <Check className="h-2.5 w-2.5" />
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* 2. Accent Color Swatches */}
              <section className="glass-card rounded-2xl p-5">
                <div className="mb-4">
                  <h2 className="text-sm font-semibold text-white">主题强调色</h2>
                  <p className="mt-0.5 text-xs text-slate-400">
                    自定义导航选中态、主按钮与重点高亮色，可与深浅模式自由组合
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {ACCENT_PRESETS.map((preset) => {
                    const active = themePrefs.accent === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() =>
                          updateTheme({ accent: preset.id as AccentId })
                        }
                        className={`flex items-center gap-3 rounded-xl border p-3 text-left transition ${
                          active
                            ? "theme-nav-active border-transparent"
                            : "border-slate-800 hover:border-slate-700"
                        }`}
                      >
                        <span
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full shadow-sm"
                          style={{ backgroundColor: preset.swatch }}
                        >
                          {active && (
                            <Check className="h-3.5 w-3.5 text-white" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold">
                            {preset.name}
                          </div>
                          <div className="truncate text-[10px] opacity-75">
                            {preset.desc}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* 3. Layout Density */}
              <section className="glass-card flex flex-wrap items-center justify-between gap-4 rounded-2xl p-5">
                <div>
                  <h2 className="text-sm font-semibold text-white">界面密度</h2>
                  <p className="mt-0.5 text-xs text-slate-400">
                    紧凑模式适合宽屏多数据同屏浏览，舒适模式留白更充裕
                  </p>
                </div>
                <div className="flex rounded-full border border-slate-800 p-0.5 text-xs">
                  {(
                    [
                      { id: "comfortable", label: "舒适" },
                      { id: "compact", label: "紧凑" },
                    ] as Array<{ id: DensityId; label: string }>
                  ).map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => updateTheme({ density: d.id })}
                      className={`rounded-full px-4 py-1.5 font-medium transition ${
                        themePrefs.density === d.id
                          ? "theme-nav-active"
                          : "text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
              </section>
            </>
          )}

          {activeTab === "connections" && (
            <div className="grid gap-4 lg:grid-cols-2">
              {/* Garmin Personal API */}
              <section className="glass-card rounded-2xl p-5">
                <div className="mb-4 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="h-5 w-5 text-cyan-400" />
                    <div>
                      <h2 className="text-sm font-semibold text-white">
                        Garmin Personal API
                      </h2>
                      <p className="text-[11px] text-slate-400">
                        负责每日 Body Battery / HRV / 睡眠与恢复监测
                      </p>
                    </div>
                  </div>
                  <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] text-emerald-400">
                    {garminStatus?.mode === "live" ? "已连接" : "未绑定"}
                  </span>
                </div>

                <div className="space-y-3 text-xs">
                  <div>
                    <label className="mb-1 block text-slate-400">区域端点</label>
                    <div className="flex gap-2">
                      {(["global", "cn"] as const).map((r) => (
                        <button
                          key={r}
                          type="button"
                          onClick={() => setGarminRegion(r)}
                          className={`flex-1 rounded-lg border px-3 py-2 text-center font-medium transition ${
                            garminRegion === r
                              ? "theme-nav-active border-transparent"
                              : "border-slate-800 text-slate-400"
                          }`}
                        >
                          {r === "global" ? "国际区 (.com)" : "中国区 (.cn)"}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-slate-400">
                      Personal API Key
                    </label>
                    <input
                      type="password"
                      value={garminApiKey}
                      onChange={(e) => setGarminApiKey(e.target.value)}
                      placeholder="粘贴 Garmin Personal API Key"
                      className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-slate-100 outline-none focus:border-[var(--accent)]"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-slate-400">
                      备注名称（可选）
                    </label>
                    <input
                      type="text"
                      value={garminLabel}
                      onChange={(e) => setGarminLabel(e.target.value)}
                      placeholder="例如 Garmin 主账号"
                      className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-slate-100 outline-none focus:border-[var(--accent)]"
                    />
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      onClick={() => garminConnect.mutate()}
                      disabled={garminConnect.isPending || !garminApiKey}
                      className="theme-btn-primary inline-flex items-center gap-1.5 rounded-full px-4 py-2 font-medium transition hover:opacity-90 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      验证并保存
                    </button>
                    {garminStatus?.mode === "live" && (
                      <button
                        onClick={() => garminDisconnect.mutate()}
                        className="inline-flex items-center gap-1 rounded-full border border-slate-700 px-3.5 py-2 text-slate-400 hover:border-rose-500/50 hover:text-rose-400"
                      >
                        <Unplug className="h-3.5 w-3.5" />
                        断开
                      </button>
                    )}
                  </div>
                </div>
              </section>

              {/* Intervals.icu */}
              <section className="glass-card rounded-2xl p-5">
                <div className="mb-4 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <KeyRound className="h-5 w-5 text-violet-400" />
                    <div>
                      <h2 className="text-sm font-semibold text-white">
                        Intervals.icu API
                      </h2>
                      <p className="text-[11px] text-slate-400">
                        负责全部历史活动、功率遥测、PMC 与课表计划
                      </p>
                    </div>
                  </div>
                  <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] text-emerald-400">
                    {icuStatus?.mode === "live" ? "已连接" : "未绑定"}
                  </span>
                </div>

                <div className="space-y-3 text-xs">
                  <div>
                    <label className="mb-1 block text-slate-400">
                      Athlete ID
                    </label>
                    <input
                      type="text"
                      value={icuAthleteId}
                      onChange={(e) => setIcuAthleteId(e.target.value)}
                      placeholder="例如 i447399"
                      className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-slate-100 outline-none focus:border-[var(--accent)]"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-slate-400">API Key</label>
                    <input
                      type="password"
                      value={icuApiKey}
                      onChange={(e) => setIcuApiKey(e.target.value)}
                      placeholder="粘贴 Intervals.icu API Key"
                      className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-slate-100 outline-none focus:border-[var(--accent)]"
                    />
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      onClick={() => icuConnect.mutate()}
                      disabled={
                        icuConnect.isPending || !icuAthleteId || !icuApiKey
                      }
                      className="theme-btn-primary inline-flex items-center gap-1.5 rounded-full px-4 py-2 font-medium transition hover:opacity-90 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      验证并绑定
                    </button>
                    {icuStatus?.mode === "live" && (
                      <button
                        onClick={() => icuDisconnect.mutate()}
                        className="inline-flex items-center gap-1 rounded-full border border-slate-700 px-3.5 py-2 text-slate-400 hover:border-rose-500/50 hover:text-rose-400"
                      >
                        <Unplug className="h-3.5 w-3.5" />
                        断开
                      </button>
                    )}
                  </div>
                </div>
              </section>
            </div>
          )}

          {activeTab === "sync" && prefs && (
            <section className="glass-card rounded-2xl p-5">
              <div className="mb-4 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Database className="h-4 w-4 text-cyan-400" />
                  <h2 className="text-sm font-semibold text-white">
                    双源字段优先级与同步策略
                  </h2>
                </div>
                <button
                  onClick={() => resetDemo.mutate()}
                  disabled={resetDemo.isPending}
                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-700 px-3.5 py-1.5 text-xs text-slate-400 hover:text-white"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  重置演示数据
                </button>
              </div>

              <div className="grid gap-4 text-xs sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-slate-400">
                    HRV 冲突主源
                  </label>
                  <select
                    value={prefs.precedence.hrv}
                    onChange={(e) =>
                      setPrefs({
                        ...prefs,
                        precedence: {
                          ...prefs.precedence,
                          hrv: e.target.value as "garmin" | "icu",
                        },
                      })
                    }
                    className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-slate-200"
                  >
                    <option value="garmin">Garmin 优先（推荐）</option>
                    <option value="icu">Intervals.icu 优先</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-slate-400">
                    静息心率主源
                  </label>
                  <select
                    value={prefs.precedence.restingHr}
                    onChange={(e) =>
                      setPrefs({
                        ...prefs,
                        precedence: {
                          ...prefs.precedence,
                          restingHr: e.target.value as "garmin" | "icu",
                        },
                      })
                    }
                    className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-slate-200"
                  >
                    <option value="garmin">Garmin 优先（推荐）</option>
                    <option value="icu">Intervals.icu 优先</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-slate-400">
                    健康数据回溯（天，活动固定同步全部历史）
                  </label>
                  <input
                    type="number"
                    min={30}
                    max={365}
                    value={prefs.lookbackDays}
                    onChange={(e) =>
                      setPrefs({
                        ...prefs,
                        lookbackDays: Number(e.target.value) || 365,
                      })
                    }
                    className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-slate-200 tabular-nums"
                  />
                </div>
              </div>

              <div className="mt-5">
                <button
                  onClick={() => savePrefs.mutate(prefs)}
                  disabled={savePrefs.isPending}
                  className="theme-btn-primary rounded-full px-5 py-2 text-xs font-medium transition hover:opacity-90"
                >
                  保存配置
                </button>
              </div>
            </section>
          )}

          {/* TAB 4: Updates & Diagnostics */}
          {activeTab === "diagnostics" && (
            <div className="space-y-5">
              {/* In-App Software Auto-Update Card (GitHub Releases / GGICU) */}
              <section className="glass-card rounded-2xl p-6">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent-soft-text)]">
                      <ArrowUpCircle className="h-5 w-5" />
                    </span>
                    <div>
                      <div className="flex items-center gap-2">
                        <h2 className="text-base font-bold text-[var(--text-primary)]">
                          软件在线更新（GitHub Releases · GGICU）
                        </h2>
                        <span className="theme-accent-soft rounded-full px-2.5 py-0.5 text-[11px] font-bold tabular-nums">
                          v{diagData?.version ?? "2.16.0"}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                        {isDesktopApp
                          ? updaterState?.message ||
                            "桌面客户端支持自动检测 GitHub Releases 新版本并一键原地升级（数据不丢失）"
                          : "当前运行在浏览器模式；在 Windows 桌面客户端中打开此处即可一键检查并自动安装更新"}
                      </p>
                    </div>
                  </div>

                  {isDesktopApp && (
                    <div className="flex flex-wrap items-center gap-2">
                      {updaterState?.status === "available" && (
                        <button
                          onClick={() =>
                            window.desktopUpdater?.downloadUpdate()
                          }
                          className="theme-btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition"
                        >
                          <Download className="h-3.5 w-3.5" />
                          下载 v{updaterState.availableVersion}
                        </button>
                      )}
                      {updaterState?.status === "downloaded" && (
                        <button
                          onClick={() =>
                            window.desktopUpdater?.quitAndInstall()
                          }
                          className="theme-btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition"
                        >
                          <RotateCw className="h-3.5 w-3.5" />
                          立即重启并安装 v{updaterState.availableVersion}
                        </button>
                      )}
                      {updaterState?.status !== "downloading" &&
                        updaterState?.status !== "downloaded" && (
                          <button
                            onClick={() =>
                              window.desktopUpdater?.checkForUpdates()
                            }
                            disabled={updaterState?.status === "checking"}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-inset)] px-4 py-2 text-xs font-semibold text-[var(--text-secondary)] transition hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
                          >
                            <RefreshCw
                              className={`h-3.5 w-3.5 text-[var(--accent-soft-text)] ${
                                updaterState?.status === "checking"
                                  ? "animate-spin"
                                  : ""
                              }`}
                            />
                            {updaterState?.status === "checking"
                              ? "正在检查..."
                              : "检查更新"}
                          </button>
                        )}
                    </div>
                  )}
                </div>

                {isDesktopApp && updaterState?.status === "downloading" && (
                  <div className="mt-4">
                    <div className="mb-1.5 flex items-center justify-between text-xs text-[var(--text-secondary)]">
                      <span>正在后台下载安装包...</span>
                      <span className="font-bold tabular-nums">
                        {updaterState.progress}%
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface-inset)]">
                      <div
                        className="h-full rounded-full bg-[var(--accent)] transition-all duration-200"
                        style={{ width: `${updaterState.progress}%` }}
                      />
                    </div>
                  </div>
                )}

                {isDesktopApp && updaterState?.status === "not-available" && (
                  <div className="mt-3 flex items-center gap-2 rounded-xl border border-emerald-600/25 bg-emerald-500/10 px-3.5 py-2 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    {updaterState.message ||
                      `当前已是最新版本 (v${diagData?.version ?? "2.16.1"})`}
                  </div>
                )}

                {isDesktopApp && updaterState?.status === "error" && (
                  <div className="mt-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-600 dark:text-rose-300">
                    更新检查异常：{updaterState.message}
                  </div>
                )}
              </section>

              {/* Version & Action Toolbar */}
              <section className="glass-card rounded-2xl p-6">
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-hairline)] pb-5">
                  <div className="flex items-center gap-3">
                    <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent-soft-text)]">
                      <Stethoscope className="h-5 w-5" />
                    </span>
                    <div>
                      <div className="flex items-center gap-2">
                        <h2 className="text-base font-bold text-[var(--text-primary)]">
                          Garmin × Intervals.icu 统一看板
                        </h2>
                        <span className="theme-accent-soft rounded-full px-2.5 py-0.5 text-[11px] font-bold tabular-nums">
                          v{diagData?.version ?? "2.15.0"}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                        Node {diagData?.runtime.nodeVersion ?? "--"} ·{" "}
                        {diagData?.runtime.platform ?? "--"} · SQLite{" "}
                        {diagData?.runtime.dbSizeMb ?? 0} MB
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={() => runDiagnostics.mutate()}
                      disabled={runDiagnostics.isPending}
                      className="theme-btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${
                          runDiagnostics.isPending ? "animate-spin" : ""
                        }`}
                      />
                      {runDiagnostics.isPending ? "正在检测..." : "一键全面诊断"}
                    </button>
                    <button
                      onClick={() => vacuumDb.mutate()}
                      disabled={vacuumDb.isPending}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-inset)] px-3.5 py-2 text-xs font-medium text-[var(--text-secondary)] transition hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
                    >
                      <HardDrive className="h-3.5 w-3.5 text-[var(--accent-soft-text)]" />
                      {vacuumDb.isPending ? "整理中..." : "整理数据库"}
                    </button>
                    <button
                      onClick={handleCopyDiagReport}
                      disabled={!diagData}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-inset)] px-3.5 py-2 text-xs font-medium text-[var(--text-secondary)] transition hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
                    >
                      {copiedReport ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      {copiedReport ? "已复制脱敏报告" : "复制诊断报告"}
                    </button>
                  </div>
                </div>

                {/* Local Data Directory & Counts */}
                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-inset)] p-3.5">
                    <div className="text-[11px] text-[var(--text-muted)]">
                      活动记录
                    </div>
                    <div className="mt-1 text-xl font-extrabold text-[var(--text-primary)] tabular-nums">
                      {diagData?.counts.activities ?? "--"}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-inset)] p-3.5">
                    <div className="text-[11px] text-[var(--text-muted)]">
                      健康恢复天数
                    </div>
                    <div className="mt-1 text-xl font-extrabold text-[var(--text-primary)] tabular-nums">
                      {diagData?.counts.wellnessDays ?? "--"}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-inset)] p-3.5">
                    <div className="text-[11px] text-[var(--text-muted)]">
                      高清 GPS 轨迹
                    </div>
                    <div className="mt-1 text-xl font-extrabold text-[var(--accent-soft-text)] tabular-nums">
                      {diagData?.counts.gpsRoutes ?? "--"}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-inset)] p-3.5">
                    <div className="text-[11px] text-[var(--text-muted)]">
                      计划课表
                    </div>
                    <div className="mt-1 text-xl font-extrabold text-[var(--text-primary)] tabular-nums">
                      {diagData?.counts.plannedWorkouts ?? "--"}
                    </div>
                  </div>
                </div>

                <div className="mt-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-inset)] px-3.5 py-2 text-[11px] text-[var(--text-muted)]">
                  本地数据目录：
                  <span className="ml-1 font-medium text-[var(--text-secondary)] select-all">
                    {diagData?.runtime.dataDir ?? "--"}
                  </span>
                </div>

                {/* Live Diagnostic Checks Result */}
                {diagChecks && (
                  <div className="mt-5 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                        <Activity className="h-3.5 w-3.5 text-[var(--accent-soft-text)]" />
                        连通性与数据库体检结果
                      </span>
                      {diagCheckedAt && (
                        <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                          检测时间 {new Date(diagCheckedAt).toLocaleTimeString()}
                        </span>
                      )}
                    </div>
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      {diagChecks.map((item) => (
                        <div
                          key={item.id}
                          className="flex items-start justify-between gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-inset)] p-3.5 text-xs"
                        >
                          <div className="flex items-start gap-2.5">
                            {item.status === "ok" ? (
                              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                            ) : item.status === "warn" ? (
                              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                            ) : (
                              <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                            )}
                            <div>
                              <div className="font-semibold text-[var(--text-primary)]">
                                {item.label}
                              </div>
                              <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                                {item.detail}
                              </div>
                            </div>
                          </div>
                          {item.latencyMs > 0 && (
                            <span className="shrink-0 rounded-md bg-[var(--surface-pill)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)] tabular-nums">
                              {item.latencyMs} ms
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </section>

              {/* Recent Changelog */}
              <section className="glass-card rounded-2xl p-6">
                <div className="mb-4 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <History className="h-4 w-4 text-[var(--accent-soft-text)]" />
                    <h3 className="text-sm font-bold text-[var(--text-primary)]">
                      近期版本更新日志
                    </h3>
                  </div>
                  <span className="text-[11px] text-[var(--text-muted)]">
                    最新 {diagData?.changelog.length ?? 0} 个版本
                  </span>
                </div>

                <div className="max-h-80 space-y-3 overflow-y-auto pr-1">
                  {(diagData?.changelog ?? []).map((entry) => (
                    <div
                      key={entry.version}
                      className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-inset)] p-3.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="theme-accent-soft rounded-md px-2 py-0.5 text-[11px] font-bold tabular-nums">
                            {entry.version}
                          </span>
                          <span className="text-xs font-semibold text-[var(--text-primary)]">
                            {entry.title}
                          </span>
                        </div>
                        {entry.date && (
                          <span className="text-[10px] text-[var(--text-muted)] tabular-nums">
                            {entry.date}
                          </span>
                        )}
                      </div>
                      {entry.items.length > 0 && (
                        <ul className="mt-2 space-y-1 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                          {entry.items.slice(0, 3).map((line, i) => (
                            <li key={i} className="flex gap-1.5">
                              <span className="text-[var(--accent-soft-text)]">
                                ·
                              </span>
                              <span>{line}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
