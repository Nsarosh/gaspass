/** Theme (dark default + light) + dashboard settings, persisted in localStorage.
 *
 * Visual identity (2026-12-11 brief): Pharos Frost Blue x Deep Graphite.
 * Exact dark tokens: background #0C141B, sidebar #101C25, card #15232D,
 * elevated #1B2C37, border #293D49, Frost Blue #4BC4DE (selective
 * signature), secondary cyan #258FAE (fills/series only, never normal
 * text on card), muted teal #55C6A5 (healthy), text #F3F8FA / #91A5B0,
 * warning #E8B45C, critical #EF686B, AI violet #A78BFA (AI surfaces
 * only). Light mode harmonizes the same hues, darkened where text sits
 * on light surfaces so WCAG 2.2 AA holds (see docs/DESIGN_SYSTEM.md).
 * Tokens live in `src/index.css` (`html[data-theme]` blocks); this file
 * only owns theme state. No component hardcodes a colour.
 * No purple-pink gradients, neon, glow or glassmorphism; the identity
 * does not imitate Pharos logos or imply official endorsement. */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { config, parseEnvRpcUrl, type DataSource } from './config';

export type Theme = 'dark' | 'light';

/** The brief §1 palette, for documentation and for any future
 * non-CSS consumer (e.g. SVG exports). The CSS variables in index.css
 * are the runtime source of truth — keep the two in sync. */
export const DESIGN_TOKENS = {
  dark: {
    background: '#0C141B',
    sidebar: '#101C25',
    surface: '#15232D',
    elevated: '#1B2C37',
    primaryAccent: '#4BC4DE',
    secondaryAccent: '#258FAE',
    mutedTeal: '#55C6A5',
    warning: '#E8B45C',
    critical: '#EF686B',
    aiAccent: '#A78BFA',
    primaryText: '#F3F8FA',
    secondaryText: '#91A5B0',
    border: '#293D49',
  },
  light: {
    background: '#EEF3F6',
    sidebar: '#E7EEF2',
    surface: '#FFFFFF',
    elevated: '#E7EEF2',
    primaryAccent: '#0E6E8C',
    secondaryAccent: '#258FAE',
    mutedTeal: '#55C6A5',
    warning: '#7A5200',
    critical: '#B4232E',
    aiAccent: '#6D28D9',
    primaryText: '#10202B',
    secondaryText: '#425A68',
    border: '#CBD8E0',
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
