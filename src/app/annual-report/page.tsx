"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  ChevronDown,
  Compass,
  Crosshair,
  ExternalLink,
  Frame,
  Grid3X3,
  ImageDown,
  LayoutGrid,
  Map as MapIcon,
  MapPin,
  Printer,
  RefreshCw,
  Tag,
  X,
} from "lucide-react";
import { domToPng } from "modern-screenshot";
import { EChartBox } from "@/components/charts/EChartBox";
import { AnnualCityCollage } from "@/components/routes/AnnualCityCollage";
import { AnnualRouteMatrixPoster } from "@/components/routes/AnnualRouteMatrixPoster";
import type {
  HeatmapSchemeId,
  MapStyleId,
} from "@/components/routes/CompositeRouteMap";
import { formatDistanceKm, formatDuration } from "@/lib/format";
import {
  loadMapPrefs,
  saveMapPrefs,
  type AnnualPosterView,
} from "@/lib/map-prefs";
import type { SportType } from "@/shared/schemas/domain";

const CompositeRouteMap = dynamic(
  () => import("@/components/routes/CompositeRouteMap"),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-[380px] w-full items-center justify-center rounded-xl bg-[#09090b] text-xs text-[#8e8a82]">
        正在加载年度地图与轨迹叠加...
      </div>
    ),
  }
);

interface HighlightItem {
  id: string;
  name: string;
  date: string;
  sportType: SportType;
  distanceM: number;
  durationSec: number;
  elevationGainM: number | null;
  loadTss: number | null;
  normalizedPower: number | null;
}

interface AnnualReportResponse {
  year: string;
  availableYears: string[];
  summary: {
    totalActivities: number;
    activeDays: number;
    longestStreak: number;
    totalDurationSec: number;
    totalDistanceKm: number;
    totalElevationM: number;
    totalLoadTss: number;
    totalCalories: number;
    everestsClimbed: number;
  };
  monthly: Array<{
    month: string;
    count: number;
    durationHours: number;
    distanceKm: number;
    elevationM: number;
    loadTss: number;
  }>;
  sports: Array<{
    sport: SportType;
    count: number;
    durationSec: number;
    distanceM: number;
    loadTss: number;
  }>;
  heatmap: Array<[string, number]>;
  zones: {
    hrHours: number[];
    powerHours: number[];
  };
  highlights: {
    longestDistance: HighlightItem | null;
    longestDuration: HighlightItem | null;
    highestLoad: HighlightItem | null;
    biggestClimb: HighlightItem | null;
    highestNp: HighlightItem | null;
  };
  fitnessWellness: {
    peakCtl: number | null;
    latestCtl: number | null;
    peakEftp: number | null;
    peakVo2Max: number | null;
    avgHrv: number | null;
    avgRestingHr: number | null;
    avgSleepHours: number | null;
    avgSleepScore: number | null;
    avgBodyBatteryHigh: number | null;
    wellnessDaysTracked: number;
  };
}

interface RouteItem {
  activityId: string;
  icuActivityId: string;
  date: string;
  name: string;
  sportType: string;
  distanceM: number;
  durationSec: number;
  elevationGainM: number | null;
  loadTss: number | null;
  bounds: [[number, number], [number, number]] | null;
  points: Array<[number, number]>;
}

interface RoutesResponse {
  year: string;
  totalCandidates: number;
  cachedCount: number;
  remainingCount: number;
  routes: RouteItem[];
}

/** Build a normalized SVG path for a single GPS route */
function buildRouteSvgPath(
  points: Array<[number, number]>,
  width = 220,
  height = 128,
  pad = 14
): { d: string; start: [number, number]; end: [number, number] } | null {
  if (points.length < 2) return null;
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const [lat, lng] of points) {
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
  }
  const cosLat = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180);
  const spanX = Math.max((maxLng - minLng) * cosLat, 1e-5);
  const spanY = Math.max(maxLat - minLat, 1e-5);

  const innerW = width - pad * 2;
  const innerH = height - pad * 2;
  const scale = Math.min(innerW / spanX, innerH / spanY);
  const offsetX = pad + (innerW - spanX * scale) / 2;
  const offsetY = pad + (innerH - spanY * scale) / 2;

  const project = ([lat, lng]: [number, number]): [number, number] => [
    Math.round((offsetX + (lng - minLng) * cosLat * scale) * 10) / 10,
    Math.round((offsetY + (maxLat - lat) * scale) * 10) / 10,
  ];

  const projected = points.map(project);
  let d = `M${projected[0][0]},${projected[0][1]}`;
  if (projected.length === 2) {
    d += ` L${projected[1][0]},${projected[1][1]}`;
  } else {
    for (let i = 1; i < projected.length - 1; i++) {
      const xc =
        Math.round(((projected[i][0] + projected[i + 1][0]) * 0.5) * 10) / 10;
      const yc =
        Math.round(((projected[i][1] + projected[i + 1][1]) * 0.5) * 10) / 10;
      d += ` Q${projected[i][0]},${projected[i][1]} ${xc},${yc}`;
    }
    const last = projected[projected.length - 1];
    d += ` L${last[0]},${last[1]}`;
  }

  return {
    d,
    start: projected[0],
    end: projected[projected.length - 1],
  };
}

/** Build an all-year GPS heatmap overlay centered on the main riding cluster */
function buildOverlayPaths(
  routes: RouteItem[],
  width = 920,
  height = 360,
  pad = 26
): { paths: string[]; routeCount: number } {
  const valid = routes.filter((r) => r.points.length >= 2);
  if (valid.length === 0) return { paths: [], routeCount: 0 };

  // Find median center to filter out far-away outlier trips (> 1.2 deg away)
  const centers = valid.map((r) => {
    const mid = r.points[Math.floor(r.points.length / 2)];
    return mid;
  });
  const sortedLat = centers.map((c) => c[0]).sort((a, b) => a - b);
  const sortedLng = centers.map((c) => c[1]).sort((a, b) => a - b);
  const medLat = sortedLat[Math.floor(sortedLat.length / 2)];
  const medLng = sortedLng[Math.floor(sortedLng.length / 2)];

  const mainCluster = valid.filter((r) => {
    const mid = r.points[Math.floor(r.points.length / 2)];
    return (
      Math.abs(mid[0] - medLat) < 1.2 && Math.abs(mid[1] - medLng) < 1.2
    );
  });

  const target = mainCluster.length > 0 ? mainCluster : valid;
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const r of target) {
    for (const [lat, lng] of r.points) {
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
    }
  }

  const cosLat = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180);
  const spanX = Math.max((maxLng - minLng) * cosLat, 1e-5);
  const spanY = Math.max(maxLat - minLat, 1e-5);
  const innerW = width - pad * 2;
  const innerH = height - pad * 2;
  const scale = Math.min(innerW / spanX, innerH / spanY);
  const offsetX = pad + (innerW - spanX * scale) / 2;
  const offsetY = pad + (innerH - spanY * scale) / 2;

  const paths = target.map((r) =>
    r.points
      .map(([lat, lng], i) => {
        const x =
          Math.round((offsetX + (lng - minLng) * cosLat * scale) * 10) / 10;
        const y = Math.round((offsetY + (maxLat - lat) * scale) * 10) / 10;
        return `${i === 0 ? "M" : "L"}${x},${y}`;
      })
      .join(" ")
  );

  return { paths, routeCount: target.length };
}

