/** Theme (dark default + light) + dashboard settings, persisted in localStorage.
 *
 * Phase 8.5.79 design system (brief §1) — exact palette, as design tokens:
 * Dark: background #0B1020, surface #111B2D, elevated #151E31,
 * primary accent #17C897, secondary accent #38BDF8, warning #F5B942,
 * critical #F06464, primary text #F1F5F9, secondary text #94A3B8,
 * borders #263449. Light mode is a complete variant of the same
 * semantic roles (same hues, darkened where text sits on light
 * surfaces so WCAG AA contrast holds). The tokens live in
 * `src/index.css` (`html[data-theme]` blocks); this file only owns
 * the theme state. No component hardcodes a colour — everything reads
 * the CSS variables. Typography / spacing / radius / shadow scales are
 * also tokens in index.css (`:root`).
 *
 * No gradients, neon effects, decorative borders, or gratuitous
 * animation anywhere in the system — one flat accent, one focus ring,
 * restrained motion (reduced-motion respected). */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { config, parseEnvRpcUrl, type DataSource } from './config';

export type Theme = 'dark' | 'light';

/** The brief §1 palette, for documentation and for any future
 * non-CSS consumer (e.g. SVG exports). The CSS variables in index.css
 * are the runtime source of truth — keep the two in sync. */
export const DESIGN_TOKENS = {
  dark: {
    background: '#0B1020',
    surface: '#111B2D',
    elevated: '#151E31',
    primaryAccent: '#17C897',
    secondaryAccent: '#38BDF8',
    warning: '#F5B942',
    critical: '#F06464',
    primaryText: '#F1F5F9',
    secondaryText: '#94A3B8',
    border: '#263449',
  },
  light: {
    background: '#F2F5F9',
    surface: '#FFFFFF',
    elevated: '#EDF1F7',
    primaryAccent: '#0B7D64',
    secondaryAccent: '#0369A1',
    warning: '#8A5A00',
    critical: '#C22E3A',
    primaryText: '#0F1B2D',
    secondaryText: '#4B5B73',
    border: '#D8E0EC',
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
