export type LightThemeId = "horizon" | "porcelain" | "ivory" | "mint" | "arctic";
export type DarkThemeId =
  | "obsidian"
  | "midnight"
  | "nordic"
  | "graphite"
  | "emerald-noir"
  | "mocha"
  | "amoled";
export type ThemeId = LightThemeId | DarkThemeId;

export type AccentPresetId =
  | "default"
  | "violet"
  | "indigo"
  | "blue"
  | "cyan"
  | "teal"
  | "emerald"
  | "lime"
  | "amber"
  | "orange"
  | "rose"
  | "pink"
  | "slate"
  | "custom";

export interface ThemeDefinition {
  id: ThemeId;
  name: string;
  category: "light" | "dark";
  description: string;
  background: string;
  sidebar: string;
  card: string;
  elevated: string;
  border: string;
  foreground: string;
  mutedForeground: string;
  defaultAccent: string;
}

export interface AccentPresetDefinition {
  id: Exclude<AccentPresetId, "default" | "custom">;
  name: string;
  light: string;
  dark: string;
}

export interface AppearancePreferences {
  mode: "light" | "dark" | "system";
  lightTheme: LightThemeId;
  darkTheme: DarkThemeId;
  lightAccent: AccentPresetId;
  darkAccent: AccentPresetId;
  lightCustomAccent: string;
  darkCustomAccent: string;
  scheduledSwitch: {
    enabled: boolean;
    lightStart: string;
    darkStart: string;
  };
  density: "compact" | "comfortable" | "spacious";
  fontScale: "sm" | "md" | "lg";
  reducedMotion: boolean;
  sidebarCollapsed: boolean;
  sidebarLabels: boolean;
}

export const DEFAULT_APPEARANCE_PREFERENCES: AppearancePreferences = {
  mode: "system",
  lightTheme: "horizon",
  darkTheme: "obsidian",
  lightAccent: "default",
  darkAccent: "default",
  lightCustomAccent: "#635BEB",
  darkCustomAccent: "#A78BFA",
  scheduledSwitch: {
    enabled: false,
    lightStart: "07:00",
    darkStart: "19:00",
  },
  density: "comfortable",
  fontScale: "md",
  reducedMotion: false,
  sidebarCollapsed: false,
  sidebarLabels: true,
};

export const LIGHT_THEMES: ThemeDefinition[] = [
  {
    id: "horizon",
    name: "Horizon Light",
    category: "light",
    description: "Default crisp workspace canvas",
    background: "#F5F7FB",
    sidebar: "#FFFFFF",
    card: "#FFFFFF",
    elevated: "#EEF2F8",
    border: "#E2E8F0",
    foreground: "#172033",
    mutedForeground: "#64748B",
    defaultAccent: "#635BEB",
  },
  {
    id: "porcelain",
    name: "Porcelain",
    category: "light",
    description: "Clean cool alabaster surface",
    background: "#F8FAFC",
    sidebar: "#F1F5F9",
    card: "#FFFFFF",
    elevated: "#E2E8F0",
    border: "#E2E8F0",
    foreground: "#0F172A",
    mutedForeground: "#64748B",
    defaultAccent: "#6366F1",
  },
  {
    id: "ivory",
    name: "Ivory",
    category: "light",
    description: "Warm paper editorial palette",
    background: "#FAF8F4",
    sidebar: "#F1EDE6",
    card: "#FFFCF8",
    elevated: "#EDE7DF",
    border: "#E5DED4",
    foreground: "#292524",
    mutedForeground: "#78716C",
    defaultAccent: "#A16207",
  },
  {
    id: "mint",
    name: "Mint",
    category: "light",
    description: "Fresh botanical calm tone",
    background: "#F3FAF7",
    sidebar: "#E8F5EF",
    card: "#FFFFFF",
    elevated: "#DCEFE6",
    border: "#D1E7DC",
    foreground: "#153D30",
    mutedForeground: "#527568",
    defaultAccent: "#059669",
  },
  {
    id: "arctic",
    name: "Arctic",
    category: "light",
    description: "Crisp frost & cobalt clarity",
    background: "#F0F6FC",
    sidebar: "#E4EDF7",
    card: "#FFFFFF",
    elevated: "#D8E6F3",
    border: "#D2E0EF",
    foreground: "#172B4D",
    mutedForeground: "#60758F",
    defaultAccent: "#2563EB",
  },
];

