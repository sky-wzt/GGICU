function formatDuration(sec) {
  if (sec === null || sec === undefined || Number.isNaN(sec)) return "--";
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  const remS = s % 60;
  return m > 0 ? `${m}m ${remS}s` : `${remS}s`;
}

function formatDistanceKm(meters) {
  if (!meters || meters <= 0) return "--";
  const km = meters / 1000;
  return `${km >= 100 ? km.toFixed(1) : km.toFixed(2)} km`;
}

function formatSpeedKmh(mps) {
  if (!mps || mps <= 0) return "--";
  return `${(mps * 3.6).toFixed(1)} km/h`;
}

function formatPace(mps) {
  if (!mps || mps <= 0) return "--";
  const secPerKm = 1000 / mps;
  const min = Math.floor(secPerKm / 60);
  const sec = Math.round(secPerKm % 60);
  return `${min}:${sec < 10 ? "0" : ""}${sec} /km`;
}

function formatRelativeTime(iso) {
  if (!iso) return "未同步";
  const diffMin = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (diffMin < 1) return "刚刚";
  if (diffMin < 60) return `${diffMin}分钟前`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}小时前`;
  return `${Math.floor(diffHr / 24)}天前`;
}

function getSportMeta(sport) {
  const map = {
    Ride: { label: "骑行", pillClass: "pill-emerald" },
    Run: { label: "跑步", pillClass: "pill-sky" },
    Swim: { label: "游泳", pillClass: "pill-sky" },
    Strength: { label: "力量", pillClass: "pill-amber" },
    Walk: { label: "徒步", pillClass: "pill-muted" },
  };
  return map[sport] || { label: sport || "运动", pillClass: "pill-muted" };
}

function getFormZone(tsb) {
  if (tsb === null || tsb === undefined) {
    return { label: "Unknown", zhLabel: "未知", color: "#6c7566", pillClass: "pill-muted" };
  }
  if (tsb > 25) return { label: "Transition", zhLabel: "过渡/退训", color: "#d97706", pillClass: "pill-amber" };
  if (tsb > 5) return { label: "Fresh", zhLabel: "状态充沛", color: "#2563eb", pillClass: "pill-sky" };
  if (tsb >= -10) return { label: "Grey Zone", zhLabel: "维持灰区", color: "#6c7566", pillClass: "pill-muted" };
  if (tsb >= -30) return { label: "Optimal", zhLabel: "最优训练区", color: "#059669", pillClass: "pill-emerald" };
  return { label: "High Risk", zhLabel: "高风险过载", color: "#e11d48", pillClass: "pill-rose" };
}

function translateHrvStatus(status) {
  const map = {
    Balanced: "平衡",
    Unbalanced: "失衡",
    Low: "偏低",
    Poor: "较差",
    Unknown: "待评估",
  };
  return map[status] || status || "待评估";
}

function translateTrainingStatus(status) {
  const map = {
    Productive: "高效训练",
    Peaking: "巅峰状态",
    Maintaining: "维持状态",
    Recovery: "恢复中",
    Unproductive: "低效训练",
    Overreaching: "过度训练",
    Detraining: "退训",
    Unknown: "待评估",
  };
  return map[status] || status || "待评估";
}

function getReadinessMeta(score) {
  if (score >= 75) {
    return { label: "状态充沛 · 适宜高强度", pillClass: "pill-emerald" };
  }
  if (score >= 50) {
    return { label: "恢复平稳 · 正常训练", pillClass: "pill-sky" };
  }
  if (score > 0) {
    return { label: "电量偏低 · 轻度恢复", pillClass: "pill-amber" };
  }
  return { label: "等待同步", pillClass: "pill-muted" };
}

const FEEL_LABELS = {
  1: "极佳",
  2: "不错",
  3: "一般",
  4: "偏累",
  5: "极差",
};

module.exports = {
  formatDuration,
  formatDistanceKm,
  formatSpeedKmh,
  formatPace,
  formatRelativeTime,
  getSportMeta,
  getFormZone,
  translateHrvStatus,
  translateTrainingStatus,
  getReadinessMeta,
  FEEL_LABELS,
};
