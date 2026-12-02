"use client";

import * as React from "react";
import { ThemeProvider as NextThemesProvider } from "next-themes";
import { applyAppearanceToDocument, readStoredAppearancePreferences } from "@/lib/theme/apply";
import {
  DEFAULT_APPEARANCE_PREFERENCES,
  parseAppearancePreferences,
  type AppearancePreferences,
} from "@/lib/theme/themes";

interface AppearanceContextValue {
  appearance: AppearancePreferences;
  setAppearance: (next: Partial<AppearancePreferences>, persistServer?: boolean) => void;
  resetAppearance: () => void;
}

const AppearanceContext = React.createContext<AppearanceContextValue>({
  appearance: DEFAULT_APPEARANCE_PREFERENCES,
  setAppearance: () => undefined,
  resetAppearance: () => undefined,
});

export function useAppearance() {
  return React.useContext(AppearanceContext);
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [appearance, setAppearanceState] = React.useState<AppearancePreferences>(() =>
    typeof window === "undefined"
      ? DEFAULT_APPEARANCE_PREFERENCES
      : readStoredAppearancePreferences()
  );

  React.useEffect(() => {
    applyAppearanceToDocument(appearance, true);
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    const listener = () => applyAppearanceToDocument(appearance, false);
    mq?.addEventListener?.("change", listener);
    return () => mq?.removeEventListener?.("change", listener);
  }, [appearance]);

  const setAppearance = React.useCallback(
    (patch: Partial<AppearancePreferences>, persistServer = false) => {
      setAppearanceState((prev) => {
        const merged = parseAppearancePreferences({
          ...prev,
          ...patch,
          scheduledSwitch: {
            ...prev.scheduledSwitch,
            ...(patch.scheduledSwitch ?? {}),
          },
        });
        applyAppearanceToDocument(merged, true);
        if (persistServer) {
          void fetch("/api/profile", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              theme_preference: merged.mode,
              appearance_preferences: merged,
            }),
          }).catch(() => undefined);
        }
        return merged;
      });
    },
    []
  );

  const resetAppearance = React.useCallback(() => {
    setAppearance(DEFAULT_APPEARANCE_PREFERENCES, true);
  }, [setAppearance]);

  return (
    <AppearanceContext.Provider value={{ appearance, setAppearance, resetAppearance }}>
      <NextThemesProvider
        attribute="class"
        defaultTheme="system"
        enableSystem
        disableTransitionOnChange
      >
        {children}
      </NextThemesProvider>
    </AppearanceContext.Provider>
  );
}