export const DARK_THEMES: ThemeDefinition[] = [
  {
    id: "obsidian",
    name: "Obsidian",
    category: "dark",
    description: "Default studio zinc dark",
    background: "#09090B",
    sidebar: "#111113",
    card: "#18181B",
    elevated: "#222225",
    border: "#27272A",
    foreground: "#FAFAFA",
    mutedForeground: "#A1A1AA",
    defaultAccent: "#A78BFA",
  },
  {
    id: "midnight",
    name: "Midnight",
    category: "dark",
    description: "Deep slate & twilight indigo",
    background: "#101216",
    sidebar: "#141820",
    card: "#191E27",
    elevated: "#232A36",
    border: "#2D3542",
    foreground: "#F1F5F9",
    mutedForeground: "#A0A8BA",
    defaultAccent: "#818CF8",
  },
  {
    id: "nordic",
    name: "Nordic",
    category: "dark",
    description: "Cool fjord navy & glacier teal",
    background: "#111820",
    sidebar: "#17212B",
    card: "#1E2C38",
    elevated: "#253644",
    border: "#304252",
    foreground: "#F0F4F8",
    mutedForeground: "#94A3B8",
    defaultAccent: "#5EEAD4",
  },
  {
    id: "graphite",
    name: "Graphite",
    category: "dark",
    description: "Neutral carbon matte studio",
    background: "#121212",
    sidebar: "#181818",
    card: "#202020",
    elevated: "#282828",
    border: "#303030",
    foreground: "#F5F5F5",
    mutedForeground: "#A3A3A3",
    defaultAccent: "#60A5FA",
  },
  {
    id: "emerald-noir",
    name: "Emerald Noir",
    category: "dark",
    description: "Deep forest night contrast",
    background: "#0C1411",
    sidebar: "#111C17",
    card: "#18251E",
    elevated: "#203129",
    border: "#293C32",
    foreground: "#ECFDF5",
    mutedForeground: "#A0B5AA",
    defaultAccent: "#34D399",
  },
  {
    id: "mocha",
    name: "Mocha",
    category: "dark",
    description: "Warm espresso & bronze highlight",
    background: "#181514",
    sidebar: "#201C1A",
    card: "#2A2421",
    elevated: "#332C28",
    border: "#3D3430",
    foreground: "#F5EEE8",
    mutedForeground: "#B5A49A",
    defaultAccent: "#D6AD86",
  },
  {
    id: "amoled",
    name: "AMOLED",
    category: "dark",
    description: "True pure black OLED battery saver",
    background: "#000000",
    sidebar: "#080808",
    card: "#101010",
    elevated: "#191919",
    border: "#242424",
    foreground: "#FFFFFF",
    mutedForeground: "#A3A3A3",
    defaultAccent: "#A78BFA",
  },
];

export const ALL_THEMES: ThemeDefinition[] = [...LIGHT_THEMES, ...DARK_THEMES];

export const ACCENT_PRESETS: AccentPresetDefinition[] = [
  { id: "violet", name: "Violet", light: "#7C3AED", dark: "#A78BFA" },
  { id: "indigo", name: "Indigo", light: "#4F46E5", dark: "#818CF8" },
  { id: "blue", name: "Blue", light: "#2563EB", dark: "#60A5FA" },
  { id: "cyan", name: "Cyan", light: "#0891B2", dark: "#22D3EE" },
  { id: "teal", name: "Teal", light: "#0D9488", dark: "#2DD4BF" },
  { id: "emerald", name: "Emerald", light: "#059669", dark: "#34D399" },
  { id: "lime", name: "Lime", light: "#4D7C0F", dark: "#A3E635" },
  { id: "amber", name: "Amber", light: "#B45309", dark: "#FBBF24" },
  { id: "orange", name: "Orange", light: "#C2410C", dark: "#FB923C" },
  { id: "rose", name: "Rose", light: "#E11D48", dark: "#FB7185" },
  { id: "pink", name: "Pink", light: "#DB2777", dark: "#F472B6" },
  { id: "slate", name: "Slate", light: "#475569", dark: "#94A3B8" },
];

export function isValidHexColor(hex: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(hex.trim());
}

