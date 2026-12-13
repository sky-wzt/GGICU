"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Download, Globe2, Layers, Sparkles } from "lucide-react";
import type { CompositeRouteItem } from "@/app/api/routes/route";
import type {
  HeatmapSchemeId,
  MapStyleId,
} from "@/components/routes/CompositeRouteMap";

type BlendLayout = "tapestry" | "concentric";

interface CityCluster {
  id: string;
  defaultNameEn: string;
  defaultNameCn: string;
  lat: number;
  lng: number;
  isVirtual: boolean;
  routes: CompositeRouteItem[];
  totalDistanceKm: number;
  totalElevationM: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  spanX: number;
  spanY: number;
  cosLat: number;
}

const KNOWN_PLACES: Array<{
  nameEn: string;
  nameCn: string;
  lat: number;
  lng: number;
  radiusDeg: number;
  isVirtual?: boolean;
}> = [
  { nameEn: "WATOPIA", nameCn: "Zwift 瓦托皮亚", lat: -11.65, lng: 166.96, radiusDeg: 1.5, isVirtual: true },
  { nameEn: "MAKURI", nameCn: "Zwift 马库里岛", lat: -21.74, lng: 166.17, radiusDeg: 1.5, isVirtual: true },
  { nameEn: "LONDON", nameCn: "Zwift 伦敦", lat: 51.51, lng: -0.11, radiusDeg: 0.6, isVirtual: true },
  { nameEn: "PARIS", nameCn: "Zwift 巴黎", lat: 48.89, lng: 2.34, radiusDeg: 0.6, isVirtual: true },
  { nameEn: "NEW YORK", nameCn: "Zwift 纽约", lat: 40.77, lng: -73.98, radiusDeg: 0.6, isVirtual: true },
  { nameEn: "INNSBRUCK", nameCn: "Zwift 因斯布鲁克", lat: 47.27, lng: 11.4, radiusDeg: 0.6, isVirtual: true },
  { nameEn: "RICHMOND", nameCn: "Zwift 里士满", lat: 37.55, lng: -77.46, radiusDeg: 0.6, isVirtual: true },

  { nameEn: "SHENZHEN", nameCn: "深圳", lat: 22.62, lng: 114.22, radiusDeg: 0.85 },
  { nameEn: "GUANGZHOU", nameCn: "广州", lat: 23.13, lng: 113.26, radiusDeg: 0.65 },
  { nameEn: "QINGYUAN", nameCn: "清远", lat: 24.15, lng: 112.95, radiusDeg: 0.8 },
  { nameEn: "HAINAN", nameCn: "海南环岛", lat: 19.2, lng: 109.8, radiusDeg: 1.8 },
  { nameEn: "HEFEI", nameCn: "合肥", lat: 31.82, lng: 117.23, radiusDeg: 0.9 },
  { nameEn: "QINGDAO", nameCn: "青岛", lat: 36.07, lng: 120.38, radiusDeg: 0.9 },
  { nameEn: "HENGSHUI", nameCn: "衡水", lat: 38.0, lng: 115.7, radiusDeg: 0.95 },
  { nameEn: "BEIJING", nameCn: "北京", lat: 39.9, lng: 116.4, radiusDeg: 0.9 },
  { nameEn: "SHANGHAI", nameCn: "上海", lat: 31.23, lng: 121.47, radiusDeg: 0.85 },
  { nameEn: "HANGZHOU", nameCn: "杭州", lat: 30.27, lng: 120.15, radiusDeg: 0.8 },
  { nameEn: "CHENGDU", nameCn: "成都", lat: 30.67, lng: 104.06, radiusDeg: 0.9 },
  { nameEn: "XIAMEN", nameCn: "厦门", lat: 24.48, lng: 118.09, radiusDeg: 0.7 },
  { nameEn: "DALI", nameCn: "大理", lat: 25.6, lng: 100.22, radiusDeg: 0.8 },
  { nameEn: "SUZHOU", nameCn: "苏州", lat: 31.3, lng: 120.58, radiusDeg: 0.65 },
  { nameEn: "NANJING", nameCn: "南京", lat: 32.06, lng: 118.8, radiusDeg: 0.75 },
  { nameEn: "WUHAN", nameCn: "武汉", lat: 30.59, lng: 114.3, radiusDeg: 0.8 },
  { nameEn: "CHONGQING", nameCn: "重庆", lat: 29.56, lng: 106.55, radiusDeg: 0.85 },
  { nameEn: "XIAN", nameCn: "西安", lat: 34.34, lng: 108.94, radiusDeg: 0.8 },
  { nameEn: "KUNMING", nameCn: "昆明", lat: 25.04, lng: 102.71, radiusDeg: 0.8 },
  { nameEn: "CHANGSHA", nameCn: "长沙", lat: 28.23, lng: 112.94, radiusDeg: 0.8 },
];