/** Unified trajectory stroke & glow palette shared by Annual Poster & Route Gallery */
const ANNUAL_TRAJECTORY_PALETTES: Array<{
  id: HeatmapSchemeId;
  label: string;
  hex: string;
}> = [
  { id: "moss", label: "山林苔绿 Moss", hex: "#4f850d" },
  { id: "hot", label: "炙热赤橙 Hot", hex: "#f05223" },
  { id: "gold", label: "黑金香槟 Gold", hex: "#d4a373" },
  { id: "blue", label: "山溪冰蓝 Blue", hex: "#38bdf8" },
  { id: "gray", label: "极简岩炭 Gray", hex: "#64748b" },
];

function getGalleryRouteStroke(
  scheme: HeatmapSchemeId,
  isDark: boolean
): { stroke: string; glow: string } {
  if (!isDark) {
    switch (scheme) {
      case "moss":
        return { stroke: "#3f6c08", glow: "rgba(79,133,13,0.22)" };
      case "hot":
      case "orange":
        return { stroke: "#d9480f", glow: "rgba(232,106,23,0.22)" };
      case "gold":
        return { stroke: "#926227", glow: "rgba(180,128,62,0.22)" };
      case "blue":
        return { stroke: "#0369a1", glow: "rgba(14,165,233,0.2)" };
      case "purple":
        return { stroke: "#7e22ce", glow: "rgba(168,85,247,0.2)" };
      default:
        return { stroke: "#1c2218", glow: "rgba(28,34,24,0.16)" };
    }
  }
  switch (scheme) {
    case "moss":
      return { stroke: "#a8e657", glow: "rgba(124,194,37,0.3)" };
    case "hot":
    case "orange":
      return { stroke: "#f05223", glow: "rgba(240,82,35,0.34)" };
    case "gold":
      return { stroke: "#e2b278", glow: "rgba(226,178,120,0.3)" };
    case "blue":
      return { stroke: "#38bdf8", glow: "rgba(56,189,248,0.3)" };
    case "purple":
      return { stroke: "#f472b6", glow: "rgba(236,72,153,0.32)" };
    default:
      return { stroke: "#f4f4f5", glow: "rgba(255,255,255,0.26)" };
  }
}

type ExportSectionKey =
  | "hero"
  | "poster"
  | "gallery"
  | "highlights"
  | "heatmap"
  | "monthly"
  | "zones";

const EXPORT_SECTIONS_KEY = "garmin_icu_annual_export_sections_v1";

const EXPORT_SECTION_ITEMS: Array<{
  key: ExportSectionKey;
  label: string;
  desc: string;
}> = [
  { key: "hero", label: "核心数据与体能画像", desc: "总距离/爬升/时长/负荷与出勤环" },
  { key: "poster", label: "年度城市肌理艺术海报", desc: "当前所选多城融合/轨迹矩阵/单城全景" },
  { key: "gallery", label: "每次训练路线图鉴", desc: "单次训练轨迹卡片画廊" },
  { key: "highlights", label: "年度之最", desc: "5 项个人年度纪录卡片" },
  { key: "heatmap", label: "全年训练负荷热力图", desc: "365 天日历热力分布" },
  { key: "monthly", label: "1–12 月训练节奏", desc: "月度距离/负荷/时长与爬升趋势" },
  { key: "zones", label: "全年强度区间分布", desc: "功率 vs 心率 Z1–Z7 累计时长" },
];

const DEFAULT_EXPORT_SECTIONS: Record<ExportSectionKey, boolean> = {
  hero: true,
  poster: true,
  gallery: false,
  highlights: true,
  heatmap: true,
  monthly: true,
  zones: true,
};

