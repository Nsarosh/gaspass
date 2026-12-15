/** HeroV3 — owner-approved royal-blue + white hero (2026-12-14).
 *
 * Presentation only: every figure is the dated verified record
 * already stated on this screen (205 PROS locked 2026-12-13,
 * boundary/control sender delta 0 wei, claims 99/99, Verify-All
 * 17 PASS / 1 N/A). The transaction card is labelled HISTORICAL;
 * nothing here is a live read and no present-day balance is
 * claimed. The operational dashboard (lookup, verdict, KPIs)
 * follows immediately below, unchanged.
 */
import { useEffect, useRef, useState } from 'react';
import gaspassWordmark from '../assets/gaspass-wordmark.png';

/** CountUp (visual P1) — counts a proof-strip figure up once when it
 * first scrolls into view. The final value is what assistive tech
 * hears (aria-label on the wrapper, animated digits aria-hidden),
 * and prefers-reduced-motion (or no IntersectionObserver) shows the
 * final value immediately with no animation at all. */
function CountUp({ value, suffix }: { value: number; suffix?: string }) {
  const [shown, setShown] = useState(0);
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (
      el === null ||
      typeof IntersectionObserver === 'undefined' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      setShown(value);
      return;
    }
    let raf = 0;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        const start = performance.now();
        const tick = (now: number) => {
          const t = Math.min(1, (now - start) / 900);
          setShown(Math.round(value * (1 - (1 - t) ** 3)));
          if (t < 1) raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      },
      { threshold: 0.4 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [value]);

  const final = `${value.toLocaleString('en-US')}${suffix ?? ''}`;
  return (
    <span ref={ref} role="img" aria-label={final}>
      <span aria-hidden="true">
        {shown.toLocaleString('en-US')}
        {suffix ? <span>{suffix}</span> : null}
      </span>
    </span>
  );
}