export function normalizeHexColor(hex: string, fallback = "#635BEB"): string {
  const clean = hex.trim().toUpperCase();
  if (/^#[0-9A-F]{6}$/.test(clean)) return clean;
  if (/^[0-9A-F]{6}$/.test(clean)) return `#${clean}`;
  return fallback;
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = normalizeHexColor(hex).slice(1);
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

export function relativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const srgb = [r, g, b].map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * srgb[0] + 0.7152 * srgb[1] + 0.0722 * srgb[2];
}

export function getContrastRatio(hexA: string, hexB: string): number {
  const lumA = relativeLuminance(hexA);
  const lumB = relativeLuminance(hexB);
  const brighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return Math.round(((brighter + 0.05) / (darker + 0.05)) * 100) / 100;
}

export function getAccessibleForeground(bgHex: string): string {
  const whiteContrast = getContrastRatio(bgHex, "#FFFFFF");
  const darkContrast = getContrastRatio(bgHex, "#09090B");
  return whiteContrast >= darkContrast ? "#FFFFFF" : "#09090B";
}

export function mixHex(hexA: string, hexB: string, weightB: number): string {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const w = Math.max(0, Math.min(1, weightB));
  const r = Math.round(a.r * (1 - w) + b.r * w);
  const g = Math.round(a.g * (1 - w) + b.g * w);
  const bl = Math.round(a.b * (1 - w) + b.b * w);
  return (
    "#" +
    [r, g, bl].map((v) => v.toString(16).padStart(2, "0")).join("").toUpperCase()
  );
}

export function parseAppearancePreferences(
  raw?: Partial<AppearancePreferences> | null
): AppearancePreferences {
  return {
    ...DEFAULT_APPEARANCE_PREFERENCES,
    ...(raw ?? {}),
    scheduledSwitch: {
      ...DEFAULT_APPEARANCE_PREFERENCES.scheduledSwitch,
      ...(raw?.scheduledSwitch ?? {}),
    },
  };
}

export function resolveEffectiveMode(
  prefs: AppearancePreferences,
  systemPrefersDark: boolean,
  now: Date = new Date()
): "light" | "dark" {
  if (prefs.scheduledSwitch.enabled) {
    const minutesNow = now.getHours() * 60 + now.getMinutes();
    const [lh, lm] = (prefs.scheduledSwitch.lightStart || "07:00").split(":").map(Number);
    const [dh, dm] = (prefs.scheduledSwitch.darkStart || "19:00").split(":").map(Number);
    const lightMin = (lh || 7) * 60 + (lm || 0);
    const darkMin = (dh || 19) * 60 + (dm || 0);
    if (lightMin < darkMin) {
      return minutesNow >= lightMin && minutesNow < darkMin ? "light" : "dark";
    }
    return minutesNow >= darkMin && minutesNow < lightMin ? "dark" : "light";
  }

  if (prefs.mode === "light" || prefs.mode === "dark") {
    return prefs.mode;
  }
  return systemPrefersDark ? "dark" : "light";
}

export function resolveThemeTokens(
  prefs: AppearancePreferences,
  systemPrefersDark: boolean,
  now: Date = new Date()
): {
  resolvedMode: "light" | "dark";
  theme: ThemeDefinition;
  accentHex: string;
  accentForegroundHex: string;
  accentHoverHex: string;
  accentSoftHex: string;
  accentSoftForegroundHex: string;
} {
  const resolvedMode = resolveEffectiveMode(prefs, systemPrefersDark, now);
  const theme =
    resolvedMode === "dark"
      ? DARK_THEMES.find((t) => t.id === prefs.darkTheme) ?? DARK_THEMES[0]
      : LIGHT_THEMES.find((t) => t.id === prefs.lightTheme) ?? LIGHT_THEMES[0];

  const accentSelection = resolvedMode === "dark" ? prefs.darkAccent : prefs.lightAccent;
  const customHex =
    resolvedMode === "dark" ? prefs.darkCustomAccent : prefs.lightCustomAccent;

  let accentHex = theme.defaultAccent;
  if (accentSelection === "custom") {
    accentHex = normalizeHexColor(customHex, theme.defaultAccent);
  } else if (accentSelection !== "default") {
    const preset = ACCENT_PRESETS.find((p) => p.id === accentSelection);
    if (preset) {
      accentHex = resolvedMode === "dark" ? preset.dark : preset.light;
    }
  }

  const accentForegroundHex = getAccessibleForeground(accentHex);
  const accentHoverHex =
    resolvedMode === "dark" ? mixHex(accentHex, "#FFFFFF", 0.14) : mixHex(accentHex, "#000000", 0.14);
  const accentSoftHex =
    resolvedMode === "dark"
      ? mixHex(theme.background, accentHex, 0.22)
      : mixHex(theme.card, accentHex, 0.13);
  const accentSoftForegroundHex =
    resolvedMode === "dark" ? mixHex(accentHex, "#FFFFFF", 0.45) : mixHex(accentHex, "#000000", 0.25);

  return {
    resolvedMode,
    theme,
    accentHex,
    accentForegroundHex,
    accentHoverHex,
    accentSoftHex,
    accentSoftForegroundHex,
  };
}

export const APPEARANCE_STORAGE_KEY = "lifeos_appearance_v2";
