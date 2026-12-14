export type AppearanceMode = "system" | "light" | "dark";
export type AccentId =
  | "komoot"
  | "blue"
  | "coral"
  | "amber"
  | "violet"
  | "slate";
export type DensityId = "comfortable" | "compact";

export interface ThemePreferences {
  mode: AppearanceMode;
  accent: AccentId;
  density: DensityId;
}

export const ACCENT_PRESETS: Array<{
  id: AccentId;
  name: string;
  desc: string;
  swatch: string;
}> = [
  {
    id: "komoot",
    name: "Komoot 山林绿",
    desc: "经典户外苔藓绿（推荐）",
    swatch: "#4f850d",
  },
  { id: "amber", name: "香槟暖橙", desc: "耐力竞速暖橙", swatch: "#e86a17" },
  { id: "blue", name: "晴空湖蓝", desc: "清爽专业蓝", swatch: "#2563eb" },
  { id: "coral", name: "旷野珊瑚", desc: "活力赤陶红", swatch: "#e11d48" },
  { id: "violet", name: "山岚暮紫", desc: "Intervals 经典紫", swatch: "#7c3aed" },
  { id: "slate", name: "极简岩灰", desc: "黑白中性石墨", swatch: "#475569" },
];

export const THEME_PREF_KEY = "gi_appearance_v3_komoot";

export const DEFAULT_THEME_PREFS: ThemePreferences = {
  mode: "light",
  accent: "komoot",
  density: "comfortable",
};

export function loadThemePrefs(): ThemePreferences {
  if (typeof window === "undefined") return DEFAULT_THEME_PREFS;
  try {
    const raw = window.localStorage.getItem(THEME_PREF_KEY);
    if (!raw) return DEFAULT_THEME_PREFS;
    const parsed = JSON.parse(raw) as Partial<ThemePreferences>;
    return {
      mode:
        parsed.mode === "light" ||
        parsed.mode === "dark" ||
        parsed.mode === "system"
          ? parsed.mode
          : DEFAULT_THEME_PREFS.mode,
      accent: ACCENT_PRESETS.some((a) => a.id === parsed.accent)
        ? (parsed.accent as AccentId)
        : DEFAULT_THEME_PREFS.accent,
      density: parsed.density === "compact" ? "compact" : "comfortable",
    };
  } catch {
    return DEFAULT_THEME_PREFS;
  }
}

export function resolveEffectiveMode(mode: AppearanceMode): "light" | "dark" {
  if (mode === "light" || mode === "dark") return mode;
  if (typeof window !== "undefined") {
    return window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light";
  }
  return "light";
}

export function applyThemePrefs(prefs: ThemePreferences): "light" | "dark" {
  const effective = resolveEffectiveMode(prefs.mode);
  if (typeof window !== "undefined") {
    const root = document.documentElement;
    root.setAttribute("data-mode", effective);
    root.setAttribute("data-accent", prefs.accent);
    root.setAttribute("data-density", prefs.density);
    root.classList.toggle("dark", effective === "dark");
    window.localStorage.setItem(THEME_PREF_KEY, JSON.stringify(prefs));
    window.dispatchEvent(
      new CustomEvent("gi-theme-change", { detail: { prefs, effective } })
    );
    const desktopWin = (
      window as unknown as {
        desktopWindow?: { setTheme?: (mode: "light" | "dark") => void };
      }
    ).desktopWindow;
    desktopWin?.setTheme?.(effective);
  }
  return effective;
}
