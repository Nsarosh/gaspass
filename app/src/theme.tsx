/** Theme (Midnight Navy + Electric Cyan dark default + navy-tinted light) and dashboard settings, persisted in
 * localStorage.
 *
 * Colour tokens live in `src/index.css`; this file owns theme state
 * only. Cinematic editorial: true black / paper white, inverse
 * panels, huge uppercase display type. Electric Cyan (#22D3EE) is the single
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
    background: '#0B1220',
    sidebar: '#0D1626',
    surface: '#121E33',
    elevated: '#182842',
    primaryAccent: '#22D3EE',
    secondaryAccent: '#818CF8',
    mutedTeal: '#22D3EE',
    warning: '#E8B45C',
    critical: '#FB7185',
    aiAccent: '#818CF8',
    aiText: '#A5B4FC',
    onDanger: '#2B0D14',
    primaryText: '#E8EEF7',
    secondaryText: '#C3D0E4',
    border: '#22365A',
  },
  light: {
    background: '#EEF2F9',
    sidebar: '#F7F9FD',
    surface: '#FFFFFF',
    elevated: '#FFFFFF',
    primaryAccent: '#0E7490',
    secondaryAccent: '#4F46E5',
    mutedTeal: '#0F766E',
    warning: '#92400E',
    critical: '#BE123C',
    aiAccent: '#4F46E5',
    aiText: '#4F46E5',
    onDanger: '#FFFFFF',
    primaryText: '#0B1220',
    secondaryText: '#2C3D5C',
    border: '#D3DDEF',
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