export default function AnnualReportPage() {
  const qc = useQueryClient();
  const [selectedYear, setSelectedYear] = useState<string>(
    String(new Date().getFullYear())
  );
  const [monthlyMetric, setMonthlyMetric] = useState<
    "distanceKm" | "loadTss" | "durationHours"
  >("distanceKm");
  const [showAllRoutes, setShowAllRoutes] = useState(false);
  const [annualMapStyle, setAnnualMapStyle] =
    useState<MapStyleId>("city-black-gold");
  const [annualHeatScheme, setAnnualHeatScheme] =
    useState<HeatmapSchemeId>("gold");
  const [annualShowLabels, setAnnualShowLabels] = useState(false);
  const [showPosterFrame, setShowPosterFrame] = useState(true);
  const [posterView, setPosterView] = useState<AnnualPosterView>("collage");
  const [posterCity, setPosterCity] = useState("SHENZHEN");
  const [posterCenter, setPosterCenter] = useState({
    lat: 22.62,
    lng: 114.32,
    zoom: 11,
  });
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [resetMapSignal, setResetMapSignal] = useState(0);
  const [isHydratingRoutes, setIsHydratingRoutes] = useState(false);
  const hydratingRef = useRef(false);
  const prefsHydratedRef = useRef(false);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const reportRef = useRef<HTMLDivElement | null>(null);
  const [isDark, setIsDark] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [isExportingImage, setIsExportingImage] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportSections, setExportSections] = useState<
    Record<ExportSectionKey, boolean>
  >(DEFAULT_EXPORT_SECTIONS);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(EXPORT_SECTIONS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<
          Record<ExportSectionKey, boolean>
        >;
        setExportSections((prev) => ({ ...prev, ...parsed }));
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (!exportMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (
        exportMenuRef.current &&
        !exportMenuRef.current.contains(e.target as Node)
      ) {
        setExportMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [exportMenuOpen]);

  const updateExportSections = (
    updater: (
      prev: Record<ExportSectionKey, boolean>
    ) => Record<ExportSectionKey, boolean>
  ) => {
    setExportSections((prev) => {
      const next = updater(prev);
      try {
        window.localStorage.setItem(EXPORT_SECTIONS_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const selectedExportCount = Object.values(exportSections).filter(Boolean).length;

  const handleConfirmPrint = () => {
    if (selectedExportCount === 0) return;
    setExportMenuOpen(false);
    window.setTimeout(() => {
      window.print();
    }, 80);
  };

  const handleExportLongPng = async () => {
    if (selectedExportCount === 0 || !reportRef.current || isExportingImage) {
      return;
    }
    setExportError(null);
    setExportMenuOpen(false);
    setIsExportingImage(true);
    try {
      // Wait for DOM & ECharts ResizeObserver to settle after hiding unselected sections
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      await new Promise((r) => setTimeout(r, 180));

      const node = reportRef.current;
      const height = node.scrollHeight || 1600;
      const safeScale = height > 7000 ? 1.5 : 2;

      const dataUrl = await domToPng(node, {
        scale: safeScale,
        backgroundColor: isDark ? "#121512" : "#f4f3ee",
        filter: (el) => {
          if (
            el instanceof HTMLElement &&
            typeof el.className === "string" &&
            el.className.includes("print:hidden")
          ) {
            return false;
          }
          return true;
        },
        fetch: {
          requestInit: { mode: "cors" },
          bypassingCache: false,
        },
      });

      const link = document.createElement("a");
      link.download = `annual-report-${data?.year ?? selectedYear}.png`;
      link.href = dataUrl;
      link.click();
    } catch (err) {
      setExportError(
        err instanceof Error ? `长图导出失败：${err.message}` : "长图导出失败，请重试"
      );
    } finally {
      setIsExportingImage(false);
    }
  };

  // Sync with global system / user theme mode (Light Komoot vs Dark Editorial)
  useEffect(() => {
    const syncMode = () => {
      setIsDark(document.documentElement.getAttribute("data-mode") === "dark");
    };
    syncMode();
    window.addEventListener("gi-theme-change", syncMode);
    return () => window.removeEventListener("gi-theme-change", syncMode);
  }, []);

  // Restore saved map & poster preferences on mount
  useEffect(() => {
    const saved = loadMapPrefs({ heatScheme: "gold" });
    setAnnualMapStyle(saved.mapStyle);
    setAnnualHeatScheme(saved.heatScheme);
    setAnnualShowLabels(saved.showLabels);
    setShowPosterFrame(saved.showPosterFrame);
    setPosterView(saved.annualPosterView);
    setPosterCity(saved.posterCity);
    prefsHydratedRef.current = true;
  }, []);

  // Automatically persist style changes across sessions & pages
  useEffect(() => {
    if (!prefsHydratedRef.current) return;
    saveMapPrefs({
      mapStyle: annualMapStyle,
      heatScheme: annualHeatScheme,
      showLabels: annualShowLabels,
      showPosterFrame,
      annualPosterView: posterView,
      posterCity,
    });
  }, [
    annualMapStyle,
    annualHeatScheme,
    annualShowLabels,
    showPosterFrame,
    posterView,
    posterCity,
  ]);

  const { data, isLoading } = useQuery<AnnualReportResponse>({
    queryKey: ["annual-report", selectedYear],
    queryFn: () =>
      fetch(`/api/annual-report?year=${selectedYear}`).then((r) => r.json()),
  });

  const { data: routesData } = useQuery<RoutesResponse>({
    queryKey: ["annual-routes", selectedYear],
    queryFn: () =>
      fetch(`/api/annual-report/routes?year=${selectedYear}`).then((r) =>
        r.json()
      ),
  });

  // Automatically hydrate missing GPS routes in background batches
  useEffect(() => {
    if (!routesData || routesData.remainingCount <= 0 || hydratingRef.current) {
      return;
    }
    let cancelled = false;
    hydratingRef.current = true;
    setIsHydratingRoutes(true);

    (async () => {
      try {
        let remaining = routesData.remainingCount;
        let rounds = 0;
        while (remaining > 0 && rounds < 12 && !cancelled) {
          rounds++;
          const res = await fetch("/api/annual-report/routes", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ year: selectedYear, batchSize: 20 }),
          });
          if (!res.ok) break;
          const json = (await res.json()) as RoutesResponse;
          remaining = json.remainingCount;
          qc.setQueryData(["annual-routes", selectedYear], json);
          if (!json.routes || remaining <= 0) break;
        }
      } finally {
        hydratingRef.current = false;
        if (!cancelled) setIsHydratingRoutes(false);
      }
    })();

    return () => {
      cancelled = true;
      hydratingRef.current = false;
    };
  }, [selectedYear, routesData?.remainingCount, qc]);

  const overlay = useMemo(
    () => buildOverlayPaths(routesData?.routes ?? []),
    [routesData]
  );

  // Theme-adaptive Annual 365-Day Heatmap
  const heatmapOption = useMemo(() => {
    if (!data) return null;
    return {
      backgroundColor: "transparent",
      tooltip: {
        position: "top",
        backgroundColor: isDark ? "#171b17" : "#ffffff",
        borderColor: isDark ? "#2d352d" : "#dcdbd2",
        textStyle: { color: isDark ? "#f1f4ee" : "#1c2218", fontSize: 12 },
        formatter: (p: { value: [string, number] }) =>
          `${p.value[0]}<br/>训练负荷：<b>${p.value[1]} TSS</b>`,
      },
      visualMap: {
        min: 0,
        max: 220,
        type: "piecewise",
        orient: "horizontal",
        right: 12,
        top: 0,
        textStyle: { color: isDark ? "#9aa395" : "#5c6556", fontSize: 11 },
        pieces: isDark
          ? [
              { min: 1, max: 45, label: "轻度", color: "#2d3b1e" },
              { min: 46, max: 95, label: "中等", color: "#4a6c22" },
              { min: 96, max: 160, label: "高强度", color: "#6fa824" },
              { min: 161, label: "巅峰", color: "#a8e657" },
            ]
          : [
              { min: 1, max: 45, label: "轻度", color: "#d5e8b8" },
              { min: 46, max: 95, label: "中等", color: "#92c44d" },
              { min: 96, max: 160, label: "高强度", color: "#5a9610" },
              { min: 161, label: "巅峰", color: "#325806" },
            ],
      },
      calendar: {
        top: 38,
        left: 34,
        right: 16,
        cellSize: ["auto", 15],
        range: data.year,
        itemStyle: {
          color: isDark ? "#1e241e" : "#eae8e0",
          borderWidth: 2.5,
          borderColor: isDark ? "#171b17" : "#ffffff",
        },
        yearLabel: { show: false },
        monthLabel: { color: isDark ? "#9aa395" : "#5c6556", fontSize: 11 },
        dayLabel: {
          firstDay: 1,
          nameMap: ["日", "一", "二", "三", "四", "五", "六"],
          color: isDark ? "#7c8578" : "#6c7566",
          fontSize: 10,
        },
        splitLine: {
          lineStyle: { color: isDark ? "#283028" : "#dcdbd2" },
        },
      },
      series: {
        type: "heatmap",
        coordinateSystem: "calendar",
        data: data.heatmap,
      },
    };
  }, [data, isDark]);

  // Theme-adaptive Monthly Chart
  const monthlyOption = useMemo(() => {
    const m = data?.monthly ?? [];
    const metricLabel =
      monthlyMetric === "distanceKm"
        ? "月度距离 (km)"
        : monthlyMetric === "loadTss"
          ? "月度负荷 (TSS)"
          : "月度时长 (h)";

    const axisLabelColor = isDark ? "#9aa395" : "#5c6556";
    const axisLineColor = isDark ? "#2b332b" : "#dcdbd2";
    const splitLineColor = isDark
      ? "rgba(241,244,238,0.06)"
      : "rgba(28,34,24,0.07)";

    return {
      backgroundColor: "transparent",
      tooltip: {
        trigger: "axis",
        backgroundColor: isDark ? "#171b17" : "#ffffff",
        borderColor: isDark ? "#2d352d" : "#dcdbd2",
        textStyle: { color: isDark ? "#f1f4ee" : "#1c2218", fontSize: 12 },
      },
      legend: { top: 0, textStyle: { color: axisLabelColor, fontSize: 11 } },
      grid: { left: 46, right: 46, top: 36, bottom: 24 },
      xAxis: {
        type: "category",
        data: m.map((x) => x.month),
        axisLine: { lineStyle: { color: axisLineColor } },
        axisLabel: { color: axisLabelColor, fontSize: 11 },
      },
      yAxis: [
        {
          type: "value",
          name: metricLabel,
          nameTextStyle: { color: axisLabelColor, fontSize: 10 },
          splitLine: { lineStyle: { color: splitLineColor } },
          axisLabel: { color: axisLabelColor, fontSize: 11 },
        },
        {
          type: "value",
          name: "爬升 (m)",
          nameTextStyle: { color: axisLabelColor, fontSize: 10 },
          splitLine: { show: false },
          axisLabel: { color: axisLabelColor, fontSize: 11 },
        },
      ],
      series: [
        {
          name: metricLabel,
          type: "bar",
          barMaxWidth: 24,
          data: m.map((x) => x[monthlyMetric]),
          itemStyle: {
            color: isDark ? "#7cc225" : "#4f850d",
            borderRadius: [4, 4, 0, 0],
          },
        },
        {
          name: "月度爬升 (m)",
          type: "line",
          yAxisIndex: 1,
          smooth: true,
          symbolSize: 5,
          data: m.map((x) => x.elevationM),
          lineStyle: { color: "#e86a17", width: 2 },
          itemStyle: { color: "#e86a17" },
        },
      ],
    };
  }, [data, monthlyMetric, isDark]);

  const zonesOption = useMemo(() => {
    if (!data) return null;
    const labels = ["Z1", "Z2", "Z3", "Z4", "Z5", "Z6", "Z7"];
    const axisLabelColor = isDark ? "#9aa395" : "#5c6556";
    const axisLineColor = isDark ? "#2b332b" : "#dcdbd2";
    const splitLineColor = isDark
      ? "rgba(241,244,238,0.06)"
      : "rgba(28,34,24,0.07)";

    return {
      backgroundColor: "transparent",
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        backgroundColor: isDark ? "#171b17" : "#ffffff",
        borderColor: isDark ? "#2d352d" : "#dcdbd2",
        textStyle: { color: isDark ? "#f1f4ee" : "#1c2218", fontSize: 12 },
      },
      legend: { top: 0, textStyle: { color: axisLabelColor, fontSize: 11 } },
      grid: { left: 42, right: 16, top: 34, bottom: 24 },
      xAxis: {
        type: "category",
        data: labels,
        axisLine: { lineStyle: { color: axisLineColor } },
        axisLabel: { color: axisLabelColor, fontSize: 11 },
      },
      yAxis: {
        type: "value",
        name: "小时",
        nameTextStyle: { color: axisLabelColor, fontSize: 10 },
        splitLine: { lineStyle: { color: splitLineColor } },
        axisLabel: { color: axisLabelColor, fontSize: 11 },
      },
      series: [
        {
          name: "功率区间 (h)",
          type: "bar",
          barMaxWidth: 18,
          data: data.zones.powerHours,
          itemStyle: {
            color: isDark ? "#7cc225" : "#4f850d",
            borderRadius: [4, 4, 0, 0],
          },
        },
        {
          name: "心率区间 (h)",
          type: "bar",
          barMaxWidth: 18,
          data: data.zones.hrHours,
          itemStyle: {
            color: isDark ? "#e86a17" : "#d45b0d",
            borderRadius: [4, 4, 0, 0],
          },
        },
      ],
    };
  }, [data, isDark]);

  if (isLoading || !data) {
    return (
      <div className="space-y-4">
        <div className="h-52 animate-pulse rounded-2xl bg-[#111113]" />
        <div className="h-80 animate-pulse rounded-2xl bg-[#111113]" />
      </div>
    );
  }

  const s = data.summary;
  const fw = data.fitnessWellness;
  const totalHours = Math.round((s.totalDurationSec / 3600) * 10) / 10;
  const routes = routesData?.routes ?? [];
  const visibleRoutes = showAllRoutes ? routes : routes.slice(0, 12);
  const galleryStroke = getGalleryRouteStroke(annualHeatScheme, isDark);

  const highlightCards = [
    {
      title: "最远单次",
      metric: data.highlights.longestDistance
        ? formatDistanceKm(data.highlights.longestDistance.distanceM)
        : "--",
      item: data.highlights.longestDistance,
    },
    {
      title: "最长耗时",
      metric: data.highlights.longestDuration
        ? formatDuration(data.highlights.longestDuration.durationSec)
        : "--",
      item: data.highlights.longestDuration,
    },
    {
      title: "最高负荷",
      metric: data.highlights.highestLoad?.loadTss
        ? `${data.highlights.highestLoad.loadTss} TSS`
        : "--",
      item: data.highlights.highestLoad,
    },
    {
      title: "最大爬升",
      metric: data.highlights.biggestClimb?.elevationGainM
        ? `${data.highlights.biggestClimb.elevationGainM} m`
        : "--",
      item: data.highlights.biggestClimb,
    },
    {
      title: "最高 NP",
      metric: data.highlights.highestNp?.normalizedPower
        ? `${data.highlights.highestNp.normalizedPower} W`
        : "--",
      item: data.highlights.highestNp,
    },
  ];

  return (
    <div
      ref={reportRef}
      className="glass-card mx-auto max-w-[1320px] space-y-6 rounded-3xl p-5 text-[var(--text-primary)] sm:p-8"
    >
      {/* Top Editorial Masthead */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-hairline)] pb-6">
        <div>
          <div className="text-[11px] font-semibold tracking-[0.26em] text-[var(--accent-soft-text)] uppercase">
            Annual Endurance Dossier · {data.year}
          </div>
          <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-[var(--text-primary)] sm:text-3xl">
            {data.year} 年度运动报告
          </h1>
        </div>

        <div
          className={`flex flex-wrap items-center gap-2.5 print:hidden ${
            isExportingImage ? "hidden" : ""
          }`}
        >
          <div className="komoot-segment-track flex rounded-xl p-1 text-xs">
            {data.availableYears.map((y) => (
              <button
                key={y}
                onClick={() => {
                  setSelectedYear(y);
                  setShowAllRoutes(false);
                }}
                className={`rounded-lg px-3.5 py-1 font-semibold tabular-nums transition ${
                  data.year === y
                    ? "theme-btn-primary"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                {y}
              </button>
            ))}
          </div>

          <div ref={exportMenuRef} className="relative">
            <button
              onClick={() => setExportMenuOpen((v) => !v)}
              disabled={isExportingImage}
              className="theme-btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition disabled:opacity-60"
            >
              {isExportingImage ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ImageDown className="h-3.5 w-3.5" />
              )}
              {isExportingImage ? "正在生成长图..." : "导出年度长图"}
              <span className="rounded-md bg-white/20 px-1.5 py-0.5 text-[10px] font-bold tabular-nums">
                {selectedExportCount}/7
              </span>
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform ${
                  exportMenuOpen ? "rotate-180" : ""
                }`}
              />
            </button>

            {exportMenuOpen && (
              <div className="absolute right-0 z-50 mt-2 w-72 rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-card)] p-3.5 shadow-2xl">
                <div className="mb-2.5 flex items-center justify-between">
                  <span className="text-xs font-bold text-[var(--text-primary)]">
                    选择导出模块
                  </span>
                  <div className="flex items-center gap-1.5 text-[11px]">
                    <button
                      onClick={() =>
                        updateExportSections(() => ({
                          hero: true,
                          poster: true,
                          gallery: true,
                          highlights: true,
                          heatmap: true,
                          monthly: true,
                          zones: true,
                        }))
                      }
                      className="rounded-md px-1.5 py-0.5 text-[var(--text-muted)] transition hover:bg-[var(--surface-pill)] hover:text-[var(--text-primary)]"
                    >
                      全选
                    </button>
                    <button
                      onClick={() =>
                        updateExportSections(() => ({
                          hero: true,
                          poster: true,
                          gallery: false,
                          highlights: true,
                          heatmap: true,
                          monthly: false,
                          zones: false,
                        }))
                      }
                      className="rounded-md px-1.5 py-0.5 text-[var(--accent-soft-text)] transition hover:bg-[var(--accent-soft)]"
                    >
                      精简海报
                    </button>
                  </div>
                </div>

                <div className="space-y-1">
                  {EXPORT_SECTION_ITEMS.map((item) => {
                    const checked = exportSections[item.key];
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() =>
                          updateExportSections((prev) => ({
                            ...prev,
                            [item.key]: !prev[item.key],
                          }))
                        }
                        className={`flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2 text-left transition ${
                          checked
                            ? "bg-[var(--surface-inset)]"
                            : "opacity-65 hover:bg-[var(--surface-inset)]/60 hover:opacity-100"
                        }`}
                      >
                        <span
                          className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition ${
                            checked
                              ? "border-transparent bg-[var(--accent-strong)] text-white"
                              : "border-[var(--border-hover)] bg-transparent"
                          }`}
                        >
                          {checked && <Check className="h-3 w-3 stroke-[3]" />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-xs font-semibold text-[var(--text-primary)]">
                            {item.label}
                          </span>
                          <span className="block truncate text-[10px] text-[var(--text-muted)]">
                            {item.desc}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>

                <button
                  onClick={handleExportLongPng}
                  disabled={selectedExportCount === 0}
                  className="theme-btn-primary mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ImageDown className="h-3.5 w-3.5" />
                  导出高清长图 PNG（不分页）
                </button>
                <button
                  onClick={handleConfirmPrint}
                  disabled={selectedExportCount === 0}
                  className="mt-1.5 flex w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-inset)] py-1.5 text-[11px] font-medium text-[var(--text-secondary)] transition hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Printer className="h-3 w-3" />
                  打印 / 另存 PDF
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {exportError && !isExportingImage && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2 text-xs text-rose-600 dark:text-rose-300">
          {exportError}
        </div>
      )}

      {/* Hero Editorial Figures */}
      <section
        className={`grid gap-6 lg:grid-cols-12 ${
          exportSections.hero ? "" : isExportingImage ? "hidden" : "print:hidden"
        }`}
      >
        <div className="flex flex-col justify-between rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-inset)] p-6 lg:col-span-8">
          <div>
            <p className="text-xs tracking-wide text-[var(--text-muted)]">
              全年活跃 <span className="font-bold text-[var(--text-primary)]">{s.activeDays}</span> 天 ·
              完成 <span className="font-bold text-[var(--text-primary)]">{s.totalActivities}</span> 次训练 ·
              最长连续 <span className="font-bold text-[var(--accent-soft-text)]">{s.longestStreak}</span> 天
            </p>
            <div className="mt-6 grid grid-cols-2 gap-6 sm:grid-cols-4">
              <div>
                <div className="text-[11px] font-medium tracking-wider text-[var(--text-muted)] uppercase">
                  总距离
                </div>
                <div className="mt-1 text-3xl font-bold tracking-tight text-[var(--text-primary)] tabular-nums">
                  {s.totalDistanceKm.toLocaleString()}
                  <span className="ml-1 text-xs font-normal text-[var(--text-muted)]">km</span>
                </div>
              </div>
              <div>
                <div className="text-[11px] font-medium tracking-wider text-[var(--text-muted)] uppercase">
                  总爬升
                </div>
                <div className="mt-1 text-3xl font-bold tracking-tight text-[var(--accent-soft-text)] tabular-nums">
                  {s.totalElevationM.toLocaleString()}
                  <span className="ml-1 text-xs font-normal text-[var(--text-muted)]">m</span>
                </div>
              </div>
              <div>
                <div className="text-[11px] font-medium tracking-wider text-[var(--text-muted)] uppercase">
                  总时长
                </div>
                <div className="mt-1 text-3xl font-bold tracking-tight text-[var(--text-primary)] tabular-nums">
                  {totalHours}
                  <span className="ml-1 text-xs font-normal text-[var(--text-muted)]">h</span>
                </div>
              </div>
              <div>
                <div className="text-[11px] font-medium tracking-wider text-[var(--text-muted)] uppercase">
                  总负荷
                </div>
                <div className="mt-1 text-3xl font-bold tracking-tight text-[var(--text-primary)] tabular-nums">
                  {s.totalLoadTss.toLocaleString()}
                  <span className="ml-1 text-xs font-normal text-[var(--text-muted)]">TSS</span>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-hairline)] pt-4 text-xs text-[var(--text-muted)]">
            <span>
              累计攀登高度相当于{" "}
              <strong className="font-semibold text-[var(--accent-soft-text)]">
                {s.everestsClimbed} 座珠穆朗玛峰
              </strong>
            </span>
            <span className="tabular-nums">
              累计消耗 {Math.round(s.totalCalories / 1000).toLocaleString()}k kcal
            </span>
          </div>
        </div>

        {/* Right: Annual Attendance Ring + Garmin × ICU Portrait */}
        <div className="flex flex-col justify-between rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-inset)] p-6 lg:col-span-4">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-[11px] font-medium tracking-wider text-[var(--text-muted)] uppercase">
                年度出勤与体能峰值
              </div>
              <div className="mt-1 text-2xl font-bold text-[var(--text-primary)] tabular-nums">
                {Math.round((s.activeDays / 365) * 1000) / 10}%
                <span className="ml-2 text-xs font-normal text-[var(--text-muted)]">
                  {s.activeDays} / 365 天
                </span>
              </div>
            </div>
            {(() => {
              const pct = Math.min(100, (s.activeDays / 365) * 100);
              const r = 24;
              const circ = 2 * Math.PI * r;
              const dash = circ - (pct / 100) * circ;
              return (
                <svg className="h-14 w-14 -rotate-90" viewBox="0 0 60 60">
                  <circle
                    cx="30"
                    cy="30"
                    r={r}
                    fill="none"
                    stroke={isDark ? "#283028" : "#dcdbd2"}
                    strokeWidth="4.5"
                  />
                  <circle
                    cx="30"
                    cy="30"
                    r={r}
                    fill="none"
                    stroke="var(--accent)"
                    strokeWidth="4.5"
                    strokeLinecap="round"
                    strokeDasharray={circ}
                    strokeDashoffset={dash}
                  />
                </svg>
              );
            })()}
          </div>

          <div className="mt-5 grid grid-cols-2 gap-3 border-t border-[var(--border-hairline)] pt-4 text-xs">
            <div>
              <div className="text-[11px] text-[var(--text-muted)]">峰值 CTL / eFTP</div>
              <div className="mt-0.5 font-semibold text-[var(--text-primary)] tabular-nums">
                {fw.peakCtl ?? "--"} · {fw.peakEftp ? `${Math.round(fw.peakEftp)}W` : "--"}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[var(--text-muted)]">年均 HRV / RHR</div>
              <div className="mt-0.5 font-semibold text-[var(--text-primary)] tabular-nums">
                {fw.avgHrv ? `${fw.avgHrv}ms` : "--"} · {fw.avgRestingHr ?? "--"}bpm
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[var(--text-muted)]">年均睡眠</div>
              <div className="mt-0.5 font-semibold text-[var(--text-primary)] tabular-nums">
                {fw.avgSleepHours ? `${fw.avgSleepHours} h` : "--"}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[var(--text-muted)]">年均 Body Battery</div>
              <div className="mt-0.5 font-semibold text-[var(--accent-soft-text)] tabular-nums">
                {fw.avgBodyBatteryHigh ?? "--"}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          SECTION: CITY-MAP × STRAVA ANNUAL ART POSTER (年度城市肌理热力海报)
          ===================================================================== */}
      <section
        className={`rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-inset)] p-6 ${
          exportSections.poster ? "" : isExportingImage ? "hidden" : "print:hidden"
        }`}
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Compass className="h-4 w-4 text-[var(--accent-soft-text)]" />
            <div>
              <h2 className="text-sm font-bold tracking-wide text-[var(--text-primary)]">
                {data.year} 年度城市肌理艺术海报（City-Map × Strava 高清热力）
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                已叠加 {overlay.routeCount} 条户外高清平滑 GPS 轨迹 · 点击任意路线聚光灯高亮，或开启画框截图典藏
              </p>
            </div>
          </div>

          <div
            className={`flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)] print:hidden ${
              isExportingImage ? "hidden" : ""
            }`}
          >
            {/* Poster View Mode: Multi-City Collage vs Single Map */}
            <div className="komoot-segment-track flex rounded-xl p-0.5">
              <button
                onClick={() => {
                  setPosterView("collage");
                  setSelectedRouteId(null);
                }}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 transition ${
                  posterView === "collage"
                    ? "theme-btn-primary font-semibold"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                <LayoutGrid className="h-3 w-3" />
                多城融合
              </button>
              <button
                onClick={() => {
                  setPosterView("matrix");
                  setSelectedRouteId(null);
                }}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 transition ${
                  posterView === "matrix"
                    ? "theme-btn-primary font-semibold"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Grid3X3 className="h-3 w-3" />
                轨迹矩阵
              </button>
              <button
                onClick={() => {
                  setPosterView("single");
                  setSelectedRouteId(null);
                }}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 transition ${
                  posterView === "single"
                    ? "theme-btn-primary font-semibold"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                <MapIcon className="h-3 w-3" />
                单城全景
              </button>
            </div>

            {/* City-Map Urban Fabric Style Pills */}
            <div className="komoot-segment-track flex flex-wrap rounded-xl p-0.5">
              {(
                [
                  { id: "city-black-gold", label: "黑金高定" },
                  { id: "city-noir", label: "黑白极简" },
                  { id: "city-nordic", label: "简约灰" },
                  { id: "city-river", label: "江河午夜" },
                  { id: "city-parchment", label: "暖米纸" },
                  { id: "art-void", label: "纯黑星图" },
                ] as Array<{ id: MapStyleId; label: string }>
              ).map((m) => (
                <button
                  key={m.id}
                  onClick={() => setAnnualMapStyle(m.id)}
                  className={`rounded-lg px-2.5 py-1 transition ${
                    annualMapStyle === m.id
                      ? "theme-btn-primary font-semibold"
                      : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {/* Unified Trajectory Color Palette (shared across Collage / Matrix / Single / Route Gallery) */}
            <div className="komoot-segment-track flex items-center gap-1.5 rounded-xl px-2.5 py-1.5">
              {ANNUAL_TRAJECTORY_PALETTES.map((c) => (
                <button
                  key={c.id}
                  onClick={() => setAnnualHeatScheme(c.id)}
                  title={c.label}
                  className={`h-4 w-4 rounded-full border transition ${
                    annualHeatScheme === c.id
                      ? "scale-115 border-[var(--text-primary)] ring-2 ring-[var(--accent)]/40"
                      : "border-black/20 opacity-75 hover:opacity-100"
                  }`}
                  style={{ backgroundColor: c.hex }}
                />
              ))}
            </div>

            {/* Pure Urban Fabric vs Labels toggle (only when Single Map has map tiles) */}
            {posterView === "single" && annualMapStyle !== "art-void" && (
              <button
                onClick={() => setAnnualShowLabels((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 font-medium transition ${
                  annualShowLabels
                    ? "theme-nav-active border-transparent"
                    : "border-[var(--border-hairline)] bg-[var(--surface-card)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Tag className="h-3 w-3" />
                {annualShowLabels ? "地名已开" : "纯净无字"}
              </button>
            )}

            {/* Gallery Frame toggle (applicable to Collage & Single views) */}
            {posterView !== "matrix" && (
              <button
                onClick={() => setShowPosterFrame((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 font-medium transition ${
                  showPosterFrame
                    ? "theme-nav-active border-transparent"
                    : "border-[var(--border-hairline)] bg-[var(--surface-card)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Frame className="h-3 w-3" />
                画框铭牌
              </button>
            )}

            {/* Reset View (only for interactive Single Map) */}
            {posterView === "single" && (
              <button
                onClick={() => {
                  setSelectedRouteId(null);
                  setResetMapSignal((n) => n + 1);
                }}
                title="回到年度主骑行区"
                className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-card)] px-2.5 py-1.5 text-[var(--text-muted)] transition hover:text-[var(--text-primary)]"
              >
                <Crosshair className="h-3 w-3" />
              </button>
            )}

            {isHydratingRoutes && routesData && (
              <span className="theme-accent-soft inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-medium">
                <RefreshCw className="h-3 w-3 animate-spin" />
                {routesData.cachedCount}/{routesData.totalCandidates}
              </span>
            )}
          </div>
        </div>

        {routes.length > 0 ? (
          posterView === "matrix" ? (
            <AnnualRouteMatrixPoster
              year={data.year}
              routes={routes}
              mapStyle={annualMapStyle}
              heatScheme={annualHeatScheme}
              totalDistanceKm={s.totalDistanceKm}
              totalElevationM={s.totalElevationM}
              totalHours={totalHours}
            />
          ) : posterView === "collage" ? (
            <AnnualCityCollage
              year={data.year}
              routes={routes}
              mapStyle={annualMapStyle}
              heatScheme={annualHeatScheme}
              showLabels={annualShowLabels}
              showPosterFrame={showPosterFrame}
              selectedRouteId={selectedRouteId}
              onSelectRoute={(r) =>
                setSelectedRouteId((prev) =>
                  prev === r.activityId ? null : r.activityId
                )
              }
            />
          ) : (() => {
            const isLightPoster =
              annualMapStyle === "city-nordic" ||
              annualMapStyle === "city-parchment" ||
              annualMapStyle === "gaode-street";
            const selectedAnnualRoute =
              routes.find((r) => r.activityId === selectedRouteId) ?? null;

            return (
              <div className="relative overflow-hidden rounded-xl border border-[#242220] bg-[#0a0907]">
                <CompositeRouteMap
                  routes={routes}
                  mapStyle={annualMapStyle}
                  showLabels={annualShowLabels}
                  renderMode="heatmap"
                  heatScheme={annualHeatScheme}
                  heatIntensity={1.05}
                  strokeColor="#d4a373"
                  opacity={0.55}
                  selectedId={selectedRouteId}
                  onSelectRoute={(r) =>
                    setSelectedRouteId((prev) =>
                      prev === r.activityId ? null : r.activityId
                    )
                  }
                  onCenterChange={setPosterCenter}
                  resetViewSignal={resetMapSignal}
                  height={520}
                />

                {/* City-Map Gallery Double Hairline Border + Annual Plaque */}
                {showPosterFrame && (
                  <div className="pointer-events-none absolute inset-0 z-[430] flex flex-col justify-between p-4 sm:p-6">
                    <div
                      className={`pointer-events-none absolute inset-3 rounded-sm border sm:inset-4 ${
                        isLightPoster
                          ? "border-slate-900/25 shadow-[inset_0_0_0_5px_rgba(255,255,255,0.4)]"
                          : "border-[#d4a373]/38 shadow-[inset_0_0_0_5px_rgba(10,9,7,0.35)]"
                      }`}
                    />
                    <div
                      className={`pointer-events-none absolute inset-4 rounded-sm border sm:inset-5 ${
                        isLightPoster
                          ? "border-slate-900/12"
                          : "border-[#d4a373]/18"
                      }`}
                    />

                    {/* Top-Right Subtle Edition Stamp */}
                    <div className="flex justify-end pr-2 pt-1">
                      <span
                        className={`rounded-sm border px-2.5 py-0.5 font-mono text-[10px] tracking-[0.22em] uppercase backdrop-blur-sm ${
                          isLightPoster
                            ? "border-slate-900/20 bg-white/75 text-slate-700"
                            : "border-[#d4a373]/30 bg-[#0b0a08]/75 text-[#d4a373]"
                        }`}
                      >
                        EDITION {data.year}
                      </span>
                    </div>

                    {/* Bottom-Center Gallery Plaque (hidden while inspecting a single route) */}
                    {!selectedAnnualRoute && (
                      <div className="pointer-events-auto relative mx-auto mb-1 flex flex-col items-center">
                        <div
                          className={`rounded-sm border px-7 py-3 text-center shadow-2xl backdrop-blur-md ${
                            isLightPoster
                              ? "border-slate-900/20 bg-white/88 text-slate-900"
                              : "border-[#d4a373]/35 bg-[#0b0a08]/86 text-[#f5f2eb]"
                          }`}
                        >
                          <div className="flex items-center justify-center gap-2">
                            <input
                              type="text"
                              value={posterCity}
                              onChange={(e) => setPosterCity(e.target.value)}
                              aria-label="年度海报城市标题"
                              className="w-44 bg-transparent text-center font-serif text-xl font-semibold tracking-[0.28em] uppercase outline-none"
                            />
                          </div>
                          <div
                            className={`mx-auto my-1.5 h-px w-14 ${
                              isLightPoster
                                ? "bg-slate-900/30"
                                : "bg-[#d4a373]/60"
                            }`}
                          />
                          <div
                            className={`font-mono text-[10px] tracking-[0.18em] tabular-nums ${
                              isLightPoster
                                ? "text-slate-600"
                                : "text-[#d4a373]"
                            }`}
                          >
                            {data.year} ANNUAL CYCLING FABRIC ·{" "}
                            {Math.abs(posterCenter.lat).toFixed(4)}°{" "}
                            {posterCenter.lat >= 0 ? "N" : "S"}{" "}
                            {Math.abs(posterCenter.lng).toFixed(4)}°{" "}
                            {posterCenter.lng >= 0 ? "E" : "W"}
                          </div>
                          <div
                            className={`mt-1 text-[10px] tracking-[0.16em] uppercase tabular-nums ${
                              isLightPoster
                                ? "text-slate-500"
                                : "text-slate-400"
                            }`}
                          >
                            {routes.length} TRACKS ·{" "}
                            {s.totalDistanceKm.toLocaleString()} KM · ↑{" "}
                            {s.totalElevationM.toLocaleString()} M ·{" "}
                            {Math.round(s.totalDurationSec / 3600)} H
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Selected Route Spotlight HUD */}
                {selectedAnnualRoute && (
                  <div className="absolute right-5 bottom-5 left-5 z-[460] mx-auto flex max-w-[520px] flex-wrap items-center justify-between gap-3 rounded-xl border border-[#d4a373]/45 bg-[#0e0d0c]/94 px-4 py-3 text-xs text-[#f5f2eb] shadow-2xl backdrop-blur-xl">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-[10px] text-[#8e8a82]">
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2 w-2 rounded-full bg-emerald-400" />
                          起点
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2 w-2 rounded-full bg-rose-500" />
                          终点
                        </span>
                        <span>·</span>
                        <span className="tabular-nums">
                          {selectedAnnualRoute.date}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate text-sm font-semibold">
                        {selectedAnnualRoute.name}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[#c2bdb4] tabular-nums">
                        {formatDistanceKm(selectedAnnualRoute.distanceM)} ·{" "}
                        {formatDuration(selectedAnnualRoute.durationSec)}
                        {selectedAnnualRoute.elevationGainM
                          ? ` · ↑ ${selectedAnnualRoute.elevationGainM}m`
                          : ""}
                        {selectedAnnualRoute.loadTss
                          ? ` · ${selectedAnnualRoute.loadTss} TSS`
                          : ""}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <Link
                        href={`/activities/${selectedAnnualRoute.activityId}`}
                        className="inline-flex items-center gap-1 rounded-full bg-[#d4a373] px-3 py-1.5 text-xs font-medium text-[#0b0b0d] transition hover:bg-[#e6c296]"
                      >
                        遥测详情 <ExternalLink className="h-3 w-3" />
                      </Link>
                      <button
                        onClick={() => setSelectedRouteId(null)}
                        title="取消选中"
                        className="flex h-7 w-7 items-center justify-center rounded-full border border-white/10 text-[#8e8a82] hover:text-white"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })()
        ) : (
          <div className="flex h-52 items-center justify-center rounded-xl border border-dashed border-[#27272a] text-xs text-[#8e8a82]">
            {isHydratingRoutes
              ? "正在从 Intervals.icu 拉取户外 GPS 轨迹并叠加到地图..."
              : "该年度暂无户外 GPS 轨迹记录"}
          </div>
        )}
      </section>

      {/* =====================================================================
          SECTION: INDIVIDUAL TRAINING ROUTES GALLERY (每次训练路线画廊)
          ===================================================================== */}
      {routes.length > 0 && (
        <section
          className={`space-y-4 ${
            exportSections.gallery ? "" : isExportingImage ? "hidden" : "print:hidden"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <MapPin className="h-4 w-4 text-[var(--accent-soft-text)]" />
              <div>
                <h2 className="text-sm font-bold tracking-wide text-[var(--text-primary)]">
                  每次训练路线图鉴（共 {routes.length} 条户外路线）
                </h2>
                <p className="text-xs text-[var(--text-muted)]">
                  点击任意路线卡片可进入该次训练的完整功率与心率遥测看板
                </p>
              </div>
            </div>

            <div
              className={`flex flex-wrap items-center gap-2 print:hidden ${
                isExportingImage ? "hidden" : ""
              }`}
            >
              <div
                className="komoot-segment-track flex items-center gap-1.5 rounded-xl px-2.5 py-1.5"
                title="与年度城市肌理海报同步调节路线颜色"
              >
                <span className="mr-0.5 text-[11px] text-[var(--text-muted)]">
                  路线色系
                </span>
                {ANNUAL_TRAJECTORY_PALETTES.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => setAnnualHeatScheme(c.id)}
                    title={`${c.label}（同步年度海报）`}
                    className={`h-3.5 w-3.5 rounded-full border transition ${
                      annualHeatScheme === c.id
                        ? "scale-115 border-[var(--text-primary)] ring-2 ring-[var(--accent)]/40"
                        : "border-black/20 opacity-75 hover:opacity-100"
                    }`}
                    style={{ backgroundColor: c.hex }}
                  />
                ))}
              </div>

              {routes.length > 12 && (
                <button
                  onClick={() => setShowAllRoutes((v) => !v)}
                  className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-inset)] px-4 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:border-[var(--border-hover)] hover:text-[var(--text-primary)]"
                >
                  {showAllRoutes
                    ? "收起路线画廊"
                    : `展开全部 ${routes.length} 条路线`}
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
            {visibleRoutes.map((route) => {
              const svg = buildRouteSvgPath(route.points);
              return (
                <Link
                  key={route.activityId}
                  href={`/activities/${route.activityId}`}
                  className="glass-card-hover group flex flex-col justify-between overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-card)]"
                >
                  <div className="relative flex h-32 items-center justify-center border-b border-[var(--border-hairline)] bg-[var(--surface-inset)] p-2">
                    {svg && (
                      <svg
                        viewBox="0 0 220 128"
                        className="h-full w-full"
                        preserveAspectRatio="xMidYMid meet"
                      >
                        <path
                          d={svg.d}
                          fill="none"
                          stroke={galleryStroke.glow}
                          strokeWidth="4.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                        <path
                          d={svg.d}
                          fill="none"
                          stroke={galleryStroke.stroke}
                          strokeWidth="1.9"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                        <circle
                          cx={svg.start[0]}
                          cy={svg.start[1]}
                          r="2.8"
                          fill="#10b981"
                        />
                        <circle
                          cx={svg.end[0]}
                          cy={svg.end[1]}
                          r="2.8"
                          fill="#e86a17"
                        />
                      </svg>
                    )}
                    <span className="absolute top-2.5 left-3 font-mono text-[10px] font-medium text-[var(--text-muted)]">
                      {route.date}
                    </span>
                    {route.loadTss !== null && (
                      <span className="theme-accent-soft absolute top-2.5 right-3 rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold">
                        {route.loadTss} TSS
                      </span>
                    )}
                  </div>

                  <div className="p-3.5">
                    <div className="truncate text-xs font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent-soft-text)]">
                      {route.name}
                    </div>
                    <div className="mt-1.5 flex items-center justify-between text-[11px] text-[var(--text-muted)] tabular-nums">
                      <span>{formatDistanceKm(route.distanceM)}</span>
                      <span>
                        {route.elevationGainM ? `↑ ${route.elevationGainM}m` : "--"}
                      </span>
                      <span>{formatDuration(route.durationSec)}</span>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {/* 5 Editorial Personal Highlights */}
      <section
        className={`space-y-3 ${
          exportSections.highlights ? "" : isExportingImage ? "hidden" : "print:hidden"
        }`}
      >
        <h2 className="text-sm font-bold tracking-wide text-[var(--text-primary)]">
          年度之最
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {highlightCards.map((c, idx) => {
            const inner = (
              <div className="glass-card-hover flex h-full flex-col justify-between rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-inset)] p-4">
                <div>
                  <div className="flex items-center justify-between text-[11px] font-medium text-[var(--text-muted)]">
                    <span>{c.title}</span>
                    <span className="font-mono text-[10px] font-semibold text-[var(--accent-soft-text)]">
                      0{idx + 1}
                    </span>
                  </div>
                  <div className="mt-2 text-2xl font-bold text-[var(--text-primary)] tabular-nums">
                    {c.metric}
                  </div>
                </div>
                {c.item ? (
                  <div className="mt-3.5 border-t border-[var(--border-hairline)] pt-2.5 text-[11px]">
                    <div className="truncate font-semibold text-[var(--text-secondary)]">
                      {c.item.name}
                    </div>
                    <div className="mt-0.5 flex items-center justify-between text-[var(--text-muted)] tabular-nums">
                      <span>{c.item.date}</span>
                      <span className="font-bold text-[var(--accent-soft-text)]">→</span>
                    </div>
                  </div>
                ) : (
                  <div className="mt-3 text-[11px] text-[var(--text-muted)]">暂无记录</div>
                )}
              </div>
            );

            return c.item ? (
              <Link key={c.title} href={`/activities/${c.item.id}`}>
                {inner}
              </Link>
            ) : (
              <div key={c.title}>{inner}</div>
            );
          })}
        </div>
      </section>

      {/* 365-Day Theme-Adaptive Heatmap */}
      <section
        className={`rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-inset)] p-6 ${
          exportSections.heatmap ? "" : isExportingImage ? "hidden" : "print:hidden"
        }`}
      >
        <div className="mb-1">
          <h2 className="text-sm font-bold tracking-wide text-[var(--text-primary)]">
            {data.year} 全年训练负荷热力图
          </h2>
          <p className="text-xs text-[var(--text-muted)]">
            每一格记录当日累计训练负荷（TSS）
          </p>
        </div>
        {heatmapOption && <EChartBox option={heatmapOption} height={185} />}
      </section>

      {/* Monthly Trend + Annual Intensity Zones */}
      <div
        className={`grid gap-4 lg:grid-cols-12 ${
          !exportSections.monthly && !exportSections.zones
            ? isExportingImage
              ? "hidden"
              : "print:hidden"
            : ""
        }`}
      >
        <section
          className={`rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-inset)] p-6 ${
            exportSections.monthly
              ? !exportSections.zones
                ? isExportingImage
                  ? "lg:col-span-12"
                  : "lg:col-span-7 print:col-span-12"
                : "lg:col-span-7"
              : isExportingImage
                ? "hidden"
                : "lg:col-span-7 print:hidden"
          }`}
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-[var(--text-primary)]">
                1–12 月训练节奏
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                山林绿柱状为训练量，暖橙折线为月度爬升
              </p>
            </div>
            <div className="komoot-segment-track flex rounded-xl p-0.5 text-xs">
              {[
                { label: "距离", val: "distanceKm" as const },
                { label: "负荷", val: "loadTss" as const },
                { label: "时长", val: "durationHours" as const },
              ].map((m) => (
                <button
                  key={m.val}
                  onClick={() => setMonthlyMetric(m.val)}
                  className={`rounded-lg px-3 py-1 font-medium transition ${
                    monthlyMetric === m.val
                      ? "theme-btn-primary"
                      : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
          <EChartBox option={monthlyOption} height={260} />
        </section>

        <section
          className={`rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-inset)] p-6 ${
            exportSections.zones
              ? !exportSections.monthly
                ? isExportingImage
                  ? "lg:col-span-12"
                  : "lg:col-span-5 print:col-span-12"
                : "lg:col-span-5"
              : isExportingImage
                ? "hidden"
                : "lg:col-span-5 print:hidden"
          }`}
        >
          <h2 className="mb-1 text-sm font-bold text-[var(--text-primary)]">
            全年强度区间分布（功率 vs 心率）
          </h2>
          <p className="mb-3 text-xs text-[var(--text-muted)]">
            Z1–Z7 累计小时数对比
          </p>
          {zonesOption && <EChartBox option={zonesOption} height={260} />}
        </section>
      </div>
    </div>
  );
}
