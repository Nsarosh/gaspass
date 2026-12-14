/** Screen — Policy Optimizer (FEATURE 1).
 *
 * Off-chain, advisory only. Reads the current policy, budget, quota and
 * utilization series through the adapter seam and runs the pure engine
 * (src/policyOptimizer/engine.ts) over them. It NEVER changes a policy:
 * there is no write path, no wallet, no contract call anywhere on this
 * page. "Apply" opens an explicit confirmation dialog stating that
 * applying only saves a LOCAL DRAFT (localStorage) — no on-chain write
 * happens — and "Reject" discards the recommendations. Both actions
 * only ever touch local draft state.
 *
 * Measured vs estimate: every number is labelled. Current policy values,
 * budget totals and utilization aggregates are MEASURED (adapter reads);
 * 30-day projections, runway and every recommended cap are ESTIMATES
 * derived from the observed run-rate. In live mode the utilization
 * series has no source (no indexer), so projections and run-rate
 * recommendations are withheld with an explicit reason — never invented.
 * In demo mode all inputs are DEMO sample data and the projections are
 * estimates from that sample data, labelled as such. */
import { useMemo, useState } from 'react';
import { NoQueryError, useLoad } from '../hooks';
import { formatWei } from '../format';
import { analyzePolicy } from '../policyOptimizer/engine';
import { parseSavedDraft, type SavedDraft } from '../policyOptimizer/draft';
import {
  Badge, Card, CardHead, ConfirmDialog, CopyButton, EmptyState, ErrorCard,
  ProgressBar, SkeletonCard, Tooltip, useToast,
} from '../components/ui';
import { BudgetDonut, SpendBars, phrs } from '../components/charts';
import { ProvenanceLine } from '../components/TrustStatus';
import type { Provenance } from '../trust';
import type { ScreenProps } from './common';

const DRAFT_KEY = 'gaspass.optimizerDraft.v1';

function loadDraft(): SavedDraft | null {
  try {
    // Shape-validated parse (8.5.84, S3): malformed stored drafts are
    // discarded instead of crashing the screen.
    return parseSavedDraft(localStorage.getItem(DRAFT_KEY));
  } catch {
    return null;
  }
}

