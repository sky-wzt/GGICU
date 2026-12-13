import type { MergeStatus, SportType } from "@/shared/schemas/domain";

export function formatDuration(sec: number | null | undefined): string {
  if (!sec || sec <= 0) return "--";
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
  return `${m}m`;
}

export function formatDistanceKm(meters: number | null | undefined): string {
  if (!meters || meters <= 0) return "--";
  return `${(meters / 1000).toFixed(1)} km`;
}

export function formatPace(speedMps: number | null | undefined): string {
  if (!speedMps || speedMps <= 0) return "--";
  const secPerKm = 1000 / speedMps;
  const min = Math.floor(secPerKm / 60);
  const sec = Math.round(secPerKm % 60);
  return `${min}'${String(sec).padStart(2, "0")}"/km`;
}

export function formatSpeedKmh(speedMps: number | null | undefined): string {
  if (!speedMps || speedMps <= 0) return "--";
  return `${(speedMps * 3.6).toFixed(1)} km/h`;
}

export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return "未同步";
  const diffMs = Date.now() - Date.parse(iso);
  const min = Math.floor(diffMs / 60000);
  if (min < 1) return "刚刚";
  if (min < 60) return `${min}m 前`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}h 前`;
  return `${Math.floor(h / 24)}d 前`;
}

export function getSportMeta(sport: SportType): {
  label: string;
  color: string;
  bg: string;
} {
  switch (sport) {
    case "Ride":
      return {
        label: "骑行",
        color: "text-cyan-300",
        bg: "bg-cyan-500/15 border-cyan-500/30",
      };
    case "Run":
      return {
        label: "跑步",
        color: "text-emerald-300",
        bg: "bg-emerald-500/15 border-emerald-500/30",
      };
    case "Swim":
      return {
        label: "游泳",
        color: "text-sky-300",
        bg: "bg-sky-500/15 border-sky-500/30",
      };
    case "Strength":
      return {
        label: "力量",
        color: "text-amber-300",
        bg: "bg-amber-500/15 border-amber-500/30",
      };
    default:
      return {
        label: "其他",
        color: "text-slate-300",
        bg: "bg-slate-500/15 border-slate-500/30",
      };
  }
}

export function getMergeBadge(status: MergeStatus): {
  label: string;
  className: string;
} {
  switch (status) {
    case "MERGED":
      return {
        label: "G + ICU",
        className:
          "bg-gradient-to-r from-cyan-500/20 to-violet-500/20 text-cyan-200 border-cyan-400/30",
      };
    case "MANUAL":
      return {
        label: "G + ICU · 手动",
        className:
          "bg-gradient-to-r from-emerald-500/20 to-violet-500/20 text-emerald-200 border-emerald-400/30",
      };
    case "GARMIN_ONLY":
      return {
        label: "仅 Garmin",
        className: "bg-cyan-500/15 text-cyan-300 border-cyan-500/30",
      };
    case "ICU_ONLY":
      return {
        label: "仅 ICU",
        className: "bg-violet-500/15 text-violet-300 border-violet-500/30",
      };
  }
}

export function translateTrainingStatus(status: string): string {
  const map: Record<string, string> = {
    Productive: "高效训练",
    Peaking: "巅峰状态",
    Maintaining: "维持状态",
    Recovery: "恢复期",
    Unproductive: "低效训练",
    Overreaching: "过度负荷",
    Detraining: "退训期",
    Unknown: "未知",
  };
  return map[status] ?? status;
}

export function translateHrvStatus(status: string): string {
  const map: Record<string, string> = {
    Balanced: "平衡",
    Unbalanced: "失衡",
    Low: "偏低",
    Poor: "较差",
    Unknown: "未知",
  };
  return map[status] ?? status;
}