function isHainan(lat: number, lng: number): boolean {
  return lat >= 18.0 && lat <= 20.3 && lng >= 108.4 && lng <= 111.3;
}

function matchPlace(lat: number, lng: number) {
  if (isHainan(lat, lng)) {
    return { nameEn: "HAINAN", nameCn: "海南环岛", isVirtual: false };
  }
  let best: (typeof KNOWN_PLACES)[number] | null = null;
  let bestDist = Infinity;
  for (const p of KNOWN_PLACES) {
    const d = Math.hypot(p.lat - lat, p.lng - lng);
    if (d <= p.radiusDeg && d < bestDist) {
      bestDist = d;
      best = p;
    }
  }
  if (best) {
    return {
      nameEn: best.nameEn,
      nameCn: best.nameCn,
      isVirtual: Boolean(best.isVirtual),
    };
  }
  return null;
}

function clusterRoutesByCity(routes: CompositeRouteItem[]): CityCluster[] {
  const valid = routes.filter((r) => r.points && r.points.length >= 2);
  if (valid.length === 0) return [];

  const groups: Array<{
    latSum: number;
    lngSum: number;
    routes: CompositeRouteItem[];
    hainan: boolean;
  }> = [];

  for (const r of valid) {
    const mid = r.points[Math.floor(r.points.length / 2)];
    const [lat, lng] = mid;
    const inHainan = isHainan(lat, lng);

    let target = groups.find((g) => {
      if (inHainan && g.hainan) return true;
      if (inHainan !== g.hainan) return false;
      const gLat = g.latSum / g.routes.length;
      const gLng = g.lngSum / g.routes.length;
      return Math.hypot(gLat - lat, gLng - lng) < 1.05;
    });

    if (!target) {
      target = { latSum: 0, lngSum: 0, routes: [], hainan: inHainan };
      groups.push(target);
    }
    target.latSum += lat;
    target.lngSum += lng;
    target.routes.push(r);
  }

  return groups
    .map((g, idx) => {
      const lat = g.latSum / g.routes.length;
      const lng = g.lngSum / g.routes.length;
      const cosLat = Math.cos((lat * Math.PI) / 180);
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;

      for (const r of g.routes) {
        for (const [pLat, pLng] of r.points) {
          const x = pLng * cosLat;
          const y = pLat;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }

      const matched = matchPlace(lat, lng);
      const totalDistanceM = g.routes.reduce((s, r) => s + r.distanceM, 0);
      const totalElevationM = g.routes.reduce(
        (s, r) => s + (r.elevationGainM ?? 0),
        0
      );
      const id = `${lat.toFixed(1)}_${lng.toFixed(1)}`;
      return {
        id,
        defaultNameEn: matched?.nameEn ?? `CITY 0${idx + 1}`,
        defaultNameCn: matched?.nameCn ?? `骑行片区 ${idx + 1}`,
        lat,
        lng,
        isVirtual: matched?.isVirtual ?? false,
        routes: g.routes,
        totalDistanceKm: Math.round((totalDistanceM / 1000) * 10) / 10,
        totalElevationM: Math.round(totalElevationM),
        minX,
        maxX,
        minY,
        maxY,
        spanX: Math.max(maxX - minX, 0.008),
        spanY: Math.max(maxY - minY, 0.008),
        cosLat,
      };
    })
    .sort((a, b) => b.totalDistanceKm - a.totalDistanceKm);
}

/* ==========================================================================
   Canvas Palette & LUT for Unified Tapestry Art Poster
   ========================================================================== */
type ColorStop = [number, number, number, number];

const LUT_DARK: Record<HeatmapSchemeId, ColorStop[]> = {
  moss: [
    [0.0, 32, 62, 10],
    [0.25, 79, 133, 13],
    [0.58, 132, 204, 22],
    [0.85, 190, 242, 100],
    [1.0, 244, 255, 224],
  ],
  gold: [
    [0.0, 96, 62, 24],
    [0.25, 172, 122, 58],
    [0.55, 216, 168, 118],
    [0.84, 248, 212, 144],
    [1.0, 255, 250, 234],
  ],
  hot: [
    [0.0, 120, 22, 0],
    [0.24, 205, 48, 0],
    [0.54, 252, 76, 2],
    [0.82, 255, 182, 36],
    [1.0, 255, 252, 235],
  ],
  blue: [
    [0.0, 14, 48, 118],
    [0.3, 29, 98, 228],
    [0.6, 14, 165, 233],
    [0.85, 145, 222, 255],
    [1.0, 244, 251, 255],
  ],
  purple: [
    [0.0, 62, 10, 110],
    [0.3, 134, 38, 214],
    [0.62, 225, 45, 125],
    [0.86, 246, 126, 190],
    [1.0, 254, 244, 250],
  ],
  orange: [
    [0.0, 154, 43, 0],
    [0.4, 252, 76, 2],
    [0.75, 255, 128, 66],
    [1.0, 255, 224, 204],
  ],
  gray: [
    [0.0, 100, 104, 112],
    [0.4, 174, 178, 186],
    [0.78, 232, 234, 238],
    [1.0, 255, 255, 255],
  ],
};

const LUT_LIGHT: Record<HeatmapSchemeId, ColorStop[]> = {
  moss: [
    [0.0, 146, 196, 77],
    [0.35, 90, 150, 16],
    [0.72, 63, 108, 8],
    [1.0, 34, 62, 4],
  ],
  gold: [
    [0.0, 188, 142, 86],
    [0.38, 148, 96, 38],
    [0.72, 104, 62, 18],
    [1.0, 56, 32, 8],
  ],
  hot: [
    [0.0, 249, 132, 48],
    [0.35, 236, 82, 14],
    [0.72, 186, 32, 0],
    [1.0, 96, 12, 0],
  ],
  blue: [
    [0.0, 56, 174, 236],
    [0.4, 14, 116, 194],
    [0.76, 24, 66, 184],
    [1.0, 12, 22, 68],
  ],
  purple: [
    [0.0, 224, 68, 144],
    [0.45, 168, 24, 112],
    [0.8, 102, 22, 168],
    [1.0, 48, 8, 84],
  ],
  orange: [
    [0.0, 248, 126, 56],
    [0.45, 232, 68, 4],
    [0.82, 168, 36, 0],
    [1.0, 102, 18, 0],
  ],
  gray: [
    [0.0, 110, 122, 138],
    [0.42, 54, 66, 82],
    [0.8, 20, 28, 40],
    [1.0, 4, 8, 14],
  ],
};

function buildLut(
  scheme: HeatmapSchemeId,
  isLight: boolean
): Uint8ClampedArray {
  const stops = isLight ? LUT_LIGHT[scheme] : LUT_DARK[scheme];
  const lut = new Uint8ClampedArray(256 * 4);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    let s0 = stops[0];
    let s1 = stops[stops.length - 1];
    for (let k = 0; k < stops.length - 1; k++) {
      if (t >= stops[k][0] && t <= stops[k + 1][0]) {
        s0 = stops[k];
        s1 = stops[k + 1];
        break;
      }
    }
    const span = Math.max(0.0001, s1[0] - s0[0]);
    const localT = Math.min(1, Math.max(0, (t - s0[0]) / span));
    lut[i * 4] = Math.round(s0[1] + (s1[1] - s0[1]) * localT);
    lut[i * 4 + 1] = Math.round(s0[2] + (s1[2] - s0[2]) * localT);
    lut[i * 4 + 2] = Math.round(s0[3] + (s1[3] - s0[3]) * localT);
    lut[i * 4 + 3] =
      i === 0 ? 0 : Math.min(255, Math.round(Math.pow(t, 0.48) * 255));
  }
  return lut;
}