export function PolicyOptimizer({ adapter, query, refreshTick }: ScreenProps) {
  const { push } = useToast();
  const policy = useLoad(
    () => (query.policyId ? adapter.getPolicy(query.policyId) : Promise.reject(new NoQueryError('Enter a valid policy ID above.'))),
    [adapter, query.policyId, refreshTick],
  );
  const budget = useLoad(
    () =>
      query.policyId && query.user
        ? adapter.getBudget(query.policyId, query.user)
        : Promise.reject(new NoQueryError('Enter a valid policy ID and user address above.')),
    [adapter, query.policyId, query.user, refreshTick],
  );
  const quota = useLoad(
    () =>
      query.policyId && query.user
        ? adapter.getQuota(query.policyId, query.user)
        : Promise.reject(new NoQueryError('Enter a valid policy ID and user address above.')),
    [adapter, query.policyId, query.user, refreshTick],
  );
  const series = useLoad(
    () => (query.policyId ? adapter.getUtilizationSeries(query.policyId) : Promise.reject(new NoQueryError('Enter a valid policy ID above.'))),
    [adapter, query.policyId, refreshTick],
  );

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [recSort, setRecSort] = useState<'tighten-first' | 'field'>('tighten-first');
  const measuredProv: Provenance =
    adapter.source === 'demo'
      ? { kind: 'demo', detail: 'sample inputs — estimates below derive from sample data' }
      : { kind: 'onchain', detail: 'policy/budget/quota reads this refresh' };
  const estimateProv: Provenance = { kind: 'estimate', detail: 'run-rate derivation — not a measurement' };
  const [savedDraft, setSavedDraft] = useState<SavedDraft | null>(() => loadDraft());
  // Rejection is per inspected policy + environment (bughunt S2):
  // rejecting policy A's recommendations must not disable Apply for
  // policy B with a false "Rejected" note.
  const ctxKey = `${adapter.source}:${query.policyId ?? ''}:${query.user ?? ''}`;
  const [rejectedKey, setRejectedKey] = useState<string | null>(null);
  const rejected = rejectedKey === ctxKey;
  const setRejected = (v: boolean) => setRejectedKey(v ? ctxKey : null);

  const analysis = useMemo(() => {
    if (!policy.data || !budget.data || !quota.data || !series.data) return null;
    const items = series.data.unavailableReason ? null : series.data.items;
    return analyzePolicy({
      policy: policy.data.policy,
      budget: budget.data,
      quota: quota.data,
      series: items,
      seriesSource: adapter.source,
      seriesUnavailableReason: series.data.unavailableReason,
    });
  }, [policy.data, budget.data, quota.data, series.data, adapter.source]);

  const loading = policy.loading || budget.loading || quota.loading || series.loading;
  const firstError = policy.error ?? budget.error ?? quota.error ?? series.error;
  const reloadAll = () => {
    policy.reload();
    budget.reload();
    quota.reload();
    series.reload();
  };

  const tightening = analysis?.recommendations.filter((r) => r.change === 'tighten') ?? [];

  const saveDraft = () => {
    if (!analysis || !query.policyId) return;
    const draft: SavedDraft = {
      savedAt: new Date().toISOString(),
      policyId: query.policyId,
      source: adapter.source,
      recommendations: tightening.map((r) => ({ field: r.field, from: r.currentLabel, to: r.recommendedLabel })),
    };
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    } catch {
      push('error', 'Draft could not be saved locally (storage unavailable). Nothing was written on-chain.');
      return;
    }
    setSavedDraft(draft);
    setRejected(false);
    push('success', 'Draft saved locally only — no on-chain write was made. Apply it from the sponsor wallet to change the policy.');
  };

  const rejectAll = () => {
    try {
      localStorage.removeItem(DRAFT_KEY);
    } catch {
      /* storage unavailable — the in-memory state is still cleared below */
    }
    setSavedDraft(null);
    setRejected(true);
    push('info', 'Recommendations rejected — nothing changed, no draft saved.');
  };

  const utilBp = analysis?.projections?.budgetUtilizationBp ?? null;
  const utilPct = utilBp === null ? null : utilBp / 100;

  return (
    <div className="route-screen">
      <div className="page-head">
        <h1>Policy Optimizer</h1>
        <p>Safer quotas from measured usage — recommendations only, never automatic changes.</p>
      </div>

      {adapter.source === 'demo' ? (
        <div className="banner demo" role="note">
          <span>
            <strong>DEMO DATA.</strong> Every input below is fixed sample data, so the
            recommendations and projections are estimates from sample data — not live chain
            measurements. Switch to live mode in Settings to analyze a real policy.
          </span>
        </div>
      ) : (
        <div className="banner info" role="note">
          <span>
            <strong>LIVE READS.</strong> Policy, budget and quota are read live from the
            configured contracts (measured). Utilization history is unavailable in live mode
            (no indexer), so run-rate projections and recommendations are withheld rather
            than estimated from nothing.
          </span>
        </div>
      )}

      {loading ? (
        <SkeletonCard />
      ) : firstError ? (
        <ErrorCard error={firstError} onRetry={reloadAll} />
      ) : analysis && policy.data && budget.data && quota.data ? (
        <>
          {/* ---- headline: measured utilization + estimated runway ------ */}
          <div className="kv-grid" role="group" aria-label="Optimizer headline figures">
            <div className="kv-cell">
              <div className="kv-label">Budget used (measured)</div>
              <div className="kv-value num">{utilPct === null ? 'Unlimited' : `${utilPct.toFixed(2)}%`}</div>
              <div className="kv-sub">{formatWei(budget.data.spent)} of {budget.data.unlimited ? 'unlimited' : formatWei(budget.data.total)} spent</div>
              <ProvenanceLine provenance={measuredProv} />
            </div>
            <div className="kv-cell">
              <div className="kv-label">Budget runway (estimate)</div>
              <div className="kv-value num">{analysis.projections?.runwayDays === null || analysis.projections?.runwayDays === undefined ? '—' : `${analysis.projections.runwayDays} days`}</div>
              <div className="kv-sub">Available budget ÷ mean daily spend, 30-day horizon</div>
              <ProvenanceLine provenance={analysis.projections ? estimateProv : { kind: 'unavailable', reason: 'no utilization history (no indexer)' }} />
            </div>
            <div className="kv-cell">
              <div className="kv-label">Avg daily spend (measured)</div>
              <div className="kv-value num">{analysis.projections ? formatWei(analysis.projections.meanDailySpendWei) : 'Unavailable'}</div>
              <div className="kv-sub">{analysis.projections ? `${analysis.projections.days}-day mean` : 'No utilization history (no indexer)'}</div>
              <ProvenanceLine provenance={analysis.projections ? measuredProv : { kind: 'unavailable', reason: 'no utilization history (no indexer)' }} />
            </div>
            <div className="kv-cell">
              <div className="kv-label">Mean cost / tx (measured)</div>
              <div className="kv-value num">{analysis.projections?.meanCostPerTxWei === null || analysis.projections?.meanCostPerTxWei === undefined ? '—' : formatWei(analysis.projections.meanCostPerTxWei)}</div>
              <div className="kv-sub">Total spend ÷ included transactions</div>
              <ProvenanceLine provenance={analysis.projections ? measuredProv : { kind: 'unavailable', reason: 'no utilization history (no indexer)' }} />
            </div>
          </div>

          {/* ---- current vs recommended ---------------------------------- */}
          <Card className="section-gap">
            <CardHead
              title="Current policy vs recommended policy"
              sub="Recommendations only tighten caps — nothing is loosened, nothing is applied automatically"
              right={<Badge tone={analysis.hasTightening ? 'warning' : 'success'}>{analysis.hasTightening ? `${tightening.length} tightening recommendation${tightening.length === 1 ? '' : 's'}` : 'No tightening needed'}</Badge>}
            />
            <div className="field" style={{ maxWidth: 260, marginBottom: 10 }}>
              <select className="input" value={recSort} onChange={(e) => setRecSort(e.target.value as typeof recSort)} aria-label="Sort recommendations">
                <option value="tighten-first">Sort: tightening first</option>
                <option value="field">Sort: field name</option>
              </select>
            </div>
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th scope="col">Field</th>
                    <th scope="col" style={{ textAlign: 'right' }}>Current <span className="muted">(measured)</span></th>
                    <th scope="col" style={{ textAlign: 'right' }}>Recommended <span className="muted">(estimate)</span></th>
                    <th scope="col">Change</th>
                    <th scope="col">Why — explainable basis</th>
                  </tr>
                </thead>
                <tbody>
                  {[...analysis.recommendations]
                    .sort((a, b) =>
                      recSort === 'field'
                        ? a.field.localeCompare(b.field)
                        : (a.change === 'tighten' ? 0 : 1) - (b.change === 'tighten' ? 0 : 1) || a.field.localeCompare(b.field),
                    )
                    .map((r) => (
                    <tr key={r.field}>
                      <td><strong>{r.label}</strong><br /><span className="mono muted">{r.field}</span></td>
                      <td className="num" style={{ textAlign: 'right' }}>{r.currentLabel}</td>
                      <td className="num" style={{ textAlign: 'right' }}>{r.recommendedRaw !== null ? <strong>{r.recommendedLabel}</strong> : r.recommendedLabel}</td>
                      <td>
                        {r.change === 'tighten' ? <Badge tone="warning">Tighten</Badge> : <Badge tone="neutral">No change</Badge>}
                      </td>
                      <td style={{ minWidth: 260 }}>{r.why}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="muted" style={{ fontSize: 12, marginTop: 10 }}>
              Basis: current values are read from the policy (measured); recommended values are
              derived from the observed run-rate (estimate). The engine never loosens a cap, and
              the recommended sponsor budget never drops below spent + reserved quota.
            </p>
            <ProvenanceLine provenance={measuredProv} />
            <ProvenanceLine provenance={estimateProv} />
          </Card>

          {/* ---- projections --------------------------------------------- */}
          <div className="grid cols-2 section-gap">
            <Card>
              <CardHead
                title="Budget utilization projection"
                sub={analysis.seriesAvailable ? 'Measured spend vs 30-day run-rate projection (estimate)' : 'Projection unavailable — no utilization history'}
              />
              {analysis.projections && !budget.data.unlimited ? (
                <>
                  <div style={{ display: 'flex', gap: 18, alignItems: 'center', flexWrap: 'wrap' }}>
                    <BudgetDonut total={budget.data.total} spent={budget.data.spent} provenance={measuredProv} />
                    <div style={{ flex: 1, minWidth: 200 }}>
                      <dl className="kv">
                        <dt>Spent (measured)</dt><dd className="num">{formatWei(budget.data.spent)}</dd>
                        <dt>Available (measured)</dt><dd className="num">{formatWei(budget.data.available)}</dd>
                        <dt>Projected +30d (estimate)</dt><dd className="num">{formatWei(analysis.projections.projected30dSpendWei)}</dd>
                        <dt>Projected utilization (estimate)</dt>
                        <dd className="num">
                          {analysis.projections.projectedBudgetUtilizationBp === null
                            ? '—'
                            : `${(analysis.projections.projectedBudgetUtilizationBp / 100).toFixed(2)}%`}
                        </dd>
                        <dt>Projected tx, +30d (estimate)</dt><dd className="num">{analysis.projections.projected30dTx}</dd>
                      </dl>
                    </div>
                  </div>
                  <div style={{ marginTop: 14 }}>
                    <div className="stat-label" style={{ marginBottom: 6 }}>Projected budget use after 30 days (estimate)</div>
                    <ProgressBar
                      value={analysis.projections.projectedBudgetUtilizationBp === null ? 0 : analysis.projections.projectedBudgetUtilizationBp / 100}
                      tone={
                        (analysis.projections.projectedBudgetUtilizationBp ?? 0) >= 9000
                          ? 'danger'
                          : (analysis.projections.projectedBudgetUtilizationBp ?? 0) >= 7000
                            ? 'warning'
                            : 'success'
                      }
                    />
                  </div>
                </>
              ) : (
                <EmptyState
                  title="No utilization projection available"
                  body={analysis.seriesNote}
                />
              )}
              <p className="muted" style={{ fontSize: 12, marginTop: 10 }}>{analysis.seriesNote}</p>
            </Card>

            <Card>
              <CardHead
                title="Daily spend — measured vs projection"
                sub={analysis.seriesAvailable ? 'Measured daily spend (bars); 30-day total is an estimate' : 'No daily series available in live mode'}
              />
              {series.data && !series.data.unavailableReason && analysis.projections ? (
                <>
                  <SpendBars
                    provenance={measuredProv}
                    points={series.data.items.map((p) => ({
                      label: p.date,
                      value: phrs(p.spentWei),
                      txCount: p.txCount,
                      secondary: p.rejectedCount,
                    }))}
                  />
                  <div className="chart-legend" style={{ marginTop: 10 }}>
                    <span><i style={{ background: 'var(--chart-blue)' }} />Daily spend, measured (PHRS)</span>
                    <span>Projected next 30 days (estimate): {formatWei(analysis.projections.projected30dSpendWei)}</span>
                  </div>
                </>
              ) : (
                <EmptyState
                  title="No daily spend series available"
                  body={series.data?.unavailableReason ?? analysis.seriesNote}
                />
              )}
            </Card>
          </div>

          {/* ---- risk indicators ------------------------------------------ */}
          <Card className="section-gap">
            <CardHead
              title="Risk indicators"
              sub="Each indicator states whether it rests on measured data or on an estimate"
              right={<Tooltip text="Thresholds: budget ≥90% spent or runway <7 days is high; ≥70% spent, runway <30 days, or rejection rate ≥10% is medium. Thresholds are dashboard heuristics, not on-chain rules." />}
            />
            <ul className="list-plain">
              {analysis.risks.map((r, i) => (
                <li key={i}>
                  <Badge tone={r.level === 'high' ? 'danger' : r.level === 'medium' ? 'warning' : r.level === 'low' ? 'success' : 'info'}>
                    {r.level.toUpperCase()}
                  </Badge>{' '}
                  <strong>{r.title}</strong>{' '}
                  <Badge tone={r.basis === 'measured' ? 'brand' : 'demo'}>{r.basis === 'measured' ? 'MEASURED' : 'ESTIMATE'}</Badge>
                  <div className="secondary" style={{ fontSize: 13, marginTop: 4 }}>{r.detail}</div>
                </li>
              ))}
            </ul>
          </Card>

          {/* ---- apply / reject (never auto-apply) ------------------------ */}
          <Card className="section-gap">
            <CardHead
              title="Apply or reject"
              sub="The optimizer never changes a policy on its own — you decide, and applying here is a local draft only"
            />
            <p className="secondary" style={{ fontSize: 13.5 }}>
              Applying saves these recommendations as a <strong>local draft</strong> in this
              browser (localStorage). It does <strong>not</strong> write to the registry, does{' '}
              <strong>not</strong> change the on-chain policy, and needs no wallet — the
              dashboard is read-only. To change the policy for real, take the draft to the
              sponsor wallet and submit the registry update there (tightening takes effect
              immediately; loosening requires re-activation semantics, ARCHITECTURE.md §3.1).
            </p>
            <div className="row-flex" style={{ marginTop: 14 }}>
              <button
                type="button"
                className="btn primary"
                disabled={!analysis.hasTightening || rejected}
                onClick={() => setConfirmOpen(true)}
                title={analysis.hasTightening ? 'Save the recommendations as a local draft (no on-chain write)' : 'No tightening recommendations to apply'}
              >
                Apply recommendations
              </button>
              <button type="button" className="btn" onClick={rejectAll}>
                Reject recommendations
              </button>
              {savedDraft ? (
                <CopyButton value={JSON.stringify(savedDraft, null, 2)} label="Copy saved draft JSON" />
              ) : null}
            </div>
            {rejected ? (
              <p className="muted" style={{ fontSize: 12.5, marginTop: 10 }}>
                Rejected — nothing changed and no draft was saved. The recommendations above
                remain visible for reference only.
              </p>
            ) : null}
            {savedDraft ? (
              <div className="divider" />
            ) : null}
            {savedDraft ? (
              <div>
                <h2 style={{ fontSize: 13, marginBottom: 8 }}>
                  Saved local draft{' '}
                  <Badge tone={savedDraft.source === 'demo' ? 'demo' : 'warning'}>
                    {savedDraft.source === 'demo'
                      ? 'DEMO-DERIVED DRAFT — NOT ON-CHAIN'
                      : savedDraft.source === 'live'
                        ? 'LIVE-READS DRAFT — NOT ON-CHAIN'
                        : 'LOCAL DRAFT (SOURCE UNRECORDED) — NOT ON-CHAIN'}
                  </Badge>
                </h2>
                <p className="secondary" style={{ fontSize: 13 }}>
                  Saved {new Date(savedDraft.savedAt).toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC')} for
                  policy <span className="mono">{savedDraft.policyId.slice(0, 10)}…{savedDraft.policyId.slice(-6)}</span>{' '}
                  from {savedDraft.source === 'demo' ? 'DEMO sample data' : savedDraft.source === 'live' ? 'live reads' : 'an unrecorded source (older draft)'}.
                  The on-chain policy is unchanged.
                </p>
                <div className="table-wrap" style={{ marginTop: 8 }}>
                  <table className="data" style={{ minWidth: 0 }}>
                    <thead><tr><th scope="col">Field</th><th scope="col" className="num-right">Current</th><th scope="col" className="num-right">Draft</th></tr></thead>
                    <tbody>
                      {savedDraft.recommendations.map((d) => (
                        <tr key={d.field}>
                          <td className="mono">{d.field}</td>
                          <td className="num">{d.from}</td>
                          <td className="num"><strong>{d.to}</strong></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}
          </Card>

          <ConfirmDialog
            open={confirmOpen}
            title="Save recommendations as a local draft?"
            body={
              <>
                This saves the {tightening.length} tightening recommendation
                {tightening.length === 1 ? '' : 's'} as a <strong>draft in this browser only</strong>{' '}
                (localStorage). It does <strong>not</strong> write to the registry, does{' '}
                <strong>not</strong> change the on-chain policy, and connects no wallet — this
                dashboard is read-only. The draft is a starting point for the sponsor to
                review and submit from their wallet. Current on-chain values stay exactly as
                they are until that separate, wallet-signed step happens.
              </>
            }
            confirmLabel="Save local draft"
            cancelLabel="Cancel"
            onConfirm={() => {
              setConfirmOpen(false);
              saveDraft();
            }}
            onCancel={() => setConfirmOpen(false)}
          />
        </>
      ) : null}

      {/* footer note: data provenance, always visible */}
      <p className="muted" style={{ fontSize: 12, marginTop: 16 }}>
        Method: mean daily spend and mean cost per tx are measured over the available utilization
        days; 30-day projections multiply the mean by 30 (estimate); recommended caps are 2.00x
        mean cost per tx, 1.25x the busiest observed day, 2.00x cumulative user spend, and
        spent + 30-day projection with 10% headroom for the budget — each only when it tightens
        the current cap, and each spend cap is capped at the sponsor budget when the budget is
        finite. Gas price is not measured, so maxGasPerTx is never changed here.
        Full method: docs/ARCHITECTURE.md §8.
      </p>
    </div>
  );
}
