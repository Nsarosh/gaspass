/** Screen C — Policy Studio.
 *
 * Inspects a policy (caps, allowlist, expiry, status) and lets the user
 * DRAFT changes in a form with a live change summary. Applying is
 * DISABLED: writes need a sponsor wallet and this dashboard is
 * read-only. The draft can be copied as JSON — that action works. */
import { useMemo, useState } from 'react';
import { formatEther, parseEther } from 'viem';
import type { Policy } from '../adapter';
import { useLoad } from '../hooks';
import { formatTimestamp, shortAddress } from '../format';
import {
  Badge, Card, CardHead, CopyButton, EmptyState, ErrorCard, SkeletonCard, Tooltip, useToast,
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

export function Policies({ adapter, query, refreshTick }: ScreenProps) {
  const { push } = useToast();
  const policy = useLoad(
    () => (query.policyId ? adapter.getPolicy(query.policyId) : Promise.reject(new Error('Enter a valid policy ID above.'))),
    [adapter, query.policyId, refreshTick],
  );
  const [draft, setDraft] = useState<Draft | null>(null);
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

  return (
    <div>
      <div className="page-head">
        <h1>Policy Studio</h1>
        <p>Inspect policies and draft changes before applying.</p>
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
                title="Policy summary"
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
              <CardHead title="Draft changes" sub="Edit, review the summary, then apply from a wallet — applying is disabled here" />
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
                <p className="secondary" style={{ fontSize: 13.5 }}>No changes in the draft. Edit a field to see the summary.</p>
              ) : (
                <table className="data" style={{ minWidth: 0 }}>
                  <thead><tr><th>Field</th><th>Current</th><th>Draft</th></tr></thead>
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
                <span title="Applying writes to the registry and needs the sponsor wallet — the dashboard is read-only">
                  <button type="button" className="btn primary" disabled>Apply changes</button>
                </span>
                <button type="button" className="btn" disabled={changes.length === 0} onClick={() => { setDraft(null); push('info', 'Draft reset to the on-chain policy values.'); }}>
                  Reset draft
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(JSON.stringify(activeDraft, null, 2));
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
                Applying is disabled: the registry update is a sponsor-signed write and this build has no wallet.
                Tightening caps takes effect immediately on-chain; loosening requires re-activation semantics (see ARCHITECTURE.md §3.1).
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
                <h3 style={{ fontSize: 13, marginBottom: 8 }}>Allowed targets ({filteredTargets.length})</h3>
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
                <h3 style={{ fontSize: 13, marginBottom: 8 }}>Allowed selectors ({filteredSelectors.length})</h3>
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
        </>
      ) : null}
    </div>
  );
}