function getPosterThemeColors(style: MapStyleId) {
  switch (style) {
    case "city-nordic":
      return {
        isLight: true,
        bgInner: "#f7f7f4",
        bgOuter: "#e8e7e0",
        grid: "rgba(28, 34, 24, 0.055)",
        arc: "rgba(79, 133, 13, 0.22)",
        labelBg: "rgba(255, 255, 255, 0.84)",
        labelBorder: "rgba(28, 34, 24, 0.16)",
        title: "#1c2218",
        sub: "#4f850d",
        muted: "#646d5e",
        frame: "rgba(28, 34, 24, 0.2)",
      };
    case "city-parchment":
      return {
        isLight: true,
        bgInner: "#faf5eb",
        bgOuter: "#eadfce",
        grid: "rgba(92, 66, 38, 0.06)",
        arc: "rgba(180, 96, 36, 0.24)",
        labelBg: "rgba(252, 248, 240, 0.88)",
        labelBorder: "rgba(120, 86, 48, 0.22)",
        title: "#2b2116",
        sub: "#a1581c",
        muted: "#73604c",
        frame: "rgba(120, 86, 48, 0.26)",
      };
    case "city-river":
      return {
        isLight: false,
        bgInner: "#0e1d30",
        bgOuter: "#07101c",
        grid: "rgba(125, 211, 252, 0.06)",
        arc: "rgba(56, 189, 248, 0.24)",
        labelBg: "rgba(9, 19, 32, 0.82)",
        labelBorder: "rgba(125, 211, 252, 0.28)",
        title: "#f0f9ff",
        sub: "#7dd3fc",
        muted: "#8ea8c3",
        frame: "rgba(125, 211, 252, 0.26)",
      };
    case "city-noir":
      return {
        isLight: false,
        bgInner: "#121215",
        bgOuter: "#060607",
        grid: "rgba(255, 255, 255, 0.05)",
        arc: "rgba(255, 255, 255, 0.18)",
        labelBg: "rgba(12, 12, 14, 0.84)",
        labelBorder: "rgba(255, 255, 255, 0.18)",
        title: "#f8fafc",
        sub: "#d4d4d8",
        muted: "#8a8a93",
        frame: "rgba(255, 255, 255, 0.22)",
      };
    default:
      // city-black-gold & art-void
      return {
        isLight: false,
        bgInner: "#14110d",
        bgOuter: "#080705",
        grid: "rgba(212, 163, 115, 0.06)",
        arc: "rgba(212, 163, 115, 0.24)",
        labelBg: "rgba(12, 10, 8, 0.84)",
        labelBorder: "rgba(212, 163, 115, 0.3)",
        title: "#f5f2eb",
        sub: "#d4a373",
        muted: "#958d82",
        frame: "rgba(212, 163, 115, 0.34)",
      };
  }
}

