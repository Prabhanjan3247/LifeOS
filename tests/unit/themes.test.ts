import { describe, expect, it } from "vitest";
import {
  ACCENT_PRESETS,
  DARK_THEMES,
  DEFAULT_APPEARANCE_PREFERENCES,
  LIGHT_THEMES,
  getAccessibleForeground,
  getContrastRatio,
  isValidHexColor,
  resolveEffectiveMode,
  resolveThemeTokens,
} from "@/lib/theme/themes";

describe("Theme & Appearance System (12 Themes + 12 Accents)", () => {
  it("provides all 5 light themes and 7 dark themes with exact default tokens", () => {
    expect(LIGHT_THEMES.map((t) => t.id)).toEqual([
      "horizon",
      "porcelain",
      "ivory",
      "mint",
      "arctic",
    ]);
    expect(DARK_THEMES.map((t) => t.id)).toEqual([
      "obsidian",
      "midnight",
      "nordic",
      "graphite",
      "emerald-noir",
      "mocha",
      "amoled",
    ]);
    expect(ACCENT_PRESETS).toHaveLength(12);
    expect(LIGHT_THEMES[0].background).toBe("#F5F7FB");
    expect(DARK_THEMES[0].background).toBe("#09090B");
    expect(DARK_THEMES.find((t) => t.id === "amoled")?.background).toBe("#000000");
  });

  it("computes accessible button foreground contrast ratios for light and bright dark accents", () => {
    expect(getAccessibleForeground("#4F46E5")).toBe("#FFFFFF");
    expect(getAccessibleForeground("#A3E635")).toBe("#09090B");
    expect(getContrastRatio("#4F46E5", "#FFFFFF")).toBeGreaterThan(4.5);
    expect(isValidHexColor("#635BEB")).toBe(true);
    expect(isValidHexColor("notahex")).toBe(false);
  });

  it("resolves scheduled light/dark mode transitions and independent light/dark themes + custom accents", () => {
    const prefs = {
      ...DEFAULT_APPEARANCE_PREFERENCES,
      lightTheme: "ivory" as const,
      darkTheme: "nordic" as const,
      lightAccent: "emerald" as const,
      darkAccent: "custom" as const,
      darkCustomAccent: "#22D3EE",
      scheduledSwitch: { enabled: true, lightStart: "07:00", darkStart: "19:00" },
    };

    expect(resolveEffectiveMode(prefs, false, new Date("2026-12-02T10:30:00"))).toBe("light");
    expect(resolveEffectiveMode(prefs, false, new Date("2026-12-02T21:00:00"))).toBe("dark");

    const dayTokens = resolveThemeTokens(prefs, false, new Date("2026-12-02T10:30:00"));
    expect(dayTokens.theme.id).toBe("ivory");
    expect(dayTokens.accentHex).toBe("#059669");

    const nightTokens = resolveThemeTokens(prefs, false, new Date("2026-12-02T21:00:00"));
    expect(nightTokens.theme.id).toBe("nordic");
    expect(nightTokens.accentHex).toBe("#22D3EE");
  });
});
