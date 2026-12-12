/** Screen — unknown route (404). An unrecognised hash must say so
 * plainly instead of silently rendering the Overview under the wrong
 * URL (Phase 8.5.81, S2). The bad hash is shown verbatim so the user
 * can see and fix the typo; nothing is guessed or redirected. */
import { Icon } from '../components/ui';
import type { RouteId } from '../components/Layout';

export function NotFound({
  hash,
  onNavigate,
}: {
  hash: string;
  onNavigate: (r: RouteId) => void;
}) {
  return (
    <div className="notfound route-screen">
      <div className="nf-code">404 · Unknown route</div>
      <h1>Page not found</h1>
      <p>
        There is no GasPass screen at{' '}
        <code className="mono">{hash || '#/'}</code>. The address was not
        changed and nothing was loaded in its place — pick a screen below,
        or use the search in the top bar (press <kbd>/</kbd>).
      </p>
      <p className="note">No data was loaded for this route and no status is claimed for it — the screens below are the verified entry points.</p>
      <div className="nf-actions">
        <button type="button" className="btn primary" onClick={() => onNavigate('overview')}>
          <Icon name="home" size={15} /> Go to Overview
        </button>
        <button type="button" className="btn" onClick={() => onNavigate('proof')}>
          <Icon name="check" size={15} /> Proof &amp; Verification
        </button>
        <button type="button" className="btn" onClick={() => onNavigate('settings')}>
          <Icon name="gear" size={15} /> Settings
        </button>
      </div>
    </div>
  );
}