interface PlacedCity {
  cluster: CityCluster;
  cx: number; // 0..1 normalized canvas center X
  cy: number; // 0..1 normalized canvas center Y
  boxW: number; // 0..1 normalized bounding width
  boxH: number; // 0..1 normalized bounding height
}

/**
 * Artistically compose multiple ridden cities on ONE unified canvas
 * without rigid boxes, allowing natural visual rhythm and soft edge blending.
 */
function computeCityPlacements(
  clusters: CityCluster[],
  layout: BlendLayout
): PlacedCity[] {
  const n = clusters.length;
  if (n === 0) return [];

  if (layout === "concentric" || n === 1) {
    return clusters.map((cluster, idx) => {
      // Slight subtle golden-ratio offset so concentric cities form a rich layered medallion
      const scale = n === 1 ? 0.78 : Math.max(0.48, 0.76 - idx * 0.05);
      return {
        cluster,
        cx: 0.5,
        cy: 0.48,
        boxW: scale,
        boxH: scale * 0.92,
      };
    });
  }

  // Organic Tapestry Placements (crafted editorial compositions for 2..8+ cities)
  if (n === 2) {
    return [
      { cluster: clusters[0], cx: 0.35, cy: 0.49, boxW: 0.54, boxH: 0.74 },
      { cluster: clusters[1], cx: 0.69, cy: 0.47, boxW: 0.48, boxH: 0.68 },
    ];
  }
  if (n === 3) {
    return [
      { cluster: clusters[0], cx: 0.31, cy: 0.48, boxW: 0.46, boxH: 0.72 },
      { cluster: clusters[1], cx: 0.66, cy: 0.42, boxW: 0.44, boxH: 0.62 },
      { cluster: clusters[2], cx: 0.53, cy: 0.66, boxW: 0.36, boxH: 0.46 },
    ];
  }
  if (n === 4) {
    return [
      { cluster: clusters[0], cx: 0.28, cy: 0.42, boxW: 0.42, boxH: 0.54 },
      { cluster: clusters[1], cx: 0.71, cy: 0.39, boxW: 0.4, boxH: 0.52 },
      { cluster: clusters[2], cx: 0.37, cy: 0.68, boxW: 0.36, boxH: 0.44 },
      { cluster: clusters[3], cx: 0.72, cy: 0.69, boxW: 0.34, boxH: 0.42 },
    ];
  }

  // 5+ cities: primary anchor at center-left, satellite cities arranged organically around
  const out: PlacedCity[] = [
    { cluster: clusters[0], cx: 0.42, cy: 0.48, boxW: 0.46, boxH: 0.64 },
  ];
  const rest = clusters.slice(1);
  for (let i = 0; i < rest.length; i++) {
    const angle = (i / rest.length) * Math.PI * 2 - Math.PI / 5;
    const rx = 0.31;
    const ry = 0.27;
    out.push({
      cluster: rest[i],
      cx: Math.min(0.84, Math.max(0.16, 0.5 + Math.cos(angle) * rx)),
      cy: Math.min(0.75, Math.max(0.24, 0.48 + Math.sin(angle) * ry)),
      boxW: 0.28,
      boxH: 0.36,
    });
  }
  return out;
}

