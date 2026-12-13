"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Download, Grid2x2Check, Sparkles } from "lucide-react";
import type { CompositeRouteItem } from "@/app/api/routes/route";
import type {
  HeatmapSchemeId,
  MapStyleId,
} from "@/components/routes/CompositeRouteMap";
import { formatDistanceKm, formatDuration } from "@/lib/format";

const HANDWRITING_FONT =
  "'Segoe Script', 'Ink Free', 'Gabriola', 'Brush Script MT', 'KaiTi', cursive";

type WatermarkVPos = "top" | "middle" | "bottom";
type WatermarkHPos = "left" | "center" | "right";

interface MatrixSurfaceTheme {
  isLight: boolean;
  canvasBg: string;
  cellBg: string;
  textPrimary: string;
  textMuted: string;
  watermarkColor: string;
  borderColor: string;
}

function getMatrixSurface(style: MapStyleId): MatrixSurfaceTheme {
  switch (style) {
    case "city-nordic":
      return {
        isLight: true,
        canvasBg: "#f6f5f0",
        cellBg: "#eae9e2",
        textPrimary: "#1c2218",
        textMuted: "#5c6556",
        watermarkColor: "rgba(28,34,24,0.13)",
        borderColor: "rgba(28,34,24,0.12)",
      };
    case "city-parchment":
      return {
        isLight: true,
        canvasBg: "#f7f0e3",
        cellBg: "#ebe1cf",
        textPrimary: "#2b2116",
        textMuted: "#6f5d49",
        watermarkColor: "rgba(43,33,22,0.14)",
        borderColor: "rgba(120,86,48,0.18)",
      };
    case "gaode-street":
      return {
        isLight: true,
        canvasBg: "#f4f6f8",
        cellBg: "#e6eaef",
        textPrimary: "#0f172a",
        textMuted: "#475569",
        watermarkColor: "rgba(15,23,42,0.13)",
        borderColor: "rgba(15,23,42,0.12)",
      };
    case "city-river":
      return {
        isLight: false,
        canvasBg: "#08111d",
        cellBg: "#101e31",
        textPrimary: "#f0f9ff",
        textMuted: "#8ea8c3",
        watermarkColor: "rgba(186,230,253,0.16)",
        borderColor: "rgba(125,211,252,0.18)",
      };
    case "city-noir":
      return {
        isLight: false,
        canvasBg: "#070708",
        cellBg: "#131316",
        textPrimary: "#f8fafc",
        textMuted: "#94a3b8",
        watermarkColor: "rgba(255,255,255,0.16)",
        borderColor: "rgba(255,255,255,0.12)",
      };
    case "art-void":
      return {
        isLight: false,
        canvasBg: "#050505",
        cellBg: "#120c09",
        textPrimary: "#ffffff",
        textMuted: "#9ca3af",
        watermarkColor: "rgba(255,255,255,0.17)",
        borderColor: "rgba(255,255,255,0.1)",
      };
    default:
      // city-black-gold & gaode-dark
      return {
        isLight: false,
        canvasBg: "#0b0a08",
        cellBg: "#17130e",
        textPrimary: "#f5f2eb",
        textMuted: "#9e968b",
        watermarkColor: "rgba(212,163,115,0.2)",
        borderColor: "rgba(212,163,115,0.2)",
      };
  }
}

function getMatrixStroke(
  scheme: HeatmapSchemeId,
  isLight: boolean
): { stroke: string; glow: string } {
  if (isLight) {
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
      return { stroke: "#84cc16", glow: "rgba(132,204,22,0.34)" };
    case "hot":
    case "orange":
      return { stroke: "#f05223", glow: "rgba(240,82,35,0.36)" };
    case "gold":
      return { stroke: "#e2b278", glow: "rgba(226,178,120,0.32)" };
    case "blue":
      return { stroke: "#38bdf8", glow: "rgba(56,189,248,0.32)" };
    case "purple":
      return { stroke: "#f472b6", glow: "rgba(236,72,153,0.34)" };
    default:
      return { stroke: "#f4f4f5", glow: "rgba(255,255,255,0.28)" };
  }
}

