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
import { useState, type CSSProperties, type ReactNode } from 'react';
import { Badge, EmptyState } from './ui';
import { ChartEmpty, ChartProvenance, ChartScroll, ChartStaleNote, axisHalo, formatChartNumber } from './charts';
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
          <button
            type="button"
            className="btn sm"
            aria-label={`Sort order: ${newestFirst ? 'newest first' : 'oldest first'}. Activate to show ${newestFirst ? 'oldest first' : 'newest first'}.`}
            onClick={() => setNewestFirst((v) => !v)}
          >
            {newestFirst ? 'Newest first' : 'Oldest first'} ⇅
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
  /** Bucket contains both successful and reverted events. */
  mixed?: boolean;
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
  startLabel,
  endLabel,
}: {
  cells: HeatCell[];
  columns?: number;
  emptyTitle?: string;
  emptyBody?: string;
  provenance?: Provenance;
  /** Axis end labels (e.g. first / last block of the scan window). */
  startLabel?: string;
  endLabel?: string;
}) {
  const total = cells.reduce((a, c) => a + c.count, 0);
  if (cells.length === 0 || total === 0) return <ChartEmpty title={emptyTitle} body={emptyBody} />;
  const max = Math.max(...cells.map((c) => c.count), 1);
  const activeBuckets = cells.flatMap((c, i) => (c.count > 0 ? [i + 1] : []));
  const lastActive = activeBuckets.length > 0 ? activeBuckets[activeBuckets.length - 1] - 1 : -1;
  const activitySummary =
    activeBuckets.length === 1
      ? `all observed activity in bucket ${activeBuckets[0]} of ${cells.length}`
      : `observed activity in buckets ${activeBuckets.join(', ')} of ${cells.length}`;
  return (
    <div>
      <div
        className="heatmap-grid"
        role="group"
        aria-label={`Event heatmap: ${total} event(s) across ${cells.length} buckets, ${activitySummary}. Empty buckets observed no events.`}
        style={{ '--heat-cols': columns } as CSSProperties}
      >
        {cells.map((c, i) => {
          const intensity = c.count === 0 ? 0 : 0.45 + (0.55 * c.count) / max;
          const pct = Math.round(intensity * 100);
          const bg =
            c.count === 0
              ? 'var(--bg-subtle)'
              : c.severity === 'critical' && !c.mixed
                ? `color-mix(in srgb, var(--danger) ${pct}%, transparent)`
                : `color-mix(in srgb, var(--chart-blue) ${pct}%, transparent)`;
          return (
            <div
              key={c.label}
              className="heatmap-cell"
              title={c.title}
              {...(c.count > 0
                ? { tabIndex: 0, role: 'img' as const, 'aria-label': c.title }
                : { 'aria-hidden': true })}
              style={{
                background: bg,
                border: c.mixed
                  ? '2px solid var(--danger)'
                  : i === lastActive && c.count > 0
                    ? '1px solid var(--chart-blue)'
                    : '1px solid var(--border)',
                fontWeight: c.count > 0 ? 700 : 400,
                color: c.count === 0 ? 'var(--text-muted)' : 'var(--text)',
              }}
            >
              {c.count > 0 ? c.count : '·'}
            </div>
          );
        })}
        {cells.map((c, i) => (
          <div
            key={`n-${c.label}`}
            className="heatmap-bucket-n"
            aria-hidden="true"
            style={{
              color: i === lastActive ? 'var(--text)' : 'var(--text-muted)',
              fontWeight: i === lastActive ? 700 : 400,
            }}
          >
            {i + 1}
          </div>
        ))}
      </div>
      {(startLabel || endLabel) && (
        <div className="row-flex muted" style={{ justifyContent: 'space-between', fontSize: 11.5, marginTop: 2 }}>
          <span className="num">{startLabel}</span>
          <span>earlier blocks → later blocks (bucket 1 → {cells.length})</span>
          <span className="num">{endLabel}</span>
        </div>
      )}
      <div className="chart-legend" style={{ marginTop: 10 }}>
        <span><i style={{ background: 'var(--bg-subtle)', border: '1px solid var(--border)' }} />0 events observed</span>
        <span><i style={{ background: 'var(--chart-blue)' }} />successful UserOp(s)</span>
        <span><i style={{ background: 'transparent', border: '2px solid var(--danger)' }} />bucket also contains a reverted bundle tx</span>
        <span className="muted">
          {formatChartNumber(total)} event(s) in {formatChartNumber(cells.length)} buckets · number in cell = events ·
          hover or focus the filled cell for block-level detail
        </span>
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
      <div className="chart-legend" style={{ marginBottom: 10 }}>
        <span><i style={{ background: 'var(--chart-navy)' }} />Realised — actually consumed</span>
        <span><i style={{ background: 'var(--chart-unspent)' }} />Unspent reserve — returned, not spent</span>
        <span className="muted">Strip under each operation = its settled split</span>
      </div>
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
                        { label: 'Realised', value: Number(r.realisedGwei), color: 'var(--chart-navy)', detail: formatGwei(r.realisedGwei) },
                        { label: 'Unspent reserve', value: Number(r.unspentGwei), color: 'var(--chart-unspent)', detail: formatGwei(r.unspentGwei) },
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
    <ChartScroll>
    <svg width="100%" viewBox="0 0 680 280" role="img" aria-label={`System relationship diagram: ${nodes.map((n) => `${n.label} (${n.sub})`).join(', ')}. Arrows: ${edges.map((e) => `${e.from} to ${e.to}, ${e.label}${e.dashed ? ', disabled' : ''}`).join('; ')}`} style={{ display: 'block', minWidth: 560 }}>
      <defs>
        <marker id="gp-net-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--border-strong)" />
        </marker>
        <marker id="gp-net-arrow-off" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--text-muted)" />
        </marker>
      </defs>
      {edges.map((e) => {
        const a = byId.get(e.from);
        const b = byId.get(e.to);
        if (!a || !b) return null;
        const mx = (a.x + b.x) / 2;
        // Trim the line at both node boxes (136x48) so the arrowhead
        // is visible instead of hidden under the target node.
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len = Math.hypot(dx, dy) || 1;
        const trim = Math.min(74, len / 2 - 4);
        const ux = dx / len;
        const uy = dy / len;
        return (
          <g key={`${e.from}-${e.to}`}>
            <line x1={a.x + ux * trim} y1={a.y + uy * trim} x2={b.x - ux * (trim + 2)} y2={b.y - uy * (trim + 2)} stroke={e.dashed ? 'var(--text-muted)' : 'var(--border-strong)'} strokeWidth="1.5" strokeDasharray={e.dashed ? '4 4' : undefined} opacity={e.dashed ? 0.65 : 1} markerEnd={`url(#${e.dashed ? 'gp-net-arrow-off' : 'gp-net-arrow'})`} />
            <text x={mx} y={(a.y + b.y) / 2 - 8} textAnchor="middle" fill="var(--text-secondary)" fontSize="11.5" fontWeight="600" style={axisHalo}>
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
          <text x={n.x} y={n.y + 14} textAnchor="middle" fill="var(--text-muted)" fontSize="11.5" fontFamily="inherit">
            {n.sub}
          </text>
        </g>
      ))}
    </svg>
    </ChartScroll>
    <div className="chart-legend" style={{ marginTop: 8 }}>
      <span>Arrow → direction of the call / event</span>
      <span><i style={{ background: 'var(--border-strong)' }} />Solid = configured wiring</span>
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
  /** 'failed' = bundle tx reverted, no settlement exists. */
  outcome?: 'settled' | 'failed';
  /** Short context shown in the exact-values table (e.g. block). */
  detail?: string;
}

/** Compact axis label; exact values live in tooltips and the table. */
function compactGwei(v: number): string {
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(2).replace(/0$/, '')}M`;
  if (v >= 1_000) return `${Math.round(v / 1_000)}k`;
  return String(v);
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
  const groupW = (w - 64) / ops.length; // left gutter for axis tick labels
  const barW = Math.min(30, (groupW - 24) / 3);
  const h = 208;
  const padB = 44;
  const padT = 38;
  const bar = (v: number) => Math.max(2, ((h - padB - padT) * v) / max);
  const series = [
    { key: 'worst', label: 'Worst-case reservation', color: 'var(--chart-sky)' },
    { key: 'settled', label: 'Settled cost', color: 'var(--chart-navy)' },
    { key: 'realised', label: 'Realised cost', color: 'var(--chart-blue)' },
  ] as const;
  const exact = (v: number | null) => (v === null ? 'n/a' : `${v.toLocaleString('en-US')} Gwei`);
  return (
    <div>
      <ChartScroll>
      <svg width="100%" viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`Worst-case reservation vs settled vs realised cost per operation, in Gwei. ${ops.map((o) => `${o.label}${o.outcome === 'failed' ? ' failed, no settlement' : ''}: reserved ${exact(o.worstCaseGwei)}, settled ${exact(o.settledGwei)}, realised ${exact(o.realisedGwei)}`).join('; ')}`} style={{ display: 'block' }}>
        <defs>
          <pattern id="gp-failed-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="6" height="6" fill="var(--chart-sky)" opacity="0.45" />
            <line x1="0" y1="0" x2="0" y2="6" stroke="var(--danger)" strokeWidth="2" />
          </pattern>
        </defs>
        <text x="0" y="12" fill="var(--text-muted)" fontSize="11.5" fontWeight="600">Gwei per operation · three bars per op, same scale</text>
        {[1, 0.5].map((f) => {
          const gy = h - padB - (h - padB - padT) * f;
          return (
            <g key={f}>
              <line x1="0" y1={gy} x2={w} y2={gy} stroke="var(--border)" strokeWidth="1" strokeDasharray={f === 1 ? undefined : '3 3'} />
              {/* Max tick label omitted: every worst-case bar already
                  carries its 1.17M label at that height. */}
              {f < 1 ? (
                <text x="2" y={gy - 4} fill="var(--text-muted)" fontSize="11" style={axisHalo}>
                  {compactGwei(Math.round(max * f))}
                </text>
              ) : null}
            </g>
          );
        })}
        <line x1="0" y1={h - padB} x2={w} y2={h - padB} stroke="var(--border-strong)" strokeWidth="1" />
          {ops.map((o, gi) => {
          const failed = o.outcome === 'failed' || (o.settledGwei === null && o.realisedGwei === null);
          const gx = 50 + gi * groupW + (groupW - barW * 3 - 12) / 2;
          const vals: { key: string; v: number | null }[] = [
            { key: 'worst', v: o.worstCaseGwei },
            { key: 'settled', v: o.settledGwei },
            { key: 'realised', v: o.realisedGwei },
          ];
          return (
            <g key={o.label}>
              {vals.map((sv, si) => {
                const x = gx + si * (barW + 6);
                if (sv.v === null) {
                  return (
                    <g key={sv.key}>
                      <title>{`${o.label} — ${series[si].label}: n/a, no settlement (bundle tx reverted)`}</title>
                      <rect x={x} y={h - padB - 30} width={barW} height={30} rx={2} fill="none" stroke="var(--danger)" strokeDasharray="3 3" opacity={0.8} />
                      <text x={x + barW / 2} y={h - padB - 11} textAnchor="middle" fill="var(--text-muted)" fontSize="10.5">n/a</text>
                    </g>
                  );
                }
                const bh = bar(sv.v);
                const isFailedReserve = failed && sv.key === 'worst';
                return (
                  <g key={sv.key}>
                    <title>{`${o.label} — ${series[si].label}: ${sv.v.toLocaleString('en-US')} Gwei${isFailedReserve ? ' (reserved, then the bundle tx reverted — never settled)' : ''}`}</title>
                    <rect
                      x={x}
                      y={h - padB - bh}
                      width={barW}
                      height={bh}
                      rx={2}
                      fill={isFailedReserve ? 'url(#gp-failed-hatch)' : series[si].color}
                      stroke={isFailedReserve || sv.key === 'worst' ? 'var(--danger)' : 'none'}
                      opacity={0.92}
                    />
                    <text x={Math.min(w - 26, Math.max(26, x + barW / 2))} y={h - padB - bh - 5} textAnchor="middle" fill="var(--text)" fontSize="11" fontWeight="650" style={axisHalo}>
                      {compactGwei(sv.v)}
                    </text>
                  </g>
                );
              })}
              <text x={gx + (barW * 3 + 12) / 2} y={h - 26} textAnchor="middle" fill="var(--text)" fontSize="12" fontWeight="650">
                {o.label}
              </text>
              <text
                x={gx + (barW * 3 + 12) / 2}
                y={h - 10}
                textAnchor="middle"
                fill={failed ? 'var(--danger)' : 'var(--success)'}
                fontSize="10"
                fontWeight="700"
                letterSpacing="0.04em"
              >
                {failed ? '✕ FAILED' : '✓ SETTLED'}
              </text>
            </g>
          );
        })}
      </svg>
      </ChartScroll>
      <div className="chart-legend" style={{ marginTop: 6 }}>
        {series.map((sv) => (
          <span key={sv.key}><i style={{ background: sv.color }} />{sv.label}</span>
        ))}
        <span><i style={{ background: 'transparent', border: '1.5px dashed var(--danger)' }} />n/a — no settlement</span>
        <span className="muted">Bar labels are compact; exact Gwei below and in tooltips.</span>
      </div>
      <div className="table-wrap chart-table" style={{ marginTop: 12 }}>
        <table className="data" style={{ minWidth: 0, tableLayout: 'fixed', width: '100%' }}>
          <colgroup>
            <col style={{ width: '34%' }} />
            <col style={{ width: '24%' }} />
            <col style={{ width: '21%' }} />
            <col style={{ width: '21%' }} />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">Operation</th>
              <th scope="col" className="num-right">Worst-case (Gwei)</th>
              <th scope="col" className="num-right">Settled (Gwei)</th>
              <th scope="col" className="num-right">Realised (Gwei)</th>
            </tr>
          </thead>
          <tbody>
            {ops.map((o) => {
              const failed = o.outcome === 'failed' || (o.settledGwei === null && o.realisedGwei === null);
              return (
                <tr key={o.label}>
                  <td>
                    <strong>{o.label}</strong>{' '}
                    {failed ? <Badge tone="danger">failed — reverted</Badge> : <Badge tone="success">settled</Badge>}
                    {o.detail ? <div className="muted" style={{ fontSize: 12 }}>{o.detail}</div> : null}
                  </td>
                  <td className="num num-right">{o.worstCaseGwei.toLocaleString('en-US')}</td>
                  <td className="num num-right">{o.settledGwei === null ? 'n/a' : o.settledGwei.toLocaleString('en-US')}</td>
                  <td className="num num-right">{o.realisedGwei === null ? 'n/a' : o.realisedGwei.toLocaleString('en-US')}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <ChartProvenance provenance={provenance} />
    </div>
  );
}

/* ---------------- settled-cost split ---------------- */

/**
 * Realised vs unspent-reserve split of the settled total. Percentages
 * and the reconciliation line are computed from the two inputs; the
 * total is their sum, so the parts always reconcile exactly — and the
 * equation is printed so a reader can check it without trusting us.
 */
export function SettledCostSplit({
  realisedGwei,
  unspentGwei,
  settledOps,
}: {
  realisedGwei: bigint;
  unspentGwei: bigint;
  settledOps: number;
}) {
  const total = realisedGwei + unspentGwei;
  if (total <= 0n) {
    return <ChartEmpty title="No settled cost to split" body="No settled operations exist yet — nothing is plotted rather than invented values." />;
  }
  const realisedPct = (Number(realisedGwei) / Number(total)) * 100;
  const unspentPct = 100 - realisedPct;
  const fmt = (v: bigint) => `${v.toLocaleString('en-US')} Gwei`;
  return (
    <div>
      <div
        role="img"
        aria-label={`Settled cost split across ${settledOps} settled operations: realised ${fmt(realisedGwei)} (${realisedPct.toFixed(1)} percent), unspent reserve ${fmt(unspentGwei)} (${unspentPct.toFixed(1)} percent), settled total ${fmt(total)}`}
        style={{ display: 'flex', height: 44, borderRadius: 4, overflow: 'hidden', border: '1px solid var(--border)' }}
      >
        <div
          title={`Realised cost: ${fmt(realisedGwei)} (${realisedPct.toFixed(1)}% of settled)`}
          style={{ width: `${realisedPct}%`, background: 'var(--chart-navy)', display: 'flex', alignItems: 'center', paddingLeft: 12, minWidth: 0 }}
        >
          {realisedPct >= 22 ? (
            <span style={{ color: 'var(--v3-on-navy)', fontWeight: 700, fontSize: 14, whiteSpace: 'nowrap' }}>
              Realised {realisedPct.toFixed(1)}%
            </span>
          ) : realisedPct >= 10 ? (
            <span style={{ color: 'var(--v3-on-navy)', fontWeight: 700, fontSize: 14, whiteSpace: 'nowrap' }}>{realisedPct.toFixed(1)}%</span>
          ) : null}
        </div>
        <div
          title={`Unspent reserve: ${fmt(unspentGwei)} (${unspentPct.toFixed(1)}% of settled)`}
          style={{ width: `${unspentPct}%`, background: 'var(--bg-subtle)', display: 'flex', alignItems: 'center', justifyContent: 'flex-end', paddingRight: 12, minWidth: 0 }}
        >
          {unspentPct >= 22 ? (
            <span style={{ color: 'var(--text)', fontWeight: 700, fontSize: 14, whiteSpace: 'nowrap' }}>
              Unspent {unspentPct.toFixed(1)}%
            </span>
          ) : unspentPct >= 10 ? (
            <span style={{ color: 'var(--text)', fontWeight: 700, fontSize: 14, whiteSpace: 'nowrap' }}>{unspentPct.toFixed(1)}%</span>
          ) : null}
        </div>
      </div>
      <dl style={{ margin: '14px 0 0', display: 'grid', gap: 10 }}>
        <div className="row-flex" style={{ justifyContent: 'space-between', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
          <dt style={{ fontSize: 13.5, flex: '1 1 180px', minWidth: 0 }}>
            <span aria-hidden="true" style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 2, background: 'var(--chart-navy)', marginRight: 8 }} />
            <strong>Realised cost</strong> <span className="muted">— what execution actually consumed</span>
          </dt>
          <dd className="num" style={{ margin: 0, fontWeight: 650, flex: 'none' }}>{fmt(realisedGwei)}</dd>
        </div>
        <div className="row-flex" style={{ justifyContent: 'space-between', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
          <dt style={{ fontSize: 13.5, flex: '1 1 180px', minWidth: 0 }}>
            <span aria-hidden="true" style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 2, background: 'var(--bg-subtle)', border: '1px solid var(--border-strong)', marginRight: 8 }} />
            <strong>Unspent reserve</strong> <span className="muted">— reserved headroom returned, not spent</span>
          </dt>
          <dd className="num" style={{ margin: 0, fontWeight: 650, flex: 'none' }}>{fmt(unspentGwei)}</dd>
        </div>
        <div
          className="row-flex"
          style={{ justifyContent: 'space-between', alignItems: 'baseline', gap: 12, flexWrap: 'wrap', borderTop: '1px solid var(--border)', paddingTop: 10 }}
        >
          <dt style={{ fontSize: 13.5, flex: '1 1 180px', minWidth: 0 }}>
            <strong>Settled total</strong> <span className="muted">— {settledOps} settled operations</span>
          </dt>
          <dd className="num" style={{ margin: 0, fontWeight: 700, fontSize: 15 }}>{fmt(total)}</dd>
        </div>
      </dl>
      <p className="muted num" style={{ fontSize: 12.5, margin: '12px 0 0' }}>
        {realisedGwei.toLocaleString('en-US')} + {unspentGwei.toLocaleString('en-US')} ={' '}
        {total.toLocaleString('en-US')} Gwei — reconciles exactly (computed from the values above).
      </p>
    </div>
  );
}

/* ---------------- chart provenance strip ---------------- */

/**
 * One-line provenance under every chart: LIVE / HISTORICAL / DEMO /
 * UNAVAILABLE, then source, period and timestamp. A chart without
 * this strip is making a claim the reader cannot place in time.
 */
export function ChartMeta({
  mode,
  source,
  period,
  timestamp,
}: {
  mode: 'LIVE' | 'HISTORICAL' | 'DEMO' | 'UNAVAILABLE';
  source: string;
  period: string;
  timestamp: string;
}) {
  const tone = mode === 'LIVE' ? 'success' : mode === 'DEMO' ? 'demo' : mode === 'UNAVAILABLE' ? 'warning' : 'neutral';
  return (
    <p
      className="muted"
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: '4px 10px',
        alignItems: 'center',
        fontSize: 12,
        margin: '14px 0 0',
        paddingTop: 10,
        borderTop: '1px solid var(--border)',
      }}
    >
      <Badge tone={tone}>{mode}</Badge>
      <span><strong style={{ color: 'var(--text-secondary)' }}>Source</strong> {source}</span>
      <span aria-hidden="true">·</span>
      <span><strong style={{ color: 'var(--text-secondary)' }}>Period</strong> {period}</span>
      <span aria-hidden="true">·</span>
      <span><strong style={{ color: 'var(--text-secondary)' }}>As of</strong> {timestamp}</span>
    </p>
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
