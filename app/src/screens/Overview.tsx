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
 *   anything beyond that ledger is "unavailable" here, never
 *   extrapolated. The Dec-13 proofs (op6 self-hosted bundler +
 *   maximal QuotaEngine quota unit) render in their own strip
 *   between the verdict and the KPI row, outside the I1 totals.
 *   The browser-local detector feed runs only on Sponsor Intelligence;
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
  SegmentedControl, SkeletonCard, type SourceKind,
} from '../components/ui';
import { SpendBars, phrs } from '../components/charts';
import { CountBars, DistributionBar } from '../components/overviewCharts';
import { CompositionStrip, OutcomeTicks, ShareBar } from '../components/dataviz';
import {
  LIVE_EVIDENCE_SOURCE, LIVE_OPS, accountingTotals, formatGwei, formatGweiAsPhrs,
  formatWeiExact, gweiToWei, opAccounting, verifyLiveEvidence,
} from '../data/liveEvidence';
import { CONTRACT_SIZES } from '../data/proofEvidence';
import { derivePosture, snapshotPosture, VERIFIED_DEPLOYMENT_RECORD } from '../trust';
import { UNLIMITED } from '../adapter';
import { PostureBlock, ProvenanceLine, TrustStatePill } from '../components/TrustStatus';
import { GUIDE_SHOW_EVENT, GUIDE_SHOW_STORAGE_KEY } from '../onboarding';
import { HeroV3 } from '../components/HeroV3';
import { Dec13LiveProofs } from '../components/Dec13LiveProofs';
import { HowItWorksDiagrams } from '../components/HowItWorksDiagrams';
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
/* Judge checklist sits inside a closed <details> below the KPI row:
 * lazy chunk so first paint does not carry it (integration merge
 * bundle-budget: index chunk back under its 63,000 B gzip budget). */
