/** Theme (Neon Orchard dark default + orchard-tinted light) and dashboard settings, persisted in
 * localStorage.
 *
 * Colour tokens live in `src/index.css`; this file owns theme state
 * only. Cinematic editorial: true black / paper white, inverse
 * panels, huge uppercase display type. The Neon Orchard signature
 * gradient (lime #A3E635 -> magenta #E879F9 -> sky #38BDF8) is
 * rationed to the primary action, active nav, editorial rule and
 * progress fills; magenta carries brand text, sky is secondary/AI,
 * lime is the third hue. Amber/red/green mean state only (dot +
 * word, never dashed chrome). Light theme darkens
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
    background: '#140A24',
    sidebar: '#0D0618',
    surface: '#211038',
    elevated: '#2e174c',
    primaryAccent: '#E879F9',
    secondaryAccent: '#38BDF8',
    accentLime: '#A3E635',
    mutedTeal: '#E879F9',
    warning: '#E8B45C',
    critical: '#FB7185',
    aiAccent: '#38BDF8',
    aiText: '#7DD3FC',
    onDanger: '#2B0D14',
    primaryText: '#F3EFFF',
    secondaryText: '#DDD0F5',
    border: '#452C6B',
  },
  light: {
    background: '#F7F3FC',
    sidebar: '#FCFAFF',
    surface: '#FFFFFF',
    elevated: '#FFFFFF',
    primaryAccent: '#A21CAF',
    secondaryAccent: '#0369A1',
    accentLime: '#4D7C0F',
    mutedTeal: '#0F766E',
    warning: '#92400E',
    critical: '#BE123C',
    aiAccent: '#0369A1',
    aiText: '#0369A1',
    onDanger: '#FFFFFF',
    primaryText: '#140A24',
    secondaryText: '#3D2658',
    border: '#DFD2F0',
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
