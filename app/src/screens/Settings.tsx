/** Settings — data source, network, appearance.
 *
 * All controls work: theme switches immediately and persists; the data
 * source switch persists and rebuilds the adapter; the RPC override
 * persists and applies to the live adapter; "Reset saved settings"
 * clears the persisted choices behind a confirmation dialog. Contract
 * addresses are config (env) — displayed read-only with their status,
 * because changing them requires .env + rebuild, which the UI says. */
import { useState } from 'react';
import { config, configIssues, missingLiveAddresses, unconfiguredOptionalLiveAddresses } from '../config';
import { clearSavedSettings, useTheme, type Theme } from '../theme';
import { LIVE_ADDRESSES, explorerAddressUrl } from '../data/liveEvidence';
import { Badge, Card, CardHead, ConfirmDialog, CopyButton, useToast } from '../components/ui';
import { ProvenanceLine, TrustStateLegend } from '../components/TrustStatus';
import { VERIFIED_DEPLOYMENT_RECORD } from '../trust';

export function Settings({
  dataSource,
  onDataSource,
  rpcOverride,
  onRpcOverride,
}: {
  dataSource: 'live' | 'demo';
  onDataSource: (s: 'live' | 'demo') => void;
  rpcOverride: string | null;
  onRpcOverride: (url: string | null) => void;
}) {
  const { push } = useToast();
  const { theme, setTheme } = useTheme();
  const [rpcInput, setRpcInput] = useState(rpcOverride ?? '');
  const [rpcError, setRpcError] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const missing = missingLiveAddresses(config);
  const optionalUnconfigured = unconfiguredOptionalLiveAddresses(config);

  const addresses: { label: string; env: string; value: string | null }[] = [
    { label: 'GasPassRegistry', env: 'VITE_REGISTRY_ADDRESS', value: config.registryAddress },
    { label: 'GasPassPaymaster', env: 'VITE_PAYMASTER_ADDRESS', value: config.paymasterAddress },
    { label: 'GasStreamController', env: 'VITE_STREAM_CONTROLLER_ADDRESS', value: config.streamControllerAddress },
    { label: 'GasPassNFT', env: 'VITE_NFT_ADDRESS', value: config.nftAddress },
    { label: 'EntryPoint v0.7.0', env: 'VITE_ENTRYPOINT_ADDRESS', value: config.entryPointAddress },
  ];

  return (
    <div>
      <div className="page-head">
        <h1>Settings</h1>
        <p>Data source, network, and appearance.</p>
      </div>

      <div className="kv-grid mb-7" aria-label="Environment summary">
        <div className="kv-cell"><div className="kv-label">Environment</div><div className="kv-value">{dataSource === 'demo' ? 'Demo' : 'Live'}</div><div className="kv-sub">{dataSource === 'demo' ? 'Sample data — no RPC connection attempted' : 'Reads configured contracts via RPC'}</div></div>
        <div className="kv-cell"><div className="kv-label">Network</div><div className="kv-value">Atlantic</div><div className="kv-sub">Chain {config.chainId} · Pharos Atlantic Testnet</div></div>
        <div className="kv-cell"><div className="kv-label">Historical record</div><div className="kv-value">Verified</div><div className="kv-sub">commit {VERIFIED_DEPLOYMENT_RECORD.commitShort} · VerifyDeployment {VERIFIED_DEPLOYMENT_RECORD.result} — a record, not current health</div></div>
        <div className="kv-cell"><div className="kv-label">Live config</div><div className="kv-value">{missing.length === 0 ? 'Core configured' : `${missing.length} missing`}</div><div className="kv-sub">{missing.length === 0 ? `Registry, paymaster and NFT configured in this build${optionalUnconfigured.length > 0 ? `; optional reads UNCONFIGURED (${optionalUnconfigured.join(', ')})` : ''}` : `Missing: ${missing.join(', ')}`}</div></div>
      </div>
      {configIssues.length > 0 ? (
        <div className="banner danger" role="alert">
          <span>
            <strong>Invalid build configuration ignored.</strong> These environment
            variables were set but rejected as invalid and treated as unset/default:{' '}
            <span className="mono">{configIssues.join(', ')}</span>. Fix them in{' '}
            <code>.env</code> and rebuild — the dashboard fails closed rather than
            reading a malformed address, chain, or RPC URL.
          </span>
        </div>
      ) : null}
      <div className="grid cols-2">
        <Card>
          <CardHead title="Data source" sub="Demo never touches the network; live reads the configured contracts" />
          <div className="row-flex" role="group" aria-label="Data source">
            <button
              type="button"
              className={`btn${dataSource === 'demo' ? ' primary' : ''}`}
              aria-pressed={dataSource === 'demo'}
              onClick={() => { onDataSource('demo'); push('info', 'Switched to demo mode — data is labeled DEMO.'); }}
            >
              Demo data
            </button>
            <button
              type="button"
              className={`btn${dataSource === 'live' ? ' primary' : ''}`}
              aria-pressed={dataSource === 'live'}
              onClick={() => { onDataSource('live'); push('info', 'Switched to live mode — reads the configured contracts.'); }}
            >
              Live (Atlantic)
            </button>
          </div>
          {dataSource === 'live' && missing.length > 0 ? (
            <div className="banner demo mt-7 mb-0">
              <span>
                <strong>Live mode is not configured.</strong> Missing: {missing.join(', ')}.
                A verified deployment DOES exist on Atlantic (commit 91998ce — see Proof &amp;
                Verification); these addresses are only missing from <em>this build’s</em>{' '}
                <code>.env</code>. Set them there after copying them from the deployment record.
                Core live reads will report UNCONFIGURED until then.
              </span>
            </div>
          ) : null}
          {dataSource === 'live' && missing.length === 0 && optionalUnconfigured.length > 0 ? (
            <p className="secondary text-13 mt-6">
              Core live reads (registry, paymaster, NFT) are configured. Optional reads stay
              UNCONFIGURED — {optionalUnconfigured.join(', ')}: streams are OFF and no
              TrustRegistry is deployed, so those panels show UNKNOWN / unavailable rather
              than invented data. They never block the core live reads.
            </p>
          ) : null}
          {dataSource === 'demo' ? (
            <p className="secondary text-13 mt-6">
              Demo mode shows fixed sample data for UI development. It is labeled DEMO on every
              screen and never claims to be chain data.
            </p>
          ) : null}
        </Card>

        <Card>
          <CardHead title="Appearance" sub="Dark is the default; your choice persists" />
          <div className="row-flex" role="group" aria-label="Theme">
            {(['dark', 'light'] as Theme[]).map((t) => (
              <button
                key={t}
                type="button"
                className={`btn${theme === t ? ' primary' : ''}`}
                aria-pressed={theme === t}
                onClick={() => { setTheme(t); push('success', `Switched to ${t} mode.`); }}
              >
                {t === 'dark' ? 'Dark' : 'Light'}
              </button>
            ))}
          </div>
          <p className="secondary text-13 mt-6">
            Both themes use the same semantic tokens (teal brand, green only for verified
            success, amber for warnings, red for critical failures).
          </p>
        </Card>
      </div>

      <Card className="section-gap">
        <CardHead title="Network" sub="RPC endpoint for live mode — overridable here, persisted locally" />
        <div className="field-row">
          <div className="field flex-3">
            <label className="field-label" htmlFor="rpc-url">RPC URL</label>
            <input
              id="rpc-url"
              className="input mono"
              value={rpcInput}
              onChange={(e) => { setRpcInput(e.target.value); setRpcError(null); }}
              placeholder={config.rpcUrl}
              autoComplete="off"
              spellCheck={false}
              inputMode="url"
              aria-invalid={rpcError ? true : undefined}
              aria-describedby={rpcError ? 'rpc-url-error' : undefined}
            />
            {rpcError ? <div className="inline-error" id="rpc-url-error" role="alert">{rpcError}</div> : null}
          </div>
          <div className="field flex-1">
            <label className="field-label" htmlFor="chain-id">Chain ID</label>
            <input id="chain-id" className="input num" value={String(config.chainId)} disabled aria-label="Chain ID (from config)" />
          </div>
        </div>
        <div className="row-flex">
          <button
            type="button"
            className="btn primary"
            onClick={() => {
              const v = rpcInput.trim();
              if (v) {
                let ok = false;
                try {
                  const u = new URL(v);
                  ok = u.protocol === 'http:' || u.protocol === 'https:';
                } catch { ok = false; }
                if (!ok) {
                  setRpcError('Enter a valid http:// or https:// RPC URL, or leave it empty for the default.');
                  push('error', 'RPC URL is not a valid http(s) URL.');
                  return;
                }
              }
              setRpcError(null);
              onRpcOverride(v || null);
              push('success', v ? 'RPC override saved — live reads now use it.' : 'RPC override cleared — using the configured default.');
            }}
          >
            Save RPC URL
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => { setRpcInput(''); setRpcError(null); onRpcOverride(null); push('info', 'RPC override cleared.'); }}
          >
            Use default
          </button>
          <span className="muted text-12">
            Default: {config.rpcUrl} · Chain {config.chainId} (Pharos Atlantic Testnet)
          </span>
        </div>
        <p className="muted text-12 mt-5">
          No public bundler exists for Pharos Atlantic (docs/BUNDLER.md). This dashboard performs
          reads only and never needs a bundler.
        </p>
      </Card>

      <Card className="section-gap">
        <CardHead title="Contract addresses" sub="From .env config — read-only here; changing them requires .env + rebuild" />
        <div className="table-wrap">
          <table className="data table-compact">
            <thead><tr><th>Contract</th><th>Address</th><th>Status</th></tr></thead>
            <tbody>
              {addresses.map((a) => (
                <tr key={a.env}>
                  <td>{a.label}<div className="muted mono text-12">{a.env}</div></td>
                  <td className="mono">{a.value ?? '—'}</td>
                  <td>{a.value ? <Badge tone="success">Configured</Badge> : <Badge tone="warning">Not configured</Badge>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted text-12 mt-5">
          A verified deployment exists on Atlantic (commit 91998ce) — see the Proof &amp;
          Verification Center for the addresses and the VerifyDeployment 24/0/0 result. Never
          hardcode an address: fill in <code>.env</code> only from the verified deployment record.
        </p>
      </Card>

      <Card className="section-gap">
        <CardHead
          title="Live deployment (verified record)"
          sub="The Atlantic deployment this dashboard can read — copy these into .env to enable live mode"
        />
        <div className="table-wrap">
          <table className="data table-compact">
            <thead><tr><th>Contract</th><th>Address</th><th /></tr></thead>
            <tbody>
              {([
                ['GasPassRegistry', LIVE_ADDRESSES.registry, 'VITE_REGISTRY_ADDRESS'],
                ['GasPassPaymaster (singleton)', LIVE_ADDRESSES.singletonPaymaster, 'VITE_PAYMASTER_ADDRESS'],
                ['GasPassNFT', LIVE_ADDRESSES.nft, 'VITE_NFT_ADDRESS'],
                ['EntryPoint v0.7.0', LIVE_ADDRESSES.entryPoint, 'VITE_ENTRYPOINT_ADDRESS'],
              ] as const).map(([label, addr, env]) => (
                <tr key={env}>
                  <td>{label}<div className="muted mono text-12">{env}</div></td>
                  <td className="mono">{addr}</td>
                  <td>
                    <a href={explorerAddressUrl(addr)} target="_blank" rel="noreferrer" aria-label={`View ${label} ${addr} on the Pharos Atlantic explorer (opens in a new tab)`}>Explorer ↗</a>{' '}
                    <CopyButton value={addr} label="Copy" />
                  </td>
                </tr>
              ))}
              <tr>
                <td>GasStreamController<div className="muted mono text-12">VITE_STREAM_CONTROLLER_ADDRESS</div></td>
                <td className="mono">— (not deployed; streams OFF)</td>
                <td><Badge tone="neutral">Not deployed</Badge></td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="muted text-12 mt-5">
          The stream controller is the zero address on the live deployment (streams OFF), so
          stream reads report UNCONFIGURED and stream panels show their honest “streams OFF”
          state — that never blocks the core registry / paymaster / NFT live reads. The
          per-policy unit paymaster (<code className="mono">{LIVE_ADDRESSES.unitPaymaster}</code>) is a second paymaster
          on the same deployment; the dashboard’s live mode reads the singleton paymaster configured
          above.
        </p>
      </Card>

      <Card className="section-gap">
        <CardHead title="Status definitions" sub="The five trust states used across the dashboard — HEALTHY requires every input known and good" />
        <TrustStateLegend />
        <ProvenanceLine provenance={{ kind: 'record', detail: VERIFIED_DEPLOYMENT_RECORD.source }} />
      </Card>

      <Card className="section-gap">
        <CardHead title="Reset" sub="Clear locally saved dashboard choices" />
        <div className="row-flex">
          <button type="button" className="btn danger" onClick={() => setConfirmReset(true)}>
            Reset saved settings
          </button>
          <span className="secondary text-13">Clears theme, data source, and RPC override from this browser.</span>
        </div>
        <ConfirmDialog
          open={confirmReset}
          title="Reset saved settings?"
          body={`This clears your saved theme, data source, and RPC override from this browser and immediately restores the defaults (dark theme, ${config.dataSource} mode — this build's default, default RPC). Contract addresses from .env are not affected.`}
          confirmLabel="Reset settings"
          danger
          onConfirm={() => {
            clearSavedSettings();
            setTheme('dark');
            onDataSource(config.dataSource);
            onRpcOverride(null);
            setRpcInput('');
            setRpcError(null);
            setConfirmReset(false);
            push('success', `Saved settings cleared — defaults applied (dark theme, ${config.dataSource} mode, default RPC).`);
          }}
          onCancel={() => setConfirmReset(false)}
        />
      </Card>
    </div>
  );
}
