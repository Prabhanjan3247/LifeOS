"use client";

import * as React from "react";
import { toast } from "sonner";
import { Check, Clock, Moon, Palette, RotateCcw, Sun, Monitor, Type } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { useAppearance } from "@/components/theme-provider";
import {
  ACCENT_PRESETS,
  DARK_THEMES,
  LIGHT_THEMES,
  getContrastRatio,
  isValidHexColor,
  resolveThemeTokens,
  type AccentPresetId,
  type DarkThemeId,
  type LightThemeId,
  type ThemeDefinition,
} from "@/lib/theme/themes";

function ThemeMiniCard({
  theme,
  selected,
  onSelect,
}: {
  theme: ThemeDefinition;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      data-testid={`theme-card-${theme.id}`}
      className={`group text-left rounded-xl border p-2.5 transition-all ${
        selected
          ? "border-primary ring-2 ring-primary/30 shadow-sm"
          : "border-border hover:border-primary/50"
      }`}
    >
      {/* Miniature Interactive App Preview */}
      <div
        className="mb-2 h-16 w-full overflow-hidden rounded-lg border flex"
        style={{
          backgroundColor: theme.background,
          borderColor: theme.border,
          color: theme.foreground,
        }}
      >
        <div
          className="w-6 shrink-0 border-r p-1 flex flex-col gap-1"
          style={{ backgroundColor: theme.sidebar, borderColor: theme.border }}
        >
          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: theme.defaultAccent }} />
          <span className="h-1 w-3 rounded" style={{ backgroundColor: theme.mutedForeground, opacity: 0.45 }} />
          <span className="h-1 w-3 rounded" style={{ backgroundColor: theme.mutedForeground, opacity: 0.3 }} />
        </div>
        <div className="flex-1 p-1.5 space-y-1">
          <div className="flex items-center justify-between">
            <span className="h-1.5 w-8 rounded" style={{ backgroundColor: theme.foreground, opacity: 0.85 }} />
            <span className="h-2 w-4 rounded" style={{ backgroundColor: theme.defaultAccent }} />
          </div>
          <div className="grid grid-cols-2 gap-1 pt-0.5">
            <div
              className="h-7 rounded border p-1"
              style={{ backgroundColor: theme.card, borderColor: theme.border }}
            >
              <span className="block h-1 w-5 rounded" style={{ backgroundColor: theme.mutedForeground, opacity: 0.5 }} />
            </div>
            <div
              className="h-7 rounded border p-1"
              style={{ backgroundColor: theme.elevated, borderColor: theme.border }}
            >
              <span className="block h-1 w-5 rounded" style={{ backgroundColor: theme.defaultAccent, opacity: 0.75 }} />
            </div>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between gap-1">
        <div>
          <div className="text-xs font-semibold leading-tight">{theme.name}</div>
          <div className="text-[10px] text-muted-foreground line-clamp-1">{theme.description}</div>
        </div>
        {selected && <Check className="h-3.5 w-3.5 shrink-0 text-primary" />}
      </div>
    </button>
  );
}

