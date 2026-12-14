"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ChevronLeft,
  ChevronRight,
  Crosshair,
  ExternalLink,
  Flame,
  Frame,
  Layers,
  Minus,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Tag,
  X,
} from "lucide-react";
import type { CompositeRouteItem } from "@/app/api/routes/route";
import type {
  HeatmapSchemeId,
  MapStyleId,
  RenderMode,
} from "@/components/routes/CompositeRouteMap";
import { useGlobalFilters } from "@/components/layout/AppShell";
import { formatDistanceKm, formatDuration } from "@/lib/format";
import { loadMapPrefs, saveMapPrefs } from "@/lib/map-prefs";

const CompositeRouteMap = dynamic(
  () => import("@/components/routes/CompositeRouteMap"),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full w-full items-center justify-center bg-[#0a0907] text-xs text-slate-400">
        正在初始化城市肌理艺术热力地图...
      </div>
    ),
  }
);

interface RoutesApiResponse {
  year: string;
  sport: string;
  availableYears: string[];
  totalCandidates: number;
  cachedCount: number;
  remainingCount: number;
  totalDistanceKm: number;
  totalElevationM: number;
  routes: CompositeRouteItem[];
}

type SortKey = "date" | "distance" | "elevation";

const HEAT_SCHEMES: Array<{
  id: HeatmapSchemeId;
  label: string;
  gradient: string;
  dot: string;
}> = [
  {
    id: "moss",
    label: "山林苔绿 Moss",
    gradient:
      "linear-gradient(90deg, #203e0a 0%, #4f850d 38%, #84cc16 70%, #bef264 90%, #f4ffe0 100%)",
    dot: "#7cc225",
  },
  {
    id: "hot",
    label: "烈焰 Hot",
    gradient:
      "linear-gradient(90deg, #7c1d00 0%, #e83d00 35%, #fc4c02 60%, #ffae19 85%, #fff8d6 100%)",
    dot: "#fc4c02",
  },
  {
    id: "gold",
    label: "黑金 Gold",
    gradient:
      "linear-gradient(90deg, #5c3a16 0%, #a87638 35%, #d4a373 65%, #f5ce86 88%, #fff8e4 100%)",
    dot: "#d4a373",
  },
  {
    id: "blue",
    label: "冰蓝 Blue",
    gradient:
      "linear-gradient(90deg, #0c2a6b 0%, #1d4ed8 35%, #0ea5e9 68%, #7dd3fc 90%, #f0f9ff 100%)",
    dot: "#38bdf8",
  },
  {
    id: "purple",
    label: "紫红 Purple",
    gradient:
      "linear-gradient(90deg, #3b0764 0%, #7e22ce 38%, #db2777 70%, #f472b6 90%, #fdf2f8 100%)",
    dot: "#ec4899",
  },
  {
    id: "orange",
    label: "纯橙 Orange",
    gradient:
      "linear-gradient(90deg, #9a2b00 0%, #fc4c02 55%, #ff7638 85%, #ffdac4 100%)",
    dot: "#f97316",
  },
  {
    id: "gray",
    label: "极简 Gray",
    gradient:
      "linear-gradient(90deg, #52525b 0%, #a1a1aa 50%, #e4e4e7 85%, #ffffff 100%)",
    dot: "#d4d4d8",
  },
];

const CITY_MAP_THEMES: Array<{
  id: MapStyleId;
  label: string;
  desc: string;
  swatch: string;
  recommendedHeat?: HeatmapSchemeId;
}> = [
  {
    id: "city-black-gold",
    label: "黑金高定",
    desc: "哑光黑 × 古铜肌理",
    swatch: "bg-gradient-to-br from-[#2b2217] via-[#120f0b] to-[#080705]",
    recommendedHeat: "gold",
  },
  {
    id: "city-noir",
    label: "黑白极简",
    desc: "纯黑 × 银白路网",
    swatch: "bg-gradient-to-br from-[#27272a] via-[#121214] to-[#050506]",
  },
  {
    id: "city-nordic",
    label: "简约灰",
    desc: "北欧画廊浅灰纸",
    swatch: "bg-gradient-to-br from-[#f8fafc] via-[#e2e8f0] to-[#cbd5e1]",
    recommendedHeat: "hot",
  },
  {
    id: "city-river",
    label: "江河午夜",
    desc: "深海蓝 × 水系脉络",
    swatch: "bg-gradient-to-br from-[#16344d] via-[#0c1d2e] to-[#060f1a]",
    recommendedHeat: "blue",
  },
  {
    id: "city-parchment",
    label: "暖米纸感",
    desc: "温润米白艺术纸",
    swatch: "bg-gradient-to-br from-[#faf4ea] via-[#ebe0ce] to-[#d6c5ab]",
    recommendedHeat: "orange",
  },
  {
    id: "gaode-sat",
    label: "卫星实景",
    desc: "高清航拍地形",
    swatch: "bg-gradient-to-br from-[#1e3a2f] to-[#0f172a]",
  },
  {
    id: "art-void",
    label: "纯黑星图",
    desc: "无底图纯轨迹",
    swatch: "bg-[#050507]",
  },
];

