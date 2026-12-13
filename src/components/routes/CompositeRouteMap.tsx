"use client";

import React, { useEffect, useMemo, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { CompositeRouteItem } from "@/app/api/routes/route";

export type MapStyleId =
  | "city-black-gold"
  | "city-noir"
  | "city-nordic"
  | "city-river"
  | "city-parchment"
  | "gaode-sat"
  | "art-void"
  // Legacy aliases kept for annual-report compatibility
  | "gaode-dark"
  | "gaode-street"
  | "dark-map";

export type HeatmapSchemeId =
  | "moss"
  | "hot"
  | "gold"
  | "blue"
  | "purple"
  | "orange"
  | "gray";
export type RenderMode = "heatmap" | "lines";

interface CompositeRouteMapProps {
  routes: CompositeRouteItem[];
  mapStyle: MapStyleId;
  /** Toggle city street/place labels (false = pure city-map.cn urban fabric) */
  showLabels?: boolean;
  /** Used in "lines" mode or legacy callers */
  strokeColor?: string;
  /** Opacity in lines mode (0.15 - 0.95) */
  opacity?: number;
  renderMode?: RenderMode;
  heatScheme?: HeatmapSchemeId;
  /** Heatmap intensity 0.4 - 1.6 */
  heatIntensity?: number;
  selectedId: string | null;
  hoveredId?: string | null;
  onSelectRoute?: (route: CompositeRouteItem) => void;
  onCenterChange?: (center: { lat: number; lng: number; zoom: number }) => void;
  resetViewSignal?: number;
  zoomInSignal?: number;
  zoomOutSignal?: number;
  hideDefaultZoom?: boolean;
  /** Fit bounds to every provided route without outlier-cluster filtering (for city collage tiles) */
  fitAllRoutes?: boolean;
  /** Tighter viewport padding for multi-city collage tiles */
  compact?: boolean;
  fullHeight?: boolean;
  height?: number;
  resizeSignal?: number;
}

/* ==========================================================================
   Standard WGS-84 -> GCJ-02 Transform for China Gaode/Amap Road Alignment
   ========================================================================== */
const PI = Math.PI;
const A = 6378245.0;
const EE = 0.00669342162296594323;

function outOfChina(lat: number, lng: number): boolean {
  return lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271;
}

function transformLat(x: number, y: number): number {
  let ret =
    -100.0 +
    2.0 * x +
    3.0 * y +
    0.2 * y * y +
    0.1 * x * y +
    0.2 * Math.sqrt(Math.abs(x));
  ret +=
    ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) /
    3.0;
  ret +=
    ((20.0 * Math.sin(y * PI) + 40.0 * Math.sin((y / 3.0) * PI)) * 2.0) / 3.0;
  ret +=
    ((160.0 * Math.sin((y / 12.0) * PI) + 320 * Math.sin((y * PI) / 30.0)) *
      2.0) /
    3.0;
  return ret;
}

function transformLng(x: number, y: number): number {
  let ret =
    300.0 +
    x +
    2.0 * y +
    0.1 * x * x +
    0.1 * x * y +
    0.1 * Math.sqrt(Math.abs(x));
  ret +=
    ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) /
    3.0;
  ret +=
    ((20.0 * Math.sin(x * PI) + 40.0 * Math.sin((x / 3.0) * PI)) * 2.0) / 3.0;
  ret +=
    ((150.0 * Math.sin((x / 12.0) * PI) + 300.0 * Math.sin((x / 30.0) * PI)) *
      2.0) /
    3.0;
  return ret;
}

function wgs84ToGcj02(lat: number, lng: number): [number, number] {
  if (outOfChina(lat, lng)) return [lat, lng];
  let dLat = transformLat(lng - 105.0, lat - 35.0);
  let dLng = transformLng(lng - 105.0, lat - 35.0);
  const radLat = (lat / 180.0) * PI;
  let magic = Math.sin(radLat);
  magic = 1 - EE * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  dLat = (dLat * 180.0) / (((A * (1 - EE)) / (magic * sqrtMagic)) * PI);
  dLng = (dLng * 180.0) / ((A / sqrtMagic) * Math.cos(radLat) * PI);
  return [lat + dLat, lng + dLng];
}

