"use client";

import React, { useEffect, useRef, useState } from "react";
import * as echarts from "echarts";

interface EChartBoxProps {
  option: echarts.EChartsCoreOption;
  height?: number | string;
  className?: string;
  forceDark?: boolean;
}

function adaptAxis(axis: unknown): unknown {
  if (!axis) return axis;
  const mapOne = (a: unknown) => {
    if (!a || typeof a !== "object") return a;
    const obj = a as Record<string, unknown>;
    const next: Record<string, unknown> = { ...obj };
    if (obj.axisLine && typeof obj.axisLine === "object") {
      next.axisLine = {
        ...(obj.axisLine as Record<string, unknown>),
        lineStyle: { color: "#d8d6cc" },
      };
    }
    if (obj.axisLabel && typeof obj.axisLabel === "object") {
      next.axisLabel = {
        ...(obj.axisLabel as Record<string, unknown>),
        color: "#5c6556",
      };
    }
    if (obj.splitLine && typeof obj.splitLine === "object") {
      const sl = obj.splitLine as Record<string, unknown>;
      if (sl.show !== false) {
        next.splitLine = { ...sl, lineStyle: { color: "rgba(28,34,24,0.07)" } };
      }
    }
    return next;
  };
  return Array.isArray(axis) ? axis.map(mapOne) : mapOne(axis);
}

const KOMOOT_CHART_COLORS_LIGHT = [
  "#4f850d",
  "#e86a17",
  "#0d8a72",
  "#6d28d9",
  "#b45309",
  "#be123c",
];

const KOMOOT_CHART_COLORS_DARK = [
  "#7cc225",
  "#f58233",
  "#2dd4bf",
  "#a78bfa",
  "#fbbf24",
  "#fb7185",
];

const KOMOOT_FONT_FAMILY =
  '"Satoshi", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", system-ui, sans-serif';

function adaptOptionForTheme(
  opt: echarts.EChartsCoreOption,
  isLight: boolean
): echarts.EChartsCoreOption {
  const src = opt as Record<string, unknown>;
  const next: Record<string, unknown> = {
    color: isLight ? KOMOOT_CHART_COLORS_LIGHT : KOMOOT_CHART_COLORS_DARK,
    textStyle: { fontFamily: KOMOOT_FONT_FAMILY },
    ...src,
  };

  if (!isLight) return next;

  if (src.tooltip && typeof src.tooltip === "object") {
    next.tooltip = {
      ...(src.tooltip as Record<string, unknown>),
      backgroundColor: "#ffffff",
      borderColor: "#dcdbd2",
      textStyle: { color: "#1c2218", fontSize: 12 },
    };
  }

  if (src.legend && typeof src.legend === "object") {
    next.legend = {
      ...(src.legend as Record<string, unknown>),
      textStyle: { color: "#5c6556", fontSize: 11 },
    };
  }

  if (src.xAxis) next.xAxis = adaptAxis(src.xAxis);
  if (src.yAxis) next.yAxis = adaptAxis(src.yAxis);

  if (src.calendar && typeof src.calendar === "object") {
    next.calendar = {
      ...(src.calendar as Record<string, unknown>),
      itemStyle: {
        color: "#eae8e0",
        borderWidth: 2.5,
        borderColor: "#ffffff",
      },
      monthLabel: { color: "#5c6556", fontSize: 11 },
      dayLabel: {
        firstDay: 1,
        nameMap: ["日", "一", "二", "三", "四", "五", "六"],
        color: "#6c7566",
        fontSize: 10,
      },
      splitLine: { lineStyle: { color: "#dcdbd2" } },
    };
  }

  if (src.visualMap && typeof src.visualMap === "object") {
    next.visualMap = {
      ...(src.visualMap as Record<string, unknown>),
      textStyle: { color: "#5c6556", fontSize: 11 },
    };
  }

  return next;
}

export function EChartBox({
  option,
  height = 280,
  className = "",
  forceDark = false,
}: EChartBoxProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);
  const [isLight, setIsLight] = useState(false);

  useEffect(() => {
    const syncMode = () => {
      setIsLight(document.documentElement.getAttribute("data-mode") === "light");
    };
    syncMode();
    window.addEventListener("gi-theme-change", syncMode);
    return () => window.removeEventListener("gi-theme-change", syncMode);
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const instance = echarts.init(el, undefined, { renderer: "canvas" });
    chartRef.current = instance;

    const ro = new ResizeObserver(() => {
      instance.resize();
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      instance.dispose();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!chartRef.current) return;
    const adapted = adaptOptionForTheme(option, forceDark ? false : isLight);
    chartRef.current.setOption(adapted, { notMerge: true, lazyUpdate: true });
  }, [option, isLight, forceDark]);

  return (
    <div
      ref={containerRef}
      style={{ height: typeof height === "number" ? `${height}px` : height }}
      className={`w-full ${className}`}
    />
  );
}
