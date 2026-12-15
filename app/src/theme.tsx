/** Theme (royal-blue + white only) and dashboard settings,
 * persisted in localStorage.
 *
 * Colour tokens live in `src/index.css`; this file owns theme state
 * only. Royal blue (#2b4bff family) + white is the only theme
 * (owner, 2026-12-14): there is no dark toggle, and a saved
 * gaspass-theme=dark from an older build migrates to light on
 * load (index.html does the same before first paint), so the
 * shell can never paint dark. State is shape + explicit word in
 * blue shades, never colour alone. Ratios and rules:
 * app/docs/DESIGN_SYSTEM.md. The identity does not imitate Pharos
 * logos or imply official endorsement. */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { config, isPersistableRpcUrl, parseEnvRpcUrl, type DataSource } from './config';

export type Theme = 'light';

/** Palette mirror for non-CSS consumers (e.g. SVG exports). The CSS
 * variables in index.css are the runtime source of truth — when a
 * token changes there, change it here too. */
export const DESIGN_TOKENS = {
  dark: {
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
  // Royal-blue + white only: migrate any saved dark choice (or any
  // other stale value) to light instead of honouring it.
  try {
    if (localStorage.getItem(THEME_KEY) !== 'light') {
      localStorage.setItem(THEME_KEY, 'light');
    }
  } catch {
    /* storage unavailable — the light default still applies */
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
    const stored = parseEnvRpcUrl(localStorage.getItem(RPC_KEY) ?? undefined);
    // Audit-fix S3: a stored URL with a key-bearing path/query (saved
    // by an older build) is purged, not honoured — API keys are
    // never persisted. The user re-enters it for a session-only
    // override; bare-origin overrides keep persisting as before.
    if (stored && !isPersistableRpcUrl(stored)) {
      localStorage.removeItem(RPC_KEY);
      return null;
    }
    return stored;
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
}

const Ctx = createContext<ThemeCtx>({ theme: 'light' });

export function ThemeProvider({ children }: { children: ReactNode }) {
  useEffect(() => {
    // Force the royal/white theme and migrate a saved dark value,
    // even if something set data-theme before React mounted.
    loadTheme();
    document.documentElement.setAttribute('data-theme', 'light');
  }, []);
  const value = useMemo<ThemeCtx>(() => ({ theme: 'light' }), []);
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
      // Session-only for key-bearing URLs (audit-fix S3): applied
      // in memory, never written to localStorage. Bare origins
      // persist across visits as before.
      if (url && isPersistableRpcUrl(url)) localStorage.setItem(RPC_KEY, url);
      else localStorage.removeItem(RPC_KEY);
    } catch {
      /* ignore */
    }
  }, []);
  return { dataSource, setDataSource, rpcOverride, setRpcOverride };
}
