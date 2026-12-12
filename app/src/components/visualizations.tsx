/**
 * visualizations.tsx — advanced visualizations (Phase 8.5.79, Sergeant 2).
 *
 * Reusable, data-driven components built with SVG/CSS only (no chart
 * library). Every component renders ONLY the data it is given: empty
 * inputs render an explicit empty state, snapshot inputs must be
 * labelled stale by the caller, and nothing here invents values.
 *
 * Styling uses the design tokens (var(--…)) and the shared classes in
 * index.css (.timeline, .table-wrap, .empty, .badge). No new CSS file
 * is introduced — index.css is owned by Sergeant 1 in this phase.
 */
import { useState, type ReactNode } from 'react';
import { Badge, EmptyState } from './ui';
import { ChartEmpty, ChartProvenance, ChartStaleNote, formatChartNumber } from './charts';
import { CompositionStrip } from './dataviz';
import type { Provenance } from '../trust';
import { formatGwei } from '../data/liveEvidence';

export type Severity = 'info' | 'warning' | 'critical';

/* ---------------- activity timeline ---------------- */

export interface TimelineItem {
  id: string;
  /** Unix seconds. */
  timestamp: bigint;
  severity: Severity;
  title: string;
  detail: string;
  badge?: string;
}

/** Vertical event timeline (reuses the .timeline styles). */
export function ActivityTimeline({
  items,
  emptyTitle = 'No events in this view',
  emptyBody = 'No events match the current filter, or no events exist in the available window. Nothing is shown rather than invented rows.',
  sortable = false,
  provenance,
}: {
  items: TimelineItem[];
  emptyTitle?: string;
  emptyBody?: string;
  /** Show a newest/oldest toggle (micro-interaction, client-side only). */
  sortable?: boolean;
  provenance?: Provenance;
}) {
  const [newestFirst, setNewestFirst] = useState(true);
  if (items.length === 0) return <EmptyState title={emptyTitle} body={emptyBody} />;
  const sorted = [...items].sort((a, b) => {
    const cmp = a.timestamp > b.timestamp ? -1 : a.timestamp < b.timestamp ? 1 : 0;
    return newestFirst ? cmp : -cmp;
  });
  return (
    <div>
      {sortable && items.length > 1 ? (
        <div className="row-flex" style={{ justifyContent: 'flex-end', marginBottom: 8 }}>
          <button type="button" className="btn sm" aria-pressed={!newestFirst} onClick={() => setNewestFirst((v) => !v)}>
            {newestFirst ? 'Newest first' : 'Oldest first'}
          </button>
        </div>
      ) : null}
    <div className="timeline">
      {sorted.map((e) => (
        <div key={e.id} className={`timeline-item sev-${e.severity}`}>
          <div className="row-flex">
            <Badge tone={e.severity === 'critical' ? 'danger' : e.severity === 'warning' ? 'warning' : 'info'}>
              {e.severity.toUpperCase()}
            </Badge>
            <strong>{e.title}</strong>
            {e.badge ? <Badge tone="neutral">{e.badge}</Badge> : null}
            <span className="muted num" style={{ fontSize: 12 }}>
              {new Date(Number(e.timestamp) * 1000).toLocaleString()}
            </span>
          </div>
          <div className="secondary" style={{ fontSize: 13 }}>{e.detail}</div>
        </div>
      ))}
    </div>
    <ChartProvenance provenance={provenance} />
    </div>
  );
}

/* ---------------- event heatmap ---------------- */

export interface HeatCell {
  /** Short cell label (e.g. a block number or a day). */
  label: string;
  /** Event count in this bucket (0 = empty cell, shown muted). */
  count: number;
  /** Tooltip / accessible description. */
  title: string;
  severity?: Severity;
}

/**
 * Block/day heatmap. Sparse data renders as mostly-empty cells — that
 * IS the honest picture when only a handful of events exist in a wide
 * window (e.g. 2 UserOperationEvents in a 26,617-block monitor scan).
 * Never fills empty cells with invented activity.
 */
