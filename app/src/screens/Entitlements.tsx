/** Screen E — Entitlements.
 *
 * Token ID, owner, supported token, expiry, validity, sponsorship
 * eligibility. Expired or unsupported entitlements are visually
 * distinct (danger/warning). The registry's `checkEntitlement` is the
 * authoritative validity answer — the token balance alone never
 * authorizes sponsorship. */
import { useMemo } from 'react';
import { NoQueryError, useLoad } from '../hooks';
import { formatCountdown, formatTimestamp, shortAddress } from '../format';
import { Badge, Card, CardHead, CopyButton, EmptyState, ErrorCard, SkeletonCard } from '../components/ui';
import { ProvenanceLine } from '../components/TrustStatus';
import type { ScreenProps } from './common';

export function Entitlements({ adapter, query, refreshTick }: ScreenProps) {
  const entitlement = useLoad(
    () =>
      query.policyId && query.user
        ? adapter.getEntitlement(query.policyId, query.user)
        : Promise.reject(new NoQueryError('Enter a valid policy ID and user address above.')),
    [adapter, query.policyId, query.user, refreshTick],
  );
  const policy = useLoad(
    () => (query.policyId ? adapter.getPolicy(query.policyId) : Promise.reject(new NoQueryError('Enter a valid policy ID above.'))),
    [adapter, query.policyId, refreshTick],
  );

  // eslint-disable-next-line react-hooks/exhaustive-deps -- refreshTick is the intentional clock re-read trigger
  const now = useMemo(() => BigInt(Math.floor(Date.now() / 1000)), [refreshTick]);
  const e = entitlement.data;
  const eligible = e?.valid && e.authorized && (policy.data?.active ?? false);

  return (
    <div className="route-screen">
      <div className="page-head">
        <h1>Entitlements</h1>
        <p>GasPassNFT entitlement validity and sponsorship eligibility.</p>
      </div>

      {entitlement.loading || policy.loading ? (
        <SkeletonCard />
      ) : entitlement.error ? (
        <ErrorCard error={entitlement.error} onRetry={entitlement.reload} />
      ) : e ? (
        <>
          <div className="grid cols-2">
            <Card>
              <CardHead
                title="Entitlement"
                sub="Required token and current holding"
                right={
                  e.required ? (
                    <Badge tone={e.valid ? 'success' : 'danger'}>{e.valid ? 'VALID' : 'INVALID'}</Badge>
                  ) : (
                    <Badge tone="neutral">NOT REQUIRED</Badge>
                  )
                }
              />
              {e.required && e.tokenExpired ? (
                <div className="banner danger mb-5">
                  <span><strong>Entitlement expired.</strong> Expiry is enforced at sponsorship time, not only at mint/transfer — an expired entitlement is invalid for every holder, immediately.</span>
                </div>
              ) : null}
              {e.required && !e.tokenAddress ? (
                <div className="banner demo mb-5">
                  <span><strong>Unsupported — no token wired.</strong> The registry has no entitlement token contract configured, so token-gated policies fail closed.</span>
                </div>
              ) : null}
              {!e.required ? (
                <div className="banner info mb-5">
                  <span>This policy requires no entitlement token (entitlementTokenId = 0). Authorization alone governs eligibility.</span>
                </div>
              ) : null}
              <dl className="kv">
                <dt>Required</dt><dd>{e.required ? 'Yes — token-gated policy' : 'No'}</dd>
                <dt>Token ID</dt><dd className="num">{e.required ? e.tokenId.toString() : '—'}</dd>
                <dt>Owner (user)</dt><dd><span className="mono">{shortAddress(e.user)}</span> <CopyButton value={e.user} label="Copy" /></dd>
                <dt>Token contract</dt>
                <dd>
                  {e.tokenAddress ? (
                    <><span className="mono">{shortAddress(e.tokenAddress)}</span> <CopyButton value={e.tokenAddress} label="Copy" /></>
                  ) : (
                    <Badge tone="warning">Not wired</Badge>
                  )}
                </dd>
                <dt>Balance</dt><dd className="num">{e.required ? `${e.balance.toString()} token(s)` : '—'}</dd>
                <dt>Token expiry</dt>
                <dd className="num">
                  {e.required ? (
                    <>{formatTimestamp(e.tokenExpiry)}{e.tokenExpiry !== 0n ? ` (${formatCountdown(e.tokenExpiry, now)})` : ''}</>
                  ) : '—'}
                </dd>
                <dt>Token expired</dt><dd>{e.required ? (e.tokenExpired ? <Badge tone="danger">Expired</Badge> : <Badge tone="success">Not expired</Badge>) : '—'}</dd>
              </dl>
            </Card>

            <Card>
              <CardHead title="Sponsorship eligibility" sub="Authorization + entitlement + policy, together" />
              <div className="row-flex mb-5">
                {eligible ? (
                  <Badge tone="success">ELIGIBLE FOR SPONSORSHIP</Badge>
                ) : (
                  <Badge tone="danger">NOT ELIGIBLE</Badge>
                )}
                {policy.data ? (
                  <Badge tone={policy.data.active ? 'success' : 'warning'}>{policy.data.active ? 'Policy active' : `Policy ${policy.data.policy.status}`}</Badge>
                ) : null}
              </div>
              <dl className="kv">
                <dt>Registry check</dt>
                <dd>
                  {e.valid ? <Badge tone="success">checkEntitlement: valid</Badge> : <Badge tone="danger">checkEntitlement: invalid</Badge>}
                  <div className="muted text-12 mt-2">
                    Authoritative: policy active AND user authorized AND (when a token is required) current NFT balance &gt; 0 AND token unexpired.
                  </div>
                </dd>
                <dt>Authorized</dt><dd>{e.authorized ? <Badge tone="success">Yes</Badge> : <Badge tone="danger">No</Badge>}</dd>
                <dt>Authorization expiry</dt>
                <dd className="num">
                  {formatTimestamp(e.authorizationExpiry)}
                  {e.authorizationExpiry !== 0n ? ` (${formatCountdown(e.authorizationExpiry, now)})` : ''}
                  {e.authorizationExpired ? ' — expired' : ''}
                </dd>
                <dt>Policy active</dt><dd>{policy.data ? (policy.data.active ? 'Yes' : 'No') : '—'}</dd>
              </dl>
              <div className="divider" />
              <ul className="check-list" aria-label="Eligibility checklist">
                <li><span>Policy active</span><Badge tone={policy.data?.active ? 'success' : 'warning'}>{policy.data?.active ? 'Yes' : 'No'}</Badge></li>
                <li><span>User authorized</span><Badge tone={e.authorized ? 'success' : 'danger'}>{e.authorized ? 'Yes' : 'No'}</Badge></li>
                <li><span>Entitlement valid (registry check)</span><Badge tone={e.valid ? 'success' : 'danger'}>{e.valid ? 'Valid' : 'Invalid'}</Badge></li>
              </ul>
              <ProvenanceLine provenance={{ kind: adapter.source === 'demo' ? 'demo' : 'onchain', detail: 'checkEntitlement via adapter' }} />
              <p className="secondary text-13 mt-5">
                Possession of the token is necessary, never sufficient: the registry re-checks
                ownership, validity, and authorization at validation time. A transferred or
                expired entitlement fails immediately for the previous holder.
              </p>
            </Card>
          </div>
        </>
      ) : (
        <EmptyState
          title="No entitlement read available"
          body="The adapter returned no entitlement for this policy and user. Eligibility is UNKNOWN — never assume sponsorship would be allowed; check the policy ID and user address above, then Refresh."
        />
      )}
    </div>
  );
}