function normalizeRoutePoints(
  points: Array<[number, number]>,
  size = 64,
  pad = 8
): Array<[number, number]> {
  if (!points || points.length < 2) return [];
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
  const inner = size - pad * 2;
  const scale = Math.min(inner / spanX, inner / spanY);
  const offsetX = pad + (inner - spanX * scale) / 2;
  const offsetY = pad + (inner - spanY * scale) / 2;

  const step = Math.max(1, Math.floor(points.length / 72));
  const out: Array<[number, number]> = [];
  for (let i = 0; i < points.length; i += step) {
    const [lat, lng] = points[i];
    out.push([
      offsetX + (lng - minLng) * cosLat * scale,
      offsetY + (maxLat - lat) * scale,
    ]);
  }
  const last = points[points.length - 1];
  out.push([
    offsetX + (last[1] - minLng) * cosLat * scale,
    offsetY + (maxLat - last[0]) * scale,
  ]);
  return out;
}

function pointsToSmoothSvgPath(pts: Array<[number, number]>): string {
  if (pts.length < 2) return "";
  let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
  if (pts.length === 2) {
    return `${d} L${pts[1][0].toFixed(1)},${pts[1][1].toFixed(1)}`;
  }
  for (let i = 1; i < pts.length - 1; i++) {
    const xc = ((pts[i][0] + pts[i + 1][0]) * 0.5).toFixed(1);
    const yc = ((pts[i][1] + pts[i + 1][1]) * 0.5).toFixed(1);
    d += ` Q${pts[i][0].toFixed(1)},${pts[i][1].toFixed(1)} ${xc},${yc}`;
  }
  const last = pts[pts.length - 1];
  return `${d} L${last[0].toFixed(1)},${last[1].toFixed(1)}`;
}

const MATRIX_META_KEY = "garmin_icu_matrix_meta_v2";

interface AnnualRouteMatrixPosterProps {
  year: string;
  routes: CompositeRouteItem[];
  mapStyle: MapStyleId;
  heatScheme: HeatmapSchemeId;
  totalDistanceKm: number;
  totalElevationM: number;
  totalHours: number;
}

