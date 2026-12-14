/** HeroV3 — owner-approved light editorial navy hero (2026-12-14).
 *
 * Presentation only: every figure is the dated verified record
 * already stated on this screen (205 PROS locked 2026-12-13,
 * boundary/control sender delta 0, claims 99/99, SDK 866,
 * Foundry 1,954). The transaction card is labelled HISTORICAL;
 * nothing here is a live read and no present-day balance is
 * claimed. The operational dashboard (lookup, verdict, KPIs)
 * follows immediately below, unchanged.
 */
import gaspassWordmark from '../assets/gaspass-wordmark.png';

export function HeroV3() {
  return (
    <section className="v3-hero" aria-label="GasPass introduction">
      <div className="v3-grid-bg" aria-hidden="true" />
      <div className="v3-wrap">
        <div className="v3-topbar">
          <a className="v3-brand" href="#/overview" aria-label="GasPass overview">
            <img src={gaspassWordmark} alt="GasPass — Fuel, Access, Pay" width={168} height={52} />
          </a>
          <nav className="v3-topnav" aria-label="Hero">
            <a href="#/overview">Overview</a>
            <a href="#/proof">Proof</a>
            <a href="https://github.com/Nsarosh/gaspass" target="_blank" rel="noreferrer">Docs</a>
            <a href="https://www.npmjs.com/package/gaspass-sdk" target="_blank" rel="noreferrer">npm</a>
          </nav>
          <a className="v3-nav-cta" href="#/proof">
            <span className="v3-dot" aria-hidden="true" />
            Track 1 · Funded <span aria-hidden="true">↗</span>
          </a>
        </div>

        <div className="v3-main">
          <div className="v3-copy">
            <p className="v3-eyebrow">Gas sponsorship infrastructure</p>
            <h1 className="v3-title">
              Your users
              <span className="v3-blue">transact.</span>
              <span className="v3-thin">Sponsors cover</span>
              the gas.
            </h1>
            <p className="v3-sub">
              Reusable gas-sponsorship infrastructure for Pharos Atlantic — policy-scoped
              quotas, native sponsored transactions and wei-exact accounting.{' '}
              <strong>205 PROS locked</strong>, boundary and control proven at{' '}
              <strong>sender delta 0</strong>.
            </p>
            <div className="v3-cta-col">
              <a className="v3-btn v3-btn-primary" href="#/proof">
                Verify the proof <span className="v3-arr" aria-hidden="true">↗</span>
              </a>
              <a
                className="v3-btn v3-btn-secondary"
                href="https://github.com/Nsarosh/gaspass"
                target="_blank"
                rel="noreferrer"
              >
                View on GitHub <span className="v3-arr" aria-hidden="true">↗</span>
              </a>
            </div>
            <p className="v3-install">
              <code>npm install gaspass-sdk@0.1.30</code> · chain 688689
            </p>
          </div>

          <div className="v3-visual">
            <svg className="v3-iso" viewBox="0 0 560 520" aria-hidden="true" focusable="false">
              <defs>
                <linearGradient id="v3-top" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" style={{ stopColor: 'var(--v3-iso-top-a)' }} />
                  <stop offset="1" style={{ stopColor: 'var(--v3-iso-top-b)' }} />
                </linearGradient>
                <linearGradient id="v3-mid" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" style={{ stopColor: 'var(--v3-iso-mid-a)' }} />
                  <stop offset="1" style={{ stopColor: 'var(--v3-iso-mid-b)' }} />
                </linearGradient>
              </defs>
              <g className="v3-float">
                <polygon points="280,70 470,180 280,290 90,180" fill="url(#v3-top)" />
                <text x="280" y="192" textAnchor="middle" fontWeight="800" fontSize="44" style={{ fill: 'var(--v3-on-navy)' }}>205</text>
                <text x="280" y="220" textAnchor="middle" fontWeight="600" fontSize="15" letterSpacing="3" style={{ fill: 'var(--v3-on-navy-muted)' }}>
                  PROS LOCKED
                </text>
              </g>
              <g className="v3-float2">
                <polygon points="280,190 440,282 280,374 120,282" fill="url(#v3-mid)" opacity=".92" />
                <g style={{ fill: 'var(--v3-on-navy-soft)' }}>
                  <circle cx="210" cy="290" r="3" /><circle cx="250" cy="312" r="3" />
                  <circle cx="290" cy="334" r="3" /><circle cx="330" cy="312" r="3" />
                  <circle cx="370" cy="290" r="3" />
                </g>
              </g>
              <polygon points="280,300 410,375 280,450 150,375" style={{ fill: 'var(--v3-hero-panel)', stroke: 'var(--v3-hero-line)' }} />
              <circle cx="470" cy="120" r="5" style={{ fill: 'var(--v3-iso-sky)' }} />
              <circle cx="90" cy="330" r="4" style={{ fill: 'var(--v3-iso-orange)' }} />
              <path d="M470 120 L380 165 M90 330 L175 300" style={{ stroke: 'var(--v3-iso-dash)' }} strokeDasharray="3 5" />
              <rect x="452" y="92" width="36" height="36" rx="8" style={{ fill: 'var(--v3-hero-panel)', stroke: 'var(--v3-iso-chip)' }} transform="rotate(45 470 110)" />
            </svg>

            <div className="v3-proof-card">
              <h2>
                Transaction proof <span className="v3-tag">HISTORICAL</span>
              </h2>
              <div className="v3-tx">
                <div>
                  <b>Boundary run(0)</b>
                  <small>status 0 · quota reserved</small>
                </div>
                <div className="v3-delta">0 wei<small>sender Δ</small></div>
              </div>
              <div className="v3-tx">
                <div>
                  <b>Control run(1)</b>
                  <small>status 1 · executed</small>
                </div>
                <div className="v3-delta">0 wei<small>sender Δ</small></div>
              </div>
              <div
                className="v3-meter"
                role="img"
                aria-label="Realised 69.4 percent of settled 3,655,379 Gwei"
              >
                <i />
              </div>
              <div className="v3-meter-label">
                <span>Realised 69.4%</span>
                <span>Settled 3,655,379 Gwei</span>
              </div>
            </div>
          </div>
        </div>

        <div className="v3-proof">
          <ul>
            <li>
              <p className="v3-v">99<span>/99</span></p>
              <p className="v3-l">claims verified against the deployment</p>
            </li>
            <li>
              <p className="v3-v">866</p>
              <p className="v3-l">SDK tests passing</p>
            </li>
            <li>
              <p className="v3-v">1,954</p>
              <p className="v3-l">Foundry contract tests passing</p>
            </li>
            <li>
              <p className="v3-v">0<span> wei</span></p>
              <p className="v3-l">sender delta — boundary &amp; control</p>
            </li>
          </ul>
        </div>
      </div>
    </section>
  );
}
