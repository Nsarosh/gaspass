/** Proof & Verification Center — judge-friendly evidence explorer
 * (Phase 8.5.79, Sergeant 3).
 *
 * Deployment addresses, contract verification, transaction hashes,
 * explorer links, VerifyDeployment results, B2 verification, D1–D10
 * evidence, test reports, gas benchmarks, security reports, and git
 * commit information. EVERY technical claim links to its actual
 * evidence: repo files, the deployment record, or a live transaction
 * hash. Nothing here is adapter data — this is the verified evidence
 * record (`src/data/liveEvidence.ts`, Sergeant 2, + `src/data/proofEvidence.ts`,
 * Sergeant 3), rendered in BOTH demo and live mode and labelled as such.
 *
 * Honesty rules for this screen:
 * - The I1 ledger is op1/op2/op3/op4/op5. The Dec-13 proofs (op6
 *   self-hosted bundler + maximal QuotaEngine quota unit) are listed
 *   separately, outside the ledger and its I1 totals.
 * - Reconciliation badges are COMPUTED from the values (S2's
 *   ReconciliationPanel), never hardcoded PASS.
 * - Uncomfortable rows are shown, not softened: D-3 REFUTED, D-6 NOT
 *   PROVEN, the open limitations. (Foundry suite fully green since
 *   Phase 8.5.96; current 1,954/0/0.)
 * - The monitor snapshot is POINT-IN-TIME (pinned block 34,357,252,
 *   2026-12-11 ~04:04 Dhaka), not a live feed — its date/age is shown.
 *   The browser-local detector feed (Sponsor Intelligence / Risk Signals only)
 *   does not refresh this evidence record. */
import { copyText } from '../clipboard';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  LIVE_ADDRESSES,
  LIVE_OPS,
  MONITOR_SNAPSHOT,
  OPEN_LIMITATIONS,
  accountingTotals,
  explorerTxUrl,
  formatGwei,
  opAccounting,
} from '../data/liveEvidence';
import {
  B2_VERIFICATION,
  CONTRACT_SIZES,
  DECISIONS_D1_D10,
  DECISION_STATUS_LABEL,
  DEPLOYMENT_CONTRACTS,
  GAS_BENCHMARKS,
  PROOF_LEDGER_HEADLINE,
  REPO_FACTS,
  TEST_EVIDENCE,
  VERIFY_DEPLOYMENT,
  explorerAddress,
} from '../data/proofEvidence';
import { Badge, Card, CardHead, CopyButton, EditorialHead, EmptyState, Icon, Tabs, useToast } from '../components/ui';
import {
  buildProofReport,
  parseProofTab,
  proofReportFilename,
  proofShareUrl,
  serializeProofReport,
  serializeProofReportMarkdown,
  type ProofTabId,
} from '../proofReport';
import { PostureBlock } from '../components/TrustStatus';
import { Dec13LiveProofs } from '../components/Dec13LiveProofs';
import { VerifyAllPanel } from '../components/VerifyAllPanel';
import { ClaimEvidenceIndex, NativeProofTimeline } from '../components/ProofExtras';
import { snapshotPosture, type Provenance } from '../trust';
import { CompositionLegend, CompositionStrip, LimitMeter, OutcomeTicks, ShareBar } from '../components/dataviz';
import {
  CostComparisonChart,
  GasPassNetworkDiagram,
  ReconciliationPanel,
  type ReconciliationRow,
} from '../components/visualizations';

type TabId = ProofTabId;

const TABS: { id: TabId; label: string }[] = [
  { id: 'deployment', label: 'Deployment' },
  { id: 'userops', label: 'Live UserOps' },
  { id: 'verification', label: 'Verification' },
  { id: 'tests', label: 'Tests & gas' },
  { id: 'limitations', label: 'Open limitations' },
];

/** One-line orientation per tab (top1 S2): what kind of evidence is
 * on screen and how current it is, stated before the tables so a
 * reader never has to infer provenance from a badge. */
const TAB_INTRO: Record<TabId, string> = {
  deployment: 'What is actually deployed on Atlantic — and, just as explicitly, what is implemented but NOT deployed. Every 20-byte address links to the explorer; ids that are not addresses say so and carry no explorer link.',
  userops: 'The op1–op5 I1 ledger and its reserve transactions, with the I1 identity computed from the values — plus the Dec-13 live proofs (op6 bundler, quota unit) and the 13-transaction native proof timeline outside that ledger. The monitor snapshot at the end is historical (pinned block), not a live feed.',
  verification: 'Independent checks of the deployment record: deployment verification, provenance re-derivation, and the D-1–D-10 decision ledger — including REFUTED and NOT PROVEN rows, shown unsoftened.',
  tests: 'Measured results: contract/SDK/app test counts, gas benchmarks, and contract sizes. Local-build figures are labelled as such and are not deployment claims.',
  limitations: 'What is limited, accepted as a bound, unavailable, or simply not proven. Read this tab before scoring any other claim on this page.',
};

/** Evidence-status finder (top1 S2): the five honesty states used
 * across this record, each pointing at the tab that proves it.
 * Wording mirrors the underlying records; nothing here upgrades a
 * state (implemented is not deployed, historical is not live). */
const EVIDENCE_STATES: { state: string; tone: 'success' | 'info' | 'warning' | 'danger' | 'neutral'; meaning: string; where: string; tab: TabId }[] = [
  { state: 'Verified', tone: 'success', meaning: 'Deployed on Atlantic and checked: contract addresses, the 5 live UserOps, deployment verification 24 pass / 0 fail / 0 warnings.', where: 'Deployment · Live UserOps · Verification', tab: 'deployment' },
  { state: 'Implemented, not deployed', tone: 'info', meaning: 'Built and tested locally, with no Atlantic deployment in that form: GasStreamController (streams OFF on dashboard-read units), TrustRegistry. (QuotaEngine maximal is live on the quota unit only, 2026-12-13; ScopedAuthorization is live on proof/full-stack/quota units.)', where: 'Deployment (Not deployed rows) · Tests & gas', tab: 'tests' },
  { state: 'Historical', tone: 'neutral', meaning: 'True at a pinned moment, not current state: the monitor snapshot (block 34,357,252, 2026-12-11 ~04:04 Dhaka).', where: 'Live UserOps (snapshot card)', tab: 'userops' },
  { state: 'Limited / accepted bound', tone: 'warning', meaning: 'Works within a disclosed bound: MED-1 (B-1:1, owner decision), no public bundler or indexer, fully-configured QuotaEngine stipend overflows.', where: 'Open limitations', tab: 'limitations' },
  { state: 'Unavailable / not proven', tone: 'danger', meaning: 'No evidence exists yet: D-6 NOT PROVEN, D-3 REFUTED, live PostOpRevertReason decoding, detector-inferred D2 episodes.', where: 'Verification (D-1–D-10) · Open limitations', tab: 'verification' },
];

const DECISION_TONE: Record<string, 'success' | 'warning' | 'danger' | 'neutral' | 'info'> = {
  P: 'success',
  C: 'warning',
  NP: 'danger',
  R: 'danger',
  S: 'info',
  D: 'neutral',
};

const RECORD_PROV: Provenance = { kind: 'record', detail: 'verified Atlantic deployment evidence' };