const CUSTOM_CITY_NAMES_KEY = "garmin_icu_collage_city_names_v1";

interface AnnualCityCollageProps {
  year: string;
  routes: CompositeRouteItem[];
  mapStyle: MapStyleId;
  heatScheme: HeatmapSchemeId;
  showLabels: boolean;
  showPosterFrame: boolean;
  onSelectRoute?: (route: CompositeRouteItem) => void;
  selectedRouteId?: string | null;
}

export function AnnualCityCollage({
  year,
  routes,
  mapStyle,
  heatScheme,
  showLabels,
  showPosterFrame,
}: AnnualCityCollageProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [includeVirtual, setIncludeVirtual] = useState(false);
  const [blendLayout, setBlendLayout] = useState<BlendLayout>("tapestry");
  const [hoveredCityId, setHoveredCityId] = useState<string | null>(null);
  const [customNames, setCustomNames] = useState<Record<string, string>>({});

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(CUSTOM_CITY_NAMES_KEY);
      if (raw) setCustomNames(JSON.parse(raw) as Record<string, string>);
    } catch {
      // ignore
    }
  }, []);

  const updateCityName = (id: string, val: string) => {
    setCustomNames((prev) => {
      const next = { ...prev, [id]: val };
      try {
        window.localStorage.setItem(
          CUSTOM_CITY_NAMES_KEY,
          JSON.stringify(next)
        );
      } catch {
        // ignore
      }
      return next;
    });
  };

  const allClusters = useMemo(() => clusterRoutesByCity(routes), [routes]);
  const virtualCount = useMemo(
    () => allClusters.filter((c) => c.isVirtual).length,
    [allClusters]
  );

  const visibleClusters = useMemo(() => {
    const list = includeVirtual
      ? allClusters
      : allClusters.filter((c) => !c.isVirtual);
    return list.length > 0 ? list : allClusters;
  }, [allClusters, includeVirtual]);

  const placements = useMemo(
    () => computeCityPlacements(visibleClusters, blendLayout),
    [visibleClusters, blendLayout]
  );

  const palette = useMemo(() => getPosterThemeColors(mapStyle), [mapStyle]);

  const totalDistKm = useMemo(
    () =>
      Math.round(
        visibleClusters.reduce((s, c) => s + c.totalDistanceKm, 0) * 10
      ) / 10,
    [visibleClusters]
  );
  const totalTracks = useMemo(
    () => visibleClusters.reduce((s, c) => s + c.routes.length, 0),
    [visibleClusters]
  );

  // Unified 2x Retina Single-Canvas Multi-City Tapestry Renderer
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const cssW = Math.max(320, Math.round(rect.width));
    const cssH = Math.max(320, Math.round(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);

    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;

    // 1. Background Radial Art Paper / Obsidian Wash
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const bgGrad = ctx.createRadialGradient(
      cssW * 0.5,
      cssH * 0.46,
      cssW * 0.08,
      cssW * 0.5,
      cssH * 0.5,
      cssW * 0.72
    );
    bgGrad.addColorStop(0, palette.bgInner);
    bgGrad.addColorStop(1, palette.bgOuter);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, cssW, cssH);

    // 2. Subtle Cartographic Meridian Grid & Compass Rings
    ctx.strokeStyle = palette.grid;
    ctx.lineWidth = 1;
    const step = 48;
    ctx.beginPath();
    for (let x = step; x < cssW; x += step) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, cssH);
    }
    for (let y = step; y < cssH; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(cssW, y);
    }
    ctx.stroke();

    // Subtle concentric cartographic circles
    ctx.beginPath();
    ctx.arc(cssW * 0.5, cssH * 0.48, Math.min(cssW, cssH) * 0.34, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cssW * 0.5, cssH * 0.48, Math.min(cssW, cssH) * 0.52, 0, Math.PI * 2);
    ctx.stroke();

    // 3. Delicate Flight/Migration Arcs connecting cities in Organic Tapestry mode
    if (blendLayout === "tapestry" && placements.length > 1) {
      ctx.save();
      ctx.strokeStyle = palette.arc;
      ctx.lineWidth = 1.1;
      ctx.setLineDash([4, 6]);
      for (let i = 0; i < placements.length - 1; i++) {
        const a = placements[i];
        const b = placements[i + 1];
        const x1 = a.cx * cssW;
        const y1 = a.cy * cssH;
        const x2 = b.cx * cssW;
        const y2 = b.cy * cssH;
        const mx = (x1 + x2) * 0.5;
        const my = (y1 + y2) * 0.5 - Math.hypot(x2 - x1, y2 - y1) * 0.16;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.quadraticCurveTo(mx, my, x2, y2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 4. Offscreen Heatmap Accumulation Buffer for ALL cities blended together
    const off = document.createElement("canvas");
    off.width = canvas.width;
    off.height = canvas.height;
    const octx = off.getContext("2d", { willReadFrequently: true });
    if (!octx) return;

    octx.setTransform(dpr, 0, 0, dpr, 0, 0);
    octx.lineCap = "round";
    octx.lineJoin = "round";

    // Project every city's routes onto the unified canvas
    const cityProjected: Array<{
      id: string;
      paths: Array<Array<[number, number]>>;
      isDimmed: boolean;
      isFocused: boolean;
    }> = [];

    for (const p of placements) {
      const c = p.cluster;
      const maxW = p.boxW * cssW;
      const maxH = p.boxH * cssH;
      const scale = Math.min(maxW / c.spanX, maxH / c.spanY);
      const drawW = c.spanX * scale;
      const drawH = c.spanY * scale;
      const originX = p.cx * cssW - drawW / 2;
      const originY = p.cy * cssH - drawH / 2;

      const paths: Array<Array<[number, number]>> = [];
      for (const r of c.routes) {
        const pts: Array<[number, number]> = [];
        let lastX = -99999;
        let lastY = -99999;
        for (let i = 0; i < r.points.length; i++) {
          const [lat, lng] = r.points[i];
          const px = originX + (lng * c.cosLat - c.minX) * scale;
          const py = originY + (c.maxY - lat) * scale;
          const dx = px - lastX;
          const dy = py - lastY;
          if (i === 0 || i === r.points.length - 1 || dx * dx + dy * dy >= 1.2) {
            pts.push([px, py]);
            lastX = px;
            lastY = py;
          }
        }
        if (pts.length >= 2) paths.push(pts);
      }

      const isFocused = hoveredCityId === c.id;
      const isDimmed = Boolean(hoveredCityId && hoveredCityId !== c.id);
      cityProjected.push({ id: c.id, paths, isDimmed, isFocused });
    }

    const traceCityPaths = (
      targetCtx: CanvasRenderingContext2D,
      paths: Array<Array<[number, number]>>
    ) => {
      for (const pts of paths) {
        targetCtx.beginPath();
        targetCtx.moveTo(pts[0][0], pts[0][1]);
        if (pts.length === 2) {
          targetCtx.lineTo(pts[1][0], pts[1][1]);
        } else {
          for (let i = 1; i < pts.length - 1; i++) {
            const xc = (pts[i][0] + pts[i + 1][0]) * 0.5;
            const yc = (pts[i][1] + pts[i + 1][1]) * 0.5;
            targetCtx.quadraticCurveTo(pts[i][0], pts[i][1], xc, yc);
          }
          const last = pts[pts.length - 1];
          targetCtx.lineTo(last[0], last[1]);
        }
        targetCtx.stroke();
      }
    };

    // Draw 3-tier thermal passes across all cities into unified buffer
    for (const cp of cityProjected) {
      // Adaptive boost so cities with fewer rides (e.g. 1-ride trip) still glow crisply alongside 90-ride home city
      const rideBoost =
        cp.paths.length <= 2
          ? 2.2
          : cp.paths.length <= 12
            ? 1.45
            : 1.0;
      const dimFactor = cp.isDimmed ? 0.18 : cp.isFocused ? 1.35 : 1.0;

      const outerA = Math.min(0.24, 0.045 * rideBoost * dimFactor);
      const midA = Math.min(0.36, 0.095 * rideBoost * dimFactor);
      const coreA = Math.min(0.65, 0.21 * rideBoost * dimFactor);

      octx.strokeStyle = `rgba(255,255,255,${outerA})`;
      octx.lineWidth = cp.isFocused ? 6.5 : 5.0;
      traceCityPaths(octx, cp.paths);

      octx.strokeStyle = `rgba(255,255,255,${midA})`;
      octx.lineWidth = cp.isFocused ? 3.5 : 2.8;
      traceCityPaths(octx, cp.paths);

      octx.strokeStyle = `rgba(255,255,255,${coreA})`;
      octx.lineWidth = cp.isFocused ? 1.9 : 1.45;
      traceCityPaths(octx, cp.paths);
    }

    // 5. Colorize unified alpha buffer with 256-entry LUT
    const imgData = octx.getImageData(0, 0, off.width, off.height);
    const data = imgData.data;
    const lut = buildLut(heatScheme, palette.isLight);
    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3];
      if (a === 0) continue;
      const idx = a * 4;
      data[i] = lut[idx];
      data[i + 1] = lut[idx + 1];
      data[i + 2] = lut[idx + 2];
      data[i + 3] = lut[idx + 3];
    }
    octx.putImageData(imgData, 0, 0);

    // Composite onto main art canvas
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(off, 0, 0);

    // 6. Subtle Cartographic Anchor Pins & Labels inside Canvas (when showLabels or tapestry mode)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (blendLayout === "tapestry") {
      for (let i = 0; i < placements.length; i++) {
        const p = placements[i];
        const c = p.cluster;
        const x = p.cx * cssW;
        const y = p.cy * cssH;
        const name = customNames[c.id] || c.defaultNameCn;
        const dimmed = Boolean(hoveredCityId && hoveredCityId !== c.id);

        ctx.save();
        ctx.globalAlpha = dimmed ? 0.25 : 0.92;

        // Delicate crosshair dot
        ctx.beginPath();
        ctx.arc(x, y, 3, 0, Math.PI * 2);
        ctx.fillStyle = palette.sub;
        ctx.fill();

        if (showLabels || placements.length > 1) {
          ctx.font = "600 11px 'Inter', 'Microsoft YaHei', sans-serif";
          const labelText = `${name} · ${c.totalDistanceKm}km`;
          const tw = ctx.measureText(labelText).width;
          const bx = Math.min(cssW - tw - 24, Math.max(16, x - tw / 2 - 8));
          const by = Math.min(cssH - 86, y + 10);

          ctx.fillStyle = palette.labelBg;
          ctx.strokeStyle = palette.labelBorder;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.roundRect(bx, by, tw + 16, 22, 4);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = palette.title;
          ctx.fillText(labelText, bx + 8, by + 15);
        }
        ctx.restore();
      }
    }
  }, [
    placements,
    palette,
    heatScheme,
    blendLayout,
    hoveredCityId,
    showLabels,
    customNames,
  ]);

  const handleExportPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const link = document.createElement("a");
    link.download = `cycling-cities-blend-${year}.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
  };

  return (
    <div className="space-y-3">
      {/* Sub-bar: Blend Layout + Virtual Toggle + Export PNG */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)] print:hidden">
        <div className="flex flex-wrap items-center gap-2">
          <div className="komoot-segment-track flex rounded-xl p-0.5 text-[11px]">
            <button
              onClick={() => setBlendLayout("tapestry")}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 transition ${
                blendLayout === "tapestry"
                  ? "theme-btn-primary font-semibold"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              <Sparkles className="h-3 w-3" />
              有机交织融合
            </button>
            <button
              onClick={() => setBlendLayout("concentric")}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 transition ${
                blendLayout === "concentric"
                  ? "theme-btn-primary font-semibold"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              <Layers className="h-3 w-3" />
              同心叠影图腾
            </button>
          </div>

          {virtualCount > 0 && (
            <button
              onClick={() => setIncludeVirtual((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-[11px] font-medium transition ${
                includeVirtual
                  ? "theme-nav-active border-transparent"
                  : "border-[var(--border-hairline)] bg-[var(--surface-card)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              <Globe2 className="h-3 w-3" />
              {includeVirtual
                ? `含 ${virtualCount} 个虚拟世界`
                : `已过滤 ${virtualCount} 个虚拟世界`}
            </button>
          )}
        </div>

        <button
          onClick={handleExportPng}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-card)] px-3 py-1.5 text-[11px] font-semibold text-[var(--text-secondary)] transition hover:border-[var(--border-hover)] hover:text-[var(--text-primary)]"
        >
          <Download className="h-3.5 w-3.5 text-[var(--accent-soft-text)]" />
          保存高清融合海报 PNG
        </button>
      </div>

      {/* Unified Seamless Single-Canvas Art Poster */}
      <div
        className="relative overflow-hidden rounded-xl border"
        style={{
          borderColor: palette.frame,
          backgroundColor: palette.bgOuter,
        }}
      >
        <canvas ref={canvasRef} className="block h-[540px] w-full" />

        {/* Gallery Double Hairline Border + Interactive City Pills + Footer Plaque */}
        {showPosterFrame && (
          <div className="pointer-events-none absolute inset-0 flex flex-col justify-between p-4 sm:p-6">
            <div
              className="pointer-events-none absolute inset-3 rounded-sm border sm:inset-4"
              style={{ borderColor: palette.frame }}
            />

            {/* Top Edition Badge */}
            <div className="flex items-center justify-between px-2 pt-1">
              <span
                className="rounded-sm border px-2.5 py-0.5 font-mono text-[10px] tracking-[0.22em] uppercase backdrop-blur-sm"
                style={{
                  borderColor: palette.labelBorder,
                  backgroundColor: palette.labelBg,
                  color: palette.sub,
                }}
              >
                {blendLayout === "tapestry"
                  ? "BLENDED CITIES TAPESTRY"
                  : "CONCENTRIC CYCLING SIGIL"}
              </span>
              <span
                className="rounded-sm border px-2.5 py-0.5 font-mono text-[10px] tracking-[0.22em] uppercase backdrop-blur-sm"
                style={{
                  borderColor: palette.labelBorder,
                  backgroundColor: palette.labelBg,
                  color: palette.sub,
                }}
              >
                EDITION {year}
              </span>
            </div>

            {/* Bottom Centered Plaque with Hover-to-Spotlight City Chips */}
            <div className="pointer-events-auto mx-auto mb-1 flex flex-col items-center gap-2">
              <div
                className="rounded-sm border px-6 py-3 text-center shadow-2xl backdrop-blur-md"
                style={{
                  borderColor: palette.labelBorder,
                  backgroundColor: palette.labelBg,
                  color: palette.title,
                }}
              >
                <div className="font-serif text-lg font-semibold tracking-[0.26em] uppercase">
                  {year} · {visibleClusters.length} CITIES BLENDED
                </div>

                {/* Interactive City Chips (hover to spotlight city, click text to rename) */}
                <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5">
                  {visibleClusters.map((c) => {
                    const name = customNames[c.id] ?? c.defaultNameCn;
                    const active = hoveredCityId === c.id;
                    return (
                      <div
                        key={c.id}
                        onMouseEnter={() => setHoveredCityId(c.id)}
                        onMouseLeave={() => setHoveredCityId(null)}
                        className="flex items-center gap-1 rounded-sm border px-2 py-0.5 text-[10px] transition"
                        style={{
                          borderColor: active
                            ? palette.sub
                            : palette.labelBorder,
                          color: active ? palette.sub : palette.title,
                        }}
                      >
                        <input
                          type="text"
                          value={name}
                          onChange={(e) => updateCityName(c.id, e.target.value)}
                          aria-label={`编辑城市名 ${c.defaultNameCn}`}
                          style={{ width: `${Math.max(3, name.length + 1)}ch` }}
                          className="bg-transparent text-center font-medium outline-none"
                        />
                        <span
                          className="font-mono opacity-75 tabular-nums"
                          style={{ color: palette.muted }}
                        >
                          {c.totalDistanceKm}km
                        </span>
                      </div>
                    );
                  })}
                </div>

                <div
                  className="mt-2 font-mono text-[10px] tracking-[0.18em] uppercase tabular-nums"
                  style={{ color: palette.muted }}
                >
                  {totalTracks} TRACKS · {totalDistKm.toLocaleString()} KM ·
                  悬停城市名可单独高亮
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