export function EventHeatmap({
  cells,
  columns = 14,
  emptyTitle = 'No events to map',
  emptyBody = 'No events fall in this window, so the heatmap is empty. Empty cells mean "no event observed", not "no data".',
  provenance,
}: {
  cells: HeatCell[];
  columns?: number;
  emptyTitle?: string;
  emptyBody?: string;
  provenance?: Provenance;
}) {
  const total = cells.reduce((a, c) => a + c.count, 0);
  if (cells.length === 0 || total === 0) return <ChartEmpty title={emptyTitle} body={emptyBody} />;
  const max = Math.max(...cells.map((c) => c.count), 1);
  return (
    <div>
      <div
        role="img"
        aria-label={`Event heatmap: ${total} event(s) across ${cells.length} buckets`}
        style={{ display: 'grid', gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gap: 4 }}
      >
        {cells.map((c) => {
          const intensity = c.count === 0 ? 0 : 0.35 + (0.65 * c.count) / max;
          // Token-driven intensity (no hardcoded colours): Frost Blue for
          // observed events, semantic warning/critical for severity.
          const pct = Math.round(intensity * 100);
          const bg =
            c.count === 0
              ? 'var(--bg-subtle)'
              : c.severity === 'critical'
                ? `color-mix(in srgb, var(--danger) ${pct}%, transparent)`
                : c.severity === 'warning'
                  ? `color-mix(in srgb, var(--warning) ${pct}%, transparent)`
                  : `color-mix(in srgb, var(--brand) ${pct}%, transparent)`;
          return (
            <div
              key={c.label}
              title={c.title}
              style={{
                aspectRatio: '1',
                borderRadius: 4,
                background: bg,
                border: '1px solid var(--border)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 11,
                color: c.count === 0 ? 'var(--text-muted)' : 'var(--text)',
                overflow: 'hidden',
              }}
            >
              {c.count > 0 ? c.count : ''}
            </div>
          );
        })}
      </div>
      <div className="chart-legend" style={{ marginTop: 10 }}>
        <span><i style={{ background: 'var(--bg-subtle)' }} />0 events</span>
        <span><i style={{ background: 'var(--brand)' }} />1+ events (darker = more)</span>
        <span className="muted">{formatChartNumber(total)} event(s) in {formatChartNumber(cells.length)} buckets · cell = one bucket, number = events in it</span>
      </div>
      <ChartProvenance provenance={provenance} />
    </div>
  );
}

/* ---------------- accounting reconciliation panel ---------------- */

export interface ReconciliationRow {
  id: string;
  label: string;
  /** Realised cost (UserOperationEvent.actualGasCost), gwei. Null when no settlement exists. */
  realisedGwei: bigint | null;
  unspentGwei: bigint | null;
  settledGwei: bigint | null;
  /** realised + unspent − settled. Null when not reconcilable. */
  differenceGwei: bigint | null;
  /** Computed by the caller from the values — never a hardcoded PASS. */
  identityHolds: boolean | null;
  note?: string;
}

/**
 * Transaction-level accounting table. The verification column shows
 * the COMPUTED identity result per row; a row with no settlement
 * (e.g. a reverted bundle tx) shows "not applicable", never PASS.
 */