const JudgeChecklist = lazy(() =>
  import('../components/JudgeChecklist').then((m) => ({ default: m.JudgeChecklist })),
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

export function Overview({ adapter, query, refreshTick, connectionTick }: ScreenProps) {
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
  const connection = useLoad(() => adapter.getConnection(), [adapter, refreshTick, connectionTick]);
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
        note: 'Ledger op1–op5 (direct handleOps, historical); op6 via self-hosted bundler 2026-12-13 (tx 0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c) is evidence-cited, not in this ledger. No indexer — beyond the recorded ops is unavailable, not zero.',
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
  // eslint-disable-next-line react-hooks/exhaustive-deps -- refreshTick is the intentional snapshot re-read trigger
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
    // Sidebar / palette / footer "Judge checklist" requests: open the
    // disclosure AND scroll to it (opening alone is invisible from the
    // footer or another route). The session flag covers a request made
    // before Overview mounted (adapter still loading) — the event alone
    // would have been lost. Consumed here so returning to Overview
    // later does not reopen/scroll unasked.
    const open = () => {
      try {
        sessionStorage.removeItem(GUIDE_SHOW_STORAGE_KEY);
      } catch { /* storage unavailable — event path still works */ }
      if (checklistRef.current) checklistRef.current.open = true;
      // After the shell's route-change scroll-to-top, not before it.
      window.setTimeout(() => jumpTo('judge-checklist'), 60);
    };
    let queued = false;
    try {
      queued = sessionStorage.getItem(GUIDE_SHOW_STORAGE_KEY) !== null;
    } catch { /* storage unavailable */ }
    if (queued) open();
    window.addEventListener(GUIDE_SHOW_EVENT, open);
    return () => window.removeEventListener(GUIDE_SHOW_EVENT, open);
  }, []);


  /* Lookup hero (explorer pattern, GasPass routing): a 66-char hex
     hash goes to the Transaction Explorer point lookup exactly as
     global search does (sessionStorage prefill, never a claim the
     hash exists). Screen-name search is NOT duplicated here — the
     topbar global search (Ctrl/⌘+K) owns it; this field is the
     hash point lookup only. Policy/user inspection stays in the
     query bar above — this field cannot set it, so an address gets
     an honest pointer, not a fake search. */
  const [lookup, setLookup] = useState('');
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [settledUnit, setSettledUnit] = useState<'gwei' | 'phrs'>('gwei');
  const lookupTrim = lookup.trim();
  const lookupIsHash = /^0x[0-9a-fA-F]{64}$/.test(lookupTrim);
  const goHashLookup = (hash: string) => {
    try { sessionStorage.setItem('gaspass-tx-hash-prefill', hash); } catch { /* explorer still works by hand */ }
    window.location.hash = '#/transactions';
    window.setTimeout(() => window.dispatchEvent(new Event('gaspass-tx-hash-prefill')), 0);
  };
  const submitLookup = (e: { preventDefault: () => void }) => {
    e.preventDefault();
    if (lookupIsHash) { setLookupError(null); goHashLookup(lookupTrim); return; }
    if (/^0x[0-9a-fA-F]{40}$/.test(lookupTrim)) {
      setLookupError('That is an address — policy/user inspection uses the query bar above this screen. This lookup accepts a UserOp/tx hash only; screen search lives in the topbar global search (Ctrl/⌘+K).');
      return;
    }
    setLookupError(lookupTrim
      ? 'That is not a 66-character hash (0x + 64 hex). Nothing was searched or invented — screen search lives in the topbar global search (Ctrl/⌘+K).'
      : 'Enter a UserOp/tx hash (0x + 64 hex). Screen search lives in the topbar global search (Ctrl/⌘+K).');
  };
  /* Ranked verified ops: settled descending, no-settlement last.
     Ranking is presentation only — values are the dated record. */
  const rankedOps = useMemo(() => [...LIVE_OPS]
    .map((op) => ({ op, acct: opAccounting(op) }))
    .sort((a, b) => {
      const av = a.acct?.settledGwei ?? null;
      const bv = b.acct?.settledGwei ?? null;
      if (av === null && bv === null) return 0;
      if (av === null) return 1;
      if (bv === null) return -1;
      return av === bv ? 0 : av > bv ? -1 : 1;
    }), []);

  const loading = budget.loading || policy.loading || paymaster.loading;
  const loadError = budget.error ?? policy.error ?? paymaster.error;
  const src: SourceKind = demo ? 'demo' : 'onchain';

  return (
    <div className="tq-overview">
      {/* Owner-approved v3 light editorial hero (2026-12-14):
          presentation + dated verified record only; the operational
          lookup/verdict/KPI dashboard follows unchanged below. */}
      <HeroV3 />
      {/* Shortcut chips sit right after the hero (moved 2026-12-15 so
          the demo is one scroll from the top, not below the lookup
          form). Cleanup (2026-12-14): the chip nav duplicated the
          shell menu and the hero CTAs (Proof / Policies /
          Transactions / Limitations / GitHub / npm all live there),
          so only the two non-duplicated actions remain: opening the
          judge checklist, and the single demo link — the current
          v13 recording (royal blue + white UI, 205 PROS locked,
          Judge Verify-All; recorded before the Dec-15 native
          extension, so its boundary/control figures are
          recording-time history; v9 and earlier stay as history). */}
      <nav className="tq-chips" aria-label="Shortcuts">
        <button type="button" className="tq-chip tq-chip-ghost" onClick={() => { if (checklistRef.current) checklistRef.current.open = true; jumpTo('judge-checklist'); }}>Judge checklist · ~2 min</button>
        <span className="spacer" />
        <a className="tq-chip tq-chip-ext" href="https://github.com/Nsarosh/gaspass/releases/tag/demo-v13" target="_blank" rel="noreferrer" aria-label="Demo video · v13 recording (pre-Dec-15/16 counts) · 2:51 — recorded before the Dec-15/16 extensions, recording-time counts (opens in a new tab)">Demo video · v13 recording (pre-Dec-15/16 counts) · 2:51 <span aria-hidden="true">↗</span></a>
      </nav>
      {/* Lookup hero (compact, search-first): one field, three
          shortcuts. Replaces the poster hero + journey block; the
          journey lives in the judge checklist below the fold. */}
      <section className="tq-lookup" aria-label="Overview lookup">
        <div className="tq-lookup-head">
          <div>
            <h2 className="tq-overview-title">Overview</h2>
            <p className="tq-scope">
              Native-first, dual-rail gas sponsorship on Pharos Atlantic: the
              native type-0x53 sponsor pays gas for ordinary transactions, and
              the ERC-4337 paymaster rail sponsors each UserOperation (a
              user&rsquo;s action) under policy budgets, quotas and
              reservations.{' '}
              <strong>Why the model matters:</strong> caps bound the sponsor&rsquo;s worst case{' '}
              <em>before</em> execution; settlement reconciles to the wei (smallest
              unit) under I1: realised + unspent = settled.
            </p>
          </div>
          <p className="tq-network">
            <strong>Pharos Atlantic</strong> · chain {VERIFIED_DEPLOYMENT_RECORD.chainId}
            {' · '}
            {demo
              ? <>RPC <strong>NOT CONNECTED</strong> — demo mode attempts no connection</>
              : connection.loading
                ? <>RPC <strong>UNKNOWN</strong> — check in flight</>
                : connection.data?.status === 'connected'
                  ? <>RPC <strong>connected</strong>{connection.data.chainId !== undefined ? ` · reported chain ${connection.data.chainId}` : ''}{connection.data.blockNumber !== undefined ? ` · block ${connection.data.blockNumber.toLocaleString('en-US')}` : ''}</>
                  : <>RPC <strong>UNKNOWN / NOT CONNECTED</strong> — current values stay UNKNOWN, never stale</>}
            {!demo && connection.data?.rpcUrl ? <><br /><code className="mono tq-rpc">{connection.data.rpcUrl}</code></> : null}
          </p>
        </div>
        <form className="tq-search" onSubmit={submitLookup} role="search">
          <label className="sr-only" htmlFor="tq-lookup-input">Look up a UserOp or transaction hash</label>
          <input
            id="tq-lookup-input"
            className="tq-search-input mono"
            type="text"
            value={lookup}
            onChange={(e) => { setLookup(e.target.value); setLookupError(null); }}
            onKeyDown={(e) => { if (e.key === 'Escape') { setLookup(''); setLookupError(null); } }}
            placeholder="Look up UserOp / tx hash (0x + 64 hex) — screen search: Ctrl/⌘+K"
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            aria-describedby={lookupError ? 'tq-lookup-error' : 'tq-lookup-hint'}
            aria-invalid={lookupError ? true : undefined}
          />
          <button type="submit" className="tq-search-btn">Look up</button>
        </form>
        {lookupIsHash ? (
          <ul className="tq-search-results" aria-label="Lookup suggestions">
            <li>
              <button type="button" onClick={() => goHashLookup(lookupTrim)}>
                Look up hash {lookupTrim.slice(0, 10)}…{lookupTrim.slice(-6)}
                <span>Transaction Explorer · point lookup — existence is checked there, not claimed here</span>
              </button>
            </li>
          </ul>
        ) : null}
        {lookupError ? (
          <p className="tq-lookup-error" id="tq-lookup-error" role="alert">{lookupError}</p>
        ) : (
          <span className="sr-only" id="tq-lookup-hint">Hash lookup opens the Transaction Explorer prefilled. Policy/user inspection stays in the query bar above; screen search lives in the topbar global search.</span>
        )}
      </section>

      {/* How-it-works diagrams (webimp S2): flow + two rails, right
          after the lookup so the mechanism is clear before the
          verdict/KPI/proof record below. Presentation only. */}
      <HowItWorksDiagrams />

      {/* Verdict strip: one line — posture + reason + streams +
          freshness. Merges the old hero verdict and exec head. */}
      <section className="tq-verdict" aria-label="Current verdict">
        <TrustStatePill state={posture.state} />
        <span className="tq-verdict-reason">{posture.reason}</span>
        <span className="tq-verdict-sep" aria-hidden="true">·</span>
        <span>{intel.data
          ? intel.data.stream.mode === 'disabled'
            ? 'Streams OFF — base-quota settlement only'
            : `Stream ${intel.data.stream.mode}`
          : 'Streams UNKNOWN'}</span>
        <span className="spacer" />
        <a href="#/security">Security Center →</a>
      </section>

      {/* Dec-13 live proofs: op6 + quota unit, outside the I1
          ledger — first-viewport so "5 ops" never reads as the
          whole record. I1 totals below are unchanged. */}
      <Dec13LiveProofs />

      {/* KPI row: the four lead facts, each once, each sourced.
          Runway and bytecode are tertiary — Key Ledgers below. */}
      <section className="tq-kpis" aria-label="Key figures">
        <div className={`tq-kpi${!budget.data && !budget.loading ? ' is-unknown' : ''}`}>
          {/* Source tag is earned by a successful read only (bug-hunt
              2026-12-16): live mode with no budget data is UNKNOWN /
              NOT CONNECTED, never LIVE READ beside an UNKNOWN value. */}
          <div className="tq-kpi-label">Available to queried user <span className="tq-src">{demo ? 'DEMO SAMPLE' : budget.data ? 'LIVE READ' : budget.loading ? 'READING' : 'UNKNOWN — NOT CONNECTED'}</span></div>
          <div className="tq-kpi-value num" aria-busy={budget.loading || undefined}>
            {budget.data
              ? budget.data.unlimited ? 'Unlimited' : formatWei(budget.data.available)
              : budget.loading ? <span className="tq-reading">Reading…</span> : 'UNKNOWN'}
          </div>
          <div className="tq-kpi-context">
            {budget.data
              ? budget.data.unlimited
                ? 'No global budget cap on this policy (sponsorBudget = 0).'
                : `Per-user availability${utilizationPct !== null ? ` · ${utilizationPct.toFixed(1)}% of sponsor budget spent` : ''} — other users’ reservations are not subtracted.`
              : budget.loading ? 'Reading budget…' : 'Budget unread — see the error below; nothing is estimated.'}
          </div>
          {budget.data && !budget.data.unlimited ? (
            <>
              {budgetSegments ? (
                <CompositionStrip segments={budgetSegments} ariaLabel="Sponsor budget composition: spent, reserved, available" />
              ) : null}
              <dl className="tq-trio num">
                <div><dt>Total budget</dt><dd>{formatWei(budget.data.total)}</dd></div>
                <div><dt>Spent</dt><dd>{formatWei(budget.data.spent)}</dd></div>
                <div><dt>Reserved (queried user)</dt><dd>{formatWei(budget.data.reservedForQueriedUser)}</dd></div>
                <div><dt>All policies spent</dt><dd>{formatWei(budget.data.totalSpentAllPolicies)}</dd></div>
              </dl>
            </>
          ) : null}
        </div>
        <div className={`tq-kpi${!paymaster.data && !paymaster.loading ? ' is-unknown' : ''}`}>
          <div className="tq-kpi-label">EntryPoint deposit <span className="tq-src">{demo ? 'DEMO SAMPLE' : paymaster.data ? 'LIVE READ' : paymaster.loading ? 'READING' : 'UNKNOWN — NOT CONNECTED'}</span></div>
          <div className="tq-kpi-value num" aria-busy={paymaster.loading || undefined}>
            {paymaster.data ? formatWeiShort(paymaster.data.deposit) : paymaster.loading ? <span className="tq-reading">Reading…</span> : 'UNKNOWN'}
          </div>
          <div className="tq-kpi-context">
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
        <div className="tq-kpi">
          <div className="tq-kpi-label">Verified UserOps · I1 ledger <span className="tq-src">VERIFIED RECORD</span></div>
          <div className="tq-kpi-value num">{includedLive} / {LIVE_OPS.length} <span className="tq-kpi-unit">included</span></div>
          <OutcomeTicks
            ariaLabel="Verified live operations by outcome"
            items={LIVE_OPS.map((op) => ({
              label: op.tag.split('-')[0],
              ok: op.handleOpsTx.status === 1,
              detail: op.handleOpsTx.status === 1 ? `included, block ${op.handleOpsTx.block.toLocaleString('en-US')}` : 'failed, status 0 (AA95 out of gas)',
            }))}
          />
          <div className="tq-kpi-context">Ledger op1–op5 only: op1 failed (AA95 out of gas); op4/op5 direct handleOps (historical). Dec-13 op6 + quota proofs are in the strip above, outside this count. No public bundler, no indexer.</div>
        </div>
        <div className="tq-kpi">
          <div className="tq-kpi-label">I1 identity <span className="tq-src">COMPUTED</span></div>
          <div className="tq-kpi-value num">{formatGwei(liveTotals.settledGwei).replace(' gwei', '')} <span className="tq-kpi-unit">gwei settled</span></div>
          <CompositionStrip
            ariaLabel="I1 settled total split"
            segments={[
              { label: 'Realised', value: Number(liveTotals.realisedGwei), color: 'var(--chart-navy)', detail: formatGwei(liveTotals.realisedGwei) },
              { label: 'Unspent reserve', value: Number(liveTotals.unspentGwei), color: 'var(--chart-unspent)', detail: formatGwei(liveTotals.unspentGwei) },
            ]}
          />
          <div className="tq-kpi-context num">
            Realised {formatGwei(liveTotals.realisedGwei)} + Unspent {formatGwei(liveTotals.unspentGwei)} = Settled {formatGwei(liveTotals.settledGwei)} ({formatWeiExact(gweiToWei(liveTotals.settledGwei))})
          </div>
          <div className="tq-kpi-context">{liveFailures.length === 0 ? 'Holds wei-exact, recomputed in-app — not a hardcoded PASS. Ledger op2–op5 only; Dec-13 proofs excluded, totals unchanged.' : `FAILS: ${liveFailures.join('; ')}`}</div>
        </div>
      </section>

    {/* Judge checklist immediately after the KPI row —
        discoverable without hunting; summary stays visible. */}
      <details className="detail-block premium-checklist tq-checklist" id="judge-checklist" ref={checklistRef}>
        <summary><span> Judge checklist <span className="detail-sub">— five checks, about two minutes; each states what it does not prove</span></span></summary>
        <div className="detail-body">
          {/* Cleanup (2026-12-14): the judge-journey nav that sat here
              repeated the checklist's five steps verbatim (GUIDE_STEPS
              is JUDGE_STEPS mapped) — the checklist below is the one
              presentation, with detail + not-proven boundary per step. */}
          <Suspense fallback={<SkeletonCard />}>
            <JudgeChecklist />
          </Suspense>
        </div>
      </details>


      {/* Native sponsor (Track 1): organizer-funded 2026-12-13,
          21 sponsored cumulative (2+6+5+8, Dec-13/15/16). Dated
          verified record — this card does not read the
          SponsorRegistry over RPC, so the present-day locked
          balance is UNKNOWN here, never restated as a live figure
          and never zero-filled. */}
      <section className="tq-native" aria-label="Native sponsor status">
        <div className="tq-native-head">
          <h2>Native sponsor · Track 1</h2>
          <span className="tq-src">VERIFIED RECORD · 2026-12-13/15/16</span>
          <span className="dv-status ok">Funded · 21 sponsored proven</span>
        </div>
        <dl className="tq-native-grid num">
          <div><dt>Sponsor contract</dt><dd><a className="mono" href="https://atlantic.pharosscan.xyz/address/0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3" target="_blank" rel="noreferrer" aria-label="0x1f87…32dB3 — native sponsor contract 0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3 on Pharosscan (opens in a new tab)">0x1f87…32dB3 <span aria-hidden="true">↗</span></a></dd></div>
          <div><dt>Registry cap</dt><dd>10 gwei</dd></div>
          <div><dt>Locked by organizer</dt><dd>205 PROS</dd></div>
          <div><dt>Locked after proof</dt><dd>204.997850804 PROS</dd></div>
          <div><dt>Sponsored</dt><dd>21 (2+11+8, Dec-13/15/16) · fees 0.002149196 PROS</dd></div>
          <div><dt>Boundary run(0) · status 0</dt><dd><a className="mono" href="https://atlantic.pharosscan.xyz/tx/0x0450787374fa35e20cf8a05acc9447d59fe0b965bc5a95cec5a3d2c4369d8992" target="_blank" rel="noreferrer" aria-label="0x0450…8992 — boundary transaction 0x0450787374fa35e20cf8a05acc9447d59fe0b965bc5a95cec5a3d2c4369d8992 on Pharosscan (opens in a new tab)">0x0450…8992 <span aria-hidden="true">↗</span></a></dd></div>
          <div><dt>Control run(1) · status 1</dt><dd><a className="mono" href="https://atlantic.pharosscan.xyz/tx/0xcd9297da19f99fcb23b3eece8cae820dc5d5e05c059ef6d1c6da7d126d8ec8af" target="_blank" rel="noreferrer" aria-label="0xcd92…8af — control transaction 0xcd9297da19f99fcb23b3eece8cae820dc5d5e05c059ef6d1c6da7d126d8ec8af on Pharosscan (opens in a new tab)">0xcd92…8af <span aria-hidden="true">↗</span></a></dd></div>
          <div><dt>Sender delta (all 21)</dt><dd>0 wei</dd></div>
          <div><dt>Budgets A/B</dt><dd>0/0 fail-closed</dd></div>
          <div><dt>Lock tx · block 34,574,573</dt><dd><a className="mono" href="https://atlantic.pharosscan.xyz/tx/0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8" target="_blank" rel="noreferrer" aria-label="0xf074…50a8 — funding lock transaction 0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8 on Pharosscan (opens in a new tab)">0xf074…50a8 <span aria-hidden="true">↗</span></a></dd></div>
        </dl>
        <p className="tq-native-note">Source verified. Organizer locked 205 PROS 2026-12-13; boundary run(0) reverted as expected (status 0), control run(1) succeeded (status 1). Eleven more sponsored 2026-12-15 (M: 6, F: 5) plus 8 round-3 on 2026-12-16 — <strong>21 cumulative, sender delta 0 wei on all 21</strong>, cumulative fees 0.002149196 PROS (Dec-15: 0.001105833), wei-exact. No sponsored-spend exposure left open. Locked is not spent: remainder returns to Event Treasury after judging. Reserve, two layers: the sender-quota ledger keeps the full reserve (gasLimit × maxFeePerGas) with no quota refund; locked funds are charged only the actual fee (gasUsed × fee). 205 PROS is not more capital-efficient per tx than ~45 PROS / 2 gwei (~68,333 vs ~75,000 max-size reserves); it buys a higher fee ceiling, not efficiency. Dated record, not a live registry read: present-day locked balance <strong>UNKNOWN</strong> here.</p>
      </section>

      {/* Chart + ranked ops split (2:1). Settled gas per verified op
          is the dated record in both modes — never a live series;
          op1 has no settlement and gets no bar, never a zero bar. */}
      <div className="tq-split">
        <ChartCard
          title="Settled gas by verified UserOp"
          sub="I1 ledger, dated record 2026-12-11/12 · realised + unspent reserve per op · Dec-13 proofs excluded"
          actions={(
            <SegmentedControl
              ariaLabel="Settled gas unit"
              options={[{ value: 'gwei' as const, label: 'gwei' }, { value: 'phrs' as const, label: 'PHRS' }]}
              value={settledUnit}
              onChange={setSettledUnit}
            />
          )}
          table={(
            <table className="data">
              <thead><tr><th scope="col">Op</th><th scope="col">Paymaster</th><th scope="col" className="num">Block</th><th scope="col" className="num">actualGasCost</th><th scope="col" className="num">Settled</th><th scope="col">I1</th></tr></thead>
              <tbody>
                {LIVE_OPS.map((op) => {
                  const acct = opAccounting(op);
                  return (
                    <tr key={op.tag}>
                      <td><strong>{op.tag.split('-')[0]}</strong></td>
                      <td className="secondary">{op.paymasterKind}</td>
                      <td className="num">{op.handleOpsTx.block.toLocaleString('en-US')}</td>
                      <td className="num">{op.uoe ? formatGwei(op.uoe.actualGasCostGwei) : '—'}</td>
                      <td className="num">{acct ? (settledUnit === 'gwei' ? formatGwei(acct.settledGwei) : formatGweiAsPhrs(acct.settledGwei)) : '—'}</td>
                      <td>{acct === null
                        ? <span className="dv-status na">No settlement</span>
                        : acct.identityHolds
                          ? <span className="dv-status ok">Holds</span>
                          : <span className="dv-status bad">Fails · Δ {formatGwei(acct.differenceGwei)}</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={3}>Total — {includedLive} settled ops</td>
                  <td className="num">{formatGwei(liveTotals.realisedGwei)}</td>
                  <td className="num">{settledUnit === 'gwei' ? formatGwei(liveTotals.settledGwei) : formatGweiAsPhrs(liveTotals.settledGwei)}</td>
                  <td>{liveFailures.length === 0 ? <span className="dv-status ok">Holds</span> : <span className="dv-status bad">Fails</span>}</td>
                </tr>
              </tfoot>
            </table>
          )}
          tableCaption="Same data as the chart, as a table — exact values, computed not hardcoded."
        >
          <p className="chart-axis-caption">
            Settled ({settledUnit === 'gwei' ? 'gwei' : 'PHRS'}) per op · bar height ∝ settled amount ·{' '}
            <strong>× = no settlement</strong> (failed op, not zero)
          </p>
          <div className="tq-settled-chart" role="img" aria-label={`Settled gas per verified op in ${settledUnit === 'gwei' ? 'gwei' : 'PHRS'}: ${LIVE_OPS.map((op) => { const a = opAccounting(op); return `${op.tag.split('-')[0]} ${a ? (settledUnit === 'gwei' ? formatGwei(a.settledGwei) : formatGweiAsPhrs(a.settledGwei)) : 'no settlement'}`; }).join(', ')}`}>
            {LIVE_OPS.map((op) => {
              const acct = opAccounting(op);
              const pct = acct && maxSettledGwei > 0 ? (Number(acct.settledGwei) / maxSettledGwei) * 100 : 0;
              return (
                <div className="tq-bar-col" key={op.tag} aria-hidden="true">
                  <span className="tq-bar-value num">{acct ? (settledUnit === 'gwei' ? formatGwei(acct.settledGwei).replace(' gwei', '') : formatGweiAsPhrs(acct.settledGwei)) : 'n/a'}</span>
                  <span className="tq-bar-track">
                    {acct
                      ? <span className="tq-bar" style={{ height: `${Math.max(2, pct)}%` }} />
                      : <span className="tq-bar-none" aria-hidden="true">×</span>}
                  </span>
                  <span className="tq-bar-label">{op.tag.split('-')[0]}</span>
                </div>
              );
            })}
          </div>
          <p className="tq-chart-note">
            <span className="tq-src">VERIFIED RECORD</span>{' '}
            {formatGwei(liveTotals.releasedGwei)} released from reservations. op1:{' '}
            <code className="mono">FailedOp(0, &quot;AA95 out of gas&quot;)</code> — no UserOperationEvent, no settlement, no bar.
            Source: {LIVE_EVIDENCE_SOURCE}.
          </p>
        </ChartCard>

        <section id="verified-ops" className="tq-ops" tabIndex={-1} aria-label="Latest verified UserOperations, ranked by settled gas">
          <div className="tq-ops-head">
            <h2>Latest verified ops</h2>
            <a href="#/proof?tab=userops">Full evidence →</a>
          </div>
          <p className="tq-ops-caption">Ranked by settled gas, descending · I1 ledger dated 2026-12-11/12 · Dec-13 proofs above sit outside this table · no indexer, so no fuller history is stated</p>
          <div className="table-wrap">
            <table className="data table-compact tq-ops-table">
              <thead>
                <tr><th scope="col" className="num">#</th><th scope="col">Op</th><th scope="col">Outcome</th><th scope="col" className="num">Settled</th><th scope="col"><span className="sr-only">Verify</span></th></tr>
              </thead>
              <tbody>
                {rankedOps.map(({ op, acct }, i) => (
                  <tr key={op.tag} className={op.handleOpsTx.status === 1 ? undefined : 'is-failed'}>
                    <td className="num tq-rank">{i + 1}</td>
                    <td><strong>{op.tag.split('-')[0]}</strong> <span className="secondary">{op.paymasterKind}</span></td>
                    <td>{op.handleOpsTx.status === 1
                      ? <span className="premium-outcome ok">Included</span>
                      : <span className="premium-outcome bad">Failed · status 0</span>}</td>
                    <td className="num">
                      {acct ? formatGwei(acct.settledGwei) : '—'}
                      {acct ? <ShareBar value={Number(acct.settledGwei)} max={maxSettledGwei} /> : null}
                    </td>
                    <td className="tq-ops-verify"><a href="#/transactions" onClick={() => { try { sessionStorage.setItem('gaspass-tx-hash-prefill', op.userOpHash); } catch { /* ignore */ } }}>Look up</a></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="tq-chart-note">
            {liveFailures.length === 0
              ? 'Every live invariant holds (I1 identity, SpendSettled consistency, reserve split, deposit delta, base-only settlement).'
              : `Computed check FAILS: ${liveFailures.join('; ')}`}
          </p>
        </section>
      </div>

      {loading ? (
        <div className="metric-grid section-gap" role="status" aria-busy="true" aria-label="Loading key ledgers">
          <SkeletonCard /><SkeletonCard /><SkeletonCard /><SkeletonCard />
        </div>
      ) : loadError ? (
        <ErrorCard error={loadError} onRetry={() => { budget.reload(); policy.reload(); paymaster.reload(); }} />
      ) : budget.data ? (
        <>
          <div className="section-head" id="key-ledgers" tabIndex={-1}><h2>Key ledgers</h2><span className="section-sub">Every value names its source; unavailable is stated, never zero-filled</span></div>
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
            <h3 className="top1-metric-group">Runway &amp; bytecode — tertiary <span>estimate and dated record, kept out of the KPI row</span></h3>
            <MetricCard
              label="Runway (estimate)"
              icon="activity"
              value={runway.status === 'known' ? `~${runway.opsRemaining?.toLocaleString('en-US')} ops` : '—'}
              sub={runway.status === 'known' && runway.meanBurnWei !== null
                ? `Mean realised burn ${formatWeiShort(runway.meanBurnWei)} / op over ${runway.sampleOps} settled live ops. ${demo ? 'Recorded unit deposit' : 'Live-read deposit'} ÷ mean burn. Estimate only.`
                : 'Runway UNKNOWN — deposit unread or no burn sample; never estimated from nothing.'}
              source={runway.status === 'known' ? (demo ? 'record' : 'estimate') : 'unavailable'}
            />
            <MetricCard
              label="Paymaster bytecode"
              icon="doc"
              value={`${CONTRACT_SIZES.livePaymaster.toLocaleString('en-US')} B`}
              sub={`${CONTRACT_SIZES.livePaymasterMargin.toLocaleString('en-US')} B margin under the EIP-170 limit of ${CONTRACT_SIZES.eip170Limit.toLocaleString('en-US')} B, verified by eth_getCode — a dated record, not a live read in this session.`}
              source="record"
            />
          </div>

          <div className="grid cols-2 section-gap">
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
              {criticalCount !== null && criticalCount > 0 ? (
                <p className="secondary mt-5 text-135">{criticalCount} critical security event(s) in the recent window — see Security Center.</p>
              ) : null}
              <div className="divider" />
              <dl className="kv">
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

            {/* Queried-user quota detail — budget split itself is the
                KPI card's composition strip above (stated once). */}
            <Card>
              <CardHead title="Queried user quota" sub="Spend against quota for the queried user" />
              <dl className="kv">
                <dt>Queried user spent</dt><dd className="num">{quota.data ? formatWei(quota.data.userSpent) : '—'} · {quota.data ? `${quota.data.userTxCount.toString()} tx(s)` : ''}</dd>
                <dt>Daily spent (user)</dt><dd className="num">{quota.data ? `${formatWei(quota.data.dailySpent)} · ${quota.data.dailyTxCount.toString()} tx(s)` : '—'}</dd>
                <dt>Daily spend remaining</dt><dd className="num">{quota.data ? formatWei(quota.data.dailySpendRemaining) : '—'}</dd>
                <dt>Daily tx remaining</dt><dd className="num" title={quota.data ? exactValueTitle(quota.data.dailyTxRemaining) : undefined}>{quota.data ? formatCount(quota.data.dailyTxRemaining) : '—'}</dd>
              </dl>
              <ProvenanceLine provenance={{ kind: quota.data ? (demo ? 'demo' : 'onchain') : 'unavailable', detail: quota.data ? 'quota read' : undefined, reason: quota.data ? undefined : 'quota unavailable for this query' }} />
            </Card>
          </div>

          <details className="detail-block">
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
                  <thead><tr><th scope="col">Date</th><th scope="col" className="num">Spent</th><th scope="col">Tx</th><th scope="col">Rejected</th></tr></thead>
                  <tbody>
                    {seriesPoints.map((p) => (
                      <tr key={p.date}>
                        <td>{p.date}</td>
                        <td className="num">{formatWeiShort(p.spentWei)}</td>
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
              <li><strong>Detector alerts on this screen:</strong> not scanned here — the bounded browser-local detector feed runs only while Sponsor Intelligence is open (singleton plus unit/proof paymasters when configured, labelled window, UNKNOWN when unavailable; no hosted backend, indexer, or background monitoring). <strong>Detector-inferred D2 fallback episodes</strong> remain unavailable everywhere — no dedicated fallback event exists in the contracts; observed fallback-kind events on Sponsor Intelligence are not inferred episodes. The monitor figures above are the dated snapshot (2026-12-11 ~04:04 Dhaka), not refreshed by the feed.</li>
              <li><strong>Full transaction history:</strong> unavailable live — no indexer over EntryPoint <code className="mono">UserOperationEvent</code> logs is configured. Only the op1–op5 ledger above (dated record 2026-12-11/12; op6 bundler + quota proof cited in evidence) is stated as history here, plus point lookups by hash in the Transaction Explorer.</li>
              <li><strong>Streams &amp; trust registry:</strong> unavailable live — streams are OFF on the dashboard-read Atlantic units (no stream controller there; ON only on the latched R-23 closure unit) and no TrustRegistry is deployed, so those reads report UNCONFIGURED / UNKNOWN instead of invented data.</li>
              <li><strong>QuotaEngine:</strong> QuotaEngine maximal live on quota unit only (2026-12-13); advisory-only on legacy/dashboard-read units (quota unit 0x73570EC757E9d7a717E1f5B485874C8146299D2A, streams OFF, not dashboard-read); on legacy units the maximal engine is never fed / never passes validation (old stipends). Quota figures on this screen come from legacy registry/paymaster reads.</li>
            </ul>
          </Card>
            </div>
          </details>
        </>
      ) : null}


      {/* Evidence taxonomy: implemented / verified / historical /
          unavailable / limited are different claims and are never
          merged into one verdict. */}
      <section className="top1-taxonomy" aria-label="What is implemented, verified, historical, unavailable, and limited">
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
              <li>I1-ledger UserOps on record (op1–op5) with I1 wei-exact — figures in the KPI row above, ranked in the ops table.</li>
              <li>Dec-13 live proofs outside the ledger: op6 via our own self-hosted bundler shim and maximal QuotaEngine on the quota unit — strip above the KPI row; I1 totals unchanged.</li>
              <li>VerifyDeployment {VERIFIED_DEPLOYMENT_RECORD.result} for the deployment record.</li>
              <li>Paymaster bytecode size via <code className="mono">eth_getCode</code> — figure in Key Ledgers below.</li>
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
              <li>Full transaction history — no indexer; the stated record is the op1–op5 I1 ledger plus the Dec-13 proofs, not full history.</li>
              <li>No public ERC-4337 bundler — op1–op5 used direct <code className="mono">handleOps</code>; op6 used our own loopback shim only.</li>
              <li>Daily gas consumption and gas savings are not measured — no series is invented.</li>
            </ul>
            <a href="#/transactions">Look up a hash instead →</a>
          </div>
          <div className="top1-taxonomy-cell">
            <h3><span className="top1-kind">Limited</span></h3>
            <ul>
              <li>R-23 closed on the closure unit only; streams OFF on dashboard-read units.</li>
              <li>QuotaEngine maximal live on quota unit only (2026-12-13); advisory-only on legacy/dashboard-read units; PostOpRevertReason live decoding not proven.</li>
              <li>Singleton/unit remain scope-blind; no production-ready claim.</li>
            </ul>
            <a href="#/proof?tab=limitations">Full limitations →</a>
          </div>
        </div>
      </section>

        <details className="detail-block">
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
                <p className="secondary text-125 mt-5">{computeRunway(1n, recordedBurnSamplesWei()).basis} Native registry is not read live here — the 205 PROS lock above is a dated 2026-12-13/15/16 record; present-day value UNKNOWN.</p>
              </Card>
            ) : null}
          </div>
        </details>

        <details className="detail-block">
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
      <details className="detail-block">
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