export function ProofVerification() {
  const { push } = useToast();
  // Shareable deep link: #/proof?tab=userops opens that tab directly.
  const [tab, setTab] = useState<TabId>(() => parseProofTab(window.location.hash));
  useEffect(() => {
    const onHash = () => setTab(parseProofTab(window.location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  // Judge critical path: #/proof?focus=verify-all (hero CTA) lands
  // directly on the Verify-All panel instead of the top of Proof.
  // Focus moves with the scroll so keyboard / screen-reader users
  // arrive at the same place sighted users do.
  useEffect(() => {
    const jump = (attempt = 0) => {
      const focus = window.location.hash.includes('focus=native-timeline')
        ? { tab: 'userops' as TabId, id: 'native-proof-timeline' }
        : window.location.hash.includes('focus=claim-index')
          ? { tab: 'verification' as TabId, id: 'claim-index' }
          : window.location.hash.includes('focus=verify-all')
            ? { tab: null, id: 'judge-verify-all' }
            : null;
      if (!focus) return;
      if (focus.tab) setTab(focus.tab);
      const el = document.getElementById(focus.id);
      if (!el) {
        // Tab switch has not rendered yet — retry after it does,
        // bounded: a missing target must not spin a timer forever.
        if (attempt < 10) window.setTimeout(() => jump(attempt + 1), 160);
        return;
      }
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
      el.focus({ preventScroll: true });
    };
    // After the shell's route-change scroll-to-top, not before it.
    const t = window.setTimeout(() => jump(), 80);
    const onHash = () => jump();
    window.addEventListener('hashchange', onHash);
    return () => { window.clearTimeout(t); window.removeEventListener('hashchange', onHash); };
  }, []);
  const selectTab = (next: TabId) => {
    setTab(next);
    // replaceState keeps the shareable URL current without a hashchange
    // (which would scroll/focus the page as if navigating).
    window.history.replaceState(null, '', `#/proof?tab=${next}`);
  };
  const report = useMemo(() => buildProofReport(new Date().toISOString()), []);
  // Tamper-on must never leak into an export: while the panel's
  // tamper test is ticked, export is disabled with a visible warning.
  const [tamperOn, setTamperOn] = useState(false);
  const exportReport = (format: 'json' | 'md') => {
    if (tamperOn) return;
    const generatedAt = new Date().toISOString();
    const blob = new Blob(
      [format === 'json' ? serializeProofReport(generatedAt) : serializeProofReportMarkdown(generatedAt)],
      { type: format === 'json' ? 'application/json;charset=utf-8' : 'text/markdown;charset=utf-8' },
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = proofReportFilename(generatedAt, format);
    // Anchor must be in the document and the blob URL must outlive
    // the click: revoking synchronously can cancel the download
    // (Firefox/Safari), leaving a success toast and no file.
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    push(
      'success',
      `Proof report exported (${format === 'json' ? 'JSON' : 'Markdown'}). It is the verified evidence record with computed I1, Verify-All, the 13 native sponsored records and open limitations — not a live read; present-day locked balance is UNKNOWN; verify hashes on the explorer.`,
    );
  };
  const copyTabLink = () => {
    void copyText(proofShareUrl(window.location.href, tab)).then((ok) =>
      push(ok ? 'success' : 'error', ok ? `Link to the “${tab}” proof tab copied.` : 'Copy failed — copy the address bar URL instead.'),
    );
  };
  const [decisionFilter, setDecisionFilter] = useState<string>('all');
  const snap = useMemo(() => snapshotPosture(), []);
  const visibleDecisions = DECISIONS_D1_D10.filter((d) => decisionFilter === 'all' || d.status === decisionFilter);

  const reconciliationRows: ReconciliationRow[] = useMemo(
    () =>
      LIVE_OPS.map((op) => {
        const a = opAccounting(op);
        return {
          id: op.tag,
          label: `${op.tag} — ${op.paymasterKind} paymaster, block ${op.handleOpsTx.block}`,
          realisedGwei: a?.realisedGwei ?? null,
          unspentGwei: a?.unspentGwei ?? null,
          settledGwei: a?.settledGwei ?? null,
          differenceGwei: a?.differenceGwei ?? null,
          identityHolds: a === null ? null : a.identityHolds,
          note: op.tag === 'op1-singleton' ? 'Bundle tx reverted (0 logs) — no settlement to reconcile.' : undefined,
        };
      }),
    [],
  );
  const totals = useMemo(() => accountingTotals(), []);
  const wallet = MONITOR_SNAPSHOT.walletA;
  const maxSettledGwei = Math.max(
    0,
    ...LIVE_OPS.map((op) => Number(op.settlement?.baseGwei ?? 0n)),
  );
  const decisionMix = (Object.keys(DECISION_STATUS_LABEL) as (keyof typeof DECISION_STATUS_LABEL)[])
    .map((code) => ({
      code,
      label: DECISION_STATUS_LABEL[code],
      count: DECISIONS_D1_D10.filter((d) => d.status === code).length,
      color:
        code === 'P' ? 'var(--success)'
        : code === 'C' ? 'var(--warning)'
        : code === 'NP' || code === 'R' ? 'var(--danger)'
        : code === 'S' ? 'var(--brand)'
        : 'var(--text-muted)',
    }))
    .filter((d) => d.count > 0);
  const gasRows: { label: string; gas: number; note?: string; strong?: boolean; over?: boolean }[] = [
    { label: 'Full op (reserve + validate + postOp)', gas: GAS_BENCHMARKS.fullOp.total, strong: true, note: `reserve ${GAS_BENCHMARKS.fullOp.reserve.toLocaleString('en-US')} / validate ${GAS_BENCHMARKS.fullOp.validate.toLocaleString('en-US')} / postOp ${GAS_BENCHMARKS.fullOp.postOp.toLocaleString('en-US')}` },
    { label: 'release', gas: GAS_BENCHMARKS.release },
    { label: 'releaseAll(10)', gas: GAS_BENCHMARKS.releaseAll10 },
    { label: 'reserve (warm)', gas: GAS_BENCHMARKS.reserveWarm },
    { label: 'validate (no reservation)', gas: GAS_BENCHMARKS.validateNoReservation },
    { label: 'postOp (no reservation)', gas: GAS_BENCHMARKS.postOpNoReservation },
    { label: 'markValidated', gas: GAS_BENCHMARKS.markValidated },
    { label: 'settle (direct)', gas: GAS_BENCHMARKS.settleDirect },
    { label: 'QuotaEngine check() — fully configured (live units, old stipends)', gas: GAS_BENCHMARKS.engineCheckFullyConfigured, over: true, note: 'Does NOT fit legacy 60k stipend; maximal live on quota unit only 2026-12-13 (check 111,476/95,532 under raised stipends); legacy advisory-only — see Open limitations' },
    { label: 'QuotaEngine check() — realistic', gas: GAS_BENCHMARKS.engineCheckRealistic, note: 'Fits (2,891 margin)' },
    { label: 'QuotaEngine consume() — fully configured, first write', gas: GAS_BENCHMARKS.engineConsumeFullyConfiguredFirstWrite, over: true, note: 'Exceeds the 150k forward stipend — see Open limitations' },
    { label: 'QuotaEngine consume() — realistic', gas: GAS_BENCHMARKS.engineConsumeRealistic, note: 'Fits the 150k forward stipend' },
  ];
  const maxGas = Math.max(...gasRows.map((r) => r.gas));
  const sizeRows: { label: string; size: number; note?: ReactNode; strong?: boolean }[] = [
    { label: 'GasPassPaymaster (live)', size: CONTRACT_SIZES.livePaymaster, strong: true, note: <><Badge tone="success">{CONTRACT_SIZES.livePaymasterMargin.toLocaleString('en-US')} B margin</Badge> (EIP-170 limit {CONTRACT_SIZES.eip170Limit.toLocaleString('en-US')} B; verified by eth_getCode — the earlier 24,562 B figure was stale and is retired); nothing redeployed</> },
    { label: 'GasPassPaymaster (local build)', size: CONTRACT_SIZES.phase178.paymaster, note: 'Lib stipend constants changed; local build only, not deployed' },
    { label: 'GasPassPaymasterLib (local build)', size: CONTRACT_SIZES.phase178.lib },
    { label: 'GasPassRegistry (local build)', size: CONTRACT_SIZES.phase178.registry },
    { label: 'SelfDefendingController (local build)', size: CONTRACT_SIZES.phase178.defender },
    { label: 'QuotaEngine (local build)', size: CONTRACT_SIZES.phase178.quotaEngine, note: 'Not deployed on Atlantic' },
    { label: 'ScopedAuthorization (local build)', size: CONTRACT_SIZES.phase178.scopedAuthorization, note: 'Not deployed on Atlantic' },
  ];

  return (
    <div>
    <div className="proof-screen premium-proof">
      <EditorialHead
        index="01"
        eyebrow="Evidence record"
        title={<>Proof &amp; Verification</>}
        lede="Every technical claim, linked to its evidence. Nothing here is demo data — this is the verified live record."
        meta={<>Pharos Atlantic Testnet · chain 688689</>}
      />

      <p className="premium-evidence-note" role="note">
        <strong>Evidence record — not demo data, not a live feed.</strong> Verified Atlantic
        deployment record, unchanged by the demo/live toggle. Monitor snapshot is point-in-time
        (pinned block 34,357,252, 2026-12-11 ~04:04 Dhaka); the browser-local detector feed on
        Sponsor Intelligence / Risk Signals does not refresh this record.
      </p>

      <div className="premium-ledger premium-proof-ledger cinematic-panel inverse-panel" role="group" aria-label="Evidence headline">
        <div className="premium-cell">
          <div className="premium-label">Deployment verification <span className="premium-src">Verified record</span></div>
          <div className="premium-value num">{VERIFY_DEPLOYMENT.pass}/{VERIFY_DEPLOYMENT.failures}/{VERIFY_DEPLOYMENT.warnings}</div>
          <div className="premium-composition compact">
            <CompositionStrip
              ariaLabel="Deployment verification check outcomes"
              segments={[
                { label: 'Pass', value: VERIFY_DEPLOYMENT.pass, color: 'var(--success)', detail: `${VERIFY_DEPLOYMENT.pass} pass` },
                { label: 'Failures', value: VERIFY_DEPLOYMENT.failures, color: 'var(--danger)', detail: `${VERIFY_DEPLOYMENT.failures} failures` },
                { label: 'Warnings', value: VERIFY_DEPLOYMENT.warnings, color: 'var(--warning)', detail: `${VERIFY_DEPLOYMENT.warnings} warnings` },
              ]}
            />
          </div>
          <div className="premium-sub">{VERIFY_DEPLOYMENT.result} · checked on both RPCs</div>
        </div>
        <div className="premium-cell">
          <div className="premium-label">Live UserOps <span className="premium-src">Verified record</span></div>
          <div className="premium-value num">4 / 5 <span className="premium-unit">included</span></div>
          <OutcomeTicks
            ariaLabel="Live UserOperations by outcome"
            items={LIVE_OPS.map((op) => ({
              label: op.tag.split('-')[0],
              ok: op.handleOpsTx.status === 1,
              detail: op.handleOpsTx.status === 1 ? `included, block ${op.handleOpsTx.block.toLocaleString('en-US')}` : 'failed, status 0 (AA95)',
            }))}
          />
          <div className="premium-sub">op2/op3/op4/op5 succeeded · op1 failed (AA95)</div>
        </div>
        <div className="premium-cell">
          <div className="premium-label">I1 identity <span className="premium-src">Computed</span></div>
          <div className="premium-value num">{formatGwei(totals.settledGwei).replace(' gwei', '')} <span className="premium-unit">gwei</span></div>
          <div className="premium-composition compact">
            <CompositionStrip
              ariaLabel="I1 settled total split"
              segments={[
                { label: 'Realised', value: Number(totals.realisedGwei), color: 'var(--chart-navy)', detail: formatGwei(totals.realisedGwei) },
                { label: 'Unspent reserve', value: Number(totals.unspentGwei), color: 'var(--chart-unspent)', detail: formatGwei(totals.unspentGwei) },
              ]}
            />
            <CompositionLegend
              segments={[
                { label: 'Realised', value: Number(totals.realisedGwei), color: 'var(--chart-navy)', detail: formatGwei(totals.realisedGwei) },
                { label: 'Unspent', value: Number(totals.unspentGwei), color: 'var(--chart-unspent)', detail: formatGwei(totals.unspentGwei) },
              ]}
            />
          </div>
          <div className="premium-sub">Settled total — realised + unspent = settled, wei-exact</div>
        </div>
        <div className="premium-cell">
          <div className="premium-label">Paymaster size <span className="premium-src">Verified record</span></div>
          <div className="premium-value num">{CONTRACT_SIZES.livePaymaster.toLocaleString('en-US')} B</div>
          <div className="premium-composition compact">
            <LimitMeter value={CONTRACT_SIZES.livePaymaster} limit={CONTRACT_SIZES.eip170Limit} ariaLabel="Live paymaster size against the EIP-170 limit" />
            <div className="dv-limit-caption num">
              {((CONTRACT_SIZES.livePaymaster / CONTRACT_SIZES.eip170Limit) * 100).toFixed(1)}% of {CONTRACT_SIZES.eip170Limit.toLocaleString('en-US')} B limit
            </div>
          </div>
          <div className="premium-sub">{CONTRACT_SIZES.livePaymasterMargin.toLocaleString('en-US')} B under the EIP-170 limit</div>
        </div>
      </div>

      <div className="proof-toolbar no-print" role="group" aria-label="Proof report actions">
        <button type="button" className="btn premium-cta" onClick={() => exportReport('json')} disabled={tamperOn}>
          <Icon name="download" size={14} /> Export proof report (JSON)
        </button>
        <button type="button" className="btn sm" onClick={() => exportReport('md')} disabled={tamperOn}>
          <Icon name="download" size={14} /> Export summary (Markdown)
        </button>
        <button type="button" className="btn sm" onClick={() => window.print()}>
          Print proof report
        </button>
        <button type="button" className="btn sm" onClick={copyTabLink}>
          <Icon name="copy" size={14} /> Copy link to this tab
        </button>
        <span className="muted text-12" role="status">
          {tamperOn
            ? 'Export disabled while the Verify-All tamper test is on — untick it below to export the untampered record.'
            : 'Export/print carry computed I1, Verify-All (record + labelled tamper test), all 13 native sponsored records, locked/fees/budgets and open limitations; no chain read — present-day locked balance UNKNOWN.'}
        </span>
      </div>

      <section className="proof-finder no-print" aria-label="How to read this evidence record">
        <h2 className="proof-finder-title">How to read this record — five evidence states</h2>
        <div className="proof-finder-grid">
          {EVIDENCE_STATES.map((e) => (
            <button key={e.state} type="button" className="proof-state" onClick={() => selectTab(e.tab)}>
              {/* Wrap long state labels: nowrap badges clipped at
                  the card edge on desktop (bughunt S2). */}
              <Badge tone={e.tone} style={{ whiteSpace: 'normal', textAlign: 'left', maxWidth: '100%' }}>{e.state}</Badge>
              <span className="proof-state-meaning">{e.meaning}</span>
              <span className="proof-state-where">Find it: {e.where} →</span>
            </button>
          ))}
        </div>
      </section>

      <div id="judge-verify-all" tabIndex={-1}>
        <VerifyAllPanel onTamperChange={setTamperOn} />
      </div>

      <Tabs ariaLabel="Proof and verification sections" idPrefix="proof" tabs={TABS} value={tab} onChange={selectTab} />
      <p className="proof-tab-intro" role="note">{TAB_INTRO[tab]}</p>

      {tab === 'deployment' ? (
        <div role="tabpanel" id="proof-panel-deployment" aria-labelledby="proof-tab-deployment" tabIndex={0}>
        <>
          <div className="grid cols-2 premium-deploy">
            <Card>
              <CardHead index="01" eyebrow="Deployment" title="Deployment" sub="Pharos Atlantic Testnet — chain 688689" />
              <dl className="kv">
                <dt>Network</dt><dd>pharos-atlantic-testnet</dd>
                <dt>Chain ID</dt><dd className="num">688689</dd>
                <dt>Commit</dt>
                <dd>
                  <code className="mono">{REPO_FACTS.deployedCommitShort}</code>{' '}
                  <span className="muted mono" style={{ fontSize: 11.5 }}>{REPO_FACTS.deployedCommit}</span>{' '}
                  <CopyButton value={REPO_FACTS.deployedCommit} label="Copy commit" />
                </dd>
                <dt>Verified</dt><dd><Badge tone="success">verified: true</Badge></dd>
                <dt>Singleton deposit</dt><dd className="num">5 ether EntryPoint deposit + 1 ether stake / 86,400 s</dd>
                <dt>Unit deposit</dt><dd className="num">2 ether, funded and activated</dd>
                <dt>Streams</dt><dd><Badge tone="neutral">OFF — no stream controller</Badge></dd>
              </dl>
            </Card>
            <Card>
              <CardHead index="02" eyebrow="Topology" title="System topology" sub="Live relationships — stream controller disabled (zero address)" />
              <GasPassNetworkDiagram provenance={RECORD_PROV} />
              <p className="secondary" style={{ fontSize: 12.5, marginTop: 8 }}>
                Live account <code className="mono">{LIVE_ADDRESSES.liveAccount.slice(0, 8)}…{LIVE_ADDRESSES.liveAccount.slice(-4)}</code>{' '}
                submitted op1–op5 through EntryPoint v0.7 (direct handleOps, historical) and op6 via self-hosted bundler (2026-12-13, tx 0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c; no public bundler).
              </p>
            </Card>
          </div>

          <Card className="section-gap">
            <CardHead index="03" eyebrow="Addresses" title="Contract addresses" sub="From the filled deployment record — every address links to the explorer" />
            <div className="table-wrap">
              {/* Fixed layout + wrapped note (bughunt S2): nowrap made
                  this 3,571px wide; the note is prose, not a figure. */}
              <table className="data premium-table" style={{ minWidth: 980, tableLayout: 'fixed' }}>
                <caption className="sr-only">Contract addresses with deployment notes and explorer links</caption>
                <colgroup>
                  <col style={{ width: 210 }} />
                  <col style={{ width: 300 }} />
                  <col style={{ width: 330 }} />
                  <col style={{ width: 140 }} />
                </colgroup>
                <thead><tr><th scope="col">Contract</th><th scope="col">Address</th><th scope="col">Note</th><th scope="col"><span className="sr-only">Explorer link</span></th></tr></thead>
                <tbody>
                  {DEPLOYMENT_CONTRACTS.map((row) => {
                    // A 32-byte policy id is not a 20-byte address: it
                    // must not be labelled "Deployed" or sent to the
                    // explorer's /address/ route (top1 S2 fix — the
                    // link previously resolved to the explorer root).
                    const isAddress = row.address !== null && /^0x[0-9a-fA-F]{40}$/.test(row.address);
                    return (
                    <tr key={row.contract} className={row.address ? undefined : 'is-absent'}>
                      <td style={{ whiteSpace: 'normal', overflowWrap: 'anywhere', verticalAlign: 'top' }}>
                        <strong>{row.contract}</strong>
                        <div className={`dv-status ${isAddress ? 'ok' : 'na'}`}>{isAddress ? 'Deployed' : row.address ? 'Policy ID (bytes32) — not an address' : 'Not deployed'}</div>
                      </td>
                      <td className="mono hash-cell" style={{ whiteSpace: 'normal', overflowWrap: 'anywhere', verticalAlign: 'top' }}>{row.address ?? '— (not deployed)'}</td>
                      <td style={{ whiteSpace: 'normal', overflowWrap: 'anywhere', verticalAlign: 'top' }}>{row.note}</td>
                      <td style={{ verticalAlign: 'top' }}>
                        {isAddress && row.address ? (
                          <span className="hash-actions">
                            <a href={explorerAddress(row.address)} target="_blank" rel="noreferrer" aria-label={`View ${row.contract} ${row.address} on the Pharos Atlantic explorer (opens in a new tab)`}>Explorer ↗</a>
                            <CopyButton value={row.address} label="Copy" />
                          </span>
                        ) : row.address ? (
                          <CopyButton value={row.address} label="Copy ID" />
                        ) : (
                          <Badge tone="neutral">Not deployed</Badge>
                        )}
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="secondary text-125 mt-5">
              Source: the repo’s filled <code>deployments/atlantic-testnet.json</code> (
              <code>verified: true</code>) plus live snapshots for the unit paymaster. That record
              is historical deployment evidence — it
              does not claim current RPC health or balances. The dashboard never hardcodes deployment
              addresses for live reads: live mode is configured via .env only.
            </p>
          </Card>

          <Card className="section-gap">
            <CardHead index="04" eyebrow="Provenance" title="Deployment provenance" sub="Where this evidence comes from" />
            <dl className="kv">
              <dt>Deployed commit</dt><dd><code className="mono">{REPO_FACTS.deployedCommit}</code></dd>
              <dt>Record</dt><dd>Historical deployment evidence — it does not claim current RPC health or balances.</dd>
            </dl>
          </Card>
        </>
        </div>
      ) : null}

      {tab === 'userops' ? (
        <div role="tabpanel" id="proof-panel-userops" aria-labelledby="proof-tab-userops" tabIndex={0}>
        <>
          <Dec13LiveProofs />
          <NativeProofTimeline />
          <Card className="section-gap">
            <CardHead
              index="01"
              eyebrow="Live record · I1 ledger"
              title="I1 ledger — five live UserOperations (op1–op5)"
              sub="The bounded I1 ledger — op2/op3/op4/op5 succeeded, op1 failed. op4/op5 are real ReferenceApp run(1) target calls via direct handleOps for those ops (self-hosted bundler proven later as op6, Dec 13; no public bundler); op5 is the full-stack unit with registered scoped grant. Dec-13 proofs above are outside this ledger; I1 totals are unchanged."
              right={<Badge tone="info">Verified record</Badge>}
            />
            <div className="table-wrap">
              <table className="data proof-ops premium-table">
                <thead><tr><th scope="col">Op</th><th scope="col">Bundle tx</th><th scope="col" className="num">Block</th><th scope="col">Status</th><th scope="col" className="num">Realised</th><th scope="col" className="num">Settled</th><th scope="col"><span className="sr-only">Explorer link</span></th></tr></thead>
                <tbody>
                  {LIVE_OPS.map((op) => (
                    <tr key={op.tag} className={op.handleOpsTx.status === 1 ? undefined : 'is-failed'}>
                      <td>
                        <strong>{op.tag}</strong>
                        <div className="muted" style={{ fontSize: 12 }}>{op.paymasterKind} paymaster · nonce {op.nonce}</div>
                        <div className="muted hash-line" style={{ fontSize: 12 }}>
                          <span>UserOp <span className="mono">{op.userOpHash.slice(0, 10)}…{op.userOpHash.slice(-6)}</span></span>
                          <CopyButton value={op.userOpHash} label="Copy UserOp hash" />
                        </div>
                      </td>
                      <td className="mono">
                        <a href={explorerTxUrl(op.handleOpsTx.hash)} target="_blank" rel="noreferrer" aria-label={`View ${op.tag} handleOps transaction ${op.handleOpsTx.hash} on the Pharos Atlantic explorer (opens in a new tab)`}>
                          {op.handleOpsTx.hash.slice(0, 10)}…{op.handleOpsTx.hash.slice(-6)}
                        </a>
                        <div className="muted" style={{ fontSize: 12 }}>{op.handleOpsTx.gasUsed.toLocaleString('en-US')} gas</div>
                      </td>
                      <td className="num">{op.handleOpsTx.block.toLocaleString('en-US')}</td>
                      <td>
                        {op.handleOpsTx.status === 1 ? (
                          <Badge tone="success">Success</Badge>
                        ) : (
                          <Badge tone="danger">Failed</Badge>
                        )}
                      </td>
                      <td className="num">{op.uoe ? formatGwei(op.uoe.actualGasCostGwei) : '—'}</td>
                      <td className="num">
                        {op.settlement ? formatGwei(op.settlement.baseGwei) : '—'}
                        {op.settlement ? <ShareBar value={Number(op.settlement.baseGwei)} max={maxSettledGwei} /> : null}
                      </td>
                      <td>
                        <CopyButton value={op.handleOpsTx.hash} label="Copy tx" />{' '}
                        <a href="#/transactions">Open in Transaction Explorer ↗</a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="secondary" style={{ fontSize: 12.5, marginTop: 10 }}>
              op1: FailedOp(0, “AA95 out of gas”) — forge estimated the bundle tx at 650,378 gas but the op
              declared 1,170,000 gas; proven by eth_call replay with zero live PHRS. op4 executed execute(ReferenceApp, 0, run(1)) after the unit policy allowlist
              was set to exactly ReferenceApp / 0xa444f5e9; transport was direct EntryPoint.handleOps —
              no bundler used for op4 (op6 later proved our own loopback shim; still no public bundler). Native willPay adapter 0x044636D5c9C8c1d8061FACBBa4722183f3242DfA is
              deployed as a parity-only policy ledger (holds no funds, pays no gas). Live native
              type-0x53 sponsorship was proven separately by GasPassNativeSponsor
              0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3 after the organizer locked 205 PROS
              (cap 10 gwei): 13 sponsored cumulative — Dec-13 boundary run(0) status 0 +
              control run(1) status 1, then 6 M + 5 F more Dec-15 — sender delta 0 wei
              on all 13, cumulative fees 0.001333252 PROS, 204.998666748 PROS locked
              after, budgets 0/0 fail-closed (see the native proof timeline above).
              Full detail: evidence/native-funding-live/ +
              evidence/native-proof-extended/ + evidence/native-proof-extended-f/ (steps 9–13).
            </p>
          </Card>

          <Card className="section-gap">
            <CardHead index="02" eyebrow="Reserve transactions" title="Reserve transactions — all five" sub="Each op reserved quota in its own transaction before handleOps. Full hashes are copyable; every link opens that transaction on the Pharos Atlantic explorer." right={<Badge tone="info">Verified record</Badge>} />
            <div className="table-wrap">
              <table className="data proof-ops premium-table">
                <thead><tr><th scope="col">Op</th><th scope="col">Reserve tx</th><th scope="col" className="num">Block</th><th scope="col" className="num">Gas used</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
                <tbody>
                  {LIVE_OPS.map((op) => (
                    <tr key={op.tag}>
                      <td><strong>{op.tag}</strong></td>
                      <td className="mono hash-cell">
                        <a href={explorerTxUrl(op.reserveTx.hash)} target="_blank" rel="noreferrer" aria-label={`View ${op.tag} reserve transaction ${op.reserveTx.hash} on the Pharos Atlantic explorer (opens in a new tab)`}>{op.reserveTx.hash}</a>
                      </td>
                      <td className="num">{op.reserveTx.block.toLocaleString('en-US')}</td>
                      <td className="num">{op.reserveTx.gasUsed.toLocaleString('en-US')}</td>
                      <td><CopyButton value={op.reserveTx.hash} label="Copy reserve tx" /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card className="section-gap">
            <CardHead index="03" eyebrow="Accounting identity" title="I1 accounting — realised + unspent reserve = settled cost" sub="Computed from the values, never a hardcoded PASS" />
            <ReconciliationPanel
              provenance={RECORD_PROV}
              rows={reconciliationRows}
              totals={{
                realisedGwei: totals.realisedGwei,
                unspentGwei: totals.unspentGwei,
                settledGwei: totals.settledGwei,
                differenceGwei: totals.realisedGwei + totals.unspentGwei - totals.settledGwei,
              }}
            />
            <p className="secondary" style={{ fontSize: 12.5, marginTop: 10 }}>
              EntryPoint deposit deltas equal the UserOperationEvent actualGasCost exactly (unit op2: 2 ether →{' '}
              1,999,322,943,000,000,000; singleton op3: 5 ether → 4,999,355,403,000,000,000; unit op4:
              1,999,322,943,000,000,000 → 1,998,788,892,000,000,000). I1 residues: +2,517 gwei (op2),
              +807 gwei (op3) and −826 gwei (op4) — far inside the 0.06-ether halt bound.
            </p>
          </Card>

          <div className="grid cols-2 section-gap">
            <Card>
              <CardHead index="04" eyebrow="Cost" title="Worst-case vs settled vs realised" sub="Per-op cost comparison (gwei) — measured values" />
              <CostComparisonChart
                provenance={RECORD_PROV}
                ops={LIVE_OPS.map((op) => ({
                  label: op.tag.replace('-singleton', '').replace('-unit', ''),
                  worstCaseGwei: Number(op.worstCaseGwei),
                  settledGwei: op.settlement ? Number(op.settlement.baseGwei) : null,
                  realisedGwei: op.uoe ? Number(op.uoe.actualGasCostGwei) : null,
                }))}
              />
            </Card>
            <Card>
              <CardHead index="05" eyebrow="Reconciliation" title="Wallet A reconciliation" sub="Whole live run — wei-exact, discrepancy 0" />
              <dl className="kv">
                <dt>Balance before</dt><dd className="num">{wallet.balanceBeforeWei.toLocaleString('en-US')} wei</dd>
                <dt>Balance after</dt><dd className="num">{wallet.balanceAfterWei.toLocaleString('en-US')} wei</dd>
                <dt>Total spend</dt><dd className="num">{wallet.totalSpendWei.toLocaleString('en-US')} wei</dd>
                <dt>Nonce</dt><dd className="num">{wallet.nonceBefore} → {wallet.nonceAfter}</dd>
                <dt>Discrepancy</dt><dd><Badge tone="success">0 wei</Badge></dd>
              </dl>
              <p className="secondary" style={{ fontSize: 12.5, marginTop: 10 }}>
                Σ bundle-tx fees 3,771,257,003,771,257 wei − EntryPoint beneficiary compensation
                1,321,654,000,000,000 wei = wallet delta 2,449,603,003,771,257 wei.
              </p>
            </Card>
          </div>

          <Card className="section-gap">
            <CardHead
              title="Monitor snapshot — historical record"
              sub="Dated run, 2026-12-11 ~04:04 Dhaka — POINT IN TIME, not a live feed"
            />
            <PostureBlock
              title="Historical monitor snapshot — not a live feed"
              posture={snap}
              meta={`2026-12-11 ~04:04 Dhaka · block ${snap.block.toLocaleString('en-US')} · snapshot ${snap.ageLabel} · storm ${MONITOR_SNAPSHOT.storm.count}/${MONITOR_SNAPSHOT.storm.threshold}${MONITOR_SNAPSHOT.attention ? ' · attention flag set' : ''}`}
            />
            <p className="secondary" style={{ fontSize: 12.5, marginTop: 8 }}>
              Monitor verdict at snapshot time: {MONITOR_SNAPSHOT.verdict}
              {MONITOR_SNAPSHOT.attention ? ' with an attention flag (hence DEGRADED above)' : ''}. This is a
              point-in-time record, not current monitoring — the bounded browser-local detector
              feed on Sponsor Intelligence / Risk Signals does not refresh it, so do not read it as
              “currently healthy”.
            </p>
            <div className="divider" />
            <dl className="kv">
              <dt>Storm count</dt><dd className="num">{MONITOR_SNAPSHOT.storm.count} / threshold {MONITOR_SNAPSHOT.storm.threshold} — {MONITOR_SNAPSHOT.storm.detected ? 'DETECTED' : 'not detected'}</dd>
              <dt>Storm breakdown</dt><dd>0 named fallback events; 1 × spendSettledZeroStream (lone base-only settlement — S2P4 signature, diagnostic only)</dd>
              <dt>UserOperationEvents</dt><dd className="num">{MONITOR_SNAPSHOT.uoeCount} · PostOpRevertReason events: {MONITOR_SNAPSHOT.postOpRevertCount} · malformed logs: {MONITOR_SNAPSHOT.malformedLogs}</dd>
              <dt>Spend-rate watch</dt><dd className="num">observed {(MONITOR_SNAPSHOT.spendRateWatch.observedWeiPerSecond).toLocaleString('en-US')} wei/s vs threshold {(MONITOR_SNAPSHOT.spendRateWatch.thresholdWeiPerSecond).toLocaleString('en-US')} wei/s (1 h window) — would trip: no; breaker tripped: no</dd>
              <dt>Scan window</dt><dd className="num">blocks {MONITOR_SNAPSHOT.window.fromBlock.toLocaleString('en-US')} → {MONITOR_SNAPSHOT.window.toBlock.toLocaleString('en-US')}</dd>
              <dt>Attention flag</dt><dd>{MONITOR_SNAPSHOT.attention ? MONITOR_SNAPSHOT.attentionReason : 'None.'}</dd>
              <dt>Webhook</dt><dd>Not configured anywhere; the POST mechanism was proven against a local listener only. Live delivery is unexercised.</dd>
              <dt>Daemon</dt><dd>Dated run (2026-12-11): bounded ~15-minute / 9-run long-run only — all HEALTHY, consecutive_errors 0, clean SIGTERM stop. Not a multi-hour stability proof.</dd>
            </dl>
          </Card>
        </>
        </div>
      ) : null}

      {tab === 'verification' ? (
        <div role="tabpanel" id="proof-panel-verification" aria-labelledby="proof-tab-verification" tabIndex={0}>
        <>
          <ClaimEvidenceIndex />
          <div className="grid cols-2 section-gap">
            <Card>
              <CardHead index="01" eyebrow="Verification" title="Deployment verification" sub="scripts/VerifyDeployment.s.sol" right={<Badge tone="success">{VERIFY_DEPLOYMENT.result}</Badge>} />
              <dl className="kv">
                <dt>Checks passed</dt><dd className="num">{VERIFY_DEPLOYMENT.pass} PASS</dd>
                <dt>Failures</dt><dd className="num">{VERIFY_DEPLOYMENT.failures}</dd>
                <dt>Warnings</dt><dd className="num">{VERIFY_DEPLOYMENT.warnings}</dd>
                <dt>RPCs</dt><dd>{VERIFY_DEPLOYMENT.rpcs.join(' + ')} — 25 PASS lines per log (24 checks + header), exit 0</dd>
              </dl>
              <p className="secondary" style={{ fontSize: 12.5, marginTop: 10 }}>{VERIFY_DEPLOYMENT.note}</p>
              <p className="evidence-source">Source: {VERIFY_DEPLOYMENT.source}</p>
            </Card>
            <Card>
              <CardHead index="02" eyebrow="Provenance" title="Provenance re-derivation" sub="Manifest fields + byte-for-byte code check" right={<Badge tone="success">P3 PASS · P4 9/9 MATCH</Badge>} />
              <dl className="kv">
                <dt>P3 — manifest provenance fields</dt><dd><Badge tone="success">PASS</Badge> {B2_VERIFICATION.p3.detail}</dd>
                <dt>P4 — re-derivation</dt><dd><Badge tone="success">9/9 MATCH</Badge> {B2_VERIFICATION.p4.detail}</dd>
              </dl>
              <p className="evidence-source">Source: {B2_VERIFICATION.source}</p>
            </Card>
          </div>

          <Card className="section-gap">
            <CardHead
              title="Decisions D-1–D-10"
              sub={`Proof ledger — ${PROOF_LEDGER_HEADLINE.totalIds} ids: P${PROOF_LEDGER_HEADLINE.proven} / C${PROOF_LEDGER_HEADLINE.conditional} / NP${PROOF_LEDGER_HEADLINE.notProven} / R${PROOF_LEDGER_HEADLINE.refuted} / S${PROOF_LEDGER_HEADLINE.specified} / D${PROOF_LEDGER_HEADLINE.discharged}. Verdict: ${PROOF_LEDGER_HEADLINE.verdict}.`}
            />
            <div className="premium-composition">
              <CompositionStrip
                className="dv-strip-lg"
                ariaLabel="Decision status distribution"
                segments={decisionMix.map((d) => ({
                  label: d.label,
                  value: d.count,
                  color: d.color,
                  detail: `${d.count} of ${DECISIONS_D1_D10.length}`,
                }))}
              />
              <CompositionLegend
                segments={decisionMix.map((d) => ({
                  label: d.label,
                  value: d.count,
                  color: d.color,
                  detail: String(d.count),
                }))}
              />
            </div>
            <div className="field" style={{ maxWidth: 280, marginBottom: 10 }}>
              <select className="input" value={decisionFilter} onChange={(e) => setDecisionFilter(e.target.value)} aria-label="Filter decisions by status">
                <option value="all">All statuses</option>
                {Object.entries(DECISION_STATUS_LABEL).map(([code, label]) => (
                  <option key={code} value={code}>{label}</option>
                ))}
              </select>
              <p className="secondary" role="status" style={{ fontSize: 12.5, marginTop: 6 }}>
                {visibleDecisions.length} of {DECISIONS_D1_D10.length} decision(s) shown.
              </p>
            </div>
            {visibleDecisions.length === 0 ? (
              <EmptyState title="No decisions with this status" body="Pick a different status filter." />
            ) : (
            <div className="table-wrap">
              <table className="data premium-table">
                <thead><tr><th scope="col">Decision</th><th scope="col">Status</th><th scope="col">Evidence note</th></tr></thead>
                <tbody>
                  {visibleDecisions.map((d) => (
                    <tr key={d.id}>
                      <td><strong>{d.id}</strong></td>
                      <td><Badge tone={DECISION_TONE[d.status]}>{DECISION_STATUS_LABEL[d.status]}</Badge></td>
                      <td>{d.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            )}
            <p className="evidence-source" style={{ marginTop: 10 }}>
              Source: {PROOF_LEDGER_HEADLINE.source}. P = PROVEN,
              C = CONDITIONAL, NP = NOT PROVEN, R = REFUTED, S = SPECIFIED, D = DISCHARGED. A design proposal is
              NOT proof; a passing unit test is NOT an integration proof.
            </p>
          </Card>
        </>
        </div>
      ) : null}

      {tab === 'tests' ? (
        <div role="tabpanel" id="proof-panel-tests" aria-labelledby="proof-tab-tests" tabIndex={0}>
        <>
          <Card>
            <CardHead index="01" eyebrow="Tests" title="Test reports" sub="Current counts" />
            <div className="table-wrap">
              {/* Fixed layout + wrapped notes (bughunt S2): the note
                  column is prose; nowrap stretched it off-screen.
                  App result states the full battery — the old cell
                  listed a 447-check subset under "App (current)". */}
              <table className="data premium-table" style={{ minWidth: 760, tableLayout: 'fixed' }}>
                <caption className="sr-only">Test suite results with notes</caption>
                <colgroup>
                  <col style={{ width: 190 }} />
                  <col style={{ width: 220 }} />
                  <col style={{ width: 350 }} />
                </colgroup>
                <thead><tr><th scope="col">Suite</th><th scope="col">Result</th><th scope="col">Note</th></tr></thead>
                <tbody>
                  <tr>
                    <td style={{ whiteSpace: 'normal', overflowWrap: 'anywhere', verticalAlign: 'top' }}><strong>Foundry (full contract suite)</strong></td>
                    <td className="num" style={{ whiteSpace: 'normal', overflowWrap: 'anywhere', verticalAlign: 'top' }}>{TEST_EVIDENCE.foundry.passed.toLocaleString('en-US')} passed / {TEST_EVIDENCE.foundry.failed} failed / {TEST_EVIDENCE.foundry.skipped} skipped ({TEST_EVIDENCE.foundry.total.toLocaleString('en-US')} total)</td>
                    <td style={{ whiteSpace: 'normal', overflowWrap: 'anywhere', verticalAlign: 'top' }}>{TEST_EVIDENCE.foundry.note}</td>
                  </tr>
                  <tr>
                    <td style={{ whiteSpace: 'normal', overflowWrap: 'anywhere', verticalAlign: 'top' }}><strong>Quota proof (S3)</strong></td>
                    <td className="num" style={{ whiteSpace: 'normal', overflowWrap: 'anywhere', verticalAlign: 'top' }}>{TEST_EVIDENCE.quotaProof.tests} · scenarios {TEST_EVIDENCE.quotaProof.scenarios}</td>
                    <td style={{ whiteSpace: 'normal', overflowWrap: 'anywhere', verticalAlign: 'top' }}>{TEST_EVIDENCE.quotaProof.note}</td>
                  </tr>
                  <tr>
                    <td style={{ whiteSpace: 'normal', overflowWrap: 'anywhere', verticalAlign: 'top' }}><strong>SDK (vitest)</strong></td>
                    <td className="num" style={{ whiteSpace: 'normal', overflowWrap: 'anywhere', verticalAlign: 'top' }}>{TEST_EVIDENCE.sdk.vitest}</td>
                    <td style={{ whiteSpace: 'normal', overflowWrap: 'anywhere', verticalAlign: 'top' }}>{TEST_EVIDENCE.sdk.note}</td>
                  </tr>
                  <tr>
                    <td style={{ whiteSpace: 'normal', overflowWrap: 'anywhere', verticalAlign: 'top' }}><strong>App (current)</strong></td>
                    <td className="num" style={{ whiteSpace: 'normal', overflowWrap: 'anywhere', verticalAlign: 'top' }}>2,100/2,100 checks (36 suites) · typecheck {TEST_EVIDENCE.app.typecheck} · build {TEST_EVIDENCE.app.build}</td>
                    <td style={{ whiteSpace: 'normal', overflowWrap: 'anywhere', verticalAlign: 'top' }}>{TEST_EVIDENCE.app.note}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div className="premium-composition">
              <CompositionStrip
                ariaLabel="Foundry suite outcomes"
                segments={[
                  { label: 'Passed', value: TEST_EVIDENCE.foundry.passed, color: 'var(--success)', detail: `${TEST_EVIDENCE.foundry.passed.toLocaleString('en-US')} passed` },
                  { label: 'Failed', value: TEST_EVIDENCE.foundry.failed, color: 'var(--danger)', detail: `${TEST_EVIDENCE.foundry.failed} failed` },
                  { label: 'Skipped', value: TEST_EVIDENCE.foundry.skipped, color: 'var(--text-muted)', detail: `${TEST_EVIDENCE.foundry.skipped} skipped` },
                ]}
              />
              <CompositionLegend
                segments={[
                  { label: 'Passed', value: TEST_EVIDENCE.foundry.passed, color: 'var(--success)', detail: TEST_EVIDENCE.foundry.passed.toLocaleString('en-US') },
                  { label: 'Failed', value: TEST_EVIDENCE.foundry.failed, color: 'var(--danger)', detail: String(TEST_EVIDENCE.foundry.failed) },
                  { label: 'Skipped', value: TEST_EVIDENCE.foundry.skipped, color: 'var(--text-muted)', detail: String(TEST_EVIDENCE.foundry.skipped) },
                ]}
              />
            </div>
            <p className="secondary" style={{ fontSize: 12.5, marginTop: 10 }}>
              Foundry is fully green (current 1,954 passed / 0 failed / 0 skipped); the former
              56 failures + 2 skips were test-rig setup and outdated expectations, zero contract bugs.
            </p>
          </Card>

          <Card className="section-gap">
            <CardHead index="02" eyebrow="Benchmarks" title="Gas benchmarks" sub={`Measured — ${GAS_BENCHMARKS.source}`} />
            <div className="table-wrap">
              <table className="data premium-table" style={{ minWidth: 0 }}>
                <thead><tr><th scope="col">Operation</th><th scope="col" className="num">Gas</th><th scope="col">Note</th></tr></thead>
                <tbody>
                  {gasRows.map((r) => (
                    <tr key={r.label} className={r.over ? 'is-over' : undefined}>
                      <td>{r.strong ? <strong>{r.label}</strong> : r.label}</td>
                      <td className="num">
                        {r.gas.toLocaleString('en-US')}
                        <ShareBar value={r.gas} max={maxGas} tone={r.over ? 'warn' : ''} />
                      </td>
                      <td>{r.note ?? null}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="secondary text-125 mt-5">
              Bars are relative to the largest measured operation ({maxGas.toLocaleString('en-US')} gas);
              amber rows exceed their stipend — see Open limitations.
            </p>
          </Card>

          <Card className="section-gap">
            <CardHead index="03" eyebrow="Sizes" title="Contract sizes" sub={`forge build --sizes, solc 0.8.24, optimizer 200 — ${CONTRACT_SIZES.source}`} />
            <div className="table-wrap">
              <table className="data premium-table" style={{ minWidth: 0 }}>
                <thead><tr><th scope="col">Contract</th><th scope="col" className="num">Size</th><th scope="col" className="num">% of EIP-170</th><th scope="col">Note</th></tr></thead>
                <tbody>
                  {sizeRows.map((r) => (
                    <tr key={r.label}>
                      <td>{r.strong ? <strong>{r.label}</strong> : r.label}</td>
                      <td className="num">
                        {r.size.toLocaleString('en-US')} B
                        <ShareBar value={r.size} max={CONTRACT_SIZES.eip170Limit} tone={r.size / CONTRACT_SIZES.eip170Limit >= 0.9 ? 'warn' : ''} />
                      </td>
                      <td className="num">{((r.size / CONTRACT_SIZES.eip170Limit) * 100).toFixed(1)}%</td>
                      <td>{r.note ?? null}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
        </div>
      ) : null}

      {tab === 'limitations' ? (
        <div className="premium-limitations" role="tabpanel" id="proof-panel-limitations" aria-labelledby="proof-tab-limitations" tabIndex={0}>
        <>
          <div className="banner danger" role="note">
            <span>
              <strong>What this dashboard does NOT claim.</strong> The items below are facts about the live system
              and the dashboard. A judge who reads only this tab should still get the honest picture.
            </span>
          </div>
          {Object.values(OPEN_LIMITATIONS).map((l) => (
            <Card key={l.title} className="section-gap">
              <CardHead title={l.title} sub={l.body} right={<Badge tone="warning">Open</Badge>} />
              <p className="evidence-source">Source: app/src/data/liveEvidence.ts (OPEN_LIMITATIONS)</p>
            </Card>
          ))}
          <Card className="section-gap">
            <CardHead eyebrow="Open limitation" title="MED-1 — accepted bound (B-1:1), owner decision" sub="Not presented as fixed" right={<Badge tone="warning">Owner decision</Badge>} />
            <p style={{ fontSize: 13.5 }}>
              MED-1 is an accepted bound (B-1:1) by owner decision. It is disclosed as an accepted
              limitation, not claimed as fixed or discharged, and the dashboard never presents it
              as resolved.
            </p>
            <p className="evidence-source">Source: owner decision B-1:1 (see dashboard footer disclosure)</p>
          </Card>
          <Card className="section-gap">
            <CardHead eyebrow="Open limitation" title="No bundler, no indexer; detector feed is browser-local only" sub="Infrastructure limits, stated plainly" right={<Badge tone="warning">Open</Badge>} />
            <p style={{ fontSize: 13.5 }}>
              No public ERC-4337 bundler exists for Pharos Atlantic; the dashboard performs reads only and never
              needs one. No indexer exists, so live history lists resolve to an explicit “unavailable — no indexer”
              empty state (the one exception is getTransactionByHash, a bounded point lookup). The
              detector feed is a bounded read-only scan in this browser, only while Sponsor/AI
              Intelligence are open (singleton plus unit/proof paymasters when configured,
              registry, defender, EntryPoint; labelled window, UNKNOWN on failure/empty) — no
              hosted backend, indexer, or background monitoring. Detector-inferred D2 fallback
              episodes remain unavailable (no dedicated fallback event); observed fallback-kind
              events are not inferred episodes. No bundler runs locally (direct handleOps demo path).
            </p>
            <p className="evidence-source">Source: app/src/detectorFeed.ts; app/src/adapter.ts; app/src/screens/SponsorIntelligence.tsx; app/src/screens/AiIntelligence.tsx</p>
          </Card>
        </>
        </div>
      ) : null}
    </div>

    {/* Printable Proof Report: hidden on screen, the ONLY thing that
        prints from this route (see @media print in index.css), so a
        printed/PDF copy is a complete evidence document regardless of
        which tab was open. Values come from buildProofReport — the
        same object the JSON export serializes. */}
    <article className="print-report" aria-hidden="true">
      <h1>GasPass — Proof Report</h1>
      <p><strong>{report.label}</strong></p>
      <p>
        Network: {report.network.name} (chain {report.network.chainId}, testnet) · Deployed
        commit: {report.deployedCommit} · Report generated: {report.generatedAt} · Schema:{' '}
        {report.schema}
      </p>
      <h2>Verification</h2>
      <p>
        Deployment verification: {report.verifyDeployment.result} — {report.verifyDeployment.pass}{' '}
        pass / {report.verifyDeployment.failures} failures / {report.verifyDeployment.warnings}{' '}
        warnings. Provenance re-derivation: P3 {report.b2Provenance.p3},
        P4 {report.b2Provenance.p4}. Live paymaster {report.contractSizes.livePaymasterBytes} B
        ({report.contractSizes.marginBytes} B under the {report.contractSizes.eip170LimitBytes} B
        EIP-170 limit).
      </p>
      <h2>Judge Verify-All &amp; Track 1 native proof</h2>
      <p>
        Verify-All record: {report.verifyAll.record.verdict} — {report.verifyAll.record.passed} pass /{' '}
        {report.verifyAll.record.failed} fail / {report.verifyAll.record.notApplicable} N/A. Tamper test
        (op2 realised +1 gwei, copy only): {report.verifyAll.tamperTest.verdict} —{' '}
        {report.verifyAll.tamperTest.failed} fail ({report.verifyAll.tamperTest.failedCheckIds.join(', ')}).
        Native proof: {report.nativeProof.sponsoredCount} sponsored ({report.nativeProof.succeeded} succeeded,{' '}
        {report.nativeProof.revertedAsExpected} reverted as expected), sender delta 0 wei on all, fees{' '}
        {report.nativeProof.cumulativeFeesPros} PROS, remaining after the dated record{' '}
        {report.nativeProof.remainingAfterRecordPros} PROS, budgets {report.nativeProof.budgetsWei.a}/
        {report.nativeProof.budgetsWei.b} wei fail-closed. Present-day locked balance:{' '}
        {report.nativeProof.presentDayLockedBalance}. F sequence (2026-12-15):{' '}
        {report.nativeProof.fSequenceDisclosure.attempts} attempts /{' '}
        {report.nativeProof.fSequenceDisclosure.landed} landed. Decline broadcasts (
        {report.nativeProof.declineBroadcasts.date}): {report.nativeProof.declineBroadcasts.landed}/6 landed
        (Decisions {report.nativeProof.declineBroadcasts.decisionsBroadcast.join('/')}, status 0, sender
        paid {report.nativeProof.declineBroadcasts.senderPaidPros} PROS, locked delta 0) +{' '}
        {report.nativeProof.declineBroadcasts.configBroadcasts} config; Decisions{' '}
        {report.nativeProof.declineBroadcasts.decisionsPreviewOnly.join('/')} remain preview-only.
        Declines are not counted in the {report.nativeProof.sponsoredCount} sponsored.
      </p>
      <h2>Live UserOps &amp; I1 identity — realised + unspent reserve = settled (gwei)</h2>
      <table>
        <thead>
          <tr><th scope="col">Op</th><th scope="col">Bundle tx</th><th scope="col">Block</th><th scope="col">Status</th><th scope="col">Realised</th><th scope="col">Unspent</th><th scope="col">Settled</th><th scope="col">Diff</th></tr>
        </thead>
        <tbody>
          {report.liveUserOps.map((op) => (
            <tr key={op.tag}>
              <td>{op.tag}</td>
              <td className="mono">{op.bundleTx.hash}</td>
              <td>{op.bundleTx.block}</td>
              <td>{op.bundleTx.status === 1 ? 'Success' : 'Failed'}</td>
              <td>{op.i1?.realisedGwei ?? '— (no settlement)'}</td>
              <td>{op.i1?.unspentReserveGwei ?? '—'}</td>
              <td>{op.i1?.settledGwei ?? '—'}</td>
              <td>{op.i1 ? `${op.i1.differenceGwei} (${op.i1.identityHolds ? 'holds' : 'DOES NOT HOLD'})` : '—'}</td>
            </tr>
          ))}
          <tr>
            <td><strong>Total ({report.i1Totals.settledOps} settled ops)</strong></td>
            <td colSpan={3} />
            <td><strong>{report.i1Totals.realisedGwei}</strong></td>
            <td><strong>{report.i1Totals.unspentReserveGwei}</strong></td>
            <td><strong>{report.i1Totals.settledGwei}</strong></td>
            <td><strong>{report.i1Totals.differenceGwei} ({report.i1Totals.identityHolds ? 'holds' : 'DOES NOT HOLD'})</strong></td>
          </tr>
        </tbody>
      </table>
      <h2>Contracts</h2>
      <table>
        <thead><tr><th scope="col">Contract</th><th scope="col">Address</th><th scope="col">Note</th></tr></thead>
        <tbody>
          {report.contracts.map((c) => (
            <tr key={c.contract}>
              <td>{c.contract}</td>
              <td className="mono">{c.address ?? '— (not deployed)'}</td>
              <td>{c.note}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h2>Tests</h2>
      <p>Foundry: {report.testEvidence.foundry}. SDK: {report.testEvidence.sdk}. {report.testEvidence.app}</p>
      <h2>Monitor snapshot</h2>
      <p>
        {report.monitorSnapshot.label}: {report.monitorSnapshot.runDateDhaka}, pinned block{' '}
        {report.monitorSnapshot.pinnedBlock}, verdict {report.monitorSnapshot.verdict}
        {report.monitorSnapshot.attention ? ' with attention flag' : ''}.
      </p>
      <h2>Open limitations — read before scoring</h2>
      <ul>
        {report.openLimitations.map((l) => (
          <li key={l.id}><strong>{l.title}.</strong> {l.body}</li>
        ))}
      </ul>
      <h2>Disclosures</h2>
      <ul>
        {report.disclosures.map((d) => (
          <li key={d}>{d}</li>
        ))}
      </ul>
      <p>Evidence source: {report.evidenceSource} ({report.evidenceDate}).</p>
    </article>
    </div>
  );
}