function isGcjStyle(style: MapStyleId): boolean {
  return style !== "dark-map" && style !== "art-void";
}

export function isLightMapStyle(style: MapStyleId): boolean {
  return (
    style === "city-nordic" ||
    style === "city-parchment" ||
    style === "gaode-street"
  );
}

function getCanvasBgColor(style: MapStyleId): string {
  switch (style) {
    case "city-nordic":
      return "#eceef0";
    case "city-parchment":
      return "#f2ebe0";
    case "gaode-street":
      return "#eef2f6";
    case "city-river":
      return "#09131f";
    case "city-black-gold":
      return "#0a0907";
    case "city-noir":
      return "#080809";
    default:
      return "#070709";
  }
}

/* ==========================================================================
   Strava + City-Map 256-entry Color Ramp LUT Builder
   ========================================================================== */
type ColorStop = [number, number, number, number];

const HEATMAP_STOPS_DARK: Record<HeatmapSchemeId, ColorStop[]> = {
  moss: [
    [0.0, 32, 62, 10],
    [0.25, 79, 133, 13],
    [0.58, 132, 204, 22],
    [0.85, 190, 242, 100],
    [1.0, 244, 255, 224],
  ],
  hot: [
    [0.0, 110, 20, 0],
    [0.2, 195, 42, 0],
    [0.48, 252, 76, 2],
    [0.76, 255, 174, 25],
    [0.93, 255, 232, 145],
    [1.0, 255, 252, 235],
  ],
  // City-Map Black & Gold Foil
  gold: [
    [0.0, 92, 58, 22],
    [0.25, 168, 118, 56],
    [0.55, 212, 163, 115],
    [0.82, 245, 206, 134],
    [1.0, 255, 248, 228],
  ],
  blue: [
    [0.0, 12, 42, 107],
    [0.25, 29, 78, 216],
    [0.55, 14, 165, 233],
    [0.82, 125, 211, 252],
    [1.0, 240, 249, 255],
  ],
  purple: [
    [0.0, 59, 7, 100],
    [0.25, 126, 34, 206],
    [0.55, 219, 39, 119],
    [0.82, 244, 114, 182],
    [1.0, 253, 242, 248],
  ],
  orange: [
    [0.0, 154, 43, 0],
    [0.35, 252, 76, 2],
    [0.72, 255, 118, 56],
    [1.0, 255, 218, 196],
  ],
  gray: [
    [0.0, 96, 96, 106],
    [0.38, 168, 168, 178],
    [0.75, 228, 228, 234],
    [1.0, 255, 255, 255],
  ],
};

// High-contrast ink palettes tailored for Light Gallery Basemaps (Nordic Gray & Parchment)
const HEATMAP_STOPS_LIGHT: Record<HeatmapSchemeId, ColorStop[]> = {
  moss: [
    [0.0, 146, 196, 77],
    [0.35, 90, 150, 16],
    [0.72, 63, 108, 8],
    [1.0, 34, 62, 4],
  ],
  hot: [
    [0.0, 251, 146, 60],
    [0.32, 249, 115, 22],
    [0.65, 234, 58, 0],
    [0.9, 154, 24, 0],
    [1.0, 88, 12, 0],
  ],
  gold: [
    [0.0, 196, 154, 102],
    [0.38, 158, 108, 48],
    [0.72, 114, 72, 24],
    [1.0, 66, 40, 12],
  ],
  blue: [
    [0.0, 56, 189, 248],
    [0.4, 2, 132, 199],
    [0.75, 29, 78, 216],
    [1.0, 15, 23, 66],
  ],
  purple: [
    [0.0, 236, 72, 153],
    [0.4, 190, 24, 93],
    [0.75, 126, 34, 206],
    [1.0, 59, 7, 100],
  ],
  orange: [
    [0.0, 255, 138, 76],
    [0.45, 252, 76, 2],
    [0.85, 184, 42, 0],
    [1.0, 118, 20, 0],
  ],
  gray: [
    [0.0, 100, 116, 139],
    [0.4, 51, 65, 85],
    [0.78, 15, 23, 42],
    [1.0, 2, 6, 23],
  ],
};

