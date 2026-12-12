/** Screen — Overview (Phase 8.5.79, brief §3).
 *
 * Comprehensive operational dashboard. Every metric comes from a real
 * source and says which one:
 * - Budget / quota / paymaster / policy: on-chain reads via the
 *   adapter (live) or labelled DEMO values (demo).
 * - Operations, success rate, gas totals: the transaction list when
 *   the adapter has one (demo). In live mode the list is unavailable
 *   (no indexer) — the counts fall back to the five VERIFIED live
 *   UserOps (op1 failed, op2 + op3 + op4 + op5 included; dated 2026-12-11/12) from
 *   `src/data/liveEvidence.ts` (S2's live-evidence base), labelled "Verified record", and
 *   anything beyond those five is "unavailable" here, never extrapolated.
 *   The browser-local detector feed runs only on Sponsor/AI Intelligence;
 *   this screen's monitor figures are the dated snapshot.
 * - Average gas per operation: demo rows only (validation + postOp
 *   gas). Live: not available — the gas split is not observable from
 *   EntryPoint logs, and the live records carry costs (gwei), not gas.
 * - "Active policies": the dashboard inspects ONE policy per query,
 *   so the metric is the queried policy's state, with the note that
 *   no registry-wide count exists (no indexer).
 * - Daily gas consumption and gas savings have NO source at all:
 *   the utilization series records PHRS spent and tx counts, not gas,
 *   and there is no unsponsored baseline to compare against. Both
 *   render honest empty states, never invented series.
 * - I1 status is the adapter's computed residue (expectedDeposit vs
 *   EntryPoint deposit), never a hardcoded PASS.
 * - Streams are OFF live: the stream panel reports the adapter's
 *   stream mode (disabled when nothing is linked), never a live stream.
 * - Security status is NEVER "Protected" while the state is unknown
 *   (demo / unverified / disconnected all render UNKNOWN).
 */
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { NoQueryError, useLoad } from '../hooks';
import { exactValueTitle, formatCount, formatWei, formatWeiShort } from '../format';
import {
  Badge, Card, CardHead, ChartCard, EmptyState, ErrorCard, MetricCard,
  ProgressBar, SegmentedControl, SkeletonCard, type SourceKind,
} from '../components/ui';
import { BudgetDonut, SpendBars, phrs } from '../components/charts';
import { CountBars, DistributionBar } from '../components/overviewCharts';
import { CompositionLegend, CompositionStrip, OutcomeTicks, ShareBar } from '../components/dataviz';
import {
  LIVE_EVIDENCE_SOURCE, LIVE_OPS, accountingTotals, formatGwei, formatGweiAsPhrs,
  formatWeiExact, gweiToWei, opAccounting, verifyLiveEvidence,
} from '../data/liveEvidence';
import { CONTRACT_SIZES } from '../data/proofEvidence';
import { JUDGE_STEPS } from '../judgePath';
import { derivePosture, snapshotPosture, VERIFIED_DEPLOYMENT_RECORD } from '../trust';
import { UNLIMITED } from '../adapter';
import { PostureBlock, ProvenanceLine, TrustStatePill } from '../components/TrustStatus';
import { GUIDE_SHOW_EVENT } from '../onboarding';
import { FirstScreenProof } from '../components/FirstScreenProof';
import { JudgeChecklist } from '../components/JudgeChecklist';
import { computeRunway, recordedBurnSamplesWei, recordedDeposits } from '../runway';
import type { ScreenProps } from './common';

/* Round 8 S3: judge narrative + architecture diagram + FAQ search are
 * a lazy chunk — the FAQ/diagram data must not weigh down first paint
 * of the proof strip above them. */
const JudgeNarrative = lazy(() =>
  import('../components/JudgeGuide').then((m) => ({ default: m.JudgeNarrative })),
);
const ArchitectureDiagram = lazy(() =>
  import('../components/JudgeGuide').then((m) => ({ default: m.ArchitectureDiagram })),
);
const FaqSearch = lazy(() =>
  import('../components/JudgeGuide').then((m) => ({ default: m.FaqSearch })),
);
/* Runway planner is its own chunk: interactive, but the proof strip
 * above it must paint first. */
const RunwayPlanner = lazy(() =>
  import('../components/RunwayPlanner').then((m) => ({ default: m.RunwayPlanner })),
);

/** In-page jump without touching the hash (hash is the router here,
 *  so an anchor href would route to the 404 screen). Focus moves to
 *  the target so keyboard / screen-reader users land where sighted
 *  users scroll. */
function jumpTo(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  el.focus({ preventScroll: true });
}

type Range = '7' | '14';