export function ReconciliationPanel({
  rows,
  totals,
  provenance,
}: {
  rows: ReconciliationRow[];
  totals?: { realisedGwei: bigint; unspentGwei: bigint; settledGwei: bigint; differenceGwei: bigint };
  provenance?: Provenance;
}) {
  if (rows.length === 0) {
    return <ChartEmpty title="No accounting records" body="No settled operations exist to reconcile — nothing is shown rather than invented rows." />;
  }
  return (
    <div>
      <div className="table-wrap">
        <table className="data premium-table">
          <thead>
            <tr>
              <th scope="col">Operation</th>
              <th scope="col" style={{ textAlign: 'right' }}>Realised</th>
              <th scope="col" style={{ textAlign: 'right' }}>Unspent reserve</th>
              <th scope="col" style={{ textAlign: 'right' }}>Settled cost</th>
              <th scope="col" style={{ textAlign: 'right' }}>Difference</th>
              <th scope="col">Verification</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>
                  <strong>{r.label}</strong>
                  {r.note ? <div className="muted" style={{ fontSize: 12 }}>{r.note}</div> : null}
                  {r.realisedGwei !== null && r.unspentGwei !== null ? (
                    <CompositionStrip
                      className="dv-strip-row"
                      ariaLabel={`Settled split for ${r.id}`}
                      segments={[
                        { label: 'Realised', value: Number(r.realisedGwei), color: 'var(--brand)', detail: formatGwei(r.realisedGwei) },
                        { label: 'Unspent reserve', value: Number(r.unspentGwei), color: 'var(--text-muted)', detail: formatGwei(r.unspentGwei) },
                      ]}
                    />
                  ) : null}
                </td>
                <td className="num" style={{ textAlign: 'right' }}>{r.realisedGwei === null ? '—' : formatGwei(r.realisedGwei)}</td>
                <td className="num" style={{ textAlign: 'right' }}>{r.unspentGwei === null ? '—' : formatGwei(r.unspentGwei)}</td>
                <td className="num" style={{ textAlign: 'right' }}>{r.settledGwei === null ? '—' : formatGwei(r.settledGwei)}</td>
                <td className="num" style={{ textAlign: 'right' }}>
                  {r.differenceGwei === null ? '—' : r.differenceGwei === 0n ? '0 gwei' : formatGwei(r.differenceGwei)}
                </td>
                <td>
                  {r.identityHolds === null ? (
                    <Badge tone="neutral">N/A — no settlement</Badge>
                  ) : r.identityHolds ? (
                    <Badge tone="success">Reconciled (computed)</Badge>
                  ) : (
                    <Badge tone="danger">Mismatch (computed)</Badge>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
          {totals ? (
            <tfoot>
              <tr>
                <td><strong>Total (settled ops)</strong></td>
                <td className="num" style={{ textAlign: 'right' }}><strong>{formatGwei(totals.realisedGwei)}</strong></td>
                <td className="num" style={{ textAlign: 'right' }}><strong>{formatGwei(totals.unspentGwei)}</strong></td>
                <td className="num" style={{ textAlign: 'right' }}><strong>{formatGwei(totals.settledGwei)}</strong></td>
                <td className="num" style={{ textAlign: 'right' }}><strong>{totals.differenceGwei === 0n ? '0 gwei' : formatGwei(totals.differenceGwei)}</strong></td>
                <td>
                  {totals.differenceGwei === 0n ? (
                    <Badge tone="success">Reconciled (computed)</Badge>
                  ) : (
                    <Badge tone="danger">Mismatch (computed)</Badge>
                  )}
                </td>
              </tr>
            </tfoot>
          ) : null}
        </table>
      </div>
      <ChartStaleNote>
        Identity checked per row: realised + unspent reserve = settled cost. A “Reconciled” badge means the
        arithmetic above holds exactly (wei-exact, bigint) — it is computed from the values in the row, not
        a hardcoded status.
      </ChartStaleNote>
      <ChartProvenance provenance={provenance} />
    </div>
  );
}

/* ---------------- network relationship diagram ---------------- */

export interface NetworkNode {
  id: string;
  label: string;
  sub: string;
  /** Position in the 680×280 viewBox. */
  x: number;
  y: number;
  /** Greyed-out node (e.g. streams OFF — no controller). */
  disabled?: boolean;
}

export interface NetworkEdge {
  from: string;
  to: string;
  label: string;
  /** Dashed = no live wiring (e.g. stream controller is zero address). */
  dashed?: boolean;
}

/** SVG relationship diagram for a fixed node/edge set. */
export function NetworkDiagram({ nodes, edges, provenance }: { nodes: NetworkNode[]; edges: NetworkEdge[]; provenance?: Provenance }) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  return (
    <div>
    <div className="table-scroll">
    <svg width="100%" viewBox="0 0 680 280" role="img" aria-label={`System relationship diagram: ${nodes.map((n) => `${n.label} (${n.sub})`).join(', ')}`} style={{ display: 'block', minWidth: 520 }}>
      {edges.map((e) => {
        const a = byId.get(e.from);
        const b = byId.get(e.to);
        if (!a || !b) return null;
        const mx = (a.x + b.x) / 2;
        return (
          <g key={`${e.from}-${e.to}`}>
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={e.dashed ? 'var(--text-muted)' : 'var(--border-strong)'} strokeWidth="1" strokeDasharray={e.dashed ? '4 4' : undefined} opacity={e.dashed ? 0.65 : 1} />
            <text x={mx} y={(a.y + b.y) / 2 - 8} textAnchor="middle" fill="var(--text-muted)" fontSize="11" style={{ paintOrder: 'stroke', stroke: 'var(--surface)', strokeWidth: 3, strokeLinejoin: 'round' }}>
              {e.label}
            </text>
          </g>
        );
      })}
      {nodes.map((n) => (
        <g key={n.id} opacity={n.disabled ? 0.5 : 1}>
          {/* Rounded-rect nodes sized to their labels — the previous
              r=26 circles clipped every label (8.5.81 visual audit). */}
          <rect x={n.x - 68} y={n.y - 24} width="136" height="48" rx="6" fill="var(--bg-subtle)" stroke="var(--border-strong)" strokeWidth="1" strokeDasharray={n.disabled ? '5 4' : undefined} />
          <text x={n.x} y={n.y - 2} textAnchor="middle" fill="var(--text)" fontSize="12.5" fontWeight="650" fontFamily="inherit">
            {n.label}
          </text>
          <text x={n.x} y={n.y + 14} textAnchor="middle" fill="var(--text-muted)" fontSize="11" fontFamily="inherit">
            {n.sub}
          </text>
        </g>
      ))}
    </svg>
    </div>
    <div className="chart-legend" style={{ marginTop: 8 }}>
      <span><i style={{ background: 'var(--border-strong)' }} />Configured / live wiring</span>
      <span><i className="dv-swatch-dashed" />Dashed = disabled (zero address / OFF)</span>
    </div>
    <ChartProvenance provenance={provenance} />
    </div>
  );
}

/**
 * The live GasPass topology, from the 8.5.76 artifacts. The stream
 * controller node is rendered disabled (zero address — streams OFF).
 */
export function GasPassNetworkDiagram({ provenance }: { provenance?: Provenance } = {}) {
  return (
    <NetworkDiagram
      provenance={provenance}
      nodes={[
        { id: 'account', label: 'LiveAccount', sub: '0x715e…BDDa', x: 86, y: 70 },
        { id: 'entrypoint', label: 'EntryPoint v0.7', sub: 'canonical', x: 340, y: 70 },
        { id: 'paymaster', label: 'Paymaster', sub: 'singleton + unit', x: 340, y: 190 },
        { id: 'registry', label: 'Registry', sub: 'policies + quota', x: 594, y: 70 },
        { id: 'defender', label: 'Defender', sub: 'halt + spend rate', x: 594, y: 190 },
        { id: 'streams', label: 'Stream ctrl', sub: 'OFF · zero address', x: 86, y: 190, disabled: true },
      ]}
      edges={[
        { from: 'account', to: 'entrypoint', label: 'UserOp' },
        { from: 'entrypoint', to: 'paymaster', label: 'validate / postOp' },
        { from: 'paymaster', to: 'registry', label: 'SpendSettled' },
        { from: 'paymaster', to: 'defender', label: 'recordSpend' },
        { from: 'paymaster', to: 'streams', label: 'no controller', dashed: true },
      ]}
    />
  );
}

/* ---------------- cost comparison ---------------- */

export interface CostComparisonOp {
  label: string;
  worstCaseGwei: number;
  settledGwei: number | null;
  realisedGwei: number | null;
}

/**
 * Worst-case reservation vs settled cost vs realised cost, per op.
 * A reverted op (op1) has no settled/realised bar — it is shown as
 * "no settlement", not as zero cost. All values are measured.
 */
export function CostComparisonChart({ ops, provenance }: { ops: CostComparisonOp[]; provenance?: Provenance }) {
  if (ops.length === 0) {
    return <ChartEmpty title="No operations to compare" body="No live operations exist to compare — nothing is plotted rather than invented values." />;
  }
  const max = Math.max(1, ...ops.flatMap((o) => [o.worstCaseGwei, o.settledGwei ?? 0, o.realisedGwei ?? 0]));
  const w = 560;
  const groupW = Math.min(150, (w - 40) / ops.length);
  const barW = 34;
  const h = 190;
  const padB = 26;
  const padT = 24;
  const bar = (v: number) => Math.max(2, ((h - padB - padT) * v) / max);
  const series = [
    { key: 'worst', label: 'Worst-case reserved', color: 'var(--warning)' },
    { key: 'settled', label: 'Settled cost', color: 'var(--brand)' },
    { key: 'realised', label: 'Realised cost', color: 'var(--success)' },
  ] as const;
  return (
    <div>
      <svg width="100%" viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Worst-case reservation vs settled vs realised cost per operation" style={{ display: 'block' }}>
        <text x="0" y="11" fill="var(--text-muted)" fontSize="11">gwei per op</text>
        {[1, 0.5].map((f) => {
          const gy = h - padB - (h - padB - padT) * f;
          return (
            <g key={f}>
              <line x1="0" y1={gy} x2={w} y2={gy} stroke="var(--border)" strokeWidth="1" strokeDasharray="2 4" opacity={0.7} />
              <text x={w} y={gy - 4} textAnchor="end" fill="var(--text-muted)" fontSize="10.5">
                {formatChartNumber(Math.round(max * f))}
              </text>
            </g>
          );
        })}
        <line x1="0" y1={h - padB} x2={w} y2={h - padB} stroke="var(--border-strong)" strokeWidth="1" />
        {ops.map((o, gi) => {
          const gx = 20 + gi * groupW + (groupW - barW * 3 - 16) / 2;
          const vals: { key: string; v: number | null }[] = [
            { key: 'worst', v: o.worstCaseGwei },
            { key: 'settled', v: o.settledGwei },
            { key: 'realised', v: o.realisedGwei },
          ];
          return (
            <g key={o.label}>
              {vals.map((s, si) => {
                const x = gx + si * (barW + 8);
                if (s.v === null) {
                  return (
                    <g key={s.key}>
                      <title>{`${o.label} ${series[si].label}: n/a — no settlement (reverted bundle tx)`}</title>
                      <rect x={x} y={h - padB - 26} width={barW} height={26} rx={2} fill="none" stroke="var(--border-strong)" strokeDasharray="3 3" />
                      <text x={x + barW / 2} y={h - padB - 9} textAnchor="middle" fill="var(--text-muted)" fontSize="11">n/a</text>
                    </g>
                  );
                }
                const bh = bar(s.v);
                return (
                  <g key={s.key}>
                    <title>{`${o.label} ${series[si].label}: ${s.v.toLocaleString('en-US')} gwei`}</title>
                    <rect x={x} y={h - padB - bh} width={barW} height={bh} rx={2} fill={series[si].color} opacity={0.9} />
                    <text x={x + barW / 2} y={h - padB - bh - 5} textAnchor="middle" fill="var(--text)" fontSize="11" fontWeight="600">
                      {s.v.toLocaleString('en-US')}
                    </text>
                  </g>
                );
              })}
              <text x={gx + (barW * 3 + 16) / 2} y={h - 7} textAnchor="middle" fill="var(--text-muted)" fontSize="11">
                {o.label}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="chart-legend" style={{ marginTop: 8 }}>
        {series.map((s) => (
          <span key={s.key}><i style={{ background: s.color }} />{s.label}</span>
        ))}
        <span className="muted">“n/a” = no settlement (reverted bundle tx)</span>
      </div>
      <ChartProvenance provenance={provenance} />
    </div>
  );
}

/* ---------------- snapshot banner ---------------- */

/** Labels a panel as a point-in-time snapshot, never a live feed. */
export function SnapshotBanner({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="banner info" role="note" style={{ marginBottom: 0 }}>
      <span>
        <strong>{title}.</strong> {children}
      </span>
    </div>
  );
}