/** Mini Strava-style route silhouette thumbnail for sidebar cards */
function MiniRouteSvg({
  points,
  active,
}: {
  points: Array<[number, number]>;
  active: boolean;
}) {
  const pathD = useMemo(() => {
    if (!points || points.length < 2) return "";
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
    const latSpan = Math.max(1e-5, maxLat - minLat);
    const lngSpan = Math.max(1e-5, maxLng - minLng);
    const pad = 5;
    const size = 44;
    const scale = (size - pad * 2) / Math.max(latSpan, lngSpan);
    const offsetX = (size - lngSpan * scale) / 2;
    const offsetY = (size - latSpan * scale) / 2;

    const step = Math.max(1, Math.floor(points.length / 48));
    const cmds: string[] = [];
    for (let i = 0; i < points.length; i += step) {
      const [lat, lng] = points[i];
      const x = offsetX + (lng - minLng) * scale;
      const y = size - (offsetY + (lat - minLat) * scale);
      cmds.push(
        `${cmds.length === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`
      );
    }
    return cmds.join(" ");
  }, [points]);

  return (
    <div
      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border transition ${
        active
          ? "border-[var(--accent)]/65 bg-[var(--accent)]/18"
          : "border-white/10 bg-black/35"
      }`}
    >
      <svg viewBox="0 0 44 44" className="h-10 w-10">
        {pathD && (
          <path
            d={pathD}
            fill="none"
            stroke={active ? "#ffffff" : "var(--accent)"}
            strokeWidth={active ? 2.1 : 1.7}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
      </svg>
    </div>
  );
}

export default function RoutesPage() {
  const qc = useQueryClient();
  const { sport } = useGlobalFilters();

  const [year, setYear] = useState("all");
  const [sortBy, setSortBy] = useState<SortKey>("date");
  // Default to City-Map Black & Gold Urban Fabric + Strava Hot Heatmap
  const [mapStyle, setMapStyle] = useState<MapStyleId>("city-black-gold");
  const [showLabels, setShowLabels] = useState(false);
  const [renderMode, setRenderMode] = useState<RenderMode>("heatmap");
  const [heatScheme, setHeatScheme] = useState<HeatmapSchemeId>("hot");
  const [heatIntensity, setHeatIntensity] = useState(1.0);
  const [lineOpacity, setLineOpacity] = useState(0.55);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [keyword, setKeyword] = useState("");

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [layersOpen, setLayersOpen] = useState(false);

  // City-Map.cn Gallery Poster Mode
  const [posterMode, setPosterMode] = useState(false);
  const [posterCity, setPosterCity] = useState("SHENZHEN");
  const [posterSub, setPosterSub] = useState("深圳 · URBAN CYCLING FABRIC");
  const [mapCenter, setMapCenter] = useState({ lat: 22.62, lng: 114.32, zoom: 11 });
  const prefsHydratedRef = useRef(false);

  // Restore saved map & heatmap style preferences on mount
  useEffect(() => {
    const saved = loadMapPrefs();
    setMapStyle(saved.mapStyle);
    setShowLabels(saved.showLabels);
    setRenderMode(saved.renderMode);
    setHeatScheme(saved.heatScheme);
    setHeatIntensity(saved.heatIntensity);
    setLineOpacity(saved.lineOpacity);
    setPosterCity(saved.posterCity);
    setPosterSub(saved.posterSub);
    prefsHydratedRef.current = true;
  }, []);

  // Automatically persist any style adjustment
  useEffect(() => {
    if (!prefsHydratedRef.current) return;
    saveMapPrefs({
      mapStyle,
      showLabels,
      renderMode,
      heatScheme,
      heatIntensity,
      lineOpacity,
      posterCity,
      posterSub,
    });
  }, [
    mapStyle,
    showLabels,
    renderMode,
    heatScheme,
    heatIntensity,
    lineOpacity,
    posterCity,
    posterSub,
  ]);

  const [resetSignal, setResetSignal] = useState(0);
  const [zoomInSignal, setZoomInSignal] = useState(0);
  const [zoomOutSignal, setZoomOutSignal] = useState(0);
  const [resizeSignal, setResizeSignal] = useState(0);

  const [isImporting, setIsImporting] = useState(false);
  const importingRef = useRef(false);
  const [offsetMenuOpen, setOffsetMenuOpen] = useState(false);
  const [rectifying, setRectifying] = useState(false);

  useEffect(() => {
    setOffsetMenuOpen(false);
  }, [selectedId]);

  const { data, isLoading } = useQuery<RoutesApiResponse>({
    queryKey: ["composite-routes", year, sport],
    queryFn: () =>
      fetch(`/api/routes?year=${year}&sport=${sport}`).then((r) => r.json()),
  });

  const handleSetOffsetMode = useCallback(
    async (
      activityId: string,
      offsetMode: "none" | "undo_gcj2wgs" | "gcj2wgs"
    ) => {
      if (rectifying) return;
      setRectifying(true);
      try {
        const res = await fetch("/api/routes", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ activityId, offsetMode }),
        });
        if (res.ok) {
          await qc.invalidateQueries({ queryKey: ["composite-routes"] });
          await qc.invalidateQueries({ queryKey: ["annual-routes"] });
          setOffsetMenuOpen(false);
        }
      } finally {
        setRectifying(false);
      }
    },
    [qc, rectifying]
  );

  const runFullImport = useCallback(async () => {
    if (importingRef.current) return;
    importingRef.current = true;
    setIsImporting(true);
    try {
      let remaining = data?.remainingCount ?? 1;
      let rounds = 0;
      while (remaining > 0 && rounds < 20) {
        rounds++;
        const res = await fetch("/api/routes", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ year, sport, batchSize: 20 }),
        });
        if (!res.ok) break;
        const json = (await res.json()) as RoutesApiResponse;
        remaining = json.remainingCount;
        qc.setQueryData(["composite-routes", year, sport], json);
        if (remaining <= 0) break;
      }
    } finally {
      importingRef.current = false;
      setIsImporting(false);
    }
  }, [data?.remainingCount, year, sport, qc]);

  useEffect(() => {
    if (data && data.remainingCount > 0 && !importingRef.current) {
      runFullImport();
    }
  }, [data?.remainingCount, year, sport, runFullImport]);

  const routes = data?.routes ?? [];

  const filteredRoutes = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    const list = q
      ? routes.filter(
          (r) => r.name.toLowerCase().includes(q) || r.date.includes(q)
        )
      : [...routes];

    if (sortBy === "distance") {
      list.sort((a, b) => b.distanceM - a.distanceM);
    } else if (sortBy === "elevation") {
      list.sort((a, b) => (b.elevationGainM ?? 0) - (a.elevationGainM ?? 0));
    } else {
      list.sort((a, b) => b.date.localeCompare(a.date));
    }
    return list;
  }, [routes, keyword, sortBy]);

  const selectedRoute = useMemo(
    () => routes.find((r) => r.activityId === selectedId) ?? null,
    [routes, selectedId]
  );

  const activeSchemeMeta =
    HEAT_SCHEMES.find((s) => s.id === heatScheme) ?? HEAT_SCHEMES[0];

  const isLightTheme =
    mapStyle === "city-nordic" ||
    mapStyle === "city-parchment" ||
    mapStyle === "gaode-street";

  const handleSelectRoute = useCallback((r: CompositeRouteItem) => {
    setSelectedId(r.activityId);
  }, []);

  const toggleSidebar = () => {
    setSidebarOpen((v) => !v);
    setResizeSignal((n) => n + 1);
  };

  const togglePosterMode = () => {
    setPosterMode((v) => {
      const next = !v;
      if (next) {
        setSidebarOpen(false);
        setLayersOpen(false);
      } else {
        setSidebarOpen(true);
      }
      setResizeSignal((n) => n + 1);
      return next;
    });
  };

  const progressPct =
    data && data.totalCandidates > 0
      ? Math.round((data.cachedCount / data.totalCandidates) * 100)
      : 100;

  return (
    <div className="routes-dark-hud relative h-full w-full overflow-hidden bg-[#0a0907] select-none">
      {/* =====================================================================
          Full-Bleed Interactive City-Map × Strava Heatmap Canvas
         ===================================================================== */}
      <div className="absolute inset-0">
        {isLoading ? (
          <div className="flex h-full w-full items-center justify-center bg-[#0a0907] text-xs text-slate-400">
            正在加载全部历史轨迹...
          </div>
        ) : (
          <CompositeRouteMap
            routes={filteredRoutes}
            mapStyle={mapStyle}
            showLabels={showLabels}
            renderMode={renderMode}
            heatScheme={heatScheme}
            heatIntensity={heatIntensity}
            strokeColor={activeSchemeMeta.dot}
            opacity={lineOpacity}
            selectedId={selectedId}
            hoveredId={hoveredId}
            onSelectRoute={handleSelectRoute}
            onCenterChange={setMapCenter}
            resetViewSignal={resetSignal}
            zoomInSignal={zoomInSignal}
            zoomOutSignal={zoomOutSignal}
            hideDefaultZoom
            fullHeight
            resizeSignal={resizeSignal}
          />
        )}
      </div>

      {/* =====================================================================
          City-Map.cn Gallery Poster Art Frame Overlay (when posterMode is on)
         ===================================================================== */}
      {posterMode && (
        <div className="pointer-events-none absolute inset-0 z-[440] flex flex-col justify-between p-5 sm:p-8">
          {/* Outer Gallery Double Hairline Border */}
          <div
            className={`pointer-events-none absolute inset-4 rounded-sm border sm:inset-6 ${
              isLightTheme
                ? "border-slate-900/25 shadow-[inset_0_0_0_6px_rgba(255,255,255,0.45)]"
                : "border-[#d4a373]/35 shadow-[inset_0_0_0_6px_rgba(10,9,7,0.35)]"
            }`}
          />
          <div
            className={`pointer-events-none absolute inset-5 rounded-sm border sm:inset-7 ${
              isLightTheme
                ? "border-slate-900/12"
                : "border-[#d4a373]/18"
            }`}
          />

          <div />

          {/* Bottom Centered Gallery City Plaque */}
          <div className="pointer-events-auto relative mx-auto mb-3 flex flex-col items-center">
            <div
              className={`rounded-sm border px-8 py-4 text-center shadow-2xl backdrop-blur-md transition ${
                isLightTheme
                  ? "border-slate-900/20 bg-white/88 text-slate-900"
                  : "border-[#d4a373]/35 bg-[#0b0a08]/86 text-[#f5f2eb]"
              }`}
            >
              <input
                type="text"
                value={posterCity}
                onChange={(e) => setPosterCity(e.target.value)}
                aria-label="城市海报主标题"
                className="w-56 bg-transparent text-center font-serif text-2xl font-semibold tracking-[0.28em] uppercase outline-none"
              />
              <div
                className={`mx-auto my-1.5 h-px w-16 ${
                  isLightTheme ? "bg-slate-900/30" : "bg-[#d4a373]/60"
                }`}
              />
              <input
                type="text"
                value={posterSub}
                onChange={(e) => setPosterSub(e.target.value)}
                aria-label="城市海报副标题"
                className={`w-64 bg-transparent text-center text-[10px] tracking-[0.24em] uppercase outline-none ${
                  isLightTheme ? "text-slate-600" : "text-[#d4a373]"
                }`}
              />
              <div
                className={`mt-2 font-mono text-[10px] tracking-[0.16em] tabular-nums ${
                  isLightTheme ? "text-slate-500" : "text-slate-400"
                }`}
              >
                {Math.abs(mapCenter.lat).toFixed(4)}°{" "}
                {mapCenter.lat >= 0 ? "N" : "S"} ·{" "}
                {Math.abs(mapCenter.lng).toFixed(4)}°{" "}
                {mapCenter.lng >= 0 ? "E" : "W"}
              </div>
              <div
                className={`mt-1 text-[9px] tracking-[0.18em] uppercase tabular-nums ${
                  isLightTheme ? "text-slate-400" : "text-slate-500"
                }`}
              >
                {filteredRoutes.length} TRACKS ·{" "}
                {(data?.totalDistanceKm ?? 0).toLocaleString()} KM · ↑{" "}
                {(data?.totalElevationM ?? 0).toLocaleString()} M
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          Left Floating Strava Activity & Heatmap Drawer (Hidden in Poster Mode)
         ===================================================================== */}
      {!posterMode && (
        <aside
          className={`absolute top-3 bottom-3 left-3 z-[450] flex w-[332px] max-w-[calc(100vw-24px)] flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#141814]/92 text-slate-100 shadow-2xl backdrop-blur-xl transition-transform duration-300 ${
            sidebarOpen ? "translate-x-0" : "-translate-x-[360px]"
          }`}
        >
          {/* Header */}
          <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
            <div className="flex items-center gap-2.5">
              <div className="theme-btn-primary flex h-7 w-7 items-center justify-center rounded-lg shadow-sm">
                <Flame className="h-4 w-4" />
              </div>
              <div>
                <div className="text-[13px] font-semibold tracking-tight text-white">
                  城市肌理 × 个人热力图
                </div>
                <div className="text-[10px] tracking-wider text-slate-400 uppercase">
                  Urban Fabric · Heatmap
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              {data && data.remainingCount > 0 && (
                <button
                  onClick={runFullImport}
                  disabled={isImporting}
                  title={`正在升级高清轨迹 ${progressPct}%`}
                  className="inline-flex items-center gap-1 rounded-full bg-[var(--accent)]/20 px-2.5 py-1 text-[10px] font-medium text-[var(--accent)]"
                >
                  <RefreshCw
                    className={`h-3 w-3 ${isImporting ? "animate-spin" : ""}`}
                  />
                  HD {progressPct}%
                </button>
              )}
              <button
                onClick={toggleSidebar}
                title="收起活动列表"
                className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition hover:bg-white/10 hover:text-white"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Compact Stats Strip */}
          <div className="grid grid-cols-3 divide-x divide-white/10 border-b border-white/10 bg-black/20 py-2.5 text-center">
            <div>
              <div className="text-[15px] font-bold text-white tabular-nums">
                {filteredRoutes.length}
              </div>
              <div className="text-[10px] text-slate-400">轨迹数</div>
            </div>
            <div>
              <div className="text-[15px] font-bold text-white tabular-nums">
                {(data?.totalDistanceKm ?? 0).toLocaleString()}
                <span className="ml-0.5 text-[10px] font-normal text-slate-400">
                  km
                </span>
              </div>
              <div className="text-[10px] text-slate-400">累计里程</div>
            </div>
            <div>
              <div className="text-[15px] font-bold text-white tabular-nums">
                {(data?.totalElevationM ?? 0).toLocaleString()}
                <span className="ml-0.5 text-[10px] font-normal text-slate-400">
                  m
                </span>
              </div>
              <div className="text-[10px] text-slate-400">累计爬升</div>
            </div>
          </div>

          {/* Search + Year Pills + Sort */}
          <div className="space-y-2.5 border-b border-white/10 px-3.5 py-3">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder={`搜索 ${routes.length} 条历史路线或日期...`}
                className="w-full rounded-lg border border-white/10 bg-black/40 py-1.5 pr-7 pl-8 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-[var(--accent)]"
              />
              {keyword && (
                <button
                  onClick={() => setKeyword("")}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 text-slate-400 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1">
              {["all", ...(data?.availableYears ?? [])].map((y) => (
                <button
                  key={y}
                  onClick={() => {
                    setYear(y);
                    setSelectedId(null);
                  }}
                  className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
                    year === y
                      ? "theme-btn-primary"
                      : "bg-white/5 text-slate-400 hover:bg-white/10 hover:text-slate-200"
                  }`}
                >
                  {y === "all" ? "全部" : y}
                </button>
              ))}
            </div>

            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-500">排序方式</span>
              <div className="flex items-center gap-1">
                {(
                  [
                    { id: "date", label: "最新" },
                    { id: "distance", label: "最远" },
                    { id: "elevation", label: "爬升" },
                  ] as Array<{ id: SortKey; label: string }>
                ).map((s) => (
                  <button
                    key={s.id}
                    onClick={() => setSortBy(s.id)}
                    className={`rounded px-2 py-0.5 transition ${
                      sortBy === s.id
                        ? "bg-white/15 font-medium text-white"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Scrollable Activity Cards */}
          <div className="flex-1 space-y-1.5 overflow-y-auto px-2.5 py-2.5">
            {filteredRoutes.map((r) => {
              const active = selectedId === r.activityId;
              return (
                <button
                  key={r.activityId}
                  onClick={() => setSelectedId(active ? null : r.activityId)}
                  onMouseEnter={() => setHoveredId(r.activityId)}
                  onMouseLeave={() => setHoveredId(null)}
                  className={`flex w-full items-center gap-2.5 rounded-xl border p-2 text-left transition ${
                    active
                      ? "border-[var(--accent)]/70 bg-[var(--accent)]/16"
                      : "border-transparent bg-white/[0.03] hover:border-white/10 hover:bg-white/[0.07]"
                  }`}
                >
                  <MiniRouteSvg points={r.points} active={active} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-medium text-slate-100">
                      {r.name}
                    </div>
                    <div className="mt-0.5 text-[10px] text-slate-400 tabular-nums">
                      {r.date}
                    </div>
                    <div className="mt-1 flex items-center gap-2 text-[11px] font-medium text-slate-300 tabular-nums">
                      <span>{formatDistanceKm(r.distanceM)}</span>
                      {r.elevationGainM ? (
                        <span className="text-slate-400">
                          ↑ {r.elevationGainM}m
                        </span>
                      ) : null}
                      <span className="text-slate-500">
                        {formatDuration(r.durationSec)}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
            {filteredRoutes.length === 0 && !isLoading && (
              <div className="py-10 text-center text-xs text-slate-500">
                未找到匹配的轨迹记录
              </div>
            )}
          </div>
        </aside>
      )}

      {/* Re-open Sidebar Floating Pill when collapsed (non-poster mode) */}
      {!posterMode && !sidebarOpen && (
        <button
          onClick={toggleSidebar}
          className="absolute top-3 left-3 z-[450] flex items-center gap-2 rounded-full border border-white/15 bg-[#141814]/92 px-3.5 py-2 text-xs font-medium text-white shadow-xl backdrop-blur-xl transition hover:border-[var(--accent)]/60"
        >
          <span className="theme-btn-primary flex h-5 w-5 items-center justify-center rounded-full">
            <Flame className="h-3 w-3" />
          </span>
          <span>个人热力图 ({filteredRoutes.length})</span>
          <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
        </button>
      )}

      {/* =====================================================================
          Top-Right City-Map Art Poster Toggle + Layers & Urban Fabric Drawer
         ===================================================================== */}
      <div className="absolute top-3 right-3 z-[460] flex flex-col items-end gap-2">
        <div className="flex items-center gap-2">
          <button
            onClick={togglePosterMode}
            className={`flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-medium shadow-xl backdrop-blur-xl transition ${
              posterMode
                ? "border-[var(--accent)] bg-[#141814]/95 text-[var(--accent)]"
                : "border-white/15 bg-[#141814]/92 text-slate-100 hover:border-white/30"
            }`}
          >
            <Frame className="h-3.5 w-3.5" />
            <span>{posterMode ? "退出海报" : "艺术海报"}</span>
          </button>

          <button
            onClick={() => setLayersOpen((v) => !v)}
            className={`flex items-center gap-2 rounded-full border px-3.5 py-2 text-xs font-medium shadow-xl backdrop-blur-xl transition ${
              layersOpen
                ? "border-[var(--accent)] bg-[#141814]/95 text-white"
                : "border-white/15 bg-[#141814]/92 text-slate-100 hover:border-white/30"
            }`}
          >
            <Layers className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>肌理与热力</span>
            <span
              className="h-2.5 w-2.5 rounded-full ring-1 ring-white/40"
              style={{ backgroundColor: activeSchemeMeta.dot }}
            />
          </button>
        </div>

        {layersOpen && (
          <div className="max-h-[calc(100vh-8rem)] w-[308px] space-y-4 overflow-y-auto rounded-2xl border border-white/12 bg-[#141814]/95 p-4 text-xs text-slate-200 shadow-2xl backdrop-blur-xl">
            {/* City-Map.cn Urban Fabric Themes */}
            <div>
              <div className="mb-2 flex items-center justify-between text-[11px] font-medium text-slate-400">
                <span>城市肌理艺术风格 (City-Map)</span>
                <button
                  onClick={() => setShowLabels((v) => !v)}
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] transition ${
                    showLabels
                      ? "border-[var(--accent)]/60 bg-[var(--accent)]/18 text-[var(--accent)]"
                      : "border-white/12 bg-white/5 text-slate-400 hover:text-white"
                  }`}
                >
                  <Tag className="h-2.5 w-2.5" />
                  {showLabels ? "地名已开" : "纯净无字"}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {CITY_MAP_THEMES.map((b) => {
                  const active = mapStyle === b.id;
                  return (
                    <button
                      key={b.id}
                      onClick={() => setMapStyle(b.id)}
                      className={`flex items-center gap-2 rounded-xl border p-2 text-left transition ${
                        active
                          ? "border-[var(--accent)] bg-[var(--accent)]/14 text-white"
                          : "border-white/8 bg-white/[0.02] text-slate-300 hover:border-white/20"
                      }`}
                    >
                      <span
                        className={`h-6 w-6 shrink-0 rounded-md border border-white/20 ${b.swatch}`}
                      />
                      <div className="min-w-0">
                        <div className="truncate text-[11px] font-medium">
                          {b.label}
                        </div>
                        <div className="truncate text-[9px] text-slate-400">
                          {b.desc}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Render Mode */}
            <div>
              <div className="mb-2 flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
                <SlidersHorizontal className="h-3 w-3" />
                轨迹渲染模式
              </div>
              <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-black/40 p-1">
                <button
                  onClick={() => setRenderMode("heatmap")}
                  className={`rounded-lg py-1.5 text-[11px] font-medium transition ${
                    renderMode === "heatmap"
                      ? "theme-btn-primary shadow"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  热力叠加 (Heatmap)
                </button>
                <button
                  onClick={() => setRenderMode("lines")}
                  className={`rounded-lg py-1.5 text-[11px] font-medium transition ${
                    renderMode === "lines"
                      ? "theme-btn-primary shadow"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  单线叠加 (Lines)
                </button>
              </div>
            </div>

            {/* Heatmap Color Schemes */}
            <div>
              <div className="mb-2 text-[11px] font-medium text-slate-400">
                轨迹热力色谱
              </div>
              <div className="space-y-1.5">
                {HEAT_SCHEMES.map((s) => {
                  const active = heatScheme === s.id;
                  return (
                    <button
                      key={s.id}
                      onClick={() => setHeatScheme(s.id)}
                      className={`flex w-full items-center justify-between rounded-xl border px-2.5 py-1.5 transition ${
                        active
                          ? "border-[var(--accent)] bg-[var(--accent)]/14 text-white"
                          : "border-white/8 bg-white/[0.02] text-slate-300 hover:border-white/20"
                      }`}
                    >
                      <span className="text-[11px] font-medium">{s.label}</span>
                      <span
                        className="h-2.5 w-28 rounded-full"
                        style={{ background: s.gradient }}
                      />
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Intensity / Opacity Slider */}
            <div>
              <div className="mb-1.5 flex items-center justify-between text-[11px]">
                <span className="text-slate-400">
                  {renderMode === "heatmap" ? "热力曝光强度" : "单线叠加透明度"}
                </span>
                <span className="font-mono text-[11px] text-slate-300">
                  {renderMode === "heatmap"
                    ? `${Math.round(heatIntensity * 100)}%`
                    : `${Math.round(lineOpacity * 100)}%`}
                </span>
              </div>
              {renderMode === "heatmap" ? (
                <input
                  type="range"
                  min={0.4}
                  max={1.6}
                  step={0.05}
                  value={heatIntensity}
                  onChange={(e) => setHeatIntensity(Number(e.target.value))}
                  style={{ accentColor: "var(--accent)" }}
                  className="w-full"
                />
              ) : (
                <input
                  type="range"
                  min={0.15}
                  max={0.95}
                  step={0.05}
                  value={lineOpacity}
                  onChange={(e) => setLineOpacity(Number(e.target.value))}
                  style={{ accentColor: "var(--accent)" }}
                  className="w-full"
                />
              )}
            </div>
          </div>
        )}
      </div>

      {/* =====================================================================
          Bottom-Right Zoom Controls & Heatmap Legend (Hidden in Poster Mode)
         ===================================================================== */}
      {!posterMode && (
        <div className="absolute right-3 bottom-4 z-[450] flex flex-col items-end gap-2.5">
          <div className="flex flex-col overflow-hidden rounded-xl border border-white/12 bg-[#141814]/92 text-slate-200 shadow-xl backdrop-blur-xl">
            <button
              onClick={() => setZoomInSignal((n) => n + 1)}
              title="放大"
              className="flex h-9 w-9 items-center justify-center border-b border-white/10 transition hover:bg-white/10 hover:text-white"
            >
              <Plus className="h-4 w-4" />
            </button>
            <button
              onClick={() => setZoomOutSignal((n) => n + 1)}
              title="缩小"
              className="flex h-9 w-9 items-center justify-center border-b border-white/10 transition hover:bg-white/10 hover:text-white"
            >
              <Minus className="h-4 w-4" />
            </button>
            <button
              onClick={() => {
                setSelectedId(null);
                setResetSignal((n) => n + 1);
              }}
              title="回到主骑行区"
              className="flex h-9 w-9 items-center justify-center transition hover:bg-white/10 hover:text-[var(--accent)]"
            >
              <Crosshair className="h-4 w-4" />
            </button>
          </div>

          {renderMode === "heatmap" && (
            <div className="flex items-center gap-2 rounded-full border border-white/12 bg-[#141814]/92 px-3 py-1.5 text-[10px] text-slate-300 shadow-xl backdrop-blur-xl">
              <span className="text-slate-400">低频</span>
              <span
                className="h-2 w-24 rounded-full"
                style={{ background: activeSchemeMeta.gradient }}
              />
              <span className="font-medium text-white">高频常骑</span>
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          Bottom-Center Selected Activity Detail Pill
         ===================================================================== */}
      {!posterMode && selectedRoute && (
        <div
          className={`absolute bottom-4 z-[460] flex max-w-[540px] flex-wrap items-center justify-between gap-4 rounded-2xl border border-[var(--accent)]/45 bg-[#141814]/95 px-4 py-3 text-xs text-slate-100 shadow-2xl backdrop-blur-xl transition-all ${
            sidebarOpen
              ? "left-[360px] right-24 sm:right-auto"
              : "left-1/2 -translate-x-1/2"
          }`}
        >
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-[10px] text-slate-400">
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-emerald-400" /> 起点
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-rose-500" /> 终点
              </span>
              <span>·</span>
              <span className="tabular-nums">{selectedRoute.date}</span>
            </div>
            <div className="mt-0.5 truncate text-sm font-semibold text-white">
              {selectedRoute.name}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px] text-slate-300 tabular-nums">
              <span className="font-semibold text-white">
                {formatDistanceKm(selectedRoute.distanceM)}
              </span>
              <span>{formatDuration(selectedRoute.durationSec)}</span>
              {selectedRoute.elevationGainM ? (
                <span>↑ {selectedRoute.elevationGainM} m</span>
              ) : null}
              {selectedRoute.loadTss ? (
                <span className="font-semibold text-[var(--accent)]">
                  {selectedRoute.loadTss} TSS
                </span>
              ) : null}
            </div>
          </div>

          <div className="relative flex items-center gap-2">
            <button
              onClick={() => setOffsetMenuOpen((v) => !v)}
              disabled={rectifying}
              title="切换轨迹坐标系纠偏模式"
              className={`inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-[11px] font-medium transition ${
                selectedRoute.offsetMode && selectedRoute.offsetMode !== "none"
                  ? "border-emerald-500/45 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
                  : "border-white/15 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white"
              }`}
            >
              <Crosshair className="h-3 w-3" />
              <span>
                {rectifying
                  ? "纠偏中..."
                  : selectedRoute.offsetMode === "undo_gcj2wgs"
                    ? "已纠偏 · iGPSPORT"
                    : selectedRoute.offsetMode === "gcj2wgs"
                      ? "已纠偏 · GCJ-02"
                      : "坐标纠偏"}
              </span>
            </button>

            {offsetMenuOpen && (
              <div className="absolute right-0 bottom-11 z-[500] w-56 space-y-1 rounded-xl border border-white/15 bg-[#141814]/98 p-2 text-[11px] shadow-2xl backdrop-blur-xl">
                <div className="px-2 py-1 text-[10px] font-semibold text-slate-400">
                  轨迹坐标系基准纠偏
                </div>
                {[
                  {
                    id: "none" as const,
                    label: "原始 WGS-84（Garmin 标准）",
                    desc: "标准 GPS 原始坐标",
                  },
                  {
                    id: "undo_gcj2wgs" as const,
                    label: "反向纠偏（iGPSPORT 同步修复）",
                    desc: "修复第三方同步多做一次逆偏",
                  },
                  {
                    id: "gcj2wgs" as const,
                    label: "火星坐标纠偏（GCJ-02 → WGS-84）",
                    desc: "修复高德/行者/Keep 双重偏移",
                  },
                ].map((opt) => {
                  const active = (selectedRoute.offsetMode ?? "none") === opt.id;
                  return (
                    <button
                      key={opt.id}
                      onClick={() =>
                        handleSetOffsetMode(selectedRoute.activityId, opt.id)
                      }
                      className={`flex w-full flex-col rounded-lg px-2.5 py-1.5 text-left transition ${
                        active
                          ? "bg-[var(--accent)]/20 text-white ring-1 ring-[var(--accent)]/60"
                          : "text-slate-300 hover:bg-white/8 hover:text-white"
                      }`}
                    >
                      <span className="font-semibold">{opt.label}</span>
                      <span className="text-[10px] text-slate-400">
                        {opt.desc}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            <Link
              href={`/activities/${selectedRoute.activityId}`}
              className="theme-btn-primary inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold shadow transition"
            >
              活动遥测 <ExternalLink className="h-3 w-3" />
            </Link>
            <button
              onClick={() => {
                setOffsetMenuOpen(false);
                setSelectedId(null);
              }}
              title="关闭选中"
              className="flex h-7 w-7 items-center justify-center rounded-full border border-white/10 text-slate-400 transition hover:bg-white/10 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