export function AppearancePanel() {
  const { appearance, setAppearance, resetAppearance } = useAppearance();
  const [systemDark, setSystemDark] = React.useState(false);

  React.useEffect(() => {
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    setSystemDark(Boolean(mq?.matches));
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq?.addEventListener?.("change", onChange);
    return () => mq?.removeEventListener?.("change", onChange);
  }, []);

  const tokens = resolveThemeTokens(appearance, systemDark);
  const activeAccentKey = tokens.resolvedMode === "dark" ? "darkAccent" : "lightAccent";
  const activeCustomKey =
    tokens.resolvedMode === "dark" ? "darkCustomAccent" : "lightCustomAccent";
  const currentAccentSelection =
    tokens.resolvedMode === "dark" ? appearance.darkAccent : appearance.lightAccent;
  const currentCustomHex =
    tokens.resolvedMode === "dark" ? appearance.darkCustomAccent : appearance.lightCustomAccent;

  const [hexDraft, setHexDraft] = React.useState(currentCustomHex);
  React.useEffect(() => {
    setHexDraft(currentCustomHex);
  }, [currentCustomHex]);

  const contrastScore = getContrastRatio(tokens.accentHex, tokens.accentForegroundHex);

  return (
    <Card id="appearance-settings">
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
        <div>
          <CardTitle className="flex items-center gap-2">
            <Palette className="h-4 w-4 text-primary" />
            Appearance &amp; Theme Studio
          </CardTitle>
          <CardDescription>
            5 Light themes, 7 Dark themes, independent accent colors, density, typography, and scheduled switching
          </CardDescription>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => {
            resetAppearance();
            toast.success("Appearance reset to LifeOS defaults");
          }}
        >
          <RotateCcw className="h-3.5 w-3.5" /> Reset Appearance
        </Button>
      </CardHeader>

      <CardContent className="space-y-6">
        {/* 1. Theme Mode & Scheduled Switching */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold">Color Mode</span>
            <Badge variant="outline" className="text-[11px]">
              Active: {tokens.theme.name} ({tokens.resolvedMode})
            </Badge>
          </div>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["light", "Light", Sun],
                ["dark", "Dark", Moon],
                ["system", "System", Monitor],
              ] as const
            ).map(([modeId, label, Icon]) => (
              <Button
                key={modeId}
                type="button"
                size="sm"
                variant={appearance.mode === modeId ? "default" : "outline"}
                onClick={() => {
                  setAppearance(
                    {
                      mode: modeId,
                      scheduledSwitch: { ...appearance.scheduledSwitch, enabled: false },
                    },
                    true
                  );
                  toast.success(`Theme mode set to ${label}`);
                }}
              >
                <Icon className="h-3.5 w-3.5" /> {label}
              </Button>
            ))}
          </div>

          <div className="rounded-xl border border-border bg-muted/30 p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
            <label className="flex items-center gap-2 font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={appearance.scheduledSwitch.enabled}
                onChange={(e) =>
                  setAppearance(
                    {
                      scheduledSwitch: {
                        ...appearance.scheduledSwitch,
                        enabled: e.target.checked,
                      },
                    },
                    true
                  )
                }
              />
              <Clock className="h-3.5 w-3.5 text-primary" />
              <span>Scheduled Automatic Light / Dark Switch</span>
            </label>
            <div className="flex items-center gap-2">
              <label className="flex items-center gap-1 text-[11px] text-muted-foreground">
                Light at
                <Input
                  type="time"
                  aria-label="Scheduled light theme time"
                  value={appearance.scheduledSwitch.lightStart}
                  onChange={(e) =>
                    setAppearance(
                      {
                        scheduledSwitch: {
                          ...appearance.scheduledSwitch,
                          lightStart: e.target.value,
                        },
                      },
                      true
                    )
                  }
                  className="h-7 w-24 text-xs"
                />
              </label>
              <label className="flex items-center gap-1 text-[11px] text-muted-foreground">
                Dark at
                <Input
                  type="time"
                  aria-label="Scheduled dark theme time"
                  value={appearance.scheduledSwitch.darkStart}
                  onChange={(e) =>
                    setAppearance(
                      {
                        scheduledSwitch: {
                          ...appearance.scheduledSwitch,
                          darkStart: e.target.value,
                        },
                      },
                      true
                    )
                  }
                  className="h-7 w-24 text-xs"
                />
              </label>
            </div>
          </div>
        </div>

        {/* 2. Light Themes (5) */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold flex items-center gap-1.5">
              <Sun className="h-3.5 w-3.5 text-amber-500" />
              Light Themes ({LIGHT_THEMES.length})
            </h3>
            <span className="text-[11px] text-muted-foreground">Used whenever Light mode is active</span>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
            {LIGHT_THEMES.map((themeDef) => (
              <ThemeMiniCard
                key={themeDef.id}
                theme={themeDef}
                selected={appearance.lightTheme === themeDef.id}
                onSelect={() => {
                  setAppearance(
                    {
                      lightTheme: themeDef.id as LightThemeId,
                      ...(tokens.resolvedMode !== "light" ? { mode: "light" } : {}),
                    },
                    true
                  );
                  toast.success(`Selected ${themeDef.name}`);
                }}
              />
            ))}
          </div>
        </div>

        {/* 3. Dark Themes (7) */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold flex items-center gap-1.5">
              <Moon className="h-3.5 w-3.5 text-primary" />
              Dark Themes ({DARK_THEMES.length})
            </h3>
            <span className="text-[11px] text-muted-foreground">Used whenever Dark mode is active</span>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
            {DARK_THEMES.map((themeDef) => (
              <ThemeMiniCard
                key={themeDef.id}
                theme={themeDef}
                selected={appearance.darkTheme === themeDef.id}
                onSelect={() => {
                  setAppearance(
                    {
                      darkTheme: themeDef.id as DarkThemeId,
                      ...(tokens.resolvedMode !== "dark" ? { mode: "dark" } : {}),
                    },
                    true
                  );
                  toast.success(`Selected ${themeDef.name}`);
                }}
              />
            ))}
          </div>
        </div>

        {/* 4. Independent Accent Color Studio */}
        <div className="space-y-3 border-t border-border pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold">
                Independent Accent Color ({tokens.resolvedMode === "dark" ? "Dark" : "Light"} Palette)
              </h3>
              <p className="text-[11px] text-muted-foreground">
                Applied across buttons, active navigation, links, focus rings, tabs, and progress bars without overriding semantic status colors.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant={contrastScore >= 4.5 ? "success" : "warning"} className="text-[10px]">
                Button Contrast {contrastScore}:1
              </Badge>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setAppearance({ [activeAccentKey]: "default" }, true)}
              >
                Reset Accent
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setAppearance({ [activeAccentKey]: "default" }, true)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${
                currentAccentSelection === "default"
                  ? "border-primary bg-accent text-accent-foreground"
                  : "border-border hover:bg-muted"
              }`}
            >
              <span
                className="h-3 w-3 rounded-full border border-border"
                style={{ backgroundColor: tokens.theme.defaultAccent }}
              />
              Theme Default
            </button>

            {ACCENT_PRESETS.map((preset) => {
              const hex = tokens.resolvedMode === "dark" ? preset.dark : preset.light;
              const selected = currentAccentSelection === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() =>
                    setAppearance({ [activeAccentKey]: preset.id as AccentPresetId }, true)
                  }
                  aria-label={`${preset.name} accent`}
                  aria-pressed={selected}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-all ${
                    selected
                      ? "border-primary bg-accent text-accent-foreground font-semibold"
                      : "border-border hover:bg-muted"
                  }`}
                >
                  <span className="h-3 w-3 rounded-full shrink-0" style={{ backgroundColor: hex }} />
                  <span>{preset.name}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/30 p-3 text-xs">
            <div className="flex items-center gap-2">
              <span
                className="h-4 w-4 rounded-full border border-border shrink-0"
                style={{ backgroundColor: tokens.accentHex }}
              />
              <span>
                Active Accent:{" "}
                <strong className="font-mono">{tokens.accentHex}</strong>{" "}
                <span className="text-muted-foreground">
                  ({currentAccentSelection === "default"
                    ? "Theme Default"
                    : currentAccentSelection === "custom"
                      ? "Custom Color"
                      : `${ACCENT_PRESETS.find((p) => p.id === currentAccentSelection)?.name ?? currentAccentSelection} Preset`})
                </span>
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-2 font-medium">
                Custom HEX Draft:
                <input
                  type="color"
                  aria-label="Custom accent color picker"
                  value={isValidHexColor(hexDraft) ? hexDraft : tokens.accentHex}
                  onChange={(e) => {
                    const val = e.target.value.toUpperCase();
                    setHexDraft(val);
                    setAppearance({ [activeAccentKey]: "custom", [activeCustomKey]: val }, true);
                  }}
                  className="h-7 w-9 cursor-pointer rounded border border-border bg-transparent p-0.5"
                />
              </label>
              <Input
                aria-label="Custom HEX color input"
                value={hexDraft}
                onChange={(e) => setHexDraft(e.target.value.toUpperCase())}
                placeholder="#635BEB"
                className="h-8 w-28 font-mono text-xs"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  if (!isValidHexColor(hexDraft)) {
                    toast.error("Enter a valid 6-digit hex color like #635BEB");
                    return;
                  }
                  setAppearance(
                    { [activeAccentKey]: "custom", [activeCustomKey]: hexDraft.toUpperCase() },
                    true
                  );
                  toast.success("Custom accent applied");
                }}
              >
                Apply HEX
              </Button>
            </div>
          </div>
        </div>

        {/* 5. Layout, Density, Typography & Motion */}
        <div className="grid gap-3 border-t border-border pt-4 sm:grid-cols-3 text-xs">
          <div className="space-y-1">
            <label htmlFor="appearance-density" className="font-medium flex items-center gap-1">
              Workspace Density
            </label>
            <Select
              id="appearance-density"
              value={appearance.density}
              onChange={(e) =>
                setAppearance(
                  { density: e.target.value as "compact" | "comfortable" | "spacious" },
                  true
                )
              }
            >
              <option value="compact">Compact</option>
              <option value="comfortable">Comfortable</option>
              <option value="spacious">Spacious</option>
            </Select>
          </div>

          <div className="space-y-1">
            <label htmlFor="appearance-font-scale" className="font-medium flex items-center gap-1">
              <Type className="h-3.5 w-3.5 text-muted-foreground" /> Text Size
            </label>
            <Select
              id="appearance-font-scale"
              value={appearance.fontScale}
              onChange={(e) =>
                setAppearance({ fontScale: e.target.value as "sm" | "md" | "lg" }, true)
              }
            >
              <option value="sm">Small (14px)</option>
              <option value="md">Standard (16px)</option>
              <option value="lg">Large (17px)</option>
            </Select>
          </div>

          <div className="space-y-2 pt-1">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={appearance.reducedMotion}
                onChange={(e) => setAppearance({ reducedMotion: e.target.checked }, true)}
              />
              <span>Reduce animations &amp; transitions</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={appearance.sidebarCollapsed}
                onChange={(e) => setAppearance({ sidebarCollapsed: e.target.checked }, true)}
              />
              <span>Collapse sidebar by default</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={appearance.sidebarLabels}
                onChange={(e) => setAppearance({ sidebarLabels: e.target.checked }, true)}
              />
              <span>Show sidebar text labels</span>
            </label>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