function buildHeatmapLut(
  scheme: HeatmapSchemeId,
  isLightBasemap: boolean
): Uint8ClampedArray {
  const stops = isLightBasemap
    ? HEATMAP_STOPS_LIGHT[scheme]
    : HEATMAP_STOPS_DARK[scheme];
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
    const r = Math.round(s0[1] + (s1[1] - s0[1]) * localT);
    const g = Math.round(s0[2] + (s1[2] - s0[2]) * localT);
    const b = Math.round(s0[3] + (s1[3] - s0[3]) * localT);
    const a = i === 0 ? 0 : Math.min(255, Math.round(Math.pow(t, 0.52) * 255));

    lut[i * 4] = r;
    lut[i * 4 + 1] = g;
    lut[i * 4 + 2] = b;
    lut[i * 4 + 3] = a;
  }
  return lut;
}

export const SCHEME_PRIMARY_HEX: Record<HeatmapSchemeId, string> = {
  moss: "#7CC225",
  hot: "#FC4C02",
  gold: "#D4A373",
  blue: "#38BDF8",
  purple: "#EC4899",
  orange: "#FC4C02",
  gray: "#E4E4E7",
};

function getRouteBounds(
  routes: Array<{ points: Array<[number, number]> }>,
  fitAll = false
): L.LatLngBoundsExpression | null {
  const valid = routes.filter((r) => r.points.length >= 2);
  if (valid.length === 0) return null;

  let target = valid;
  if (!fitAll) {
    const mids = valid.map((r) => r.points[Math.floor(r.points.length / 2)]);
    const sortedLat = mids.map((m) => m[0]).sort((a, b) => a - b);
    const sortedLng = mids.map((m) => m[1]).sort((a, b) => a - b);
    const medLat = sortedLat[Math.floor(sortedLat.length / 2)];
    const medLng = sortedLng[Math.floor(sortedLng.length / 2)];

    const cluster = valid.filter((r) => {
      const mid = r.points[Math.floor(r.points.length / 2)];
      return (
        Math.abs(mid[0] - medLat) < 1.2 && Math.abs(mid[1] - medLng) < 1.2
      );
    });
    target = cluster.length > 0 ? cluster : valid;
  }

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
  return [
    [minLat, minLng],
    [maxLat, maxLng],
  ];
}

