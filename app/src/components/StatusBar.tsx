/** StatusStrip — connection + verification status, rendered on EVERY
 * screen directly under the page head. A screen never shows numbers
 * without this context next to them. */
import type { ConnectionState, VerificationState } from '../adapter';
import { Badge } from './ui';

export function StatusStrip({
  source,
  connection,
  verification,
  lastRefresh,
}: {
  source: 'live' | 'demo';
  connection: ConnectionState | null;
  verification: VerificationState | null;
  lastRefresh: Date | null;
}) {
  return (
    <div className="status-strip" aria-label="Connection and verification status">
      {source === 'demo' ? (
        <Badge tone="demo">DEMO DATA</Badge>
      ) : (
        <Badge tone="info">LIVE DATA</Badge>
      )}
      <span className="status-item">
        <span
          className={`dot ${
            source === 'demo'
              ? 'grey'
              : connection?.status === 'connected'
                ? 'green'
                : connection?.status === 'error'
                  ? 'red'
                  : 'grey'
          }`}
        />
        {source === 'demo'
          ? 'RPC: not connected (demo mode)'
          : connection?.status === 'connected'
            ? `RPC: connected · chain ${connection.chainId} · block ${connection.blockNumber?.toString() ?? '—'}`
            : connection?.status === 'error'
              ? `RPC: error — ${connection.lastError ?? 'unknown'}`
              : `RPC: disconnected — ${connection?.lastError ?? 'no connection'}`}
      </span>
      <span className="sep" aria-hidden="true" />
      <span className="status-item">
        <span className={`dot ${verification?.verified ? 'green' : 'amber'}`} />
        {verification?.verified
          ? 'Verified: contract code present at all configured addresses'
          : 'Unverified — do not treat as a confirmed deployment'}
      </span>
      {lastRefresh ? (
        <>
          <span className="sep" aria-hidden="true" />
          <span className="status-item">Updated {lastRefresh.toLocaleTimeString()}</span>
        </>
      ) : null}
    </div>
  );
}