export function Overview({ adapter, query, refreshTick }: ScreenProps) {
  const demo = adapter.source === 'demo';
  const [range, setRange] = useState<Range>('14');
  const [activityRange, setActivityRange] = useState<Range>('14');

  const budget = useLoad(
    () =>
      query.policyId && query.user
        ? adapter.getBudget(query.policyId, query.user)
        : Promise.reject(new NoQueryError('Enter a valid policy ID and user address above.')),
    [adapter, query.policyId, query.user, refreshTick],
  );
  const policy = useLoad(
    () =>
      query.policyId
        ? adapter.getPolicy(query.policyId)
        : Promise.reject(new NoQueryError('Enter a valid policy ID above.')),
    [adapter, query.policyId, refreshTick],
  );
  const paymaster = useLoad(() => adapter.getPaymasterInfo(), [adapter, refreshTick]);
  const quota = useLoad(
    () =>
      query.policyId && query.user
        ? adapter.getQuota(query.policyId, query.user)
        : Promise.reject(new NoQueryError('Enter a valid policy ID and user address above.')),
    [adapter, query.policyId, query.user, refreshTick],
  );
  const events = useLoad(
    () =>
      query.policyId
        ? adapter.listSecurityEvents(query.policyId)
        : Promise.reject(new NoQueryError('Enter a valid policy ID above.')),
    [adapter, query.policyId, refreshTick],
  );
  const series = useLoad(
    () =>
      query.policyId
        ? adapter.getUtilizationSeries(query.policyId)
        : Promise.reject(new NoQueryError('Enter a valid policy ID above.')),
    [adapter, query.policyId, refreshTick],
  );
  const txs = useLoad(
    () =>
      query.policyId
        ? adapter.listTransactions(query.policyId)
        : Promise.reject(new NoQueryError('Enter a valid policy ID above.')),
    [adapter, query.policyId, refreshTick],
  );
  const intel = useLoad(
    () =>
      query.policyId && query.user
        ? adapter.getSponsorIntelligence(query.policyId, query.user)
        : Promise.reject(new NoQueryError('Enter a valid policy ID and user address above.')),
    [adapter, query.policyId, query.user, refreshTick],
  );
  const verification = useLoad(() => adapter.getVerification(), [adapter, refreshTick]);
  const connection = useLoad(() => adapter.getConnection(), [adapter, refreshTick]);
  const defender = useLoad(() => adapter.getDefenderStatus(), [adapter, refreshTick]);

  /* ---- operations: adapter list when available, else the verified live record ---- */
  const ops = useMemo(() => {
    if (txs.data && !txs.data.unavailableReason) {
      const items = txs.data.items;
      const included = items.filter((t) => t.status === 'included');
      const failed = items.filter((t) => t.status !== 'included');
      const gasRows = included.filter((t) => t.validationGas !== null && t.postOpGas !== null);
      const totalGas = gasRows.reduce((s, t) => s + (t.validationGas ?? 0n) + (t.postOpGas ?? 0n), 0n);
      return {
        total: items.length,
        included: included.length,
        failed: failed.length,
        rejectedPreflight: items.filter((t) => t.status === 'rejected-preflight').length,
        rejectedOnchain: items.filter((t) => t.status === 'rejected-onchain' || t.status === 'reverted').length,
        failedBundle: 0,
        successRate: items.length > 0 ? (included.length / items.length) * 100 : null,
        totalGas: gasRows.length > 0 ? totalGas : null,
        avgGas: gasRows.length > 0 ? totalGas / BigInt(gasRows.length) : null,
        gasRows: gasRows.length,
        source: 'demo' as SourceKind,
        note: 'In the available history window (demo sample rows).',
      };
    }
    if (!demo && txs.data?.unavailableReason) {
      // Live: no indexer — the only history is the verified live record.
      const settled = LIVE_OPS.filter((o) => o.uoe !== null && o.uoe.success);
      return {
        total: LIVE_OPS.length,
        included: settled.length,
        failed: LIVE_OPS.length - settled.length,
        rejectedPreflight: 0,
        // N8: op1 was not rejected — its bundle tx reverted (AA95 out of
        // gas) before validation completed; no UserOperationEvent exists.
        rejectedOnchain: 0,
        failedBundle: LIVE_OPS.length - settled.length,
        successRate: (settled.length / LIVE_OPS.length) * 100,
        totalGas: null,
        avgGas: null,
        gasRows: 0,
        source: 'record' as SourceKind,
        note: 'Known live UserOps only (op1–op5; op4/op5 real target calls via direct handleOps, bundler unproven). No indexer — anything beyond these five is unavailable, not zero.',
      };
    }
    return null;
  }, [txs.data, demo]);

  // 8.5.84 (S3): unavailable history (live, no indexer) is UNKNOWN,
  // never 0 — the operational-posture card previously rendered
  // "0 request(s)" rejected in live mode from the empty unavailable
  // list, while the stat card above it correctly showed unavailable.
  const rejectedCount = useMemo(() => {
    if (!events.data || events.data.unavailableReason) return null;
    return events.data.items.filter((e) => e.kind === 'rejection').length;
  }, [events.data]);
  const criticalCount = useMemo(() => {
    if (!events.data || events.data.unavailableReason) return null;
    return events.data.items.filter((e) => e.severity === 'critical').length;
  }, [events.data]);

  // Shared trust model (8.5.83): current posture and the historical
  // monitor snapshot are separate axes — never one merged verdict, and
  // HEALTHY is impossible while demo/disconnected/unverified/unread.
  const posture = useMemo(
    () =>
      derivePosture({
        source: demo ? 'demo' : 'live',
        connection: connection.data ?? null,
        verification: verification.data ?? null,
        paymasterLive: paymaster.data ? paymaster.data.isLive && !paymaster.data.paused : null,
        defenderTripped: defender.data
          ? defender.data.circuitBreakerTripped || defender.data.halted
          : null,
        // Read completed with null data = no defender configured
        // (known-absent), distinct from unread (8.5.84, S3).
        defenderAbsent:
          !demo && !defender.loading && !defender.error && defender.data === null,
      }),
    [demo, connection.data, verification.data, paymaster.data, defender.data, defender.loading, defender.error],
  );
  const snapshot = useMemo(() => snapshotPosture(), [refreshTick]);

  const utilizationPct = useMemo(() => {
    if (!budget.data || budget.data.unlimited || budget.data.total === 0n) return null;
    return Number((budget.data.spent * 10000n) / budget.data.total) / 100;
  }, [budget.data]);

  /* Budget composition for the hero strip: spent + reserved (queried
     user) + available = the stated total by construction. Null when
     unlimited/unread or the reservation is UNLIMITED (no honest
     proportion exists then). */
  const budgetSegments = useMemo(() => {
    const b = budget.data;
    if (!b || b.unlimited || b.total === 0n || b.reservedForQueriedUser === UNLIMITED) return null;
    const seg = (label: string, value: bigint, color: string) => ({
      label,
      value: phrs(value),
      color,
      detail: `${formatWeiShort(value)} · ${(Number((value * 10000n) / b.total) / 100).toFixed(1)}%`,
    });
    return [
      seg('Spent', b.spent, 'var(--text-secondary)'),
      seg('Reserved', b.reservedForQueriedUser, 'var(--warning)'),
      seg('Available', b.available, 'var(--success)'),
    ];
  }, [budget.data]);

  const seriesPoints = useMemo(() => {
    const items = series.data?.items ?? [];
    const n = range === '7' ? 7 : 14;
    return items.slice(-n);
  }, [series.data, range]);
  const activityPoints = useMemo(() => {
    const items = series.data?.items ?? [];
    const n = activityRange === '7' ? 7 : 14;
    return items.slice(-n);
  }, [series.data, activityRange]);

  const eventCount = useMemo(() => {
    if (!events.data || events.data.unavailableReason) return null;
    return events.data.items.length;
  }, [events.data]);

  const allocRows = useMemo(() => {
    const b = budget.data;
    if (!b || b.unlimited || b.total === 0n) return null;
    const rows = [
      { label: 'Spent', value: b.spent, color: 'var(--text-secondary)' },
      { label: 'Reserved (queried user)', value: b.reservedForQueriedUser, color: 'var(--warning)' },
      { label: 'Available (queried user)', value: b.available, color: 'var(--success)' },
    ] as const;
    return rows.map((row) => ({
      ...row,
      // Reserved can be UNLIMITED against a finite budget (unlimited
      // base quota): a percentage is then meaningless and the raw
      // computation yields Infinity% (8.5.84, S3). Null renders as —.
      pct:
        row.value === UNLIMITED
          ? null
          : Number((row.value * 10000n) / b.total) / 100,
    }));
  }, [budget.data]);

  const liveTotals = useMemo(() => accountingTotals(), []);
  const maxSettledGwei = useMemo(
    () => Math.max(0, ...LIVE_OPS.map((op) => Number(opAccounting(op)?.settledGwei ?? 0n))),
    [],
  );
  const liveFailures = useMemo(() => verifyLiveEvidence(), []);

  /* Premium executive ledger derivations: every cell names its source
     in its sub-line; unread values render UNKNOWN, never zero. */
  const includedLive = LIVE_OPS.filter((o) => o.uoe !== null && o.uoe.success).length;
  const runwayDeposit = !demo
    ? paymaster.data?.deposit ?? null
    : recordedDeposits().find((d) => d.topology === 'unit')?.depositWei ?? null;
  const runway = computeRunway(runwayDeposit, recordedBurnSamplesWei());
  const checklistRef = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const open = () => { if (checklistRef.current) checklistRef.current.open = true; };
    window.addEventListener(GUIDE_SHOW_EVENT, open);
    return () => window.removeEventListener(GUIDE_SHOW_EVENT, open);
  }, []);

  const loading = budget.loading || policy.loading || paymaster.loading;
  const loadError = budget.error ?? policy.error ?? paymaster.error;
  const src: SourceKind = demo ? 'demo' : 'onchain';

  return (
    <div className="premium-overview cinematic-overview">
      {/* Cinematic editorial hero: the wordmark-scale headline and the
          computed current verdict carry the first screen; every figure
          below still names its own source. The verdict word is the
          shared posture model — UNKNOWN while unread/demo, never a
          decorative HEALTHY. */}
      <div className="page-head premium-page-head editorial-section inverse-panel top1-hero">
        <div className="editorial-grid">
          <div>
            <p className="editorial-eyebrow"> GasPass · Pharos Atlantic · Read only inspection</p>
            <p
              className="display-title"
              aria-hidden="true"
              style={{ fontSize: 'clamp(2.1rem, 4vw, 3.4rem)', lineHeight: 0.95, letterSpacing: '-0.035em', textTransform: 'uppercase', margin: '0.12em 0 0.08em', whiteSpace: 'nowrap' }}
            >
              GasPass
            </p>
            <h1>Overview</h1>
            <p><strong>What:</strong> ERC-4337 gas-sponsorship infrastructure — a paymaster sponsors UserOperation gas under per-policy budgets, quotas and reservations, so users transact without holding gas money.</p>
            <p><strong>Why the model matters:</strong> the sponsor&rsquo;s worst case is bounded <em>before</em> execution by caps and reservations, not discovered after; settlement then reconciles to the wei (I1 below) — without that ceiling, sponsorship is an open-ended drain.</p>
          </div>
          <div>
            <p className="editorial-eyebrow"> Current verdict</p>
            <p
              className="hero-figure"
              style={{ fontSize: 'clamp(1.5rem, 3vw, 2.4rem)', lineHeight: 1.02, letterSpacing: '-0.03em', textTransform: 'uppercase', margin: '0.18em 0', textWrap: 'balance' }}
            >
              {posture.state}
            </p>
            <p>{posture.reason}</p>
            <p className="secondary text-125">
              {demo
                ? 'DEMO — sample data on this screen; the verified record below is historical evidence, not a live value.'
                : 'Live chain reads by default; anything unread stays UNKNOWN below, never estimated.'}
            </p>
            <p className="top1-network" aria-label="Network and RPC status">
              <strong>Network:</strong> Pharos Atlantic · chain {VERIFIED_DEPLOYMENT_RECORD.chainId}
              {' · '}
              {demo
                ? <>RPC <strong>NOT CONNECTED</strong> — demo mode attempts no connection</>
                : connection.loading
                  ? <>RPC <strong>UNKNOWN</strong> — check in flight</>
                  : connection.data?.status === 'connected'
                    ? <>RPC <strong>connected</strong>{connection.data.chainId !== undefined ? ` · reported chain ${connection.data.chainId}` : ''}{connection.data.blockNumber !== undefined ? ` · block ${connection.data.blockNumber.toLocaleString('en-US')}` : ''}</>
                    : <>RPC <strong>UNKNOWN / NOT CONNECTED</strong> — current values below stay UNKNOWN, never stale</>}
              {!demo && connection.data?.rpcUrl ? <><br /><code className="mono top1-rpc">{connection.data.rpcUrl}</code></> : null}
            </p>
            <nav className="overview-jump no-print" aria-label="On this screen">
              <button type="button" className="premium-jump" onClick={() => jumpTo('verified-ops')}> Verified ops</button>
              <button type="button" className="premium-jump" onClick={() => jumpTo('key-ledgers')}> Key ledgers</button>
              <button type="button" className="premium-jump" onClick={() => { if (checklistRef.current) checklistRef.current.open = true; jumpTo('judge-checklist'); }}> Judge checklist</button>
              <a className="premium-jump" href="#/proof"> Proof &amp; Verification</a>
              <a className="premium-jump" href="#/proof?tab=limitations"> Limitations</a>
            </nav>
          </div>
        </div>
        {/* 2-minute judge journey, discoverable in the first viewport:
            the same five steps as the checklist below, each linking to
            its evidence; the checklist states what each does not prove. */}
        <nav className="top1-journey" aria-label="Verify in 2 minutes — judge journey">
          <p className="top1-journey-head"><strong>Verify in ~2 minutes</strong> <span>— five checks; each states what it does <em>not</em> prove in the checklist below.</span></p>
          <ol className="top1-journey-steps">
            {JUDGE_STEPS.map((step, i) => (
              <li key={step.title}>
                <a href={step.href} {...(step.external ? { target: '_blank', rel: 'noreferrer' } : {})}>
                  <span className="top1-step-n num" aria-hidden="true">{i + 1}</span>
                  <span className="top1-step-title">{step.title}</span>
                  <span className="top1-step-budget num">{step.budget}</span>
                </a>
              </li>
            ))}
          </ol>
        </nav>
      </div>

      {/* Executive first screen: status + tabular metric ledger.
          Renders before/independent of the budget load; unread cells
          say UNKNOWN. The judge checklist is secondary, below. */}
      <section className="premium-exec editorial-section cinematic-panel" aria-label="Executive summary">
        <div className="premium-exec-head">
          <strong className="editorial-eyebrow">Current state</strong>
          <TrustStatePill state={posture.state} />
          <span className="secondary">{posture.reason}</span>
          <span className="spacer" />
          <a href="#/proof">Proof &amp; Verification →</a>
          <a href="#/security">Security Center →</a>
        </div>
        <div className="premium-ledger top1-ledger">
          <div className="premium-cell premium-hero top1-tier-primary">
            <div className="premium-label">Available to queried user <span className="premium-src">{demo ? 'Demo sample' : 'On-chain read'}</span></div>
            <div className={`premium-hero-value hero-figure num${!budget.data && !budget.loading ? ' is-unknown' : ''}`} aria-busy={budget.loading || undefined}>
              {budget.data
                ? budget.data.unlimited ? 'Unlimited' : formatWei(budget.data.available)
                : budget.loading ? <span className="premium-reading">Reading…</span> : 'UNKNOWN'}
            </div>
            <div className="premium-sub">
              {budget.data
                ? budget.data.unlimited
                  ? 'No global budget cap on this policy (sponsorBudget = 0).'
                  : 'Per-user availability — other users’ reservations are not subtracted.'
                : budget.loading ? 'Reading budget…' : 'Budget unread — see the error below; nothing is estimated.'}
            </div>
            {budget.data && !budget.data.unlimited ? (
              <dl className="top1-trio num" aria-label="Sponsor budget: total, spent, reserved">
                <div><dt>Total budget</dt><dd>{formatWei(budget.data.total)}</dd></div>
                <div><dt>Spent</dt><dd>{formatWei(budget.data.spent)}</dd></div>
                <div><dt>Reserved (queried user)</dt><dd>{formatWei(budget.data.reservedForQueriedUser)}</dd></div>
              </dl>
            ) : null}
            <div className="budget-gauge" role="img" aria-label={utilizationPct === null ? 'Budget utilisation unknown' : `Budget utilisation ${utilizationPct.toFixed(1)} percent spent`}>
              <svg viewBox="0 0 120 68" aria-hidden="true">
                <path d="M10 62 A50 50 0 0 1 110 62" className="gauge-track" />
                {utilizationPct !== null ? <path d="M10 62 A50 50 0 0 1 110 62" className="gauge-value" strokeDasharray={`${Math.min(100, Math.max(0, utilizationPct)) * 1.57} 157`} /> : null}
              </svg>
              <div className="gauge-readout num">{utilizationPct === null ? 'UNKNOWN' : `${utilizationPct.toFixed(1)}%`}</div>
              <div className="premium-sub">of sponsor budget spent</div>
            </div>
            {budgetSegments ? (
              <div className="premium-composition">
                <CompositionStrip segments={budgetSegments} ariaLabel="Sponsor budget composition" />
                <CompositionLegend segments={budgetSegments} />
              </div>
            ) : utilizationPct !== null ? (
              <div className="premium-util">
                <ProgressBar value={utilizationPct} tone={utilizationPct > 90 ? 'danger' : utilizationPct > 70 ? 'warning' : 'success'} />
                <span className="num">{utilizationPct.toFixed(1)}% of sponsor budget spent</span>
              </div>
            ) : null}
          </div>
          <div className="premium-cell top1-tier-primary">
            <div className="premium-label">EntryPoint deposit <span className="premium-src">{demo ? 'Demo sample' : 'On-chain read'}</span></div>
            <div className={`premium-value num${!paymaster.data && !paymaster.loading ? ' is-unknown' : ''}`} aria-busy={paymaster.loading || undefined}>{paymaster.data ? formatWeiShort(paymaster.data.deposit) : paymaster.loading ? <span className="premium-reading">Reading…</span> : 'UNKNOWN'}</div>
            <div className="premium-sub">
              {paymaster.data ? (
                <>
                  <span className={`dv-status ${paymaster.data.isLive && !paymaster.data.paused ? 'ok' : 'warn'}`}>
                    {paymaster.data.isLive && !paymaster.data.paused ? 'Paymaster live' : 'Paymaster not live'}
                  </span>
                  {' '}· {paymaster.data.mechanismId}{paymaster.data.paused ? ' · paused' : ''} · physical backstop behind the registry budget
                </>
              ) : paymaster.loading ? 'Reading EntryPoint deposit…' : 'Deposit unread — not estimated.'}
            </div>
          </div>
          <div className="premium-cell top1-tier-secondary">
            <div className="premium-label">Verified UserOps <span className="premium-src">Verified record</span></div>
            <div className="premium-value num">{includedLive} / {LIVE_OPS.length} <span className="premium-unit">included</span></div>
            <OutcomeTicks
              ariaLabel="Verified live operations by outcome"
              items={LIVE_OPS.map((op) => ({
                label: op.tag.split('-')[0],
                ok: op.handleOpsTx.status === 1,
                detail: op.handleOpsTx.status === 1 ? `included, block ${op.handleOpsTx.block.toLocaleString('en-US')}` : 'failed, status 0 (AA95 out of gas)',
              }))}
            />
            <div className="premium-sub">op1 failed (AA95 out of gas); op4/op5 real target calls via direct handleOps, bundler unproven. No indexer — nothing beyond these five is claimed.</div>
          </div>
          <div className="premium-cell top1-tier-secondary">
            <div className="premium-label">I1 identity <span className="premium-src">Computed</span></div>
            <div className="premium-value num">{formatGwei(liveTotals.settledGwei).replace(' gwei', '')} <span className="premium-unit">gwei</span></div>
            <div className="premium-composition compact">
              <CompositionStrip
                ariaLabel="I1 settled total split"
                segments={[
                  { label: 'Realised', value: Number(liveTotals.realisedGwei), color: 'var(--brand)', detail: formatGwei(liveTotals.realisedGwei) },
                  { label: 'Unspent reserve', value: Number(liveTotals.unspentGwei), color: 'var(--text-muted)', detail: formatGwei(liveTotals.unspentGwei) },
                ]}
              />
              <CompositionLegend
                segments={[
                  { label: 'Realised', value: Number(liveTotals.realisedGwei), color: 'var(--brand)', detail: formatGwei(liveTotals.realisedGwei) },
                  { label: 'Unspent', value: Number(liveTotals.unspentGwei), color: 'var(--text-muted)', detail: formatGwei(liveTotals.unspentGwei) },
                ]}
              />
            </div>
            <div className="premium-sub num top1-i1-eq">
              Realised {formatGwei(liveTotals.realisedGwei)} + Unspent {formatGwei(liveTotals.unspentGwei)} = Settled {formatGwei(liveTotals.settledGwei)} ({formatWeiExact(gweiToWei(liveTotals.settledGwei))})
            </div>
            <div className="premium-sub">{liveFailures.length === 0 ? 'Holds wei-exact, recomputed in-app — not a hardcoded PASS.' : `FAILS: ${liveFailures.join('; ')}`}</div>
          </div>
          <div className="premium-cell top1-tier-tertiary">
            <div className="premium-label">Runway (estimate) <span className="premium-src">{demo ? 'Verified record' : 'Estimate'}</span></div>
            <div className={`premium-value num${runway.status !== 'known' ? ' is-unknown' : ''}`}>{runway.status === 'known' ? `~${runway.opsRemaining?.toLocaleString('en-US')}` : 'UNKNOWN'} {runway.status === 'known' ? <span className="premium-unit">ops</span> : null}</div>
            <div className="premium-sub">
              {runway.status === 'known' && runway.meanBurnWei !== null
                ? <>Mean realised burn <span className="num">{formatWeiShort(runway.meanBurnWei)}</span> / op over {runway.sampleOps} settled live ops. </>
                : null}
              {demo ? 'Recorded unit deposit ÷ mean realised burn of settled live ops. Estimate only.' : 'Live-read deposit ÷ mean realised burn of settled live ops. Estimate only.'}
            </div>
          </div>
          <div className="premium-cell top1-tier-tertiary">
            <div className="premium-label">Paymaster bytecode <span className="premium-src">Verified record</span></div>
            <div className="premium-value num">{CONTRACT_SIZES.livePaymaster.toLocaleString('en-US')} <span className="premium-unit">B</span></div>
            <div className="premium-sub num">
              {CONTRACT_SIZES.livePaymasterMargin.toLocaleString('en-US')} B margin under the EIP-170 limit of {CONTRACT_SIZES.eip170Limit.toLocaleString('en-US')} B, verified by <code className="mono">eth_getCode</code> — a dated record, not a live read in this session.
            </div>
          </div>
        </div>
        <p className="premium-warnings" role="note">
          <strong>Limits:</strong> R-23 closed on closure unit only · streams OFF on dashboard-read units ·
          QuotaEngine advisory-only · PostOpRevertReason live decoding not proven.{' '}
          <a href="#/proof?tab=limitations">Open limitations →</a>
          <span aria-hidden="true"> · </span>
          Verified deployment record (historical): {VERIFIED_DEPLOYMENT_RECORD.network} · chain {VERIFIED_DEPLOYMENT_RECORD.chainId} ·
          commit <code className="mono">{VERIFIED_DEPLOYMENT_RECORD.commitShort}</code> · VerifyDeployment {VERIFIED_DEPLOYMENT_RECORD.result}
        </p>
      </section>


      {/* Evidence taxonomy: implemented / verified / historical /
          unavailable / limited are different claims and are never
          merged into one verdict. */}
      <section className="editorial-section top1-taxonomy" aria-label="What is implemented, verified, historical, unavailable, and limited">
        <div className="section-head">
          <h2>Claims, separated by kind</h2>
          <span className="section-sub">Implemented ≠ verified ≠ historical; unavailable and limited are stated, not hidden</span>
        </div>
        <div className="top1-taxonomy-grid">
          <div className="top1-taxonomy-cell">
            <h3><span className="top1-kind">Implemented</span></h3>
            <ul>
              <li>Policy caps, quotas and reservations bound sponsor spend before execution.</li>
              <li>Settlement accounting with the I1 identity (realised + unspent = settled).</li>
              <li>Per-operation target/selector grants on the proof and full-stack units.</li>
            </ul>
            <a href="#/proof">Proof &amp; Verification →</a>
          </div>
          <div className="top1-taxonomy-cell">
            <h3><span className="top1-kind">Verified</span></h3>
            <ul>
              <li>{LIVE_OPS.length} live UserOps on record (op1–op5), {includedLive} included; I1 holds wei-exact.</li>
              <li>VerifyDeployment {VERIFIED_DEPLOYMENT_RECORD.result} for the deployment record.</li>
              <li>Paymaster bytecode {CONTRACT_SIZES.livePaymaster.toLocaleString('en-US')} B via <code className="mono">eth_getCode</code>.</li>
            </ul>
            <a href="#/proof?tab=userops">Verified ops evidence →</a>
          </div>
          <div className="top1-taxonomy-cell">
            <h3><span className="top1-kind">Historical</span></h3>
            <ul>
              <li>Deployment record: {VERIFIED_DEPLOYMENT_RECORD.network}, chain {VERIFIED_DEPLOYMENT_RECORD.chainId}, commit <code className="mono">{VERIFIED_DEPLOYMENT_RECORD.commitShort}</code>.</li>
              <li>Monitor snapshot and recorded deposits are dated evidence, not current health.</li>
              <li>{demo ? 'DEMO values on this screen are samples, never chain reads.' : 'Anything unread in this session stays UNKNOWN, never backfilled from history.'}</li>
            </ul>
            <a href="#/proof">Deployment record →</a>
          </div>
          <div className="top1-taxonomy-cell">
            <h3><span className="top1-kind">Unavailable</span></h3>
            <ul>
              <li>Full transaction history — no indexer; only the five verified ops are stated.</li>
              <li>No public ERC-4337 bundler claim (op4/op5 used direct <code className="mono">handleOps</code>).</li>
              <li>Daily gas consumption and gas savings are not measured — no series is invented.</li>
            </ul>
            <a href="#/transactions">Look up a hash instead →</a>
          </div>
          <div className="top1-taxonomy-cell">
            <h3><span className="top1-kind">Limited</span></h3>
            <ul>
              <li>R-23 closed on the closure unit only; streams OFF on dashboard-read units.</li>
              <li>QuotaEngine advisory-only; PostOpRevertReason live decoding not proven.</li>
              <li>Singleton/unit remain scope-blind; no production-ready claim.</li>
            </ul>
            <a href="#/proof?tab=limitations">Full limitations →</a>
          </div>
        </div>
      </section>

      <FirstScreenProof
        source={adapter.source}
        connectionStatus={connection.data?.status ?? null}
        connectionLoading={connection.loading}
        blockNumber={connection.data?.blockNumber}
      />

        {/* Judge checklist immediately after the proof strip —
            discoverable without hunting; summary stays visible. */}
        <details className="detail-block premium-checklist editorial-section" id="judge-checklist" ref={checklistRef}>
          <summary><span> Judge checklist <span className="detail-sub">— five checks, about two minutes; each states what it does not prove</span></span></summary>
          <div className="detail-body">
            <JudgeChecklist />
          </div>
        </details>

      {/* Verified ops, compact: the bounded record in both modes,
          labelled historical; full evidence on Proof. */}
      <section id="verified-ops" className="editorial-section" style={{ marginBottom: 14 }} tabIndex={-1} aria-label="Verified live UserOperations">
        <div className="section-head">
          <h2>Verified live UserOperations</h2>
          <span className="section-sub">Dated record 2026-12-11/12 · no indexer, so no fuller history is stated</span>
          <span className="spacer" />
          <a href="#/proof?tab=userops">Full evidence →</a>
        </div>
        <div className="table-wrap cinematic-panel">
          <table className="data proof-ops premium-table">
            <thead>
              <tr><th scope="col">Op</th><th scope="col">Paymaster</th><th scope="col" className="num">Block</th><th scope="col">Outcome</th><th scope="col" className="num">actualGasCost</th><th scope="col" className="num">Settled</th><th scope="col">I1</th><th scope="col"><span className="sr-only">Verify</span></th></tr>
            </thead>
            <tbody>
              {LIVE_OPS.map((op) => {
                const acct = opAccounting(op);
                return (
                  <tr key={op.tag} className={op.handleOpsTx.status === 1 ? undefined : 'is-failed'}>
                    <td><strong>{op.tag.split('-')[0]}</strong></td>
                    <td className="secondary">{op.paymasterKind}</td>
                    <td className="num">{op.handleOpsTx.block.toLocaleString()}</td>
                    <td>{op.handleOpsTx.status === 1
                      ? <span className="premium-outcome ok">Included</span>
                      : <span className="premium-outcome bad">Failed · status 0</span>}</td>
                    <td className="num">{op.uoe ? formatGwei(op.uoe.actualGasCostGwei) : '—'}</td>
                    <td className="num">
                      {acct ? formatGwei(acct.settledGwei) : '—'}
                      {acct ? <ShareBar value={Number(acct.settledGwei)} max={maxSettledGwei} /> : null}
                    </td>
                    <td>{acct === null
                      ? <span className="dv-status na">No settlement</span>
                      : acct.identityHolds
                        ? <span className="dv-status ok">Holds</span>
                        : <span className="dv-status bad">Fails · Δ {formatGwei(acct.differenceGwei)}</span>}</td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}><a href="#/transactions" onClick={() => { try { sessionStorage.setItem('gaspass-tx-hash-prefill', op.userOpHash); } catch { /* ignore */ } }}>Look up</a></td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={4}>Total — {includedLive} settled ops</td>
                <td className="num">{formatGwei(liveTotals.realisedGwei)}</td>
                <td className="num">{formatGwei(liveTotals.settledGwei)}</td>
                <td>{liveFailures.length === 0
                  ? <span className="dv-status ok">Holds</span>
                  : <span className="dv-status bad">Fails</span>}</td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="secondary text-125 mt-5">
          Totals, computed not hardcoded: {formatGwei(liveTotals.realisedGwei)} realised + {formatGwei(liveTotals.unspentGwei)} unspent
          = {formatGwei(liveTotals.settledGwei)} settled ({formatGweiAsPhrs(liveTotals.settledGwei)}); {formatGwei(liveTotals.releasedGwei)} released
          from reservations. Per-op I1 by <code className="mono">opAccounting()</code>.{' '}
          {liveFailures.length === 0
            ? 'Every live invariant holds (I1 identity, SpendSettled consistency, reserve split, deposit delta, base-only settlement).'
            : `Computed check FAILS: ${liveFailures.join('; ')}`}{' '}
          Source: {LIVE_EVIDENCE_SOURCE}. op1: <code className="mono">FailedOp(0, &quot;AA95 out of gas&quot;)</code> — no
          UserOperationEvent, no settlement.
        </p>
      </section>


      {loading ? (
        <div className="metric-grid section-gap" aria-busy="true" aria-label="Loading key ledgers">
          <SkeletonCard /><SkeletonCard /><SkeletonCard /><SkeletonCard />
        </div>
      ) : loadError ? (
        <ErrorCard error={loadError} onRetry={() => { budget.reload(); policy.reload(); paymaster.reload(); }} />
      ) : budget.data ? (
        <>
          <div className="section-head editorial-section" id="key-ledgers" tabIndex={-1}><h2>Key ledgers</h2><span className="section-sub">Every value names its source; unavailable is stated, never zero-filled</span></div>
          {/* Metric cards — every value names its source */}
          <div className="metric-grid premium-metrics">
            <h3 className="top1-metric-group">Operations — {demo ? 'demo sample rows' : 'verified record (no indexer)'} <span>secondary to the budget/deposit ledgers above</span></h3>
            <MetricCard
              label="Total sponsored gas"
              icon="gauge"
              value={ops?.totalGas !== null && ops?.totalGas !== undefined ? `${ops.totalGas.toString()} gas` : '—'}
              sub={
                ops?.totalGas !== null && ops?.totalGas !== undefined
                  ? `Validation + postOp gas, ${ops.gasRows} included op(s) in the window`
                  : demo
                    ? 'No included op with observable gas in the window'
                    : 'Not available — the gas split is not observable from EntryPoint logs'
              }
              source={ops?.totalGas !== null && ops?.totalGas !== undefined ? ops.source : 'unavailable'}
            />
            <MetricCard
              label="Sponsored operations"
              icon="activity"
              value={ops !== null ? String(ops.total) : '—'}
              sub={ops?.note ?? 'Operations history unavailable'}
              source={ops?.source ?? 'unavailable'}
            />
            <MetricCard
              label="Successful / failed"
              icon="check"
              value={ops !== null ? `${ops.included} / ${ops.failed}` : '—'}
              sub={ops !== null ? `${ops.rejectedPreflight} rejected preflight · ${ops.rejectedOnchain} rejected/reverted on-chain · ${ops.failedBundle} failed (bundle reverted)` : 'No operation history available'}
              source={ops?.source ?? 'unavailable'}
            />
            <MetricCard
              label="Success rate"
              icon="chart"
              value={ops?.successRate !== null && ops?.successRate !== undefined ? `${ops.successRate.toFixed(1)}%` : '—'}
              sub={ops !== null ? `${ops.included} of ${ops.total} ops succeeded` : 'No operation history available'}
              source={ops?.source ?? 'unavailable'}
            />
            <MetricCard
              label="Avg gas / operation"
              icon="gauge"
              iconTone="blue"
              value={ops?.avgGas !== null && ops?.avgGas !== undefined ? `${ops.avgGas.toString()} gas` : '—'}
              sub={
                ops?.avgGas !== null && ops?.avgGas !== undefined
                  ? `Mean validation + postOp gas over ${ops.gasRows} included op(s)`
                  : 'Not available live — gas split is not observable; demo rows carry illustrative values'
              }
              source={ops?.avgGas !== null && ops?.avgGas !== undefined ? ops.source : 'unavailable'}
            />
            <h3 className="top1-metric-group">Balances, quota &amp; policy — {demo ? 'demo sample' : 'current on-chain read'} <span>unavailable stays unavailable, never zero</span></h3>
            <MetricCard
              label="Sponsor balance (EntryPoint deposit)"
              icon="wallet"
              value={paymaster.data ? formatWeiShort(paymaster.data.deposit) : '—'}
              sub="EntryPoint deposit — the physical backstop behind the registry budget"
              source={paymaster.data ? src : 'unavailable'}
            />
            <MetricCard
              label="Remaining quota"
              icon="layers"
              value={quota.data ? (quota.data.baseUnlimited ? 'Unlimited' : formatWeiShort(quota.data.combinedRemaining)) : '—'}
              sub={quota.data ? `Base ${formatWeiShort(quota.data.baseRemaining)} + stream accrued ${formatWeiShort(quota.data.streamAccrued)}` : 'Quota unavailable for this query'}
              source={quota.data ? src : 'unavailable'}
            />
            <MetricCard
              label="Active policies"
              icon="doc"
              value={policy.data ? (policy.data.active ? '1' : '0') : '—'}
              sub={policy.data ? 'Queried policy only — the dashboard inspects one policy per query; no registry-wide count exists (no indexer)' : 'Policy unavailable for this query'}
              source={policy.data ? src : 'unavailable'}
            />
            <MetricCard
              label="Security events"
              icon="shield"
              iconTone={criticalCount !== null && criticalCount > 0 ? 'bad' : ''}
              value={eventCount === null ? '—' : String(eventCount)}
              sub={
                events.data?.unavailableReason
                  ? 'Event history unavailable — no indexer'
                  : rejectedCount !== null
                    ? `${rejectedCount} rejection(s)${criticalCount !== null && criticalCount > 0 ? ` · ${criticalCount} critical` : ''} in the window`
                    : 'Security events unavailable'
              }
              source={events.data ? (events.data.unavailableReason ? 'unavailable' : src) : 'unavailable'}
            />
          </div>

          <div className="grid cols-2 section-gap editorial-grid">
            <Card>
              <CardHead title="Operational posture" sub="Current state and historical snapshot — separate axes, one shared model" />
              <div className="posture-grid">
                <PostureBlock title="Current posture" posture={posture} />
                <PostureBlock
                  title="Monitor snapshot (historical)"
                  posture={snapshot}
                  meta={`2026-12-11 ~04:04 Dhaka · block ${snapshot.block.toLocaleString('en-US')} · snapshot ${snapshot.ageLabel} — not current health`}
                />
              </div>
              <div className="row-flex mt-5">
                {policy.data ? <Badge tone={policy.data.active ? 'success' : 'warning'}>{policy.data.active ? 'Policy active' : `Policy ${policy.data.policy.status}`}</Badge> : null}
                {paymaster.data ? <Badge tone={paymaster.data.isLive ? 'success' : 'warning'}>{paymaster.data.isLive ? 'Paymaster live' : 'Paymaster not live'}</Badge> : null}
                <Badge tone="warning">R-23 closed-scoped</Badge>
              </div>
              {criticalCount !== null && criticalCount > 0 ? (
                <p className="secondary mt-5 text-135">{criticalCount} critical security event(s) in the recent window — see Security Center.</p>
              ) : null}
              <div className="divider" />
              <dl className="kv">
                <dt>Policy</dt><dd>{policy.data ? `${policy.data.policy.status}${policy.data.expired ? ' · expired' : ''}` : '—'}</dd>
                <dt>Paymaster</dt><dd>{paymaster.data ? `${paymaster.data.mechanismId}${paymaster.data.paused ? ' · paused' : ''}` : '—'}</dd>
                <dt>EntryPoint deposit</dt><dd className="num">{paymaster.data ? formatWei(paymaster.data.deposit) : '—'}</dd>
                <dt>Rejected (recent)</dt><dd className="num">{rejectedCount === null ? '—' : `${rejectedCount} request(s)`}{criticalCount !== null && criticalCount > 0 ? ` · ${criticalCount} critical` : ''}</dd>
                <dt>Streams</dt>
                <dd>
                  {intel.data
                    ? intel.data.stream.mode === 'disabled'
                      ? 'OFF — no stream linked; sponsorship settles from base quota only'
                      : `Stream ${intel.data.stream.mode} · accrued ${formatWei(intel.data.stream.accruedQuota)}`
                    : '—'}
                </dd>
                <dt>I1 accounting</dt>
                <dd>
                  {intel.data ? (
                    <>
                      <Badge tone={intel.data.i1.status === 'healthy' ? 'success' : intel.data.i1.status === 'attention' ? 'warning' : 'danger'}>
                        {intel.data.i1.status.toUpperCase()}
                      </Badge>{' '}
                      <span className="num text-125">
                        residue {(intel.data.i1.residueWei / 1_000_000_000n).toString()} gwei
                        ({intel.data.i1.direction})
                      </span>
                    </>
                  ) : (
                    '—'
                  )}
                </dd>
              </dl>
            </Card>

            {/* Sponsor budget allocation — from the budget read */}
            <Card>
              <CardHead title="Sponsor budget allocation" sub="Spent / reserved / available — from the budget read" />
              {budget.data.unlimited || !allocRows ? (
                <EmptyState title="Unlimited budget" body="This policy sets no global budget cap (sponsorBudget = 0), so there is no allocation to split." />
              ) : (
                <>
                  {budgetSegments ? (
                    <CompositionStrip segments={budgetSegments} ariaLabel="Sponsor budget allocation" className="dv-strip-lg" />
                  ) : null}
                  <ul className="dv-ledger-rows">
                    {allocRows.map((row) => (
                      <li key={row.label}>
                        <i aria-hidden="true" style={{ background: row.color }} />
                        <span className="dv-ledger-label">{row.label}</span>
                        <span className="num">{formatWeiShort(row.value)}</span>
                        <span className="num dv-ledger-pct">{row.pct === null ? '—' : `${row.pct.toFixed(1)}%`}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="secondary text-125 mt-5">
                    Total {formatWei(budget.data.total)} · all policies spent{' '}
                    {formatWei(budget.data.totalSpentAllPolicies)}. “Available” is per-user
                    availability (total − spent − reserved for the queried user); other users’
                    reservations are not subtracted.
                  </p>
                  <ProvenanceLine provenance={{ kind: demo ? 'demo' : 'onchain', detail: 'budget read' }} />
                </>
              )}
            </Card>
          </div>

          <details className="detail-block editorial-section cinematic-panel">
            <summary><span> Charts, events and honest limits <span className="detail-sub">— detail; full views on Analytics and Security Center</span></span></summary>
            <div className="detail-body">
          <div className="grid cols-2 section-gap">
            <ChartCard
              title="Sponsorship spending over time"
              sub="Daily sponsor spend for the queried policy"
              actions={(
                <SegmentedControl
                  ariaLabel="Spending chart date range"
                  options={[{ value: '7' as const, label: '7 days' }, { value: '14' as const, label: '14 days' }]}
                  value={range}
                  onChange={setRange}
                />
              )}
              table={series.data && !series.data.unavailableReason ? (
                <table className="data">
                  <thead><tr><th scope="col">Date</th><th scope="col">Spent (PHRS)</th><th scope="col">Tx</th><th scope="col">Rejected</th></tr></thead>
                  <tbody>
                    {seriesPoints.map((p) => (
                      <tr key={p.date}>
                        <td>{p.date}</td>
                        <td className="num">{phrs(p.spentWei).toFixed(4)}</td>
                        <td className="num">{p.txCount}</td>
                        <td className="num">{p.rejectedCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : undefined}
              tableCaption="Same data as the chart, as a table."
            >
              {series.loading ? (
                <SkeletonCard />
              ) : series.error ? (
                <ErrorCard error={series.error} onRetry={series.reload} />
              ) : series.data?.unavailableReason ? (
                <EmptyState title="No spending history available" body={series.data.unavailableReason} />
              ) : series.data ? (
                <>
                  <SpendBars
                    points={seriesPoints.map((p) => ({
                      label: p.date,
                      value: phrs(p.spentWei),
                      secondary: p.rejectedCount,
                      txCount: p.txCount,
                    }))}
                  />
                  <div className="chart-legend mt-5">
                    <span><i className="sw-brand" />Daily spend (PHRS)</span>
                    <span>Hover a bar for tx / rejection counts</span>
                  </div>
                </>
              ) : null}
            </ChartCard>

            <ChartCard
              title="Transaction activity"
              sub="Sponsored operations per day for the queried policy"
              actions={(
                <SegmentedControl
                  ariaLabel="Activity chart date range"
                  options={[{ value: '7' as const, label: '7 days' }, { value: '14' as const, label: '14 days' }]}
                  value={activityRange}
                  onChange={setActivityRange}
                />
              )}
              table={series.data && !series.data.unavailableReason ? (
                <table className="data">
                  <thead><tr><th scope="col">Date</th><th scope="col">Transactions</th><th scope="col">Rejected</th></tr></thead>
                  <tbody>
                    {activityPoints.map((p) => (
                      <tr key={p.date}>
                        <td>{p.date}</td>
                        <td className="num">{p.txCount}</td>
                        <td className="num">{p.rejectedCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : undefined}
              tableCaption="Same data as the chart, as a table."
            >
              {series.loading ? (
                <SkeletonCard />
              ) : series.error ? (
                <ErrorCard error={series.error} onRetry={series.reload} />
              ) : series.data?.unavailableReason ? (
                <EmptyState title="No activity history available" body={series.data.unavailableReason} />
              ) : series.data ? (
                <>
                  <CountBars
                    ariaLabel="Sponsored operations per day"
                    points={activityPoints.map((p) => ({
                      label: p.date,
                      value: p.txCount,
                      detail: `${p.rejectedCount} rejected`,
                    }))}
                  />
                  <div className="chart-legend mt-5">
                    <span><i className="sw-brand" />Transactions per day</span>
                    <span>Hover a bar for the rejected count</span>
                  </div>
                </>
              ) : null}
            </ChartCard>
          </div>

          <div className="grid cols-2 section-gap">
            <ChartCard
              title="Success / rejection / revert distribution"
              sub="Outcomes in the available operation history"
              table={ops ? (
                <table className="data">
                  <thead><tr><th scope="col">Outcome</th><th scope="col">Count</th><th scope="col">Share</th></tr></thead>
                  <tbody>
                    {([
                      { label: 'Included (success)', count: ops.included },
                      { label: 'Rejected preflight', count: ops.rejectedPreflight },
                      { label: 'Rejected / reverted on-chain', count: ops.rejectedOnchain },
                      { label: 'Failed (bundle reverted)', count: ops.failedBundle },
                    ] as const).map((r) => (
                      <tr key={r.label}>
                        <td>{r.label}</td>
                        <td className="num">{r.count}</td>
                        <td className="num">{ops.total > 0 ? `${((r.count / ops.total) * 100).toFixed(1)}%` : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : undefined}
              tableCaption="Same data as the distribution bar, as a table."
            >
              {txs.loading ? (
                <SkeletonCard />
              ) : txs.error ? (
                <ErrorCard error={txs.error} onRetry={txs.reload} />
              ) : ops ? (
                <>
                  <DistributionBar
                    ariaLabel="Operation outcome distribution"
                    segments={[
                      { label: 'Included', count: ops.included, color: 'var(--success)' },
                      { label: 'Rejected preflight', count: ops.rejectedPreflight, color: 'var(--warning)' },
                      { label: 'Rejected / reverted on-chain', count: ops.rejectedOnchain, color: 'var(--danger)' },
                      { label: 'Failed (bundle reverted)', count: ops.failedBundle, color: 'var(--text-muted)' },
                    ]}
                  />
                  <p className="secondary text-125 mt-5">{ops.note}</p>
                </>
              ) : (
                <EmptyState title="No operation history available" body="The transaction list is unavailable for this query, so no outcome distribution can be computed." />
              )}
            </ChartCard>

            <Card>
              <CardHead title="Policy utilization" sub="Budget spent vs remaining for the queried policy" />
              {budget.data.unlimited ? (
                <EmptyState title="Unlimited budget" body="This policy sets no global budget cap, so utilization has no denominator." />
              ) : (
                <>
                  <div className="center-flex">
                    <BudgetDonut total={budget.data.total} spent={budget.data.spent} />
                  </div>
                  {utilizationPct !== null ? (
                    <div className="mt-6">
                      <ProgressBar value={utilizationPct} tone={utilizationPct > 90 ? 'danger' : utilizationPct > 70 ? 'warning' : 'success'} />
                      <div className="stat-sub mt-3">
                        {utilizationPct.toFixed(1)}% of {formatWei(budget.data.total)} spent ·{' '}
                        {formatWei(budget.data.spent)} spent · {formatWei(budget.data.available)} available to the queried user
                      </div>
                    </div>
                  ) : null}
                  <div className="divider" />
                  <dl className="kv">
                    <dt>Queried user spent</dt><dd className="num">{quota.data ? formatWei(quota.data.userSpent) : '—'} · {quota.data ? `${quota.data.userTxCount.toString()} tx(s)` : ''}</dd>
                    <dt>Daily spent (user)</dt><dd className="num">{quota.data ? `${formatWei(quota.data.dailySpent)} · ${quota.data.dailyTxCount.toString()} tx(s)` : '—'}</dd>
                    <dt>Daily spend remaining</dt><dd className="num">{quota.data ? formatWei(quota.data.dailySpendRemaining) : '—'}</dd>
                    <dt>Daily tx remaining</dt><dd className="num" title={quota.data ? exactValueTitle(quota.data.dailyTxRemaining) : undefined}>{quota.data ? formatCount(quota.data.dailyTxRemaining) : '—'}</dd>
                  </dl>
                </>
              )}
            </Card>
          </div>

          <div className="grid cols-2 section-gap">
            <Card>
              <CardHead title="Daily gas consumption" sub="Gas used per day — not available" />
              <EmptyState
                title="Daily gas consumption is not measured"
                body="The utilization series records PHRS spent and transaction counts per day — it has no gas column, and the validation/postOp gas split is not observable from EntryPoint logs. Daily spend and transaction activity are shown in the charts above instead; no gas series is invented here."
              />
            </Card>
            <Card>
              <CardHead title="Gas savings" sub="Sponsored vs unsponsored cost — not measured" />
              <EmptyState
                title="Gas savings are not measured"
                body="A saving needs an unsponsored baseline to compare against, and no such baseline exists for this deployment — the sponsored ops are the only ops, and their gas price is the network price. Reporting a savings figure would be invented. What is measured instead: total sponsored gas and sponsor cost, in the metric cards above."
              />
            </Card>
          </div>

          <Card className="section-gap">
            <CardHead title="Recent security events" sub="Latest rejections, pauses, and activations" />
            {events.loading ? (
              <SkeletonCard />
            ) : events.error ? (
              <ErrorCard error={events.error} onRetry={events.reload} />
            ) : events.data?.unavailableReason ? (
              <EmptyState title="No security events available" body={events.data.unavailableReason} />
            ) : events.data && events.data.items.length === 0 ? (
              <EmptyState title="No security events" body="No rejections, pauses, or activations recorded for this policy in the available window." />
            ) : events.data ? (
              <ul className="list-plain">
                {events.data.items.slice(0, 5).map((e) => (
                  <li key={e.id}>
                    <div className="row-flex">
                      <Badge tone={e.severity === 'critical' ? 'danger' : e.severity === 'warning' ? 'warning' : 'info'}>
                        {e.severity.toUpperCase()}
                      </Badge>
                      <strong>{e.title}</strong>
                      <span className="spacer" />
                      <span className="muted num text-12">{new Date(Number(e.timestamp) * 1000).toLocaleString()}</span>
                    </div>
                    <div className="secondary mt-1 text-13">{e.detail}</div>
                    {e.rejectionCode ? <div className="mt-2"><Badge tone="neutral">{e.rejectionCode}</Badge></div> : null}
                  </li>
                ))}
              </ul>
            ) : null}
          </Card>

          <Card className="section-gap">
            <CardHead title="What this dashboard cannot show live" sub="Honest limits, stated where the data would be" />
            <ul className="list-plain">
              <li><strong>Detector alerts on this screen:</strong> not scanned here — the bounded browser-local detector feed runs only while Sponsor/AI Intelligence are open (singleton plus unit/proof paymasters when configured, labelled window, UNKNOWN when unavailable; no hosted backend, indexer, or background monitoring). <strong>Detector-inferred D2 fallback episodes</strong> remain unavailable everywhere — no dedicated fallback event exists in the contracts; observed fallback-kind events on Sponsor Intelligence are not inferred episodes. The monitor figures above are the dated snapshot (2026-12-11 ~04:04 Dhaka), not refreshed by the feed.</li>
              <li><strong>Full transaction history:</strong> unavailable live — no indexer over EntryPoint <code className="mono">UserOperationEvent</code> logs is configured. Only the five verified live ops above (dated record 2026-12-11/12) are stated as history here, plus point lookups by hash in the Transaction Explorer.</li>
              <li><strong>Streams &amp; trust registry:</strong> unavailable live — streams are OFF on the Atlantic deployment (no stream controller) and no TrustRegistry is deployed, so those reads report UNCONFIGURED / UNKNOWN instead of invented data.</li>
              <li><strong>QuotaEngine:</strong> advisory-only by owner decision; the fully-configured engine is never fed / never passes validation (first-write consume ~243k gas exceeds the 150k forward stipend; <code className="mono">check()</code> 107,855 exceeds the 60k stipend). Quota figures on this screen come from the registry/paymaster reads, not the fully-configured QuotaEngine.</li>
            </ul>
          </Card>
            </div>
          </details>
        </>
      ) : null}


        <details className="detail-block editorial-section cinematic-panel">
          <summary><span> Runway planner <span className="detail-sub">— sponsor decision panel, from the same budget + deposit reads</span></span></summary>
          <div className="detail-body">
            <Suspense fallback={<div className="section-gap"><SkeletonCard /></div>}>
              <RunwayPlanner
                source={adapter.source}
                availableWei={budget.data && !budget.data.unlimited ? budget.data.available : null}
                budgetUnlimited={budget.data?.unlimited ?? false}
                depositWei={paymaster.data?.deposit ?? null}
                readsLoading={budget.loading || paymaster.loading}
              />
            </Suspense>
            {!demo ? (
              <Card className="section-gap">
                <CardHead title="Sponsor water level / runway"
                  sub="Recorded EntryPoint deposits (dated evidence) ÷ mean realised burn of settled live ops — estimate only; live deposit supersedes when read"
                  right={<Badge tone="info">Verified record</Badge>} />
                <div className="table-wrap"><table className="data premium-table">
                  <thead><tr><th scope="col">Topology</th><th scope="col" className="num">Recorded deposit (wei)</th><th scope="col" className="num">As of block</th><th scope="col" className="num">Runway at mean burn</th></tr></thead>
                  <tbody>
                    {recordedDeposits().map((d) => {
                      const r = computeRunway(d.depositWei, recordedBurnSamplesWei());
                      return (<tr key={d.topology}><td>{d.topology}</td>
                        <td className="num">{d.depositWei.toLocaleString('en-US')}</td>
                        <td className="num">{d.asOfBlock.toLocaleString()}</td>
                        <td className="num">{r.status === 'known' ? `~${r.opsRemaining?.toLocaleString('en-US')} ops` : 'UNKNOWN'}</td></tr>);
                    })}
                    <tr><td>live-read deposit</td>
                      <td className="num">{paymaster.data ? paymaster.data.deposit.toLocaleString('en-US') : 'UNKNOWN'}</td>
                      <td className="num">—</td>
                      <td className="num">{paymaster.data
                        ? `~${computeRunway(paymaster.data.deposit, recordedBurnSamplesWei()).opsRemaining?.toLocaleString('en-US')} ops`
                        : 'UNKNOWN'}</td></tr>
                  </tbody></table></div>
                <p className="secondary text-125 mt-5">{computeRunway(1n, recordedBurnSamplesWei()).basis} Native SponsorRegistry water level is not read here — no such claim is made.</p>
              </Card>
            ) : null}
          </div>
        </details>

        <details className="detail-block editorial-section">
          <summary><span> How it works <span className="detail-sub">— 60-second narrative and architecture diagram</span></span></summary>
          <div className="detail-body">
            <Suspense fallback={<div className="metric-grid section-gap"><SkeletonCard /></div>}>
              <JudgeNarrative />
              <ArchitectureDiagram />
            </Suspense>
          </div>
        </details>

      {/* FAQ search renders even when chain reads fail — a judge with a
          dead RPC still gets the answers and their limits. */}
      <details className="detail-block editorial-section">
        <summary><span> Evaluator FAQ <span className="detail-sub">— searchable answers, with their limits</span></span></summary>
        <div className="detail-body">
      <Suspense fallback={<div className="metric-grid section-gap"><SkeletonCard /></div>}>
        <FaqSearch />
      </Suspense>
        </div>
      </details>
    </div>
  );
}