export default function CompositeRouteMap({
  routes,
  mapStyle,
  showLabels = false,
  strokeColor = "#FC4C02",
  opacity = 0.55,
  renderMode = "lines",
  heatScheme = "hot",
  heatIntensity = 1.0,
  selectedId,
  hoveredId = null,
  onSelectRoute,
  onCenterChange,
  resetViewSignal = 0,
  zoomInSignal = 0,
  zoomOutSignal = 0,
  hideDefaultZoom = false,
  fitAllRoutes = false,
  compact = false,
  fullHeight = false,
  height = 540,
  resizeSignal = 0,
}: CompositeRouteMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileGroupRef = useRef<L.LayerGroup | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const hoverGroupRef = useRef<L.LayerGroup | null>(null);
  const highlightGroupRef = useRef<L.LayerGroup | null>(null);
  const canvasRendererRef = useRef<L.Canvas | null>(null);
  const heatCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const hasFittedRef = useRef(false);
  const onCenterChangeRef = useRef(onCenterChange);
  onCenterChangeRef.current = onCenterChange;

  const alignedRoutes = useMemo(() => {
    const useGcj = isGcjStyle(mapStyle);
    if (!useGcj) return routes;
    return routes.map((r) => ({
      ...r,
      points: r.points.map(([lat, lng]) => wgs84ToGcj02(lat, lng)),
    }));
  }, [routes, mapStyle]);

  const heatParamsRef = useRef({
    routes: alignedRoutes,
    renderMode,
    heatScheme,
    heatIntensity,
    mapStyle,
  });
  heatParamsRef.current = {
    routes: alignedRoutes,
    renderMode,
    heatScheme,
    heatIntensity,
    mapStyle,
  };

  // Draw Strava-style additive pixel heatmap on dedicated Retina-sharp overlay canvas
  const drawHeatmapCanvas = useRef(() => {
    const map = mapRef.current;
    const canvas = heatCanvasRef.current;
    if (!map || !canvas) return;

    const {
      routes: rts,
      renderMode: mode,
      heatScheme: scheme,
      heatIntensity: intensity,
      mapStyle: style,
    } = heatParamsRef.current;

    const size = map.getSize();
    if (size.x <= 0 || size.y <= 0) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(size.x * dpr);
    const targetH = Math.round(size.y * dpr);

    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    canvas.style.width = `${size.x}px`;
    canvas.style.height = `${size.y}px`;

    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;

    const topLeft = map.containerPointToLayerPoint([0, 0]);
    L.DomUtil.setPosition(canvas, topLeft);
    canvas.style.transition = "opacity 220ms ease";

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, targetW, targetH);
    if (mode !== "heatmap" || rts.length === 0) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const zoom = map.getZoom();
    const bounds = map.getBounds().pad(0.18);

    const coreWidth =
      zoom <= 9
        ? 1.05
        : zoom <= 11
          ? 1.35
          : zoom <= 13
            ? 1.75
            : zoom <= 15
              ? 2.1
              : 2.5;
    const midGlowWidth = coreWidth * 1.9;
    const outerGlowWidth = coreWidth * 3.1;

    const baseCoreAlpha = Math.min(0.42, Math.max(0.055, 0.145 * intensity));
    const baseMidAlpha = Math.min(0.22, Math.max(0.028, 0.068 * intensity));
    const baseOuterAlpha = Math.min(0.12, Math.max(0.014, 0.032 * intensity));

    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.globalCompositeOperation = "source-over";

    const projectedPaths: Array<Array<[number, number]>> = [];
    for (const r of rts) {
      if (r.points.length < 2) continue;
      const p0 = r.points[0];
      const pm = r.points[Math.floor(r.points.length / 2)];
      const pe = r.points[r.points.length - 1];
      if (
        !bounds.contains(p0) &&
        !bounds.contains(pm) &&
        !bounds.contains(pe)
      ) {
        let anyIn = false;
        for (let i = 1; i < r.points.length; i += 6) {
          if (bounds.contains(r.points[i])) {
            anyIn = true;
            break;
          }
        }
        if (!anyIn) continue;
      }

      const pts: Array<[number, number]> = [];
      let lastX = -99999;
      let lastY = -99999;
      for (let i = 0; i < r.points.length; i++) {
        const [lat, lng] = r.points[i];
        const pt = map.latLngToContainerPoint([lat, lng]);
        const dx = pt.x - lastX;
        const dy = pt.y - lastY;
        if (i === 0 || i === r.points.length - 1 || dx * dx + dy * dy >= 1.25) {
          pts.push([pt.x, pt.y]);
          lastX = pt.x;
          lastY = pt.y;
        }
      }
      if (pts.length >= 2) {
        projectedPaths.push(pts);
      }
    }

    if (projectedPaths.length === 0) return;

    const traceSmoothPaths = () => {
      for (const pts of projectedPaths) {
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        if (pts.length === 2) {
          ctx.lineTo(pts[1][0], pts[1][1]);
        } else {
          for (let i = 1; i < pts.length - 1; i++) {
            const xc = (pts[i][0] + pts[i + 1][0]) * 0.5;
            const yc = (pts[i][1] + pts[i + 1][1]) * 0.5;
            ctx.quadraticCurveTo(pts[i][0], pts[i][1], xc, yc);
          }
          const last = pts[pts.length - 1];
          ctx.lineTo(last[0], last[1]);
        }
        ctx.stroke();
      }
    };

    ctx.strokeStyle = `rgba(255,255,255,${baseOuterAlpha})`;
    ctx.lineWidth = outerGlowWidth;
    traceSmoothPaths();

    ctx.strokeStyle = `rgba(255,255,255,${baseMidAlpha})`;
    ctx.lineWidth = midGlowWidth;
    traceSmoothPaths();

    ctx.strokeStyle = `rgba(255,255,255,${baseCoreAlpha})`;
    ctx.lineWidth = coreWidth;
    traceSmoothPaths();

    const imgData = ctx.getImageData(0, 0, targetW, targetH);
    const data = imgData.data;
    const lut = buildHeatmapLut(scheme, isLightMapStyle(style));

    for (let i = 0; i < data.length; i += 4) {
      const alpha = data[i + 3];
      if (alpha === 0) continue;
      const idx = alpha * 4;
      data[i] = lut[idx];
      data[i + 1] = lut[idx + 1];
      data[i + 2] = lut[idx + 2];
      data[i + 3] = lut[idx + 3];
    }

    ctx.putImageData(imgData, 0, 0);
  });

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const canvasRenderer = L.canvas({ padding: 0.5 });
    canvasRendererRef.current = canvasRenderer;

    const map = L.map(containerRef.current, {
      center: [22.62, 114.32],
      zoom: 11,
      zoomControl: !hideDefaultZoom,
      preferCanvas: true,
      attributionControl: false,
    });

    tileGroupRef.current = L.layerGroup().addTo(map);

    const heatCanvas = L.DomUtil.create(
      "canvas",
      "leaflet-zoom-hide strava-heatmap-canvas"
    ) as HTMLCanvasElement;
    heatCanvas.style.pointerEvents = "none";
    heatCanvas.style.position = "absolute";
    heatCanvas.style.zIndex = "350";
    map.getPanes().overlayPane.appendChild(heatCanvas);
    heatCanvasRef.current = heatCanvas;

    layerGroupRef.current = L.layerGroup().addTo(map);
    hoverGroupRef.current = L.layerGroup().addTo(map);
    highlightGroupRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    const redraw = () => {
      drawHeatmapCanvas.current();
      const c = map.getCenter();
      onCenterChangeRef.current?.({
        lat: c.lat,
        lng: c.lng,
        zoom: map.getZoom(),
      });
    };
    map.on("moveend zoomend resize viewreset", redraw);

    return () => {
      map.off("moveend zoomend resize viewreset", redraw);
      heatCanvas.remove();
      map.remove();
      mapRef.current = null;
      tileGroupRef.current = null;
      layerGroupRef.current = null;
      hoverGroupRef.current = null;
      highlightGroupRef.current = null;
      heatCanvasRef.current = null;
    };
  }, [hideDefaultZoom]);

  // Switch City-Map Urban Fabric tile basemap
  useEffect(() => {
    const map = mapRef.current;
    const tiles = tileGroupRef.current;
    if (!map || !tiles) return;

    tiles.clearLayers();

    // Pure road+water urban fabric (ltype=11 hides noisy POI icons & commercial text)
    const gaodeTileUrl = showLabels
      ? "https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}"
      : "https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&ltype=11&x={x}&y={y}&z={z}";

    if (mapStyle === "city-black-gold") {
      L.tileLayer(gaodeTileUrl, {
        subdomains: ["1", "2", "3", "4"],
        maxZoom: 18,
        className: "citymap-black-gold",
      }).addTo(tiles);
    } else if (mapStyle === "city-noir") {
      L.tileLayer(gaodeTileUrl, {
        subdomains: ["1", "2", "3", "4"],
        maxZoom: 18,
        className: "citymap-noir",
      }).addTo(tiles);
    } else if (mapStyle === "city-nordic") {
      L.tileLayer(gaodeTileUrl, {
        subdomains: ["1", "2", "3", "4"],
        maxZoom: 18,
        className: "citymap-nordic",
      }).addTo(tiles);
    } else if (mapStyle === "city-river") {
      L.tileLayer(gaodeTileUrl, {
        subdomains: ["1", "2", "3", "4"],
        maxZoom: 18,
        className: "citymap-river",
      }).addTo(tiles);
    } else if (mapStyle === "city-parchment") {
      L.tileLayer(gaodeTileUrl, {
        subdomains: ["1", "2", "3", "4"],
        maxZoom: 18,
        className: "citymap-parchment",
      }).addTo(tiles);
    } else if (mapStyle === "gaode-dark") {
      L.tileLayer(gaodeTileUrl, {
        subdomains: ["1", "2", "3", "4"],
        maxZoom: 18,
        className: "gaode-dark-tiles",
      }).addTo(tiles);
    } else if (mapStyle === "gaode-street") {
      L.tileLayer(gaodeTileUrl, {
        subdomains: ["1", "2", "3", "4"],
        maxZoom: 18,
      }).addTo(tiles);
    } else if (mapStyle === "gaode-sat") {
      L.tileLayer(
        "https://webst0{s}.is.autonavi.com/appmaptile?style=6&x={x}&y={y}&z={z}",
        {
          subdomains: ["1", "2", "3", "4"],
          maxZoom: 18,
        }
      ).addTo(tiles);
      if (showLabels) {
        L.tileLayer(
          "https://webst0{s}.is.autonavi.com/appmaptile?style=8&x={x}&y={y}&z={z}",
          {
            subdomains: ["1", "2", "3", "4"],
            maxZoom: 18,
            opacity: 0.72,
          }
        ).addTo(tiles);
      }
    } else if (mapStyle === "dark-map") {
      L.tileLayer(
        showLabels
          ? "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
          : "https://{s}.basemaps.cartocdn.com/dark_nolabels/{z}/{x}/{y}{r}.png",
        { subdomains: "abcd", maxZoom: 19 }
      ).addTo(tiles);
    }
  }, [mapStyle, showLabels]);

  // Render routes: Heatmap Canvas + Hit-test Layer, or Standard Polylines
  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    const renderer = canvasRendererRef.current;
    if (!map || !group || !renderer) return;

    group.clearLayers();

    const isHeatmap = renderMode === "heatmap";
    const isLight = isLightMapStyle(mapStyle);
    const lineColor = isHeatmap
      ? SCHEME_PRIMARY_HEX[heatScheme]
      : isLight && strokeColor.toLowerCase() === "#e4e4e7"
        ? "#1e293b"
        : strokeColor;
    const hasSelection = Boolean(selectedId);

    for (const r of alignedRoutes) {
      if (r.points.length < 2) continue;
      const line = L.polyline(r.points, {
        renderer,
        color: lineColor,
        weight: isHeatmap ? 9 : isLight ? 2.1 : 1.8,
        opacity: isHeatmap
          ? 0.001
          : hasSelection
            ? Math.min(0.16, opacity * 0.25)
            : opacity,
        smoothFactor: 0.35,
        interactive: Boolean(onSelectRoute),
      });
      if (onSelectRoute) {
        line.on("click", () => onSelectRoute(r));
        line.bindTooltip(`${r.date} · ${r.name}`, {
          sticky: true,
          direction: "top",
          opacity: 0.94,
          className: "strava-map-tooltip",
        });
      }
      line.addTo(group);
    }

    if (!hasFittedRef.current && alignedRoutes.length > 0) {
      const bounds = getRouteBounds(alignedRoutes, fitAllRoutes);
      if (bounds) {
        map.fitBounds(bounds, {
          padding: compact ? [20, 20] : [36, 36],
          maxZoom: compact ? 14 : 13,
        });
        hasFittedRef.current = true;
      }
    }

    drawHeatmapCanvas.current();
  }, [
    alignedRoutes,
    strokeColor,
    opacity,
    renderMode,
    heatScheme,
    heatIntensity,
    mapStyle,
    selectedId,
    fitAllRoutes,
    compact,
    onSelectRoute,
  ]);

  // Spotlight dimming when a single route is selected
  useEffect(() => {
    const canvas = heatCanvasRef.current;
    if (!canvas) return;
    canvas.style.opacity = selectedId ? "0.24" : "1";
  }, [selectedId]);

  // Hover preview highlight (from sidebar list hover)
  useEffect(() => {
    const hl = hoverGroupRef.current;
    const renderer = canvasRendererRef.current;
    if (!hl || !renderer) return;

    hl.clearLayers();
    if (!hoveredId || hoveredId === selectedId) return;

    const target = alignedRoutes.find((r) => r.activityId === hoveredId);
    if (!target || target.points.length < 2) return;

    const isLight = isLightMapStyle(mapStyle);
    L.polyline(target.points, {
      renderer,
      color: "#FC4C02",
      weight: 7,
      opacity: 0.4,
      interactive: false,
    }).addTo(hl);

    L.polyline(target.points, {
      renderer,
      color: isLight ? "#0f172a" : "#ffffff",
      weight: 2.5,
      opacity: 0.92,
      interactive: false,
    }).addTo(hl);
  }, [hoveredId, selectedId, alignedRoutes, mapStyle]);

  // Highlight selected route (High-contrast Strava Spotlight)
  useEffect(() => {
    const map = mapRef.current;
    const hl = highlightGroupRef.current;
    if (!map || !hl) return;

    hl.clearLayers();
    if (!selectedId) return;

    const target = alignedRoutes.find((r) => r.activityId === selectedId);
    if (!target || target.points.length < 2) return;

    const isLight = isLightMapStyle(mapStyle);
    const glowColor = isLight ? "#FC4C02" : "#FF5A1F";
    const coreColor = isLight ? "#FC4C02" : "#FFFFFF";
    const casingColor = isLight ? "#FFFFFF" : "#07080C";

    const svgRenderer = L.svg({ padding: 0.5 });

    const outerGlow = L.polyline(target.points, {
      renderer: svgRenderer,
      color: glowColor,
      weight: 18,
      opacity: isLight ? 0.24 : 0.38,
      smoothFactor: 0.2,
      interactive: false,
    });
    const casing = L.polyline(target.points, {
      renderer: svgRenderer,
      color: casingColor,
      weight: 8,
      opacity: 0.92,
      smoothFactor: 0.2,
      interactive: false,
    });
    const core = L.polyline(target.points, {
      renderer: svgRenderer,
      color: coreColor,
      weight: 4.4,
      opacity: 1,
      smoothFactor: 0.2,
      interactive: false,
    });
    const flow = L.polyline(target.points, {
      renderer: svgRenderer,
      color: isLight ? "#FFF7ED" : "#FC4C02",
      weight: 2.2,
      opacity: 0.95,
      dashArray: "10 18",
      smoothFactor: 0.2,
      interactive: false,
      className: "strava-selected-flow",
    });

    const startHalo = L.circleMarker(target.points[0], {
      renderer: svgRenderer,
      radius: 13,
      color: "#10b981",
      weight: 0,
      fillColor: "#10b981",
      fillOpacity: 0.28,
      interactive: false,
    });
    const startDot = L.circleMarker(target.points[0], {
      renderer: svgRenderer,
      radius: 7,
      color: "#ffffff",
      weight: 2.8,
      fillColor: "#10b981",
      fillOpacity: 1,
      interactive: false,
    });
    const endHalo = L.circleMarker(target.points[target.points.length - 1], {
      renderer: svgRenderer,
      radius: 13,
      color: "#ef4444",
      weight: 0,
      fillColor: "#ef4444",
      fillOpacity: 0.28,
      interactive: false,
    });
    const endDot = L.circleMarker(target.points[target.points.length - 1], {
      renderer: svgRenderer,
      radius: 7,
      color: "#ffffff",
      weight: 2.8,
      fillColor: "#ef4444",
      fillOpacity: 1,
      interactive: false,
    });

    outerGlow.addTo(hl);
    casing.addTo(hl);
    core.addTo(hl);
    flow.addTo(hl);
    startHalo.addTo(hl);
    startDot.addTo(hl);
    endHalo.addTo(hl);
    endDot.addTo(hl);

    map.flyToBounds(core.getBounds(), {
      padding: [68, 68],
      maxZoom: 14,
      duration: 0.65,
    });
  }, [selectedId, alignedRoutes, strokeColor, renderMode, heatScheme, mapStyle]);

  useEffect(() => {
    if (resetViewSignal === 0) return;
    const map = mapRef.current;
    if (!map) return;
    const bounds = getRouteBounds(alignedRoutes, fitAllRoutes);
    if (bounds) {
      map.flyToBounds(bounds, {
        padding: compact ? [20, 20] : [36, 36],
        maxZoom: compact ? 14 : 13,
        duration: 0.6,
      });
    }
  }, [resetViewSignal, alignedRoutes, fitAllRoutes, compact]);

  useEffect(() => {
    if (zoomInSignal === 0) return;
    mapRef.current?.zoomIn();
  }, [zoomInSignal]);

  useEffect(() => {
    if (zoomOutSignal === 0) return;
    mapRef.current?.zoomOut();
  }, [zoomOutSignal]);

  useEffect(() => {
    if (resizeSignal === 0) return;
    const timer = setTimeout(() => {
      mapRef.current?.invalidateSize();
      drawHeatmapCanvas.current();
    }, 260);
    return () => clearTimeout(timer);
  }, [resizeSignal]);

  return (
    <div className={`relative w-full ${fullHeight ? "h-full" : ""}`}>
      <style jsx global>{`
        /* City-Map.cn Inspired Urban Fabric Art Color Grading */
        .citymap-black-gold {
          filter: invert(100%) sepia(42%) saturate(155%) hue-rotate(155deg)
            brightness(64%) contrast(120%);
        }
        .citymap-noir {
          filter: grayscale(100%) invert(100%) brightness(70%) contrast(136%);
        }
        .citymap-nordic {
          filter: grayscale(100%) brightness(103%) contrast(92%);
        }
        .citymap-river {
          filter: invert(100%) sepia(58%) saturate(215%) hue-rotate(182deg)
            brightness(66%) contrast(116%);
        }
        .citymap-parchment {
          filter: sepia(34%) saturate(85%) brightness(97%) contrast(94%)
            hue-rotate(-6deg);
        }
        .gaode-dark-tiles {
          filter: invert(100%) hue-rotate(180deg) brightness(80%) contrast(96%)
            saturate(65%);
        }
        .strava-map-tooltip {
          background: rgba(15, 16, 20, 0.92) !important;
          border: 1px solid rgba(252, 76, 2, 0.45) !important;
          color: #f8fafc !important;
          border-radius: 8px !important;
          padding: 4px 10px !important;
          font-size: 11px !important;
          box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45) !important;
        }
        .strava-map-tooltip::before {
          border-top-color: rgba(15, 16, 20, 0.92) !important;
        }
        @keyframes stravaRouteFlow {
          from {
            stroke-dashoffset: 56;
          }
          to {
            stroke-dashoffset: 0;
          }
        }
        .strava-selected-flow {
          animation: stravaRouteFlow 1.6s linear infinite;
        }
      `}</style>
      <div
        ref={containerRef}
        style={{
          height: fullHeight ? "100%" : `${height}px`,
          backgroundColor: getCanvasBgColor(mapStyle),
        }}
        className={`w-full ${fullHeight ? "" : "rounded-xl"}`}
      />
    </div>
  );
}
