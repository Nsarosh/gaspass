/** Screen — Policy Engine (Phase 8.5.79, brief §5).
 *
 * Professional policy management: policy ID, sponsor, allowed users,
 * allowed contracts, function selectors, thresholds, spending caps,
 * time-based quotas, current utilization, policy status.
 *
 * What the contracts actually support (GasPassRegistry.sol):
 * createPolicy / updatePolicy / activatePolicy / pausePolicy /
 * revokePolicy — all sponsor-signed writes. This dashboard is
 * read-only (no wallet), so creation and editing exist as DRAFT
 * workflows only: edit, review the change summary, copy the draft as
 * JSON (the exact SponsorshipPolicy calldata the sponsor would submit
 * from their wallet). APPLY IS DISABLED, with the reason shown.
 * Lifecycle actions (activate / pause / revoke) open a confirmation
 * dialog that states the exact on-chain call and its consequences —
 * and the confirm control is disabled with the reason, because the
 * write cannot be executed from here. Nothing here pretends to write.
 *
 * Allowed users: the policy has NO user allowlist — any address can
 * hold a per-user authorization (ScopedAuthorization /
 * checkEntitlement). The screen says so and points at the Entitlements
 * screen / the query bar's user address instead of inventing a list.
 *
 * QuotaEngine honesty: maximal is live on the quota unit only
 * (2026-12-13, streams OFF, not dashboard-read); on legacy units it
 * remains advisory-only (old stipends). Utilization figures here come
 * from legacy registry / paymaster reads — and the screen says so. */
import { useMemo, useState } from 'react';
import { formatEther } from 'viem';
import type { Policy } from '../adapter';
import { NoQueryError, useLoad } from '../hooks';
import { exactValueTitle, formatCount, formatTimestamp, formatWei, shortAddress } from '../format';
import {
  Badge, Card, CardHead, ConfirmDialog, CopyButton, EmptyState, ErrorCard, ProgressBar,
  SkeletonCard, Tooltip, useToast,
} from '../components/ui';
import { ProvenanceLine } from '../components/TrustStatus';
import { PolicySimulator } from '../components/PolicySimulator';
import type { ScreenProps } from './common';
import { policyDraftChanges, validatePolicyDraft } from '../controls';
import { copyText } from '../clipboard';

interface Draft {
  maxGasPerTx: string;
  maxSpendPerTx: string;
  dailySpendLimit: string;
  dailyTxLimit: string;
  status: string;
}

function draftFromPolicy(p: Policy): Draft {
  return {
    maxGasPerTx: p.maxGasPerTx.toString(),
    maxSpendPerTx: formatEther(p.maxSpendPerTx),
    dailySpendLimit: formatEther(p.dailySpendLimit),
    dailyTxLimit: p.dailyTxLimit.toString(),
    status: p.status,
  };
}

type LifecycleAction = 'activate' | 'pause' | 'revoke';

const LIFECYCLE_META: Record<LifecycleAction, { title: string; call: string; body: string }> = {
  activate: {
    title: 'Activate policy?',
    call: 'activatePolicy(policyId)',
    body: 'Activation moves the policy DRAFT → ACTIVE and starts sponsorship immediately for every authorized user. The sponsor can pause it again afterwards; activation itself is reversible via pause/revoke.',
  },
  pause: {
    title: 'Pause policy?',
    call: 'pausePolicy(policyId)',
    body: 'Pausing stops all new sponsorship under this policy at once. In-flight UserOps already validated may still settle. A paused policy can be re-activated by the sponsor.',
  },
  revoke: {
    title: 'Revoke policy?',
    call: 'revokePolicy(policyId)',
    body: 'Revocation is TERMINAL — a revoked policy can never be re-activated, and its remaining budget is closed. Only revoke a policy that will never sponsor again.',
  },
};