export function HeroV3() {
  return (
    <section className="v3-hero" aria-label="GasPass introduction">
      <div className="v3-grid-bg" aria-hidden="true" />
      <div className="v3-wrap">
        <div className="v3-topbar">
          <a className="v3-brand" href="#/overview" aria-label="GasPass overview">
            <img src={gaspassWordmark} alt="GasPass — Fuel, Access, Pay" width={168} height={52} />
          </a>
          {/* Cleanup (2026-12-14): hero topnav removed — Overview /
              Proof / Docs / npm duplicated the shell menu and the
              hero CTAs below. The wordmark shows only where the
              shell sidebar brand is absent (mobile); on desktop the
              sidebar already carries it, so it is not repeated. */}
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
            {/* Problem -> solution, one sentence: the fear every sponsor
                has, answered by the cap/policy model. Proof follows in
                the sub-line and the stat strip below. */}
            <p className="v3-problem">
              Sponsors fear one bug or bot draining the gas budget — GasPass caps
              every policy and user in advance, so the worst case is fixed before
              anyone transacts.
            </p>
            <p className="v3-sub">
              Users need no gas money; the app&rsquo;s sponsor budget pays instead.
              Dated proof: <strong>205 PROS locked</strong> (2026-12-13),{' '}
              <strong>sender delta 0</strong> in boundary and control.
            </p>
            <div className="v3-cta-col">
              <a className="v3-btn v3-btn-primary" href="#/proof?focus=verify-all">
                Run Judge Verify-All <span className="v3-arr" aria-hidden="true">↗</span>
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
            <p className="v3-judge">
              <strong>Judging in five minutes?</strong> One click recomputes headline checks
              in-browser; tick tamper, watch it fail — computed, not asserted.
            </p>
            <p className="v3-install">
              <code>npm install gaspass-sdk@0.1.31</code> · Pharos Atlantic testnet
            </p>
            <p className="v3-live-note">
              Live reads load below; anything unread stays UNKNOWN — never stale or invented.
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
                <polygon points="280,46 470,156 280,266 90,156" fill="url(#v3-top)" />
                <text x="280" y="168" textAnchor="middle" fontWeight="800" fontSize="44" style={{ fill: 'var(--v3-on-navy)' }}>205</text>
                <text x="280" y="196" textAnchor="middle" fontWeight="600" fontSize="15" letterSpacing="3" style={{ fill: 'var(--v3-on-navy-muted)' }}>
                  PROS LOCKED
                </text>
              </g>
              <g className="v3-float2">
                <polygon points="280,222 440,314 280,406 120,314" fill="url(#v3-mid)" opacity=".92" />
                <g style={{ fill: 'var(--v3-on-navy-soft)' }}>
                  <circle cx="210" cy="322" r="3" /><circle cx="250" cy="344" r="3" />
                  <circle cx="290" cy="366" r="3" /><circle cx="330" cy="344" r="3" />
                  <circle cx="370" cy="322" r="3" />
                </g>
              </g>
              <polygon points="280,300 410,375 280,450 150,375" style={{ fill: 'var(--v3-hero-panel)', stroke: 'var(--v3-hero-line)' }} />
              <circle cx="470" cy="120" r="5" style={{ fill: 'var(--v3-iso-sky)' }} />
              <circle cx="90" cy="330" r="4" style={{ fill: 'var(--v3-iso-sky)' }} />
              <path d="M470 120 L380 165 M90 330 L175 300" style={{ stroke: 'var(--v3-iso-dash)' }} strokeDasharray="3 5" />
              <rect x="452" y="92" width="36" height="36" rx="8" style={{ fill: 'var(--v3-hero-panel)', stroke: 'var(--v3-iso-chip)' }} transform="rotate(45 470 110)" />
            </svg>

            {/* HeroReceipt (visual P1): the same dated boundary/control
                record, presented as the sender's gas receipt. Before /
                After carry no invented balance — the measured fact is
                the delta, so the receipt says "unchanged" and puts the
                struck-through gas fee at 0 wei. HISTORICAL scope is
                unchanged; this is not a live balance. */}
            <div className="v3-proof-card hero-receipt">
              <h2>
                Sender gas receipt <span className="v3-tag">HISTORICAL</span>
              </h2>
              <p className="receipt-scope">Boundary + control · dated record, not a live balance</p>
              <dl className="receipt-rows">
                <div className="receipt-row">
                  <dt>Before</dt>
                  <dd>sender balance</dd>
                </div>
                <div className="receipt-row">
                  <dt>Gas paid by sender</dt>
                  <dd>
                    <s>gas fee</s> <strong>0 wei</strong>
                  </dd>
                </div>
                <div className="receipt-row">
                  <dt>After</dt>
                  <dd>sender balance — unchanged</dd>
                </div>
                <div className="receipt-row receipt-total">
                  <dt>Delta</dt>
                  <dd>0 wei</dd>
                </div>
              </dl>
              <div className="v3-tx">
                <div>
                  <b>Boundary run(0)</b>
                  <small>status 0 · failed by design, quota reserved</small>
                </div>
                <div className="v3-delta">0 wei<small>sender delta (user paid)</small></div>
              </div>
              <div className="v3-tx">
                <div>
                  <b>Control run(1)</b>
                  <small>status 1 · succeeded, sponsor paid</small>
                </div>
                <div className="v3-delta">0 wei<small>sender delta (user paid)</small></div>
              </div>
              <div
                className="v3-meter"
                role="img"
                aria-label="Realised 69.4 percent, unspent reserve 30.6 percent, of settled 3,655,379 Gwei"
              >
                <i />
              </div>
              <div className="v3-meter-label">
                <span>Realised 69.4%</span>
                <span>Unspent 30.6%</span>
                <span>Settled 3,655,379 Gwei</span>
              </div>
            </div>
          </div>
        </div>

        {/* Stat strip (benchmark S1): the four headline proof figures,
            large, directly under the hero story. Same dated record as
            before — 205 PROS locked 2026-12-13, HISTORICAL sender
            delta 0, claims 99/99, Verify-All 17 PASS with 1 N/A kept
            visible. SDK/Foundry test counts remain stated in the
            proof record below; no figure changes here. */}
        <div className="v3-proof">
          <ul>
            <li>
              <p className="v3-v"><CountUp value={205} suffix=" PROS" /></p>
              <p className="v3-l">locked · 2026-12-13</p>
            </li>
            <li>
              <p className="v3-v">0<span> wei</span></p>
              <p className="v3-l">sender delta · boundary + control (HISTORICAL)</p>
            </li>
            <li>
              <p className="v3-v"><CountUp value={99} suffix="/99" /></p>
              <p className="v3-l">claims machine-checked</p>
            </li>
            <li>
              <p className="v3-v"><CountUp value={17} suffix=" PASS" /></p>
              <p className="v3-l">Judge Verify-All · 1 N/A</p>
            </li>
          </ul>
        </div>
      </div>
    </section>
  );
}
