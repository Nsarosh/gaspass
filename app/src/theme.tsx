/** Theme (dark default + light) and dashboard settings, persisted in
 * localStorage.
 *
 * Colour tokens live in `src/index.css`; this file owns theme state
 * only. Frost Blue (#4BC4DE) on deep graphite, spent on the primary
 * action, the current nav item, live state and the focus ring. Amber
 * and red mean state; violet appears only on AI surfaces. Light theme
 * darkens brand hues where they carry text (Frost Blue is 2.05:1 on
 * white) and keeps the exact hues for fills. Ratios and rules:
 * app/docs/DESIGN_SYSTEM.md. The identity does not imitate Pharos
 * logos or imply official endorsement. */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { config, parseEnvRpcUrl, type DataSource } from './config';

export type Theme = 'dark' | 'light';

/** Palette mirror for non-CSS consumers (e.g. SVG exports). The CSS
 * variables in index.css are the runtime source of truth — when a
 * token changes there, change it here too. */
export const DESIGN_TOKENS = {
  dark: {
    background: '#0B0E11',
    sidebar: '#0B0E11',
    surface: '#12161C',
    elevated: '#181D25',
    primaryAccent: '#2EBAC6',
    secondaryAccent: '#2EBAC6',
    mutedTeal: '#2EBD85',
    warning: '#E8B45C',
    critical: '#F6465D',
    aiAccent: '#A78BFA',
    aiText: '#BDA6FB',
    onDanger: '#2B0D0E',
    primaryText: '#F0F3F7',
    secondaryText: '#848E9C',
    border: '#252B35',
  },
  light: {
    background: '#F4F6F8',
    sidebar: '#ECEFF2',
    surface: '#FFFFFF',
    elevated: '#EEF1F4',
    primaryAccent: '#0E6E8C',
    secondaryAccent: '#258FAE',
    mutedTeal: '#55C6A5',
    warning: '#7A5200',
    critical: '#B4232E',
    aiAccent: '#6D28D9',
    aiText: '#6D28D9',
    onDanger: '#FFFFFF',
    primaryText: '#10202B',
    secondaryText: '#425A68',
    border: '#D8DEE4',
  },
} as const;

const THEME_KEY = 'gaspass-theme';
const SOURCE_KEY = 'gaspass-data-source';
const RPC_KEY = 'gaspass-rpc-url';

export function loadTheme(): Theme {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    /* storage unavailable — fall through to default */
  }
  return 'dark';
}

export function loadDataSource(): DataSource {
  try {
    const saved = localStorage.getItem(SOURCE_KEY);
    if (saved === 'live' || saved === 'demo') return saved;
  } catch {
    /* ignore */
  }
  return config.dataSource;
}

export function loadRpcOverride(): string | null {
  try {
    // Validate on load too (8.5.84, S3): Settings validates on save,
    // but a hand-edited/corrupted stored value previously flowed
    // straight into the live adapter as the RPC endpoint.
    return parseEnvRpcUrl(localStorage.getItem(RPC_KEY) ?? undefined);
  } catch {
    return null;
  }
}

export function clearSavedSettings(): void {
  try {
    localStorage.removeItem(THEME_KEY);
    localStorage.removeItem(SOURCE_KEY);
    localStorage.removeItem(RPC_KEY);
  } catch {
    /* ignore */
  }
}

interface ThemeCtx {
  theme: Theme;
  toggleTheme: () => void;
  setTheme: (t: Theme) => void;
}

const Ctx = createContext<ThemeCtx>({ theme: 'dark', toggleTheme: () => undefined, setTheme: () => undefined });

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(loadTheme);
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      /* ignore */
    }
  }, [theme]);
  const value = useMemo<ThemeCtx>(
    () => ({
      theme,
      toggleTheme: () => setThemeState((t) => (t === 'dark' ? 'light' : 'dark')),
      setTheme: setThemeState,
    }),
    [theme],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useTheme(): ThemeCtx {
  return useContext(Ctx);
}

export function useDashboardSettings() {
  const [dataSource, setDataSourceState] = useState<DataSource>(loadDataSource);
  const [rpcOverride, setRpcOverrideState] = useState<string | null>(loadRpcOverride);
  const setDataSource = useCallback((s: DataSource) => {
    setDataSourceState(s);
    try {
      localStorage.setItem(SOURCE_KEY, s);
    } catch {
      /* ignore */
    }
  }, []);
  const setRpcOverride = useCallback((url: string | null) => {
    setRpcOverrideState(url);
    try {
      if (url) localStorage.setItem(RPC_KEY, url);
      else localStorage.removeItem(RPC_KEY);
    } catch {
      /* ignore */
    }
  }, []);
  return { dataSource, setDataSource, rpcOverride, setRpcOverride };
}
