/** Shared UI primitives — every screen composes these. No screen
 * invents its own card, badge, dialog, or toast styling. */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { AdapterError } from '../adapter';

/* ---------------- icons (inline SVG, stroke style) ---------------- */
export type IconName =
  | 'grid' | 'shield' | 'doc' | 'activity' | 'key' | 'list' | 'lock'
  | 'chart' | 'gear' | 'refresh' | 'sun' | 'moon' | 'menu' | 'chevron'
  | 'search' | 'copy' | 'check' | 'alert' | 'info' | 'x' | 'zap'
  | 'clock' | 'wallet' | 'play' | 'eye';

const PATHS: Record<IconName, ReactNode> = {
  grid: (<><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></>),
  shield: (<><path d="M12 2 4 5.5v5.6c0 4.9 3.4 8.6 8 10.4 4.6-1.8 8-5.5 8-10.4V5.5L12 2Z" /><path d="m8.8 11.8 2.3 2.3 4.1-4.4" /></>),
  doc: (<><path d="M6 2h9l5 5v15H6V2Z" /><path d="M14 2v6h6M9 13h6M9 17h6" /></>),
  activity: (<path d="M2 12h4l3-8 4 16 3-8h6" />),
  key: (<><circle cx="8" cy="15" r="4.5" /><path d="m11.2 11.8 9.3-9.3M16 5l3 3M13.5 7.5l2.5 2.5" /></>),
  list: (<><path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01" /></>),
  lock: (<><rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 1 1 8 0v3" /></>),
  chart: (<><path d="M3 3v18h18" /><path d="M7 15v-4M12 15V7M17 15v-7" /></>),
  gear: (<><circle cx="12" cy="12" r="3.2" /><path d="M19 12a7 7 0 0 0-.15-1.4l2-1.55-2-3.46-2.35.95a7 7 0 0 0-2.42-1.4L13.7 2.6h-3.4l-.38 2.54a7 7 0 0 0-2.42 1.4l-2.35-.95-2 3.46 2 1.55A7 7 0 0 0 5 12c0 .48.05.94.15 1.4l-2 1.55 2 3.46 2.35-.95c.72.6 1.54 1.08 2.42 1.4l.38 2.54h3.4l.38-2.54a7 7 0 0 0 2.42-1.4l2.35.95 2-3.46-2-1.55c.1-.46.15-.92.15-1.4Z" /></>),
  refresh: (<><path d="M21 12a9 9 0 1 1-2.64-6.36" /><path d="M21 3v6h-6" /></>),
  sun: (<><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>),
  moon: (<path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z" />),
  menu: (<><path d="M4 6h16M4 12h16M4 18h16" /></>),
  chevron: (<path d="m9 6 6 6-6 6" />),
  search: (<><circle cx="11" cy="11" r="7" /><path d="m20 20-3.8-3.8" /></>),
  copy: (<><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></>),
  check: (<path d="m4.5 12.5 5 5 10-11" />),
  alert: (<><path d="M12 3 2 20h20L12 3Z" /><path d="M12 10v4M12 17.5h.01" /></>),
  info: (<><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 7.5h.01" /></>),
  x: (<><path d="M6 6l12 12M18 6 6 18" /></>),
  zap: (<path d="M13 2 4 14h6l-1 8 9-12h-6l1-8Z" />),
  clock: (<><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.5 2" /></>),
  wallet: (<><rect x="2" y="6" width="20" height="13" rx="2.5" /><path d="M2 10h20M16 15h2" /></>),
  play: (<path d="M7 4.5v15l13-7.5-13-7.5Z" />),
  eye: (<><path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12Z" /><circle cx="12" cy="12" r="2.8" /></>),
};

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {PATHS[name]}
    </svg>
  );
}

/* ---------------- layout primitives ---------------- */
export function Card({ children, className = '', hero = false }: { children: ReactNode; className?: string; hero?: boolean }) {
  return <section className={`card${hero ? ' card-hero' : ''} ${className}`.trim()}>{children}</section>;
}

export function CardHead({ title, sub, right }: { title: string; sub?: string; right?: ReactNode }) {
  return (
    <div className="card-head">
      <div>
        <h3>{title}</h3>
        {sub ? <div className="card-sub">{sub}</div> : null}
      </div>
      {right}
    </div>
  );
}

export type BadgeTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral' | 'brand' | 'demo';
export function Badge({ tone, children }: { tone: BadgeTone; children: ReactNode }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}

export function Stat({ label, value, sub, hero = false }: { label: string; value: ReactNode; sub?: ReactNode; hero?: boolean }) {
  return (
    <div>
      <div className="stat-label">{label}</div>
      <div className={`stat-value num${hero ? ' hero' : ''}`}>{value}</div>
      {sub ? <div className="stat-sub">{sub}</div> : null}
    </div>
  );
}

export function ProgressBar({ value, tone = '' }: { value: number; tone?: 'success' | 'warning' | 'danger' | '' }) {
  const pct = Math.max(0, Math.min(100, value));
  return (
    <div className={`progress ${tone}`} role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <span style={{ width: `${pct}%` }} />
    </div>
  );
}

export function Skeleton({ height = 18, width = '100%' }: { height?: number; width?: string | number }) {
  return <div className="skeleton" style={{ height, width }} aria-hidden="true">&nbsp;</div>;
}

export function SkeletonCard() {
  return (
    <Card>
      <Skeleton height={14} width="45%" />
      <div style={{ height: 12 }} />
      <Skeleton height={28} width="70%" />
      <div style={{ height: 10 }} />
      <Skeleton height={13} width="90%" />
    </Card>
  );
}

export function EmptyState({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="empty">
      <h4>{title}</h4>
      <p>{body}</p>
      {action ? <div style={{ marginTop: 12 }}>{action}</div> : null}
    </div>
  );
}

export function ErrorCard({ error, onRetry }: { error: Error; onRetry?: () => void }) {
  const code = error instanceof Object && 'code' in error ? String((error as { code: unknown }).code) : null;
  return (
    <div className="error-card" role="alert">
      <strong>Could not load this panel.</strong>{' '}
      {code ? <code>[{code}]</code> : null} {error.message}
      {onRetry ? (
        <div style={{ marginTop: 10 }}>
          <button type="button" className="btn sm" onClick={onRetry}>
            <Icon name="refresh" size={14} /> Retry
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function Tooltip({ text, children }: { text: string; children?: ReactNode }) {
  return (
    <span className="tooltip" tabIndex={0}>
      <Icon name="info" size={14} />
      <span className="tip" role="tooltip">{text}</span>
      {children}
    </span>
  );
}

/* ---------------- buttons ---------------- */
export function CopyButton({ value, label = 'Copy' }: { value: string; label?: string }) {
  const { push } = useToast();
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="btn sm ghost"
      title={`${label}: ${value}`}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          push('success', 'Copied to clipboard.');
          window.setTimeout(() => setCopied(false), 1500);
        } catch {
          push('error', 'Copy failed — clipboard unavailable.');
        }
      }}
    >
      <Icon name={copied ? 'check' : 'copy'} size={13} /> {copied ? 'Copied' : label}
    </button>
  );
}

/* ---------------- confirm dialog ---------------- */
export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  body: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const confirmRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    confirmRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onCancel]);
  if (!open) return null;
  return (
    <div className="dialog-overlay" onClick={onCancel} role="presentation">
      <div
        className="dialog"
        role="alertdialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <h3>{title}</h3>
        <p>{body}</p>
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onCancel}>
            {cancelLabel}
          </button>
          <button
            type="button"
            ref={confirmRef}
            className={`btn ${danger ? 'danger' : 'primary'}`}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------------- toasts ---------------- */
type ToastKind = 'success' | 'error' | 'info';
interface ToastItem {
  id: number;
  kind: ToastKind;
  message: string;
}
interface ToastCtx {
  push: (kind: ToastKind, message: string) => void;
}
const ToastContext = createContext<ToastCtx>({ push: () => undefined });
let toastSeq = 1;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const push = useCallback((kind: ToastKind, message: string) => {
    const id = toastSeq++;
    setToasts((t) => [...t, { id, kind, message }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500);
  }, []);
  return (
    <ToastContext.Provider value={{ push }}>
      {children}
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`} role="status">
            <Icon name={t.kind === 'success' ? 'check' : t.kind === 'error' ? 'alert' : 'info'} size={15} />
            <span>{t.message}</span>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastCtx {
  return useContext(ToastContext);
}

/* ---------------- pagination ---------------- */
export function Pagination({
  page,
  pageCount,
  onPage,
}: {
  page: number;
  pageCount: number;
  onPage: (p: number) => void;
}) {
  if (pageCount <= 1) return null;
  return (
    <div className="row-flex" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
      <button type="button" className="btn sm" disabled={page <= 0} onClick={() => onPage(page - 1)}>
        Previous
      </button>
      <span className="secondary" style={{ fontSize: 12.5 }}>
        Page {page + 1} of {pageCount}
      </span>
      <button type="button" className="btn sm" disabled={page >= pageCount - 1} onClick={() => onPage(page + 1)}>
        Next
      </button>
    </div>
  );
}

/** Renders adapter errors with their code; used by screens for load failures. */
export function adapterErrorMessage(e: Error): { code: string | null; message: string } {
  const maybe = e as AdapterError & { code?: string };
  return { code: typeof maybe.code === 'string' ? maybe.code : null, message: e.message };
}
