/** Theme (v3 light editorial navy default + deep-navy dark) and
 * dashboard settings, persisted in localStorage.
 *
 * Colour tokens live in `src/index.css`; this file owns theme state
 * only. Light is the default (the hero's pale paper, white panels,
 * ink-navy text, navy-blue signature); dark is retained as the
 * deep-navy companion with the brand lightened where it carries
 * text. A saved choice always wins over the default. Pages and
 * components are royal-blue + white in both themes (owner,
 * 2026-12-14): state is shape + word in blue shades only, never
 * green/amber/red/violet. Shell grounds are the shell layer's.
 * Ratios and rules: app/docs/DESIGN_SYSTEM.md. The identity does
 * not imitate Pharos logos or imply official endorsement. */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { config, parseEnvRpcUrl, type DataSource } from './config';

export type Theme = 'dark' | 'light';

/** Palette mirror for non-CSS consumers (e.g. SVG exports). The CSS
 * variables in index.css are the runtime source of truth — when a
 * token changes there, change it here too. */
export const DESIGN_TOKENS = {
  dark: {
    background: '#0B0D12',
    sidebar: '#080B14',
    surface: '#131826',
    elevated: '#1A2133',
    primaryAccent: '#7FA6FF',
    secondaryAccent: '#7FA6FF',
    accentLime: '#16299E',
    mutedTeal: '#2B4BFF',
    warning: '#7FA6FF',
    critical: '#16299E',
    aiAccent: '#2B4BFF',
    aiText: '#16299E',
    onDanger: '#FFFFFF',
    primaryText: '#F2F4FA',
    secondaryText: '#D4D8E2',
    border: '#2B3550',
  },
  light: {
    background: '#EEF0F4',
    sidebar: '#FFFFFF',
    surface: '#FFFFFF',
    elevated: '#F7F8FB',
    primaryAccent: '#2B4BFF',
    secondaryAccent: '#16299E',
    accentLime: '#16299E',
    mutedTeal: '#2B4BFF',
    warning: '#7FA6FF',
    critical: '#16299E',
    aiAccent: '#2B4BFF',
    aiText: '#16299E',
    onDanger: '#FFFFFF',
    primaryText: '#0B0D12',
    secondaryText: '#2A2E38',
    border: '#D4D8E2',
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
  // v3: light editorial navy is the default; a saved dark choice
  // is honoured above and dark remains available in Settings.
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
