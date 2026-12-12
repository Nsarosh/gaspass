/** Theme (light Medusa instrument default + deep-teal dark) and dashboard settings, persisted in
 * localStorage.
 *
 * Colour tokens live in `src/index.css`; this file owns theme state
 * only. Cinematic editorial: true black / paper white, inverse
 * panels, huge uppercase display type. Frost (#2EBAC6) is the single
 * accent, rationed to the primary
 * action, active nav, focus ring and the verdict rule; links inherit
 * ink. Amber/red/green mean state only (dot + word, never dashed
 * chrome); violet appears only on AI surfaces. Light theme darkens
 * brand hues where they carry text and keeps exact hues for fills.
 * Ratios and rules:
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
    background: '#06272B',
    sidebar: '#F7FCFB',
    surface: '#0A353B',
    elevated: '#0E4046',
    primaryAccent: '#FF7A5C',
    secondaryAccent: '#46C9BF',
    mutedTeal: '#46C9BF',
    warning: '#E8B45C',
    critical: '#FF6B57',
    aiAccent: '#A78BFA',
    aiText: '#C4B5FD',
    onDanger: '#2B0D08',
    primaryText: '#EEFAF8',
    secondaryText: '#C4E3E0',
    border: '#1D565E',
  },
  light: {
    background: '#EEF8F7',
    sidebar: '#000000',
    surface: '#FBFEFE',
    elevated: '#FFFFFF',
    primaryAccent: '#C22E1F',
    secondaryAccent: '#0B7A6E',
    mutedTeal: '#0F9D8A',
    warning: '#92400E',
    critical: '#C22E1F',
    aiAccent: '#6D28D9',
    aiText: '#6D28D9',
    onDanger: '#FFFFFF',
    primaryText: '#0E3A3D',
    secondaryText: '#2C565A',
    border: '#D3E8E7',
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
  return 'light';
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

const Ctx = createContext<ThemeCtx>({ theme: 'light', toggleTheme: () => undefined, setTheme: () => undefined });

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
