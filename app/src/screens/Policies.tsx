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
 * QuotaEngine honesty: the fully-configured QuotaEngine is never fed
 * and never passes validation (owner decision pending: first-write
 * consume ~243k gas exceeds the 150k forward stipend; check()
 * 107,855 exceeds the 60k stipend). Utilization figures on this
 * screen come from the registry / paymaster reads, not from the
 * fully-configured QuotaEngine — and the screen says so. */
import { useMemo, useState } from 'react';
import { formatEther, parseEther } from 'viem';
import type { Policy } from '../adapter';
import { useLoad } from '../hooks';
import { formatTimestamp, formatWei, shortAddress } from '../format';
import {
  Badge, Card, CardHead, CopyButton, EmptyState, ErrorCard, ProgressBar,
  SkeletonCard, Tooltip, useToast,
} from '../components/ui';
import type { ScreenProps } from './common';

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
    () => (query.policyId ? adapter.getPolicy(query.policyId) : Promise.reject(new Error('Enter a valid policy ID above.'))),
    [adapter, query.policyId, refreshTick],
  );
  const quota = useLoad(
    () =>
      query.policyId && query.user
        ? adapter.getQuota(query.policyId, query.user)
        : Promise.reject(new Error('Enter a valid policy ID and user address above.')),
    [adapter, query.policyId, query.user, refreshTick],
  );
  const budget = useLoad(
    () =>
      query.policyId && query.user
        ? adapter.getBudget(query.policyId, query.user)
        : Promise.reject(new Error('Enter a valid policy ID and user address above.')),
    [adapter, query.policyId, query.user, refreshTick],
  );
  const [draft, setDraft] = useState<Draft | null>(null);
  const [createMode, setCreateMode] = useState(false);
  const [pendingAction, setPendingAction] = useState<LifecycleAction | null>(null);
  const [allowSearch, setAllowSearch] = useState('');

  const current = policy.data?.policy ?? null;
  const activeDraft = draft ?? (current ? draftFromPolicy(current) : null);

  const changes = useMemo(() => {
    if (!current || !activeDraft) return [];
    const base = draftFromPolicy(current);
    const rows: { field: string; from: string; to: string }[] = [];
    (Object.keys(base) as (keyof Draft)[]).forEach((k) => {
      if (base[k] !== activeDraft[k]) rows.push({ field: k, from: base[k], to: activeDraft[k] });
    });
    return rows;
  }, [current, activeDraft]);

  const draftError = useMemo(() => {
    if (!activeDraft) return null;
    try {
      if (BigInt(activeDraft.maxGasPerTx) <= 0n) return 'maxGasPerTx must be > 0 — a policy with no gas bound is meaningless on Pharos.';
      parseEther(activeDraft.maxSpendPerTx);
      parseEther(activeDraft.dailySpendLimit);
      if (BigInt(activeDraft.dailyTxLimit) < 0n) return 'dailyTxLimit cannot be negative.';
    } catch {
      return 'Draft contains an invalid number — check the PHRS and gas fields.';
    }
    return null;
  }, [activeDraft]);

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
    <div>
      <div className="page-head">
        <h1>Policy Engine</h1>
        <p>Inspect policies, quotas, and draft changes — applying needs the sponsor wallet.</p>
      </div>

      {policy.loading ? (
        <SkeletonCard />
      ) : policy.error ? (
        <ErrorCard error={policy.error} onRetry={policy.reload} />
      ) : policy.data && current && activeDraft ? (
        <>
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
              <h3 style={{ fontSize: 13, marginBottom: 8 }}>Gas bounds <Tooltip text="On Pharos the sponsor is charged by gas_limit at inclusion, not gas used. maxGasPerTx is the hard bound on callGasLimit + verificationGasLimit + preVerificationGas. A per-component cap of 0 means “use maxGasPerTx”." /></h3>
              <dl className="kv">
                <dt>maxGasPerTx</dt><dd className="num">{current.maxGasPerTx.toString()} gas</dd>
                <dt>maxCallGasLimit</dt><dd className="num">{current.maxCallGasLimit.toString()} gas (effective {policy.data.effectiveMaxCallGasLimit.toString()})</dd>
                <dt>maxVerificationGasLimit</dt><dd className="num">{current.maxVerificationGasLimit.toString()} gas (effective {policy.data.effectiveMaxVerificationGasLimit.toString()})</dd>
                <dt>maxPreVerificationGas</dt><dd className="num">{current.maxPreVerificationGas.toString()} gas (effective {policy.data.effectiveMaxPreVerificationGas.toString()})</dd>
              </dl>
              <div className="divider" />
              <h3 style={{ fontSize: 13, marginBottom: 8 }}>Spending &amp; rate limits <Tooltip text="Spending caps of 0 mean unlimited. Count caps of 0 mean unlimited. Empty allowlists allow nothing (deny-by-default)." /></h3>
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
                    <div key={row.label} style={{ marginBottom: 14 }}>
                      <div className="row-flex" style={{ justifyContent: 'space-between', marginBottom: 5 }}>
                        <span style={{ fontSize: 13 }}>{row.label}</span>
                        <span className="secondary num" style={{ fontSize: 12.5 }}>
                          {row.pct === null ? 'Unlimited cap' : `${row.pct.toFixed(1)}%`}
                        </span>
                      </div>
                      {row.pct === null ? (
                        <div className="secondary" style={{ fontSize: 12.5 }}>{row.text} — no cap, so no utilization bar.</div>
                      ) : (
                        <>
                          <ProgressBar value={row.pct} tone={row.pct > 90 ? 'danger' : row.pct > 70 ? 'warning' : 'success'} />
                          <div className="stat-sub" style={{ marginTop: 4 }}>{row.text}</div>
                        </>
                      )}
                    </div>
                  ))}
                  <div className="divider" />
                  <dl className="kv">
                    <dt>Remaining quota (user)</dt><dd className="num">{quota.data.baseUnlimited ? 'Unlimited' : formatWei(quota.data.combinedRemaining)}</dd>
                    <dt>Daily tx remaining</dt><dd className="num">{quota.data.dailyTxRemaining.toString()} tx · {quota.data.dailyTxCount.toString()} used today</dd>
                    <dt>Window tx remaining</dt><dd className="num">{quota.data.windowTxRemaining.toString()} tx · {quota.data.windowTxCount.toString()} in the current window</dd>
                    <dt>User tx count</dt><dd className="num">{quota.data.userTxCount.toString()} sponsored tx(s)</dd>
                  </dl>
                  <p className="secondary" style={{ fontSize: 12.5, marginTop: 10 }}>
                    Utilization comes from the registry / paymaster reads — NOT from the
                    fully-configured QuotaEngine, which is never fed and never passes
                    validation (see the note below).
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
                <p className="secondary" style={{ fontSize: 13, marginBottom: 12 }}>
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
              {draftError ? <div className="inline-error">{draftError}</div> : null}

              <div className="divider" />
              <h3 style={{ fontSize: 13, marginBottom: 8 }}>Change summary — before applying</h3>
              {changes.length === 0 ? (
                <p className="secondary" style={{ fontSize: 13.5 }}>
                  {createMode
                    ? 'No changes yet — the draft starts as a copy of the current policy. Edit a field to see the summary.'
                    : 'No changes in the draft. Edit a field to see the summary.'}
                </p>
              ) : (
                <table className="data" style={{ minWidth: 0 }}>
                  <thead><tr><th>Field</th><th>{createMode ? 'Template' : 'Current'}</th><th>Draft</th></tr></thead>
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
              )}
              <div className="row-flex" style={{ marginTop: 14 }}>
                <span title={createMode ? 'Creating writes to the registry and needs the sponsor wallet — the dashboard is read-only' : 'Applying writes to the registry and needs the sponsor wallet — the dashboard is read-only'}>
                  <button type="button" className="btn primary" disabled>{createMode ? 'Create policy' : 'Apply changes'}</button>
                </span>
                <button type="button" className="btn" disabled={changes.length === 0} onClick={() => { setDraft(null); push('info', 'Draft reset to the on-chain policy values.'); }}>
                  Reset draft
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(JSON.stringify({ ...(createMode ? { newPolicy: true, templatePolicyId: current.policyId } : { policyId: current.policyId }), ...activeDraft }, null, 2));
                      push('success', 'Draft copied as JSON.');
                    } catch {
                      push('error', 'Copy failed — clipboard unavailable.');
                    }
                  }}
                >
                  Copy draft JSON
                </button>
              </div>
              <p className="muted" style={{ fontSize: 12, marginTop: 10 }}>
                {createMode
                  ? 'Creating is disabled: createPolicy is a sponsor-signed registry write and this build has no wallet.'
                  : 'Applying is disabled: the registry update is a sponsor-signed write and this build has no wallet. Tightening caps takes effect immediately on-chain; loosening requires re-activation semantics (see ARCHITECTURE.md §3.1).'}
              </p>
            </Card>

            <Card>
              <CardHead title="Lifecycle" sub="Activate, pause, or revoke — sponsor-signed writes" />
              <div className="row-flex" style={{ marginBottom: 12 }}>
                <Badge tone={policy.data.active ? 'success' : 'warning'}>
                  {policy.data.active ? 'ACTIVE — sponsoring now' : `${current.status}${policy.data.expired ? ' · expired' : ''}`}
                </Badge>
              </div>
              <p className="secondary" style={{ fontSize: 13.5, marginBottom: 14 }}>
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
              <h3 style={{ fontSize: 13, marginBottom: 8 }}>Allowed users</h3>
              <p className="secondary" style={{ fontSize: 13.5 }}>
                This policy has <strong>no user allowlist</strong> — any address can hold a
                per-user authorization (<code className="mono">ScopedAuthorization</code> /
                registry <code className="mono">checkEntitlement</code>). There is no list to
                show, so none is invented. Check one user with the user address in the query
                bar above, or open the <a href="#/entitlements">Entitlements</a> screen.
              </p>
              <div className="divider" />
              <h3 style={{ fontSize: 13, marginBottom: 8 }}>QuotaEngine status</h3>
              <p className="secondary" style={{ fontSize: 13.5 }}>
                <Badge tone="warning">Not validated</Badge>{' '}
                The fully-configured QuotaEngine is never fed and never passes validation —
                owner decision pending (first-write consume ~243k gas exceeds the 150k forward
                stipend; <code className="mono">check()</code> 107,855 exceeds the 60k stipend).
                It is not presented as live or validated anywhere on this screen.
              </p>
            </Card>
          </div>

          <Card className="section-gap">
            <CardHead
              title="Allowlist"
              sub="A call is allowed only if its target AND its selector are both allowlisted. Empty = nothing allowed."
              right={(
                <span style={{ position: 'relative' }}>
                  <input
                    className="input"
                    style={{ width: 220 }}
                    placeholder="Filter targets / selectors…"
                    value={allowSearch}
                    onChange={(e) => setAllowSearch(e.target.value)}
                    aria-label="Filter allowlist"
                  />
                </span>
              )}
            />
            <div className="grid cols-2">
              <div>
                <h3 style={{ fontSize: 13, marginBottom: 8 }}>Allowed targets — contracts ({filteredTargets.length})</h3>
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
                <h3 style={{ fontSize: 13, marginBottom: 8 }}>Allowed selectors — functions ({filteredSelectors.length})</h3>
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
          </Card>

          {/* Lifecycle confirmation dialog — states the call + consequences; confirm stays disabled (read-only build). */}
          {pendingAction ? (
            <div className="dialog-overlay" onClick={() => setPendingAction(null)} role="presentation">
              <div
                className="dialog"
                role="alertdialog"
                aria-modal="true"
                aria-label={LIFECYCLE_META[pendingAction].title}
                onClick={(e) => e.stopPropagation()}
              >
                <h3>{LIFECYCLE_META[pendingAction].title}</h3>
                <p>
                  On-chain call: <code className="mono">{LIFECYCLE_META[pendingAction].call}</code>
                  {' '}on the GasPassRegistry, for policy{' '}
                  <code className="mono">{shortAddress(current.policyId)}</code>.
                </p>
                <p style={{ marginTop: 8 }}>{LIFECYCLE_META[pendingAction].body}</p>
                <p style={{ marginTop: 8 }}>
                  <strong>This build cannot execute it:</strong> the dashboard is read-only and
                  has no wallet. The sponsor must submit the call from their own wallet.
                </p>
                <div className="dialog-actions">
                  <button type="button" className="btn" onClick={() => setPendingAction(null)}>
                    Close
                  </button>
                  <button
                    type="button"
                    className={`btn ${pendingAction === 'revoke' ? 'danger' : 'primary'}`}
                    disabled
                    title="Requires the sponsor wallet — not available in this read-only build"
                  >
                    {pendingAction === 'activate' ? 'Activate policy' : pendingAction === 'pause' ? 'Pause policy' : 'Revoke policy'}
                  </button>
                </div>
              </div>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