export function AnnualRouteMatrixPoster({
  year,
  routes,
  mapStyle,
  heatScheme,
  totalDistanceKm,
  totalElevationM,
  totalHours,
}: AnnualRouteMatrixPosterProps) {
  const [watermark, setWatermark] = useState("Outdoor");
  const [wmVPos, setWmVPos] = useState<WatermarkVPos>("top");
  const [wmHPos, setWmHPos] = useState<WatermarkHPos>("center");
  const [wmScale, setWmScale] = useState<number>(100);
  const [transparentBg, setTransparentBg] = useState(false);
  const [hoveredRoute, setHoveredRoute] = useState<CompositeRouteItem | null>(
    null
  );

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(MATRIX_META_KEY);
      if (!raw) return;
      const p = JSON.parse(raw) as Partial<{
        watermark: string;
        wmVPos: WatermarkVPos;
        wmHPos: WatermarkHPos;
        wmScale: number;
        transparentBg: boolean;
      }>;
      if (typeof p.watermark === "string") setWatermark(p.watermark);
      if (
        p.wmVPos === "top" ||
        p.wmVPos === "middle" ||
        p.wmVPos === "bottom"
      ) {
        setWmVPos(p.wmVPos);
      }
      if (
        p.wmHPos === "left" ||
        p.wmHPos === "center" ||
        p.wmHPos === "right"
      ) {
        setWmHPos(p.wmHPos);
      }
      if (typeof p.wmScale === "number" && p.wmScale >= 50 && p.wmScale <= 180) {
        setWmScale(p.wmScale);
      }
      if (typeof p.transparentBg === "boolean") {
        setTransparentBg(p.transparentBg);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        MATRIX_META_KEY,
        JSON.stringify({ watermark, wmVPos, wmHPos, wmScale, transparentBg })
      );
    } catch {
      // ignore
    }
  }, [watermark, wmVPos, wmHPos, wmScale, transparentBg]);

  const surface = useMemo(() => getMatrixSurface(mapStyle), [mapStyle]);
  const { stroke: strokeColor, glow: glowColor } = useMemo(
    () => getMatrixStroke(heatScheme, surface.isLight),
    [heatScheme, surface.isLight]
  );

  const orderedRoutes = useMemo(() => {
    return routes
      .filter((r) => r.points && r.points.length >= 2)
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [routes]);

  const handleExportVerticalPng = (forceTransparent?: boolean) => {
    const isTransparent = forceTransparent ?? transparentBg;
    const cols = 12;
    const rows = Math.max(1, Math.ceil(orderedRoutes.length / cols));
    const width = 1440;
    const padX = 72;
    const gap = 8;
    const gridW = width - padX * 2;
    const cellSize = (gridW - gap * (cols - 1)) / cols;
    const headerH = 220;
    const footerH = 310;
    const gridH = rows * cellSize + (rows - 1) * gap;
    const height = Math.max(1800, Math.round(headerH + gridH + footerH));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    if (!isTransparent) {
      ctx.fillStyle = surface.canvasBg;
      ctx.fillRect(0, 0, width, height);
    } else {
      ctx.clearRect(0, 0, width, height);
    }

    const wmText = watermark.trim();
    const footerY = height - 150;
    ctx.textBaseline = "middle";
    if (wmText) {
      const wmX =
        wmHPos === "left" ? padX : wmHPos === "right" ? width - padX : width / 2;
      const wmY =
        wmVPos === "middle"
          ? headerH + gridH / 2
          : wmVPos === "bottom"
            ? footerY + 18
            : 108;
      ctx.save();
      ctx.translate(wmX, wmY);
      ctx.rotate(-0.035);
      ctx.textAlign = wmHPos;
      const canvasWmPx = Math.round(152 * (wmScale / 100));
      ctx.font = `700 ${canvasWmPx}px ${HANDWRITING_FONT}`;
      ctx.fillStyle = surface.watermarkColor;
      ctx.fillText(wmText, 0, 0);
      ctx.restore();
    }

    ctx.textAlign = "center";
    ctx.font = "900 118px 'Satoshi', 'PingFang SC', 'Microsoft YaHei', sans-serif";
    ctx.fillStyle = surface.textPrimary;
    ctx.fillText(year, width / 2, 108);

    const startY = headerH;
    for (let idx = 0; idx < orderedRoutes.length; idx++) {
      const r = orderedRoutes[idx];
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const x = padX + col * (cellSize + gap);
      const y = startY + row * (cellSize + gap);

      if (!isTransparent) {
        ctx.fillStyle = surface.cellBg;
        ctx.beginPath();
        ctx.roundRect(x, y, cellSize, cellSize, 6);
        ctx.fill();
      }

      const pts = normalizeRoutePoints(r.points, cellSize, cellSize * 0.16);
      if (pts.length >= 2) {
        ctx.save();
        ctx.translate(x, y);
        ctx.lineCap = "round";
        ctx.lineJoin = "round";

        const trace = () => {
          ctx.beginPath();
          ctx.moveTo(pts[0][0], pts[0][1]);
          for (let i = 1; i < pts.length - 1; i++) {
            const xc = (pts[i][0] + pts[i + 1][0]) * 0.5;
            const yc = (pts[i][1] + pts[i + 1][1]) * 0.5;
            ctx.quadraticCurveTo(pts[i][0], pts[i][1], xc, yc);
          }
          const last = pts[pts.length - 1];
          ctx.lineTo(last[0], last[1]);
          ctx.stroke();
        };

        ctx.strokeStyle = glowColor;
        ctx.lineWidth = 4.2;
        trace();

        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = 2.0;
        trace();
        ctx.restore();
      }
    }

    const stats = [
      { val: `${Math.round(totalDistanceKm)}`, label: "总距离(公里)" },
      { val: `${Math.round(totalElevationM)}`, label: "总爬升(米)" },
      { val: `${Math.round(totalHours)}`, label: "总耗时(小时)" },
    ];
    const colPositions = [width * 0.21, width * 0.5, width * 0.79];
    for (let i = 0; i < stats.length; i++) {
      ctx.textAlign = "center";
      ctx.font = "800 96px 'Satoshi', 'PingFang SC', 'Microsoft YaHei', sans-serif";
      ctx.fillStyle = surface.textPrimary;
      ctx.fillText(stats[i].val, colPositions[i], footerY);

      ctx.font = "500 32px 'Satoshi', 'PingFang SC', 'Microsoft YaHei', sans-serif";
      ctx.fillStyle = surface.textMuted;
      ctx.fillText(stats[i].label, colPositions[i], footerY + 72);
    }

    const link = document.createElement("a");
    link.download = isTransparent
      ? `route-matrix-transparent-${year}.png`
      : `route-matrix-poster-${year}.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
  };

  return (
    <div className="space-y-3">
      {/* Matrix-only Controls (Colors & Surface are unified in the top poster toolbar) */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)] print:hidden">
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-card)] px-2.5 py-1 text-[11px]">
            <Sparkles className="h-3 w-3 text-[var(--accent-soft-text)]" />
            <span className="text-[var(--text-muted)]">水印</span>
            <input
              type="text"
              value={watermark}
              onChange={(e) => setWatermark(e.target.value)}
              maxLength={24}
              placeholder="留空隐藏"
              className="w-24 bg-transparent font-medium text-[var(--text-primary)] outline-none placeholder:font-normal placeholder:text-[var(--text-muted)]"
            />
          </label>
          {watermark.trim() && (
            <>
              <div
                className="komoot-segment-track flex items-center rounded-xl p-0.5 text-[11px]"
                title="水印纵向位置"
              >
                {(
                  [
                    { id: "top", label: "顶" },
                    { id: "middle", label: "中" },
                    { id: "bottom", label: "底" },
                  ] as Array<{ id: WatermarkVPos; label: string }>
                ).map((pos) => (
                  <button
                    key={pos.id}
                    onClick={() => setWmVPos(pos.id)}
                    className={`rounded-lg px-2 py-0.5 transition ${
                      wmVPos === pos.id
                        ? "theme-btn-primary font-semibold"
                        : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {pos.label}
                  </button>
                ))}
              </div>
              <div
                className="komoot-segment-track flex items-center rounded-xl p-0.5 text-[11px]"
                title="水印横向对齐"
              >
                {(
                  [
                    { id: "left", label: "左" },
                    { id: "center", label: "中" },
                    { id: "right", label: "右" },
                  ] as Array<{ id: WatermarkHPos; label: string }>
                ).map((pos) => (
                  <button
                    key={pos.id}
                    onClick={() => setWmHPos(pos.id)}
                    className={`rounded-lg px-2 py-0.5 transition ${
                      wmHPos === pos.id
                        ? "theme-btn-primary font-semibold"
                        : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {pos.label}
                  </button>
                ))}
              </div>
              <label
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-card)] px-2.5 py-1 text-[11px]"
                title="调节手写水印字号大小"
              >
                <span className="text-[var(--text-muted)]">字号</span>
                <input
                  type="range"
                  min={50}
                  max={180}
                  step={10}
                  value={wmScale}
                  onChange={(e) => setWmScale(Number(e.target.value))}
                  className="h-1 w-16 cursor-pointer accent-[var(--accent)]"
                />
                <span className="w-8 text-right font-mono text-[10px] text-[var(--text-secondary)] tabular-nums">
                  {wmScale}%
                </span>
              </label>
            </>
          )}
          <button
            onClick={() => setTransparentBg((v) => !v)}
            title="切换为透明背景预览与 PNG 导出（便于叠加到照片或视频）"
            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-[11px] font-medium transition ${
              transparentBg
                ? "theme-nav-active border-transparent"
                : "border-[var(--border-hairline)] bg-[var(--surface-card)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
          >
            <Grid2x2Check className="h-3 w-3" />
            透明背景
          </button>
        </div>

        <button
          onClick={() => handleExportVerticalPng()}
          className="theme-btn-primary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-[11px] font-semibold transition"
        >
          <Download className="h-3.5 w-3.5" />
          {transparentBg ? "导出高清透明 PNG" : "导出高清竖版海报 PNG"}
        </button>
      </div>

      {/* Unified Poster Frame driven directly by top mapStyle & heatScheme */}
      <div
        style={
          transparentBg
            ? {
                backgroundColor: surface.isLight ? "#ecebe4" : "#181b18",
                backgroundImage: surface.isLight
                  ? "linear-gradient(45deg, rgba(0,0,0,0.06) 25%, transparent 25%, transparent 75%, rgba(0,0,0,0.06) 75%, rgba(0,0,0,0.06)), linear-gradient(45deg, rgba(0,0,0,0.06) 25%, transparent 25%, transparent 75%, rgba(0,0,0,0.06) 75%, rgba(0,0,0,0.06))"
                  : "linear-gradient(45deg, rgba(255,255,255,0.06) 25%, transparent 25%, transparent 75%, rgba(255,255,255,0.06) 75%, rgba(255,255,255,0.06)), linear-gradient(45deg, rgba(255,255,255,0.06) 25%, transparent 25%, transparent 75%, rgba(255,255,255,0.06) 75%, rgba(255,255,255,0.06))",
                backgroundPosition: "0 0, 10px 10px",
                backgroundSize: "20px 20px",
                borderColor: surface.borderColor,
                color: surface.textPrimary,
              }
            : {
                backgroundColor: surface.canvasBg,
                borderColor: surface.borderColor,
                color: surface.textPrimary,
              }
        }
        className="relative mx-auto max-w-[820px] overflow-hidden rounded-2xl border px-5 pt-6 pb-8 shadow-xl transition-colors duration-200 sm:px-9 sm:pt-8 sm:pb-10"
      >
        {/* Top Single-Line Watermark (when top) + Bold Year */}
        <div className="relative mb-6 flex min-h-[68px] items-center justify-center overflow-hidden py-2 select-none sm:min-h-[84px]">
          {watermark.trim() && wmVPos === "top" && (
            <div
              style={{
                color: surface.watermarkColor,
                fontFamily: HANDWRITING_FONT,
                fontSize: `${Math.round(68 * (wmScale / 100))}px`,
                lineHeight: 1.05,
              }}
              className={`pointer-events-none absolute top-1/2 -translate-y-1/2 -rotate-2 whitespace-nowrap font-bold ${
                wmHPos === "left"
                  ? "left-0"
                  : wmHPos === "right"
                    ? "right-0"
                    : "left-1/2 -translate-x-1/2"
              }`}
            >
              {watermark.trim()}
            </div>
          )}
          <div
            style={{ color: surface.textPrimary }}
            className="relative z-10 text-4xl font-black tracking-tight sm:text-6xl tabular-nums"
          >
            {year}
          </div>
        </div>

        {/* Hovered Route Mini Status Strip */}
        <div
          style={{ color: surface.textMuted }}
          className="mb-3 flex h-5 items-center justify-between text-[11px]"
        >
          {hoveredRoute ? (
            <>
              <span
                style={{ color: surface.textPrimary }}
                className="truncate font-semibold"
              >
                {hoveredRoute.date} · {hoveredRoute.name}
              </span>
              <span className="shrink-0 font-mono tabular-nums">
                {formatDistanceKm(hoveredRoute.distanceM)}
                {hoveredRoute.elevationGainM
                  ? ` · ↑${hoveredRoute.elevationGainM}m`
                  : ""}{" "}
                · {formatDuration(hoveredRoute.durationSec)}
              </span>
            </>
          ) : (
            <>
              <span>共 {orderedRoutes.length} 次户外骑行轨迹矩阵</span>
              <span className="opacity-75">悬停查看详情 · 点击进入遥测</span>
            </>
          )}
        </div>

        {/* 12-Column Micro Route Grid */}
        <div className="relative">
          {watermark.trim() && wmVPos === "middle" && (
            <div
              style={{
                color: surface.watermarkColor,
                fontFamily: HANDWRITING_FONT,
                fontSize: `${Math.round(68 * (wmScale / 100))}px`,
                lineHeight: 1.05,
              }}
              className={`pointer-events-none absolute top-1/2 z-0 -translate-y-1/2 -rotate-2 whitespace-nowrap font-bold select-none ${
                wmHPos === "left"
                  ? "left-0"
                  : wmHPos === "right"
                    ? "right-0"
                    : "left-1/2 -translate-x-1/2"
              }`}
            >
              {watermark.trim()}
            </div>
          )}
          <div className="relative z-10 grid grid-cols-6 gap-1 sm:grid-cols-9 md:grid-cols-12">
          {orderedRoutes.map((route) => {
            const pts = normalizeRoutePoints(route.points, 64, 9);
            const pathD = pointsToSmoothSvgPath(pts);
            return (
              <Link
                key={route.activityId}
                href={`/activities/${route.activityId}`}
                onMouseEnter={() => setHoveredRoute(route)}
                onMouseLeave={() => setHoveredRoute(null)}
                style={{
                  backgroundColor: transparentBg
                    ? "transparent"
                    : surface.cellBg,
                }}
                className="group relative aspect-square overflow-hidden rounded-[4px] transition-transform duration-150 hover:z-10 hover:scale-125 hover:ring-1 hover:ring-[var(--accent)]"
              >
                <svg viewBox="0 0 64 64" className="h-full w-full">
                  {pathD && (
                    <>
                      <path
                        d={pathD}
                        fill="none"
                        stroke={glowColor}
                        strokeWidth="3.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      <path
                        d={pathD}
                        fill="none"
                        stroke={strokeColor}
                        strokeWidth="1.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </>
                  )}
                </svg>
              </Link>
            );
          })}
          </div>
        </div>

        {/* Bottom Bold 3-Column Metrics */}
        <div className="relative mt-8 grid grid-cols-3 gap-4 pt-2 text-center sm:mt-10">
          {watermark.trim() && wmVPos === "bottom" && (
            <div
              style={{
                color: surface.watermarkColor,
                fontFamily: HANDWRITING_FONT,
                fontSize: `${Math.round(68 * (wmScale / 100))}px`,
                lineHeight: 1.05,
              }}
              className={`pointer-events-none absolute top-1/2 z-0 -translate-y-1/2 -rotate-2 whitespace-nowrap font-bold select-none ${
                wmHPos === "left"
                  ? "left-0"
                  : wmHPos === "right"
                    ? "right-0"
                    : "left-1/2 -translate-x-1/2"
              }`}
            >
              {watermark.trim()}
            </div>
          )}
          <div className="relative z-10">
            <div
              style={{ color: surface.textPrimary }}
              className="text-3xl font-extrabold tracking-tight tabular-nums sm:text-5xl"
            >
              {Math.round(totalDistanceKm)}
            </div>
            <div
              style={{ color: surface.textMuted }}
              className="mt-1.5 text-xs font-medium sm:text-sm"
            >
              总距离(公里)
            </div>
          </div>
          <div className="relative z-10">
            <div
              style={{ color: surface.textPrimary }}
              className="text-3xl font-extrabold tracking-tight tabular-nums sm:text-5xl"
            >
              {Math.round(totalElevationM)}
            </div>
            <div
              style={{ color: surface.textMuted }}
              className="mt-1.5 text-xs font-medium sm:text-sm"
            >
              总爬升(米)
            </div>
          </div>
          <div className="relative z-10">
            <div
              style={{ color: surface.textPrimary }}
              className="text-3xl font-extrabold tracking-tight tabular-nums sm:text-5xl"
            >
              {Math.round(totalHours)}
            </div>
            <div
              style={{ color: surface.textMuted }}
              className="mt-1.5 text-xs font-medium sm:text-sm"
            >
              总耗时(小时)
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
