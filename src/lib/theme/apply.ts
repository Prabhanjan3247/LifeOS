import {
  APPEARANCE_STORAGE_KEY,
  DEFAULT_APPEARANCE_PREFERENCES,
  parseAppearancePreferences,
  resolveThemeTokens,
  type AppearancePreferences,
} from "@/lib/theme/themes";

export function applyAppearanceToDocument(
  rawPrefs?: Partial<AppearancePreferences> | null,
  persistLocal: boolean = true
) {
  if (typeof document === "undefined") return;

  const prefs = parseAppearancePreferences(rawPrefs);
  const systemPrefersDark =
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-color-scheme: dark)")?.matches;

  const tokens = resolveThemeTokens(prefs, Boolean(systemPrefersDark));
  const root = document.documentElement;

  if (tokens.resolvedMode === "dark") {
    root.classList.add("dark");
  } else {
    root.classList.remove("dark");
  }

  root.dataset.theme = tokens.theme.id;
  root.dataset.themeMode = tokens.resolvedMode;
  root.dataset.density = prefs.density;
  root.dataset.fontScale = prefs.fontScale;
  root.dataset.reducedMotion = prefs.reducedMotion ? "true" : "false";

  const styleMap: Record<string, string> = {
    "--background": tokens.theme.background,
    "--sidebar": tokens.theme.sidebar,
    "--card": tokens.theme.card,
    "--card-foreground": tokens.theme.foreground,
    "--elevated": tokens.theme.elevated,
    "--muted": tokens.theme.elevated,
    "--muted-foreground": tokens.theme.mutedForeground,
    "--border": tokens.theme.border,
    "--foreground": tokens.theme.foreground,
    "--primary": tokens.accentHex,
    "--primary-hover": tokens.accentHoverHex,
    "--primary-foreground": tokens.accentForegroundHex,
    "--accent": tokens.accentSoftHex,
    "--accent-foreground": tokens.accentSoftForegroundHex,
    "--ring": tokens.accentHex,
  };

  for (const [k, v] of Object.entries(styleMap)) {
    root.style.setProperty(k, v);
  }

  if (persistLocal && typeof window !== "undefined") {
    try {
      window.localStorage.setItem(
        APPEARANCE_STORAGE_KEY,
        JSON.stringify({ prefs, styleMap, resolvedMode: tokens.resolvedMode, themeId: tokens.theme.id })
      );
    } catch {
      // Ignore storage quota errors
    }
  }

  return { prefs, tokens };
}

export function readStoredAppearancePreferences(): AppearancePreferences {
  if (typeof window === "undefined") return DEFAULT_APPEARANCE_PREFERENCES;
  try {
    const raw = window.localStorage.getItem(APPEARANCE_STORAGE_KEY);
    if (!raw) return DEFAULT_APPEARANCE_PREFERENCES;
    const parsed = JSON.parse(raw) as { prefs?: Partial<AppearancePreferences> };
    return parseAppearancePreferences(parsed.prefs);
  } catch {
    return DEFAULT_APPEARANCE_PREFERENCES;
  }
}

export const APPEARANCE_BOOTSTRAP_SCRIPT = `
(function() {
  try {
    var raw = localStorage.getItem('${APPEARANCE_STORAGE_KEY}');
    if (!raw) return;
    var parsed = JSON.parse(raw);
    if (!parsed || !parsed.prefs) return;
    var prefs = parsed.prefs;
    var prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    var mode = prefs.mode || 'system';
    var resolved = mode === 'dark' ? 'dark' : mode === 'light' ? 'light' : (prefersDark ? 'dark' : 'light');
    if (prefs.scheduledSwitch && prefs.scheduledSwitch.enabled) {
      var now = new Date();
      var mins = now.getHours() * 60 + now.getMinutes();
      var ls = (prefs.scheduledSwitch.lightStart || '07:00').split(':');
      var ds = (prefs.scheduledSwitch.darkStart || '19:00').split(':');
      var lMin = (parseInt(ls[0], 10) || 7) * 60 + (parseInt(ls[1], 10) || 0);
      var dMin = (parseInt(ds[0], 10) || 19) * 60 + (parseInt(ds[1], 10) || 0);
      resolved = (lMin < dMin)
        ? (mins >= lMin && mins < dMin ? 'light' : 'dark')
        : (mins >= dMin && mins < lMin ? 'dark' : 'light');
    }
    var root = document.documentElement;
    if (resolved === 'dark') root.classList.add('dark'); else root.classList.remove('dark');
    if (parsed.styleMap && resolved === parsed.resolvedMode) {
      for (var k in parsed.styleMap) {
        if (Object.prototype.hasOwnProperty.call(parsed.styleMap, k)) {
          root.style.setProperty(k, parsed.styleMap[k]);
        }
      }
    }
    if (prefs.density) root.dataset.density = prefs.density;
    if (prefs.fontScale) root.dataset.fontScale = prefs.fontScale;
    if (prefs.reducedMotion) root.dataset.reducedMotion = 'true';
  } catch (e) {}
})();
`;
