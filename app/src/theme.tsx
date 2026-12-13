/** Theme (Carbon Mint dark default + mint-tinted light) and dashboard settings, persisted in
 * localStorage.
 *
 * Colour tokens live in `src/index.css`; this file owns theme state
 * only. Cinematic editorial: true black / paper white, inverse
 * panels, huge uppercase display type. The Carbon Mint signature
 * gradient (mint #34D399 -> lime #A3E635 -> yellow #FACC15) is
 * rationed to the primary action, active nav, editorial rule and
 * progress fills; mint carries brand text, lime is secondary/AI,
 * yellow is the third hue. Amber/red/green mean state only (dot +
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
    background: '#0B100E',
    sidebar: '#070B09',
    surface: '#131a16',
    elevated: '#1b241e',
    primaryAccent: '#34D399',
    secondaryAccent: '#A3E635',
    accentLime: '#FACC15',
    mutedTeal: '#34D399',
    warning: '#E8B45C',
    critical: '#FB7185',
    aiAccent: '#A3E635',
    aiText: '#BEF264',
    onDanger: '#2B0D14',
    primaryText: '#EDF7EF',
    secondaryText: '#C8DCCB',
    border: '#2E3D33',
  },
  light: {
    background: '#F2F7F2',
    sidebar: '#FBFDFB',
    surface: '#FFFFFF',
    elevated: '#FFFFFF',
    primaryAccent: '#047857',
    secondaryAccent: '#4D7C0F',
    accentLime: '#854D0E',
    mutedTeal: '#0F766E',
    warning: '#92400E',
    critical: '#BE123C',
    aiAccent: '#4D7C0F',
    aiText: '#4D7C0F',
    onDanger: '#FFFFFF',
    primaryText: '#0B100E',
    secondaryText: '#24382A',
    border: '#D2E0D4',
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
