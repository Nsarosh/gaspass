/** Screen — Trust & Reputation (Feature 3).
 *
 * Rule-based trust for target applications, with NO numeric reputation
 * score anywhere: each decision cites the specific rules, observed
 * events and evidence that produced it, with the evidence status
 * labelled verified / incomplete / unverified.
 *
 * Read-only by design, like the rest of the dashboard: the
 * allowlist/denylist editor below manages a DEMO-ONLY local draft
 * (labelled as such) — it never writes on-chain, there is no wallet,
 * and the Apply button is disabled, mirroring Policies.tsx. The draft
 * can be copied as JSON and reset.
 *
 * Live mode: the live adapter throws UNCONFIGURED (no TrustRegistry
 * is deployed or configured) and the screen renders the error card
 * rather than invented rows. */
import { useMemo, useState } from 'react';
import type { Address } from 'viem';
import type { EvidenceStatus, TrustAlert, TrustDecision, TrustTarget } from '../adapter';
import { NoQueryError, useLoad } from '../hooks';
import { formatTimestamp, formatWei, shortAddress } from '../format';
import {
  Badge, Card, CardHead, CopyButton, EmptyState, ErrorCard, SkeletonCard, Tooltip, useToast,
} from '../components/ui';
import { ProvenanceLine } from '../components/TrustStatus';
import type { Provenance } from '../trust';
import type { ScreenProps } from './common';
import { stageTrustTarget } from '../controls';
import { copyText } from '../clipboard';

function decisionTone(d: TrustDecision): 'success' | 'warning' | 'danger' {
  return d === 'trusted' ? 'success' : d === 'denied' ? 'danger' : 'warning';
}

function decisionLabel(d: TrustDecision): string {
  return d === 'trusted' ? 'TRUSTED' : d === 'denied' ? 'DENIED' : 'NOT TRUSTED';
}

function evidenceTone(s: EvidenceStatus): 'success' | 'warning' | 'neutral' {
  return s === 'verified' ? 'success' : s === 'incomplete' ? 'warning' : 'neutral';
}

function alertTone(s: TrustAlert['severity']): 'success' | 'warning' | 'danger' | 'info' {
  return s === 'critical' ? 'danger' : s === 'warning' ? 'warning' : 'info';
}

interface DraftList {
  allow: Address[];
  deny: Address[];
}

function draftFromTargets(targets: TrustTarget[]): DraftList {
  return {
    allow: targets.filter((t) => t.allowlisted).map((t) => t.target),
    deny: targets.filter((t) => t.denylisted).map((t) => t.target),
  };
}

