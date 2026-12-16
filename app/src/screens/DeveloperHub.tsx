/** Developer Hub — premium developer portal (Phase 8.5.79, Sergeant 3).
 *
 * SDK installation, quick start, API reference, code examples,
 * integration templates, error reference, network configuration, a
 * gasless-transaction demonstration, and sponsorship eligibility
 * information. Every API name, template cap, and code sample is copied
 * from the real SDK (`sdk/src/…`, `sdk/INTEGRATION_GUIDE.md`,
 * `sdk/examples/gasless-dapp/demo.ts`) via `src/data/sdkReference.ts`
 * — the Hub invents no API surface. The dashboard itself never
 * executes SDK calls: the gasless demonstration is a documented
 * walkthrough of the example DApp's measured local run, and the
 * quick-start code is a copyable sample, not a live integration.
 *
 * This screen needs no adapter data (it documents the SDK), so it
 * takes no ScreenProps — App.tsx renders it without them. */
import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { parseTabParam, tabHash } from '../tabDeepLink';
import {
  ELIGIBILITY_SNIPPET,
  GASLESS_DAPP_DOES_NOT_PROVE,
  GASLESS_DAPP_PROVES,
  GASLESS_DAPP_STEPS,
  CLI_SNIPPET,
  INSTALL_SNIPPET,
  NETWORK_CONFIG,
  POLICY_TEMPLATES_DOC,
  QUICK_START_SNIPPET,
  SDK_ACTIVATION_FUNCTIONS,
  SDK_CORE_FUNCTIONS,
  SDK_ERROR_CODES,
  SDK_RESERVATION_FUNCTIONS,
  type SdkFunction,
} from '../data/sdkReference';
import { LIVE_ADDRESSES } from '../data/liveEvidence';
import { Badge, Card, CardHead, CodeBlock, CopyButton, EmptyState, SkeletonCard, Tabs } from '../components/ui';
import { ProvenanceLine } from '../components/TrustStatus';
import { REJECTION_REASONS, REJECTION_CATEGORIES } from '../rejections';
import { explorerAddress } from '../data/proofEvidence';
/* Playground is tab-only: lazy chunk so Quickstart/API visitors do
 * not download the simulator (Round 7 S3 perf). */
const DeveloperPlayground = lazy(() =>
  import('../components/DeveloperPlayground').then((m) => ({ default: m.DeveloperPlayground })),
);

type TabId = 'quickstart' | 'playground' | 'api' | 'templates' | 'example' | 'errors' | 'network';

const TABS: { id: TabId; label: string }[] = [
  { id: 'quickstart', label: 'Quick start' },
  { id: 'playground', label: 'Playground (simulation)' },
  { id: 'api', label: 'API reference' },
  { id: 'templates', label: 'Policy templates' },
  { id: 'example', label: 'Example DApp' },
  { id: 'errors', label: 'Error reference' },
  { id: 'network', label: 'Network & eligibility' },
];