export function Policies({ adapter, query, refreshTick }: ScreenProps) {
  const { push } = useToast();
  const demo = adapter.source === 'demo';
  const policy = useLoad(
    () => (query.policyId ? adapter.getPolicy(query.policyId) : Promise.reject(new NoQueryError('Enter a valid policy ID above.'))),
    [adapter, query.policyId, refreshTick],
  );
  const quota = useLoad(
    () =>
      query.policyId && query.user
        ? adapter.getQuota(query.policyId, query.user)
        : Promise.reject(new NoQueryError('Enter a valid policy ID and user address above.')),
    [adapter, query.policyId, query.user, refreshTick],
  );
  const budget = useLoad(
    () =>
      query.policyId && query.user
        ? adapter.getBudget(query.policyId, query.user)
        : Promise.reject(new NoQueryError('Enter a valid policy ID and user address above.')),
    [adapter, query.policyId, query.user, refreshTick],
  );
  // Draft/create/lifecycle state is keyed to the inspected policy +
  // environment (bughunt S2): editing a draft for policy A, then
  // changing the query bar to policy B, previously kept A's draft
  // values under B's heading — and "Copy draft JSON" paired B's
  // policyId with A's caps. Keyed state resets by derivation, with
  // no effect flash of the stale draft.
  const draftKey = `${adapter.source}:${query.policyId ?? ''}`;
  const [draftState, setDraftState] = useState<{ key: string; draft: Draft } | null>(null);
  const draft = draftState?.key === draftKey ? draftState.draft : null;
  const setDraft = (d: Draft | null) => setDraftState(d === null ? null : { key: draftKey, draft: d });
  const [createState, setCreateState] = useState<{ key: string; on: boolean } | null>(null);
  const createMode = createState?.key === draftKey ? createState.on : false;
  const setCreateMode = (updater: (c: boolean) => boolean) =>
    setCreateState({ key: draftKey, on: updater(createMode) });
  const [pendingState, setPendingState] = useState<{ key: string; action: LifecycleAction } | null>(null);
  const pendingAction = pendingState?.key === draftKey ? pendingState.action : null;
  const setPendingAction = (a: LifecycleAction | null) =>
    setPendingState(a === null ? null : { key: draftKey, action: a });
  const [allowSearch, setAllowSearch] = useState('');

  const current = policy.data?.policy ?? null;
  const activeDraft = draft ?? (current ? draftFromPolicy(current) : null);

  // Value comparison, not spelling: '1.0' vs '1' PHRS is not a change.
  const changes = useMemo(() => {
    if (!current || !activeDraft) return [];
    return policyDraftChanges(draftFromPolicy(current), activeDraft);
  }, [current, activeDraft]);

  // Strict field validation (controls.ts): BigInt('') === 0n and
  // BigInt('0x10') === 16n previously passed as a gas bound.
  const draftError = useMemo(
    () => (activeDraft ? validatePolicyDraft(activeDraft) : null),
    [activeDraft],
  );

  const filteredTargets = (current?.allowedTargets ?? []).filter((t) =>
    t.toLowerCase().includes(allowSearch.trim().toLowerCase()),
  );
  const filteredSelectors = (current?.allowedSelectors ?? []).filter((s) =>
    s.toLowerCase().includes(allowSearch.trim().toLowerCase()),
  );

  const setField = (k: keyof Draft, v: string) => {
    if (!current) return;
    setDraft({ ...(activeDraft ?? draftFromPolicy(current)), [k]: v });
  };

  const quotaBars = useMemo(() => {
    if (!quota.data || !current) return null;
    const q = quota.data;
    const userCap = current.perUserCap === 0n ? null : Number((q.userSpent * 10000n) / current.perUserCap) / 100;
    const sponsorCap = current.sponsorBudget === 0n ? null : Number((q.policySpent * 10000n) / current.sponsorBudget) / 100;
    const dailyCap = current.dailySpendLimit === 0n ? null : Number((q.dailySpent * 10000n) / current.dailySpendLimit) / 100;
    return { userCap, sponsorCap, dailyCap };
  }, [quota.data, current]);

  return (
    <div className="route-screen">
      <div className="page-head">
        <h1>Policy Engine</h1>
        <p>Policy table and draft workflow — inspect, draft, review the diff, copy JSON; applying needs the sponsor wallet.</p>
      </div>

      {policy.loading ? (
        <SkeletonCard />
      ) : policy.error ? (
        <ErrorCard error={policy.error} onRetry={policy.reload} />
      ) : policy.data && current && activeDraft ? (
        <>
          <div className="evidence-strip mb-7" role="note" aria-label="Draft workflow">
            <span><strong>Workflow</strong></span><span>1 · Inspect on-chain policy</span><span>2 · Edit draft</span><span>3 · Review change summary</span><span>4 · Copy draft JSON</span><span>5 · Sponsor applies from wallet (disabled here — read-only)</span>
          </div>
          <div className="grid cols-2">
            <Card>
              <CardHead
                title="Policy details"
                sub={`Evaluated at block time ${formatTimestamp(policy.data.evaluatedAt)}`}
                right={<Badge tone={policy.data.active ? 'success' : policy.data.expired ? 'danger' : 'warning'}>{policy.data.active ? 'ACTIVE' : policy.data.expired ? 'EXPIRED' : current.status}</Badge>}
              />
              <dl className="kv">
                <dt>Policy ID</dt><dd><span className="mono">{shortAddress(current.policyId)}</span> <CopyButton value={current.policyId} label="Copy" /></dd>
                <dt>Sponsor</dt><dd className="mono">{shortAddress(current.sponsor)}</dd>
                <dt>Paymaster</dt><dd className="mono">{shortAddress(current.paymaster)}</dd>
                <dt>Entitlement token</dt><dd className="num">{current.entitlementTokenId === 0n ? 'None required' : `Token ID ${current.entitlementTokenId.toString()}`}</dd>
                <dt>Expiry</dt><dd className="num">{formatTimestamp(current.expiry)}{policy.data.expired ? ' — expired' : ''}</dd>
                <dt>Status</dt><dd>{current.status}{policy.data.expired ? ' (derived: expired)' : ''}</dd>
              </dl>
              <div className="divider" />
              <h2 className="subhead">Gas bounds <Tooltip text="Quota is reserved by gas_limit × maxFeePerGas at approval; settlement charges gasUsed × fee. maxGasPerTx is the hard bound on callGasLimit + verificationGasLimit + preVerificationGas. A per-component cap of 0 means “use maxGasPerTx”." /></h2>
              <dl className="kv">
                <dt>maxGasPerTx</dt><dd className="num">{current.maxGasPerTx.toString()} gas</dd>
                <dt>maxCallGasLimit</dt><dd className="num">{current.maxCallGasLimit.toString()} gas (effective {policy.data.effectiveMaxCallGasLimit.toString()})</dd>
                <dt>maxVerificationGasLimit</dt><dd className="num">{current.maxVerificationGasLimit.toString()} gas (effective {policy.data.effectiveMaxVerificationGasLimit.toString()})</dd>
                <dt>maxPreVerificationGas</dt><dd className="num">{current.maxPreVerificationGas.toString()} gas (effective {policy.data.effectiveMaxPreVerificationGas.toString()})</dd>
              </dl>
              <div className="divider" />
              <h2 className="subhead">Spending &amp; rate limits <Tooltip text="Spending caps of 0 mean unlimited. Count caps of 0 mean unlimited. Empty allowlists allow nothing (deny-by-default)." /></h2>
              <dl className="kv">
                <dt>maxSpendPerTx</dt><dd className="num">{formatEther(current.maxSpendPerTx)} PHRS</dd>
                <dt>perUserCap</dt><dd className="num">{current.perUserCap === 0n ? 'Unlimited' : `${formatEther(current.perUserCap)} PHRS`}</dd>
                <dt>sponsorBudget</dt><dd className="num">{current.sponsorBudget === 0n ? 'Unlimited' : `${formatEther(current.sponsorBudget)} PHRS`}</dd>
                <dt>dailySpendLimit</dt><dd className="num">{current.dailySpendLimit === 0n ? 'Unlimited' : `${formatEther(current.dailySpendLimit)} PHRS`}</dd>
                <dt>dailyTxLimit</dt><dd className="num">{current.dailyTxLimit === 0n ? 'Unlimited' : current.dailyTxLimit.toString()}</dd>
                <dt>txCountCap</dt><dd className="num">{current.txCountCap === 0n ? 'Unlimited' : current.txCountCap.toString()}</dd>
                <dt>Window</dt><dd className="num">{current.windowSeconds === 0n ? 'None' : `${current.windowSeconds.toString()}s · max ${current.maxTxPerWindow.toString()} tx`}</dd>
              </dl>
            </Card>

            <Card>
              <CardHead
                title="Current utilization"
                sub="Measured usage against this policy's caps — registry / paymaster reads"
              />
              {quota.loading || budget.loading ? (
                <SkeletonCard />
              ) : quota.error || budget.error ? (
                <ErrorCard error={(quota.error ?? budget.error) as Error} onRetry={() => { quota.reload(); budget.reload(); }} />
              ) : quota.data && budget.data && quotaBars ? (
                <>
                  {([
                    { label: 'Queried user vs per-user cap', pct: quotaBars.userCap, text: quota.data ? `${formatWei(quota.data.userSpent)} spent of ${current.perUserCap === 0n ? 'unlimited' : formatWei(current.perUserCap)}` : '' },
                    { label: 'Policy vs sponsor budget', pct: quotaBars.sponsorCap, text: `${formatWei(quota.data.policySpent)} spent of ${current.sponsorBudget === 0n ? 'unlimited' : formatWei(current.sponsorBudget)}` },
                    { label: 'Queried user vs daily spend limit', pct: quotaBars.dailyCap, text: `${formatWei(quota.data.dailySpent)} spent today of ${current.dailySpendLimit === 0n ? 'unlimited' : formatWei(current.dailySpendLimit)}` },
                  ] as const).map((row) => (
                    <div key={row.label} className="mb-6">
                      <div className="row-flex row-between mb-2">
                        <span className="text-13">{row.label}</span>
                        <span className="secondary num text-125">
                          {row.pct === null ? 'Unlimited cap' : `${row.pct.toFixed(1)}%`}
                        </span>
                      </div>
                      {row.pct === null ? (
                        <div className="secondary text-125">{row.text} — no cap, so no utilization bar.</div>
                      ) : (
                        <>
                          <ProgressBar value={row.pct} tone={row.pct > 90 ? 'danger' : row.pct > 70 ? 'warning' : 'success'} />
                          <div className="stat-sub mt-2">{row.text}</div>
                        </>
                      )}
                    </div>
                  ))}
                  <div className="divider" />
                  <dl className="kv">
                    <dt>Remaining quota (user)</dt><dd className="num">{quota.data.baseUnlimited ? 'Unlimited' : formatWei(quota.data.combinedRemaining)}</dd>
                    <dt>Daily tx remaining</dt><dd className="num" title={exactValueTitle(quota.data.dailyTxRemaining)}>{formatCount(quota.data.dailyTxRemaining)} tx · {quota.data.dailyTxCount.toString()} used today</dd>
                    <dt>Window tx remaining</dt><dd className="num" title={exactValueTitle(quota.data.windowTxRemaining)}>{formatCount(quota.data.windowTxRemaining)} tx · {quota.data.windowTxCount.toString()} in the current window</dd>
                    <dt>User tx count</dt><dd className="num">{quota.data.userTxCount.toString()} sponsored tx(s)</dd>
                  </dl>
                  <p className="secondary text-125 mt-5">
                    Utilization comes from the legacy registry / paymaster reads — NOT from
                    the maximal QuotaEngine (live on the quota unit only, not dashboard-read;
                    advisory-only on these legacy units; see the note below).
                  </p>
                </>
              ) : (
                <EmptyState title="Utilization unavailable" body="Quota or budget could not be loaded for this query." />
              )}
            </Card>
          </div>

          <div className="grid cols-2 section-gap">
            <Card>
              <CardHead
                title={createMode ? 'Draft a new policy' : 'Draft changes'}
                sub={createMode
                  ? 'Template: the current policy. createPolicy assigns a new policy ID on-chain — the draft has no ID until then'
                  : 'Edit, review the summary, then apply from a wallet — applying is disabled here'}
                right={(
                  <button
                    type="button"
                    className="btn sm"
                    onClick={() => {
                      setCreateMode((c) => !c);
                      setDraft(null);
                      push('info', createMode ? 'Back to editing the current policy.' : 'New-policy draft started from the current policy as a template.');
                    }}
                  >
                    {createMode ? 'Edit current policy' : 'New policy…'}
                  </button>
                )}
              />
              {createMode ? (
                <p className="secondary text-13 mb-5">
                  A new policy is created by <code className="mono">createPolicy(SponsorshipPolicy)</code>
                  on the registry — a sponsor-signed write. This draft covers the editable caps
                  below; the sponsor, paymaster, allowlists and expiry of the new policy are set
                  by the sponsor at creation time (copy the full draft JSON and fill them in).
                  {demo ? ' Values shown are the DEMO policy template.' : ''}
                </p>
              ) : null}
              <div className="field-row">
                <div className="field">
                  <label className="field-label" htmlFor="draft-gas">maxGasPerTx (gas)</label>
                  <input id="draft-gas" className="input num" value={activeDraft.maxGasPerTx} onChange={(e) => setField('maxGasPerTx', e.target.value)} inputMode="numeric" />
                </div>
                <div className="field">
                  <label className="field-label" htmlFor="draft-spend">maxSpendPerTx (PHRS)</label>
                  <input id="draft-spend" className="input num" value={activeDraft.maxSpendPerTx} onChange={(e) => setField('maxSpendPerTx', e.target.value)} inputMode="decimal" />
                </div>
              </div>
              <div className="field-row">
                <div className="field">
                  <label className="field-label" htmlFor="draft-daily">dailySpendLimit (PHRS)</label>
                  <input id="draft-daily" className="input num" value={activeDraft.dailySpendLimit} onChange={(e) => setField('dailySpendLimit', e.target.value)} inputMode="decimal" />
                </div>
                <div className="field">
                  <label className="field-label" htmlFor="draft-dailytx">dailyTxLimit (tx/day)</label>
                  <input id="draft-dailytx" className="input num" value={activeDraft.dailyTxLimit} onChange={(e) => setField('dailyTxLimit', e.target.value)} inputMode="numeric" />
                </div>
              </div>
              <div className="field">
                <label className="field-label" htmlFor="draft-status">Lifecycle status</label>
                <select id="draft-status" className="input" value={activeDraft.status} onChange={(e) => setField('status', e.target.value)}>
                  <option value="DRAFT">DRAFT</option>
                  <option value="ACTIVE">ACTIVE</option>
                  <option value="PAUSED">PAUSED</option>
                  <option value="REVOKED">REVOKED</option>
                </select>
              </div>
              {draftError ? <div className="inline-error" role="alert">{draftError}</div> : null}

              <div className="divider" />
              <h2 className="subhead">Change summary — before applying</h2>
              {changes.length === 0 ? (
                <p className="secondary text-135">
                  {createMode
                    ? 'No changes yet — the draft starts as a copy of the current policy. Edit a field to see the summary.'
                    : 'No changes in the draft. Edit a field to see the summary.'}
                </p>
              ) : (
                /* Scroll region: nowrap values (addresses, caps) must
                   scroll inside the card on mobile, not widen the page.
                   App's scan labels/focuses it only while it overflows. */
                <div className="table-wrap">
                  <table className="data table-compact">
                    <thead><tr><th scope="col">Field</th><th scope="col" className="num-right">{createMode ? 'Template' : 'Current'}</th><th scope="col" className="num-right">Draft</th></tr></thead>
                    <tbody>
                      {changes.map((c) => (
                        <tr key={c.field}>
                          <td>{c.field}</td>
                          <td className="num">{c.from}</td>
                          <td className="num"><strong>{c.to}</strong></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="row-flex mt-7">
                <span title={createMode ? 'Creating writes to the registry and needs the sponsor wallet — the dashboard is read-only' : 'Applying writes to the registry and needs the sponsor wallet — the dashboard is read-only'}>
                  <button type="button" className="btn primary" disabled>{createMode ? 'Create policy' : 'Apply changes'}</button>
                </span>
                <button type="button" className="btn" disabled={changes.length === 0} onClick={() => { setDraft(null); push('info', 'Draft reset to the on-chain policy values.'); }}>
                  Reset draft
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={draftError !== null}
                  title={draftError !== null ? 'Fix the draft error above before copying — an invalid draft is never copied as if it were valid' : undefined}
                  onClick={async () => {
                    const ok = await copyText(JSON.stringify({ ...(createMode ? { newPolicy: true, templatePolicyId: current.policyId } : { policyId: current.policyId }), ...activeDraft }, null, 2));
                    push(ok ? 'success' : 'error', ok ? 'Draft copied as JSON.' : 'Copy failed — clipboard unavailable.');
                  }}
                >
                  Copy draft JSON
                </button>
              </div>
              <p className="muted text-12 mt-5">
                {createMode
                  ? 'Creating is disabled: createPolicy is a sponsor-signed registry write and this build has no wallet.'
                  : 'Applying is disabled: the registry update is a sponsor-signed write and this build has no wallet. Tightening caps takes effect immediately on-chain; loosening requires re-activation semantics (see ARCHITECTURE.md §3.1).'}
              </p>
            </Card>

            <Card>
              <CardHead title="Lifecycle" sub="Activate, pause, or revoke — sponsor-signed writes" />
              <div className="row-flex mb-5">
                <Badge tone={policy.data.active ? 'success' : 'warning'}>
                  {policy.data.active ? 'ACTIVE — sponsoring now' : `${current.status}${policy.data.expired ? ' · expired' : ''}`}
                </Badge>
              </div>
              <p className="secondary text-135 mb-6">
                Each action opens a confirmation dialog stating the exact on-chain call and its
                consequences. The actions cannot be executed from this read-only build — the
                dialog says so, and its confirm control stays disabled.
              </p>
              <div className="row-flex">
                <button type="button" className="btn primary" disabled={policy.data.active} onClick={() => setPendingAction('activate')}>
                  Activate
                </button>
                <button type="button" className="btn" disabled={!policy.data.active} onClick={() => setPendingAction('pause')}>
                  Pause
                </button>
                <button type="button" className="btn danger" disabled={current.status === 'REVOKED'} onClick={() => setPendingAction('revoke')}>
                  Revoke
                </button>
              </div>
              <div className="divider" />
              <h2 className="subhead">Allowed users</h2>
              <p className="secondary text-135">
                This policy has <strong>no user allowlist</strong> — any address can hold a
                per-user authorization (<code className="mono">ScopedAuthorization</code> /
                registry <code className="mono">checkEntitlement</code>). There is no list to
                show, so none is invented. Check one user with the user address in the query
                bar above, or open the <a href="#/entitlements">Entitlements</a> screen.
              </p>
              <div className="divider" />
              <h2 className="subhead">QuotaEngine status</h2>
              <p className="secondary text-135">
                <Badge tone="warning">Maximal live on quota unit only · advisory-only here</Badge>{' '}
                QuotaEngine maximal live on quota unit only (2026-12-13); advisory-only on legacy/dashboard-read units (quota unit 0x73570EC757E9d7a717E1f5B485874C8146299D2A, streams OFF, proof success, consumed
                1,018,738,000,000,000 wei; evidence/quota-redeploy/RESULT.md). On the legacy
                units this screen reads, the maximal engine is never fed and never passes
                validation (old stipends).
              </p>
            </Card>
          </div>

          <PolicySimulator
            key={`${current.policyId}:${query.user ?? ''}:${quota.data ? 'quota-loaded' : 'quota-pending'}`}
            policy={current}
            quota={quota.data ?? null}
            wallet={query.user ?? null}
            evaluatedAt={policy.data.evaluatedAt}
            demo={demo}
          />

          <Card className="section-gap">
            <CardHead
              title="Allowlist"
              sub="A call is allowed only if its target AND its selector are both allowlisted. Empty = nothing allowed."
              right={(
                <span className="rel">
                  <input
                    className="input w-filter"
                    placeholder="Filter targets / selectors…"
                    value={allowSearch}
                    onChange={(e) => setAllowSearch(e.target.value)}
                    aria-label="Filter allowlist"
                  />
                  {allowSearch ? (
                    <button type="button" className="btn sm ghost" onClick={() => setAllowSearch('')}>Clear filter</button>
                  ) : null}
                </span>
              )}
            />
            <div className="grid cols-2">
              <div>
                <h2 className="subhead">Allowed targets — contracts ({filteredTargets.length})</h2>
                {filteredTargets.length === 0 ? (
                  <EmptyState title="No targets match" body={current.allowedTargets.length === 0 ? 'The allowlist is empty — this policy sponsors no calls.' : 'No allowlisted target matches the filter.'} />
                ) : (
                  <ul className="list-plain">
                    {filteredTargets.map((t) => (
                      <li key={t} className="mono">{t}</li>
                    ))}
                  </ul>
                )}
              </div>
              <div>
                <h2 className="subhead">Allowed selectors — functions ({filteredSelectors.length})</h2>
                {filteredSelectors.length === 0 ? (
                  <EmptyState title="No selectors match" body={current.allowedSelectors.length === 0 ? 'The allowlist is empty — this policy sponsors no calls.' : 'No allowlisted selector matches the filter.'} />
                ) : (
                  <ul className="list-plain">
                    {filteredSelectors.map((s) => (
                      <li key={s} className="mono">{s}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
            <ProvenanceLine provenance={{ kind: demo ? 'demo' : 'onchain', detail: 'allowlist from policy read; empty means deny-by-default' }} />
          </Card>

          {/* Lifecycle confirmation dialog — shared ConfirmDialog (Escape,
              focus trap/return, N6/N20); confirm stays disabled with the
              reason (read-only build). */}
          {pendingAction ? (
            <ConfirmDialog
              open
              title={LIFECYCLE_META[pendingAction].title}
              body={(
                <>
                  On-chain call: <code className="mono">{LIFECYCLE_META[pendingAction].call}</code>
                  {' '}on the GasPassRegistry, for policy{' '}
                  <code className="mono">{shortAddress(current.policyId)}</code>.{' '}
                  {LIFECYCLE_META[pendingAction].body}{' '}
                  <strong>This build cannot execute it:</strong> the dashboard is read-only and
                  has no wallet. The sponsor must submit the call from their own wallet.
                </>
              )}
              confirmLabel={pendingAction === 'activate' ? 'Activate policy' : pendingAction === 'pause' ? 'Pause policy' : 'Revoke policy'}
              cancelLabel="Close"
              danger={pendingAction === 'revoke'}
              confirmDisabled
              confirmTitle="Requires the sponsor wallet — not available in this read-only build"
              onConfirm={() => setPendingAction(null)}
              onCancel={() => setPendingAction(null)}
            />
          ) : null}
        </>
      ) : null}
    </div>
  );
}