export function Trust({ adapter, query, refreshTick }: ScreenProps) {
  const { push } = useToast();
  const trust = useLoad(
    () =>
      query.policyId
        ? adapter.getTrustOverview(query.policyId)
        : Promise.reject(new NoQueryError('Enter a valid policy ID above.')),
    [adapter, query.policyId, refreshTick],
  );
  // Draft keyed to inspected policy + environment (bughunt S2): a
  // draft staged for policy A must not reappear as policy B's draft
  // (with false "draft changes") after a query-bar edit.
  const draftKey = `${adapter.source}:${query.policyId ?? ''}`;
  const [draftState, setDraftState] = useState<{ key: string; draft: DraftList } | null>(null);
  const draft = draftState?.key === draftKey ? draftState.draft : null;
  const setDraft = (d: DraftList | null) => setDraftState(d === null ? null : { key: draftKey, draft: d });
  const [decisionFilter, setDecisionFilter] = useState<'all' | TrustDecision>('all');
  const [targetSearch, setTargetSearch] = useState('');
  const [targetSort, setTargetSort] = useState<'name' | 'spend' | 'violations'>('name');
  const [newTarget, setNewTarget] = useState('');
  const [newTargetError, setNewTargetError] = useState<string | null>(null);

  const overview = trust.data ?? null;
  const activeDraft = draft ?? (overview ? draftFromTargets(overview.targets) : null);

  const draftChanges = useMemo(() => {
    if (!overview || !activeDraft) return [];
    const base = draftFromTargets(overview.targets);
    const rows: { change: string }[] = [];
    const has = (list: Address[], a: Address) => list.some((x) => x.toLowerCase() === a.toLowerCase());
    activeDraft.allow.forEach((a) => {
      if (!has(base.allow, a)) rows.push({ change: `Allowlist ${shortAddress(a)}` });
    });
    base.allow.forEach((a) => {
      if (!has(activeDraft.allow, a)) rows.push({ change: `Remove from allowlist ${shortAddress(a)}` });
    });
    activeDraft.deny.forEach((a) => {
      if (!has(base.deny, a)) rows.push({ change: `Denylist ${shortAddress(a)}` });
    });
    base.deny.forEach((a) => {
      if (!has(activeDraft.deny, a)) rows.push({ change: `Remove from denylist ${shortAddress(a)}` });
    });
    return rows;
  }, [overview, activeDraft]);

  const addTarget = (list: 'allow' | 'deny') => {
    if (!activeDraft || !overview) return;
    // Strict checksum + case-insensitive identity + one-list-only
    // membership (controls.ts stageTrustTarget).
    const staged = stageTrustTarget(activeDraft, list, newTarget);
    if (!staged.ok) {
      setNewTargetError(staged.error);
      return;
    }
    const addr = newTarget.trim() as Address;
    setNewTargetError(null);
    setDraft({ allow: staged.draft.allow as Address[], deny: staged.draft.deny as Address[] });
    setNewTarget('');
    push('info', `Draft only: ${shortAddress(addr)} staged for the ${list === 'allow' ? 'allowlist' : 'denylist'}${staged.movedFromOther ? ` (moved off the ${list === 'allow' ? 'denylist' : 'allowlist'} draft — an address cannot be on both)` : ''}. Nothing was written on-chain.`);
  };

  const removeFromDraft = (list: 'allow' | 'deny', addr: Address) => {
    if (!activeDraft) return;
    setDraft({
      allow: list === 'allow' ? activeDraft.allow.filter((a) => a !== addr) : activeDraft.allow,
      deny: list === 'deny' ? activeDraft.deny.filter((a) => a !== addr) : activeDraft.deny,
    });
  };

  const sessionProv: Provenance =
    adapter.source === 'demo'
      ? { kind: 'demo', detail: 'sample trust data — no TrustRegistry is deployed' }
      : { kind: 'unavailable', reason: 'no TrustRegistry is deployed or configured, so live trust state cannot be read' };

  const visibleTargets = useMemo(() => {
    const q = targetSearch.trim().toLowerCase();
    const rows = (overview?.targets ?? []).filter((t) => {
      if (decisionFilter !== 'all' && t.decision !== decisionFilter) return false;
      if (!q) return true;
      return t.name.toLowerCase().includes(q) || t.target.toLowerCase().includes(q);
    });
    return rows.sort((a, b) =>
      targetSort === 'spend'
        ? a.spendThisHour > b.spendThisHour ? -1 : a.spendThisHour < b.spendThisHour ? 1 : 0
        : targetSort === 'violations'
          ? a.violations > b.violations ? -1 : a.violations < b.violations ? 1 : 0
          : a.name.localeCompare(b.name),
    );
  }, [overview, decisionFilter, targetSearch, targetSort]);

  const decisionCounts = useMemo(() => {
    const t = overview?.targets ?? [];
    return {
      trusted: t.filter((x) => x.decision === 'trusted').length,
      notTrusted: t.filter((x) => x.decision === 'not-trusted').length,
      denied: t.filter((x) => x.decision === 'denied').length,
    };
  }, [overview]);

  return (
    <div className="route-screen">
      <div className="page-head">
        <h1>Trust &amp; Reputation</h1>
        <p>Rule-based trust for target applications — no numeric reputation score. Each decision cites its rules, observed events, and labelled evidence.</p>
      </div>

      {trust.loading ? (
        <SkeletonCard />
      ) : trust.error ? (
        <>
          <ErrorCard error={trust.error} onRetry={trust.reload} />
          <ProvenanceLine provenance={sessionProv} />
          {adapter.source !== 'demo' ? (
            <p className="secondary" style={{ fontSize: 13, marginTop: 8 }}>
              Live trust is unavailable: no TrustRegistry is deployed or configured on the
              Atlantic deployment, so there is no live trust state to show. Nothing here is
              simulated as live — switch to demo mode to exercise the rule UI with labelled
              sample data.
            </p>
          ) : null}
        </>
      ) : overview && activeDraft ? (
        <>
          <div className="grid cols-2">
            <Card>
              <CardHead
                title="Trust rules for this policy"
                sub="Sponsor-configured thresholds. A threshold of 0 disables that trigger."
                right={<Badge tone={overview.rules.configured ? 'success' : 'warning'}>{overview.rules.configured ? 'CONFIGURED' : 'NOT CONFIGURED'}</Badge>}
              />
              <dl className="kv">
                <dt>Max spend velocity</dt>
                <dd className="num">{overview.rules.maxSpendVelocityPerHour === 0n ? 'Disabled (0)' : `${formatWei(overview.rules.maxSpendVelocityPerHour)} / hour`}</dd>
                <dt>Max quota exhaustions</dt>
                <dd className="num">{overview.rules.maxQuotaExhaustionsPerDay === 0n ? 'Disabled (0)' : `${overview.rules.maxQuotaExhaustionsPerDay.toString()} / day`}</dd>
                <dt>Max failures</dt>
                <dd className="num">{overview.rules.maxFailuresPerHour === 0n ? 'Disabled (0)' : `${overview.rules.maxFailuresPerHour.toString()} / hour`}</dd>
                <dt>Unknown targets</dt>
                <dd>{overview.rules.allowUnknownTargets ? 'Allowed by explicit rule' : 'Fail closed — not trusted unless allowlisted'}</dd>
              </dl>
              <p className="muted" style={{ fontSize: 12, marginTop: 10 }}>
                Decisions are rule outcomes, not scores: denylist always wins over allowlist;
                an unknown target is not trusted unless a rule explicitly allows it; velocity
                counts the candidate op&apos;s own worst-case cost, so an op that would itself
                breach the cap is refused before sponsorship.
              </p>
            </Card>

            <Card>
              <CardHead title="Decision counts" sub="Across the targets listed for this policy" />
              <div className="kv-grid">
                <div className="kv-cell"><div className="kv-label">Trusted</div><div className="kv-value num">{decisionCounts.trusted}</div><div className="kv-sub">target(s)</div></div>
                <div className="kv-cell"><div className="kv-label">Not trusted</div><div className="kv-value num">{decisionCounts.notTrusted}</div><div className="kv-sub">target(s)</div></div>
                <div className="kv-cell"><div className="kv-label">Denied (denylisted)</div><div className="kv-value num">{decisionCounts.denied}</div><div className="kv-sub">target(s)</div></div>
                <div className="kv-cell"><div className="kv-label">Open alerts</div><div className="kv-value num">{overview.alerts.length}</div><div className="kv-sub">threshold breaches</div></div>
              </div>
              <ProvenanceLine provenance={sessionProv} />
              <p className="muted" style={{ fontSize: 12, marginTop: 10 }}>
                Abnormal usage is threshold-based with explainable triggers (spend velocity vs
                policy, repeated quota-exhaustion, failure bursts) — never a black-box score.
                {adapter.source === 'demo' ? ' All values below are DEMO data.' : ''}
              </p>
            </Card>
          </div>
          <ProvenanceLine provenance={sessionProv} />

          <Card className="section-gap">
            <CardHead
              title="Trusted applications & contracts"
              sub="Each decision lists the rules that produced it, the observed counters, and the evidence status"
            />
            <div className="field-row" style={{ marginBottom: 12 }}>
              <div className="field" style={{ flex: 2 }}>
                <input className="input" placeholder="Search by name or address…" value={targetSearch} onChange={(e) => setTargetSearch(e.target.value)} aria-label="Search targets" spellCheck={false} />
              </div>
              <div className="field" style={{ flex: 1 }}>
                <select className="input" value={decisionFilter} onChange={(e) => setDecisionFilter(e.target.value as typeof decisionFilter)} aria-label="Filter by decision">
                  <option value="all">All decisions</option>
                  <option value="trusted">Trusted</option>
                  <option value="not-trusted">Not trusted</option>
                  <option value="denied">Denied</option>
                </select>
              </div>
              <div className="field" style={{ flex: 1 }}>
                <select className="input" value={targetSort} onChange={(e) => setTargetSort(e.target.value as typeof targetSort)} aria-label="Sort targets">
                  <option value="name">Sort: name</option>
                  <option value="spend">Sort: spend this hour</option>
                  <option value="violations">Sort: violations</option>
                </select>
              </div>
            </div>
            <p className="secondary" role="status" style={{ fontSize: 12.5, marginBottom: 8 }}>
              {visibleTargets.length} of {overview.targets.length} target(s) shown.
            </p>
            {overview.targets.length === 0 ? (
              <EmptyState title="No targets recorded" body="No target has been allowlisted, denylisted, or recorded under this policy yet." />
            ) : visibleTargets.length === 0 ? (
              <EmptyState title="No targets match" body="Adjust the search or decision filter." />
            ) : (
              <div className="grid cols-2">
                {visibleTargets.map((t) => (
                  <Card key={t.target}>
                    <CardHead
                      title={`${t.name} — ${shortAddress(t.target)}`}
                      sub={`Evidence: ${t.evidenceStatus}`}
                      right={<Badge tone={decisionTone(t.decision)}>{decisionLabel(t.decision)}</Badge>}
                    />
                    <dl className="kv">
                      <dt>Allowlisted</dt><dd>{t.allowlisted ? 'Yes' : 'No'}</dd>
                      <dt>Denylisted</dt><dd>{t.denylisted ? 'Yes — denylist wins' : 'No'}</dd>
                      <dt>Rules cited</dt><dd>{t.rulesCited.join(', ')}</dd>
                      <dt>Triggers fired</dt>
                      <dd>{t.triggers.length === 0 ? 'None' : t.triggers.map((x) => <Badge key={x} tone="warning">{x}</Badge>)}</dd>
                      <dt>Evidence status</dt>
                      <dd><Badge tone={evidenceTone(t.evidenceStatus)}>{t.evidenceStatus.toUpperCase()}</Badge></dd>
                      <dt>Outcomes</dt><dd className="num">{t.outcomesRecorded.toString()} recorded · {t.verifiedOutcomes.toString()} verified · {t.violations.toString()} violations</dd>
                      <dt>Spend this hour</dt><dd className="num">{formatWei(t.spendThisHour)}</dd>
                      <dt>Failures this hour</dt><dd className="num">{t.failuresThisHour.toString()} (cap {overview.rules.maxFailuresPerHour === 0n ? 'disabled' : overview.rules.maxFailuresPerHour.toString()})</dd>
                      <dt>Quota exhaustions today</dt><dd className="num">{t.quotaExhaustionsToday.toString()} (cap {overview.rules.maxQuotaExhaustionsPerDay === 0n ? 'disabled' : overview.rules.maxQuotaExhaustionsPerDay.toString()})</dd>
                    </dl>
                    <p className="secondary" style={{ fontSize: 13, marginTop: 10 }}>{t.evidenceDetail}</p>
                    <ProvenanceLine provenance={sessionProv} />
                    <CopyButton value={t.target} label="Copy address" />
                  </Card>
                ))}
              </div>
            )}
          </Card>

          <Card className="section-gap">
            <CardHead title="Trust signals, violations & abnormal usage" sub="Threshold breaches and policy violations, most recent first" />
            <ProvenanceLine provenance={sessionProv} />
            {overview.alerts.length === 0 ? (
              <EmptyState title="No alerts" body="No trust alerts have been recorded for this policy." />
            ) : (
              <div className="table-wrap">
              <table className="data">
                <thead><tr><th scope="col">When</th><th scope="col">Severity</th><th scope="col">Alert</th><th scope="col">Target</th><th scope="col">Trigger</th></tr></thead>
                <tbody>
                  {overview.alerts.map((a) => (
                    <tr key={a.id}>
                      <td className="num">{formatTimestamp(a.timestamp)}</td>
                      <td><Badge tone={alertTone(a.severity)}>{a.severity.toUpperCase()}</Badge></td>
                      <td><strong>{a.title}</strong><br /><span className="secondary">{a.detail}</span></td>
                      <td className="mono">{shortAddress(a.target)}</td>
                      <td><Badge tone="warning">{a.trigger}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            )}
          </Card>

          <Card className="section-gap">
            <CardHead
              title="Allowlist / denylist — demo draft"
              sub="DEMO DRAFT ONLY. Editing stages changes locally; nothing is written on-chain and there is no wallet."
              right={<Badge tone="demo">DEMO DRAFT</Badge>}
            />
            <p className="secondary" style={{ fontSize: 13 }}>
              The denylist always wins over the allowlist, even for a target that stays
              allowlisted. Removing a denial lifts it; removing an allowlist entry makes the
              target unknown, which fails closed unless the policy explicitly allows unknown
              targets. <Tooltip text="This editor is a local draft for UI development, like the Policies draft. Applying needs a sponsor-signed TrustRegistry transaction and is disabled here." />
            </p>
            <div className="grid cols-2">
              <div>
                <h2 style={{ fontSize: 13, marginBottom: 8 }}>Allowlist draft ({activeDraft.allow.length})</h2>
                {activeDraft.allow.length === 0 ? (
                  <EmptyState title="Allowlist draft is empty" body="No target would be allowlisted. Unknown targets fail closed." />
                ) : (
                  <ul className="list-plain">
                    {activeDraft.allow.map((a) => (
                      <li key={a} className="mono">
                        {shortAddress(a)} <CopyButton value={a} label="Copy" />{' '}
                        <button type="button" className="btn sm ghost" onClick={() => removeFromDraft('allow', a)}>Remove</button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div>
                <h2 style={{ fontSize: 13, marginBottom: 8 }}>Denylist draft ({activeDraft.deny.length})</h2>
                {activeDraft.deny.length === 0 ? (
                  <EmptyState title="Denylist draft is empty" body="No target would be denied." />
                ) : (
                  <ul className="list-plain">
                    {activeDraft.deny.map((a) => (
                      <li key={a} className="mono">
                        {shortAddress(a)} <CopyButton value={a} label="Copy" />{' '}
                        <button type="button" className="btn sm ghost" onClick={() => removeFromDraft('deny', a)}>Remove</button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
            <div className="field-row" style={{ marginTop: 14 }}>
              <div className="field">
                <label className="field-label" htmlFor="trust-new-target">Stage a target address (0x…)</label>
                <input
                  id="trust-new-target"
                  className="input mono"
                  value={newTarget}
                  onChange={(e) => { setNewTarget(e.target.value); setNewTargetError(null); }}
                  placeholder="0x… (20-byte contract address)"
                  spellCheck={false}
                  autoComplete="off"
                  autoCapitalize="none"
                  autoCorrect="off"
                  aria-invalid={newTargetError ? true : undefined}
                  aria-describedby={newTargetError ? 'trust-new-target-error' : undefined}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      setNewTargetError('Choose “Stage allowlist” or “Stage denylist” — Enter alone does not guess which list you meant.');
                    }
                  }}
                />
                {newTargetError ? <div className="inline-error" id="trust-new-target-error" role="alert">{newTargetError}</div> : null}
              </div>
              <div className="field" style={{ display: 'flex', alignItems: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" className="btn" onClick={() => addTarget('allow')}>Stage allowlist</button>
                <button type="button" className="btn" onClick={() => addTarget('deny')}>Stage denylist</button>
              </div>
            </div>
            {draftChanges.length > 0 ? (
              <>
                <div className="divider" />
                <h2 style={{ fontSize: 13, marginBottom: 8 }}>Draft changes — before applying</h2>
                <ul className="list-plain">
                  {draftChanges.map((c) => (<li key={c.change}>{c.change}</li>))}
                </ul>
              </>
            ) : (
              <p className="secondary" style={{ fontSize: 13.5, marginTop: 12 }}>No changes in the draft. Stage a target or remove one to see the summary.</p>
            )}
            <div className="row-flex" style={{ marginTop: 14 }}>
              <span title="Applying writes to the TrustRegistry and needs the sponsor wallet — the dashboard is read-only">
                <button type="button" className="btn primary" disabled>Apply changes</button>
              </span>
              <button type="button" className="btn" disabled={draftChanges.length === 0} onClick={() => { setDraft(null); push('info', 'Draft reset to the current trust lists.'); }}>
                Reset draft
              </button>
              <button
                type="button"
                className="btn"
                onClick={async () => {
                  const ok = await copyText(JSON.stringify(activeDraft, null, 2));
                  push(ok ? 'success' : 'error', ok ? 'Draft copied as JSON.' : 'Copy failed — clipboard unavailable.');
                }}
              >
                Copy draft JSON
              </button>
            </div>
            <p className="muted" style={{ fontSize: 12, marginTop: 10 }}>
              Applying is disabled: allowlist/denylist writes are sponsor-signed TrustRegistry
              transactions and this build has no wallet. Denylist entries always win over
              allowlist entries at evaluation time.
            </p>
          </Card>
        </>
      ) : null}
    </div>
  );
}