function ApiTable({ title, sub, functions }: { title: string; sub: string; functions: readonly SdkFunction[] }) {
  return (
    <div className="ledger section-gap">
      <div className="ledger-head">
        <span className="ledger-title">{title}</span>
        <span className="ledger-sub">{sub}</span>
      </div>
      <div className="table-scroll">
        <table>
          <thead>
            <tr><th scope="col">Function</th><th scope="col">Signature</th><th scope="col">What it does</th></tr>
          </thead>
          <tbody>
            {functions.map((f) => (
              <tr key={f.name}>
                <td><code className="mono">{f.name}</code><div className="muted mono" style={{ fontSize: 11.5 }}>{f.module}</div></td>
                <td className="mono" style={{ fontSize: 12 }}>{f.signature}</td>
                <td>{f.description}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ padding: '0 14px 12px' }}>
        <ProvenanceLine provenance={{ kind: 'record', detail: 'copied from the real SDK source (sdk/src) — no invented API surface' }} />
      </div>
    </div>
  );
}

const DEVELOPER_TABS: readonly TabId[] = TABS.map((t) => t.id);

export function DeveloperHub() {
  // Shareable deep link for EVERY tab: #/developer?tab=playground
  // opens the simulator directly (previously a substring match for
  // playground only — tab=playgroundXYZ matched too, other tabs
  // were unshareable, and clicks never updated the URL).
  const [tab, setTab] = useState<TabId>(() =>
    parseTabParam(window.location.hash, DEVELOPER_TABS, 'quickstart'),
  );
  useEffect(() => {
    const onHash = () =>
      setTab(parseTabParam(window.location.hash, DEVELOPER_TABS, 'quickstart'));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const selectTab = (next: TabId) => {
    setTab(next);
    window.history.replaceState(null, '', tabHash('developer', next));
  };
  const [apiSearch, setApiSearch] = useState('');
  const [errorSearch, setErrorSearch] = useState('');
  const [errorCategory, setErrorCategory] = useState<string>('all');

  const filteredRejections = useMemo(() => {
    const q = errorSearch.trim().toLowerCase();
    return REJECTION_REASONS.filter((r) => {
      if (errorCategory !== 'all' && r.category !== errorCategory) return false;
      if (!q) return true;
      return (
        r.code.toLowerCase().includes(q) ||
        r.title.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q)
      );
    });
  }, [errorSearch, errorCategory]);

  const filterFns = (fns: readonly SdkFunction[]) => {
    const q = apiSearch.trim().toLowerCase();
    if (!q) return fns;
    return fns.filter(
      (f) =>
        f.name.toLowerCase().includes(q) ||
        f.signature.toLowerCase().includes(q) ||
        f.description.toLowerCase().includes(q) ||
        f.module.toLowerCase().includes(q),
    );
  };
  const apiMatchCount =
    filterFns(SDK_CORE_FUNCTIONS).length +
    filterFns(SDK_ACTIVATION_FUNCTIONS).length +
    filterFns(SDK_RESERVATION_FUNCTIONS).length;

  const sdkCodeGroups = useMemo(() => {
    const groups = new Map<string, { code: string; group: string }[]>();
    for (const e of SDK_ERROR_CODES) {
      const list = groups.get(e.group) ?? [];
      list.push(e);
      groups.set(e.group, list);
    }
    return [...groups.entries()];
  }, []);

  return (
    <div className="route-screen">
      <div className="page-head">
        <h1>Developer Hub</h1>
        <p>Install the SDK, activate a sponsorship once, and let eligible users transact gasless — repeatedly.</p>
      </div>

      <div className="banner info" role="note">
        <span>
          <strong>Read-only portal.</strong> This screen documents the SDK — it never executes SDK calls, never
          touches a wallet, and never sends a transaction. The quick-start code below is a copyable sample;
          run it from your own project against your own sponsorship.
        </span>
      </div>

      <Tabs ariaLabel="Developer Hub sections" idPrefix="devhub" tabs={TABS} value={tab} onChange={selectTab} />

      {tab === 'quickstart' ? (
        <div role="tabpanel" id="devhub-panel-quickstart" aria-labelledby="devhub-tab-quickstart" tabIndex={0}>
        <>
          <Card>
            <CardHead
              title="Sponsor activates once → developer integrates once → users transact gasless"
              sub="The workflow the SDK implements (sdk/INTEGRATION_GUIDE.md §1)"
            />
            <div className="flow" role="list" aria-label="Integration workflow">
              <div className="flow-step" role="listitem">
                <div className="flow-label">1 · Sponsor</div>
                <div className="flow-value">activateSponsorshipOnce</div>
                <div className="secondary" style={{ fontSize: 12, marginTop: 4 }}>
                  Create policy → fee ceiling → defender → allowlist → authorize → fund → activate. Idempotent, fail-closed.
                </div>
              </div>
              <div className="flow-step" role="listitem">
                <div className="flow-label">2 · Developer</div>
                <div className="flow-value">GasPass.init + register</div>
                <div className="secondary" style={{ fontSize: 12, marginTop: 4 }}>
                  Bind the app to the live sponsorship once; save the record as gaspass-app.json.
                </div>
              </div>
              <div className="flow-step" role="listitem">
                <div className="flow-label">3 · Users</div>
                <div className="flow-value">gasPass.execute</div>
                <div className="secondary" style={{ fontSize: 12, marginTop: 4 }}>
                  Repeated gasless calls. The user pays 0 gas; the sponsor is charged at settlement.
                </div>
              </div>
            </div>
            <div className="divider" />
            <h2 style={{ marginBottom: 6 }}>What each side pays</h2>
            <dl className="kv">
              <dt>One-time activation gas fees</dt>
              <dd>Paid once by the sponsor’s wallet for the setup transactions (~0.00133 ETH in the local fixture).</dd>
              <dt>Funded deposit</dt>
              <dd>NOT a cost — the sponsor’s own funds moved into the EntryPoint deposit, backing future sponsorship, withdrawable by the owner — no timelock governs the current deployment (single-operator interim; a timelock is a production hardening step, not a present control).</dd>
              <dt>Per-transaction sponsored costs</dt>
              <dd>Charged to the deposit at settlement; zero to the user. A sponsored transaction never costs the user gas.</dd>
              <dt>Reserver gas</dt>
              <dd>The reserve() transactions are paid by the reserver role-holder (≈0.00104 ETH for three reserves in the fixture; in production the sponsor/operator).</dd>
            </dl>
          </Card>

          <Card className="section-gap">
            <CardHead title="Install" sub="From npm, or from this repo" />
            <CodeBlock code={INSTALL_SNIPPET} label="Install the SDK" />
          </Card>

          <Card className="section-gap">
            <CardHead title="CLI — audit, doctor, preflight" sub="Same npm package (gaspass-sdk@0.1.32); read-only, no wallet, no transaction" />
            <CodeBlock code={CLI_SNIPPET} label="CLI tools in the same package" />
            <p className="secondary" style={{ fontSize: 13, marginTop: 12 }}>
              <strong>Preflight</strong> previews the named accept/reject decision offline before anything is sent;{' '}
              <strong>doctor</strong> diagnoses native-sponsor readiness; <strong>audit</strong> reports on a
              sponsor address. Full reference: <code>sdk/PREFLIGHT_CLI.md</code> and{' '}
              <code>docs/AUDIT_YOUR_SPONSOR_60_SECONDS.md</code> in the repo.
            </p>
          </Card>

          <Card className="section-gap">
            <CardHead title="Quick start" sub="Copy, fill in your addresses, run from your own project" />
            <CodeBlock code={QUICK_START_SNIPPET} label="Quick start — activate, integrate, execute" />
            <p className="secondary" style={{ fontSize: 13, marginTop: 12 }}>
              Funding rule (FG-8) — read this first: the gated <code>fundPolicy</code> path requires a
              mandatory-reservation policy (<code>requiresReservation == true</code>). The <code>demo</code>{' '}
              template fails closed on the gated path with a clear error — use <code>conservative</code> for
              funded activations. Funding NEVER uses a direct EntryPoint <code>depositTo</code> (it would leave{' '}
              <code>fundedTotal</code> at 0 and trip <code>UnaccountedSurplus</code> on every validation).
            </p>
          </Card>
        </>
        </div>
      ) : null}

      {tab === 'playground' ? (
        <div role="tabpanel" id="devhub-panel-playground" aria-labelledby="devhub-tab-playground" tabIndex={0}>
          <Suspense fallback={<SkeletonCard />}><DeveloperPlayground /></Suspense>
        </div>
      ) : null}

      {tab === 'api' ? (
        <div role="tabpanel" id="devhub-panel-api" aria-labelledby="devhub-tab-api" tabIndex={0}>
        <>
          <Card>
            <div className="field">
              <label className="field-label" htmlFor="api-search">Search the API reference</label>
              <input id="api-search" className="input" value={apiSearch} onChange={(e) => setApiSearch(e.target.value)} placeholder="Function, signature, module…" spellCheck={false} />
              <p className="secondary" role="status" style={{ fontSize: 12.5, marginTop: 6 }}>
                {apiMatchCount} function(s) shown.
              </p>
            </div>
          </Card>
          {apiMatchCount === 0 ? (
            <div className="section-gap">
              <EmptyState title="No functions match" body="Adjust the search — the reference lists only functions that exist in the SDK." />
            </div>
          ) : (
            <>
              <ApiTable title="Core client" sub="sdk/src/client.ts, inspection.ts, userOp.ts — GasPass.init, execute, inspection" functions={filterFns(SDK_CORE_FUNCTIONS)} />
              <ApiTable title="One-time activation & integration platform" sub="sdk/src/activation.ts — Feature 2, Phase 8.5.78" functions={filterFns(SDK_ACTIVATION_FUNCTIONS)} />
              <ApiTable title="Reservations" sub="sdk/src/reservation.ts — pre-reserve the worst-case cost" functions={filterFns(SDK_RESERVATION_FUNCTIONS)} />
            </>
          )}
          <Card className="section-gap">
            <CardHead title="Templates on disk" sub="sdk/templates/ — copyable starting points, not magic" />
            <ul className="list-plain">
              <li><code className="mono">sdk/templates/policy-config.ts</code> — policy configuration from a template + bindings.</li>
              <li><code className="mono">sdk/templates/sponsor-activation.ts</code> — the activation call, with the cost split printed.</li>
              <li><code className="mono">sdk/templates/user-sponsored-call.ts</code> — one sponsored call through requestSponsorship.</li>
              <li><code className="mono">sdk/examples/local-deploy.ts</code> — the local fixture the demo template mirrors.</li>
            </ul>
          </Card>
        </>
        </div>
      ) : null}

      {tab === 'templates' ? (
        <div role="tabpanel" id="devhub-panel-templates" aria-labelledby="devhub-tab-templates" tabIndex={0}>
        <>
          <div className="banner info" role="note">
            <span>
              <strong>Templates carry ONLY numeric caps + flags.</strong> The bindings (sponsor, paymaster,
              allowlisted targets/selectors) are always caller-supplied, so a template can never silently point
              sponsorship at the wrong contracts. Zero means UNLIMITED for spend/count caps and “no window” for{' '}
              <code>windowSeconds</code>. <code>maxGasPerTx</code> must be &gt; 0 — it is the hard bound the
              paymaster enforces.
            </span>
          </div>
          {POLICY_TEMPLATES_DOC.map((t) => (
            <Card key={t.name} className="section-gap">
              <CardHead
                title={`Template: ${t.name}`}
                sub={t.description}
                right={<Badge tone={t.name === 'demo' ? 'warning' : 'info'}>{t.name === 'demo' ? 'Local only' : 'Reusable'}</Badge>}
              />
              <div className="kv-grid">
                {t.caps.map((c) => (
                  <div key={c.field} className="kv-cell">
                    <div className="kv-label mono">{c.field}</div>
                    <div className="kv-value num" style={{ fontSize: 15 }}>{c.value}</div>
                  </div>
                ))}
              </div>
              <ProvenanceLine provenance={{ kind: 'record', detail: 'template caps from sdk/ templates — bindings are always caller-supplied' }} />
              {t.warning ? <p className="secondary" style={{ fontSize: 13, marginTop: 10 }}>{t.warning}</p> : null}
            </Card>
          ))}
        </>
        </div>
      ) : null}

      {tab === 'example' ? (
        <div role="tabpanel" id="devhub-panel-example" aria-labelledby="devhub-tab-example" tabIndex={0}>
        <>
          <Card>
            <CardHead
              title="Gasless DApp — the complete example"
              sub="sdk/examples/gasless-dapp/demo.ts — run: cd sdk && npm run example:gasless-dapp"
            />
            <p className="secondary" style={{ fontSize: 13.5 }}>
              The full workflow on a local Anvil chain, against the REAL contracts. A browser UI ships with it
              (<code>web/index.html</code>, reads the <code>web/config.json</code> the demo writes; pass{' '}
              <code>--keep-anvil</code> to leave Anvil running for it).
            </p>
            <div className="divider" />
            <ol style={{ margin: 0, paddingLeft: 20 }}>
              {GASLESS_DAPP_STEPS.map((s) => (
                <li key={s.step} style={{ marginBottom: 12 }}>
                  <strong>{s.step}</strong>
                  <div style={{ fontSize: 13.5 }}>{s.detail}</div>
                  <div className="secondary" style={{ fontSize: 12.5, marginTop: 2 }}>Result: {s.result}</div>
                </li>
              ))}
            </ol>
          </Card>
          <div className="grid cols-2 section-gap">
            <Card>
              <CardHead title="What this proves" sub="On a local chain, against the real contracts" />
              <ul className="list-plain">
                {GASLESS_DAPP_PROVES.map((p) => (<li key={p}>{p}</li>))}
              </ul>
            </Card>
            <Card>
              <CardHead title="What it does NOT prove" sub="Stated in the demo itself — do not over-claim" />
              <ul className="list-plain">
                {GASLESS_DAPP_DOES_NOT_PROVE.map((p) => (<li key={p}>{p}</li>))}
              </ul>
            </Card>
          </div>
          <Card className="section-gap">
            <CardHead title="Measured local results" sub="From the Phase 8.5.78 verification run (Anvil)" />
            <dl className="kv">
              <dt>Activation fees</dt><dd className="num">~0.00133 ETH (one-time)</dd>
              <dt>Funded deposit</dt><dd className="num">2 ETH</dd>
              <dt>Sponsored calls</dt><dd className="num">3 × foo(), value() = 3</dd>
              <dt>Quota debited</dt><dd className="num">~0.00328 ETH total</dd>
              <dt>Smart account gas paid</dt><dd className="num">0</dd>
              <dt>Reserver gas (3 × reserve)</dt><dd className="num">≈0.00104 ETH — paid by the reserver, not the user</dd>
            </dl>
          </Card>
        </>
        </div>
      ) : null}

      {tab === 'errors' ? (
        <div role="tabpanel" id="devhub-panel-errors" aria-labelledby="devhub-tab-errors" tabIndex={0}>
        <>
          <Card>
            <CardHead
              title="Error reference"
              sub="Every SDK failure — typed errors (sdk/src/errors.ts) plus 35 rejection reasons + 1 fallback (src/rejections.ts). Search or filter; nothing here is invented."
            />
            <div className="field-row" style={{ marginBottom: 4 }}>
              <div className="field">
                <label className="field-label" htmlFor="err-search">Search code / title / description</label>
                <input
                  id="err-search"
                  className="input"
                  value={errorSearch}
                  onChange={(e) => setErrorSearch(e.target.value)}
                  placeholder="QUOTA_EXCEEDED / AA31 / out of gas…"
                  spellCheck={false}
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="err-category">Category</label>
                <select
                  id="err-category"
                  className="input"
                  value={errorCategory}
                  onChange={(e) => setErrorCategory(e.target.value)}
                >
                  <option value="all">All categories</option>
                  {REJECTION_CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
            </div>
            <p className="secondary" style={{ fontSize: 12.5 }}>
              {filteredRejections.length} rejection reason(s) shown. The SDK enum carries 47 codes; 35 are real
              rejection reasons here (the other 11 are reservation-bookkeeping codes that revert on reserve() /
              release() / settle(), never during sponsorship validation) plus the UNKNOWN_ERROR fallback.
            </p>
          </Card>
          {filteredRejections.length === 0 ? (
            <div className="section-gap">
              <EmptyState title="No errors match" body="No rejection reason matches the current search / filter. Broaden the search or pick a different category." />
            </div>
          ) : (
            <Card className="section-gap">
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr><th scope="col">Code</th><th scope="col">Category</th><th scope="col">Title</th><th scope="col">Meaning</th><th scope="col">Source</th></tr>
                  </thead>
                  <tbody>
                    {filteredRejections.map((r) => (
                      <tr key={r.code}>
                        <td><code className="mono">{r.code}</code>{r.fallback ? <div><Badge tone="neutral">Fallback</Badge></div> : null}</td>
                        <td>{r.category}</td>
                        <td><strong>{r.title}</strong></td>
                        <td>{r.description}</td>
                        <td>{r.source}{r.validationStep ? <div className="muted" style={{ fontSize: 12 }}>§2.2 step {r.validationStep}</div> : null}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
          <Card className="section-gap">
            <CardHead title="SDK error codes by group" sub="GasPassErrorCode (sdk/src/errors.ts) — the typed errors decodeSponsorshipError maps any failure to" />
            <div className="table-wrap">
              <table className="data" style={{ minWidth: 0 }}>
                <thead><tr><th scope="col">Group</th><th scope="col" className="num-right">Codes</th></tr></thead>
                <tbody>
                  {sdkCodeGroups.map(([group, codes]) => (
                    <tr key={group}>
                      <td><strong>{group}</strong></td>
                      <td>{codes.map((c) => (<code key={c.code} className="mono" style={{ marginRight: 8 }}>{c.code}</code>))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="secondary" style={{ fontSize: 12.5, marginTop: 10 }}>
              The rejections-reconciliation reference (<code>src/rejections-reconciliation.ts</code>) maps every
              code to the contract error name(s) that decode to it and lists the 42 contract error declarations
              the SDK does <em>not</em> map (admin / policy-creation / stream-admin path only — they decode as
              UNKNOWN_ERROR by design).
            </p>
          </Card>
        </>
        </div>
      ) : null}

      {tab === 'network' ? (
        <div role="tabpanel" id="devhub-panel-network" aria-labelledby="devhub-tab-network" tabIndex={0}>
        <>
          <Card>
            <CardHead title="Network configuration" sub="Pharos Atlantic Testnet — verified defaults (app/src/config.ts)" />
            <dl className="kv">
              <dt>Network</dt><dd>{NETWORK_CONFIG.network}</dd>
              <dt>Chain ID</dt><dd className="num">{NETWORK_CONFIG.chainId}</dd>
              <dt>Public RPC</dt>
              <dd>
                <code className="mono">{NETWORK_CONFIG.rpcUrl}</code>{' '}
                <CopyButton value={NETWORK_CONFIG.rpcUrl} label="Copy" />
              </dd>
              <dt>Explorer</dt>
              <dd>
                <a href={NETWORK_CONFIG.explorerUrl} target="_blank" rel="noreferrer" aria-label={`Pharos Atlantic explorer ${NETWORK_CONFIG.explorerUrl} (opens in a new tab)`}>{NETWORK_CONFIG.explorerUrl}</a>
              </dd>
              <dt>EntryPoint v0.7.0</dt>
              <dd>
                <code className="mono">{NETWORK_CONFIG.entryPoint}</code>{' '}
                <a href={explorerAddress(NETWORK_CONFIG.entryPoint)} target="_blank" rel="noreferrer" aria-label={`View EntryPoint v0.7.0 ${NETWORK_CONFIG.entryPoint} on the Pharos Atlantic explorer (opens in a new tab)`}>View on explorer ↗</a>
              </dd>
              <dt>Native currency</dt><dd>{NETWORK_CONFIG.nativeCurrency}</dd>
              <dt>Bundler</dt><dd>{NETWORK_CONFIG.bundler}</dd>
            </dl>
            <ProvenanceLine provenance={{ kind: 'record', detail: 'verified defaults (app/src/config.ts)' }} />
          </Card>

          <Card className="section-gap">
            <CardHead title="Live deployment addresses" sub="The verified Atlantic deployment (commit 91998ce) — read-only here; live mode is configured via .env" />
            <div className="table-wrap">
              <table className="data" style={{ minWidth: 0 }}>
                <thead><tr><th scope="col">Contract</th><th scope="col">Address</th><th scope="col" /></tr></thead>
                <tbody>
                  {([
                    ['GasPassRegistry', LIVE_ADDRESSES.registry],
                    ['GasPassPaymaster (singleton)', LIVE_ADDRESSES.singletonPaymaster],
                    ['GasPassPaymaster (per-policy unit)', LIVE_ADDRESSES.unitPaymaster],
                    ['SelfDefendingController', LIVE_ADDRESSES.defender],
                    ['GasPassNFT', LIVE_ADDRESSES.nft],
                    ['SponsorshipReservation (singleton)', LIVE_ADDRESSES.singletonReservation],
                    ['EntryPoint v0.7.0', LIVE_ADDRESSES.entryPoint],
                  ] as const).map(([label, addr]) => (
                    <tr key={label}>
                      <td>{label}</td>
                      <td className="mono">{addr}</td>
                      <td>
                        <a href={explorerAddress(addr)} target="_blank" rel="noreferrer" aria-label={`View ${label} ${addr} on the Pharos Atlantic explorer (opens in a new tab)`}>Explorer ↗</a>{' '}
                        <CopyButton value={addr} label="Copy" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="secondary" style={{ fontSize: 12.5, marginTop: 10 }}>
              Stream controller: zero address on the dashboard-read units — streams are OFF there (ON only on the latched R-23 closure unit). TrustRegistry: not deployed. Full evidence,
              including the VerifyDeployment 24/0/0 result and B2 provenance, is in the Proof &amp; Verification
              Center.
            </p>
            <ProvenanceLine provenance={{ kind: 'record', detail: 'verified Atlantic deployment record, commit 91998ce' }} />
          </Card>

          <Card className="section-gap">
            <CardHead title="Sponsorship eligibility" sub="How a user finds out whether they can transact gasless — before anything is submitted" />
            <ol style={{ margin: 0, paddingLeft: 20 }}>
              <li style={{ marginBottom: 8 }}><strong>Discover.</strong> <code className="mono">discoverEligiblePolicies</code> enumerates every policy in the registry and evaluates each one for the user/target/selector — returning only the eligible ones with their full evaluation.</li>
              <li style={{ marginBottom: 8 }}><strong>Evaluate.</strong> <code className="mono">evaluateSponsorship</code> checks quota, budget, caps, allowlist, and liveness. Advisory only — the paymaster remains the enforcement point; a concurrent spend can still make validation reject at inclusion time.</li>
              <li style={{ marginBottom: 8 }}><strong>Reserve (when required).</strong> Policies with <code>requiresReservation</code> need a pre-reservation of the worst-case cost before validation; without one, validation rejects with RESERVATION_REQUIRED.</li>
              <li><strong>Execute.</strong> <code className="mono">requestSponsorship</code> submits only when eligible. An ineligible request throws the typed rejection — no UserOp is built, no bundler is contacted, no quota is consumed.</li>
            </ol>
            <CodeBlock code={ELIGIBILITY_SNIPPET} label="Eligibility discovery" />
            <p className="secondary" style={{ fontSize: 13, marginTop: 12 }}>
              Eligibility is per (policy, user, target, selector): the inspector is bound to ONE paymaster, so a
              policy bound to a different paymaster evaluates ineligible (paymaster-mismatch check). The live
              deployment has exactly one policy per paymaster — singleton policy{' '}
              <code className="mono">{LIVE_ADDRESSES.singletonPolicy.slice(0, 10)}…</code> and unit policy{' '}
              <code className="mono">{LIVE_ADDRESSES.unitPolicy.slice(0, 10)}…</code>.
            </p>
          </Card>
        </>
        </div>
      ) : null}
    </div>
  );
}
