/** Settings — data source, network, appearance.
 *
 * All controls work: theme switches immediately and persists; the data
 * source switch persists and rebuilds the adapter; the RPC override
 * persists and applies to the live adapter; "Reset saved settings"
 * clears the persisted choices behind a confirmation dialog. Contract
 * addresses are config (env) — displayed read-only with their status,
 * because changing them requires .env + rebuild, which the UI says. */
import { useState } from 'react';
import { config, missingLiveAddresses } from '../config';
import { clearSavedSettings, useTheme, type Theme } from '../theme';
import { Badge, Card, CardHead, ConfirmDialog, useToast } from '../components/ui';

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
  const [confirmReset, setConfirmReset] = useState(false);
  const missing = missingLiveAddresses(config);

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

      <div className="grid cols-2">
        <Card>
          <CardHead title="Data source" sub="Demo never touches the network; live reads the configured contracts" />
          <div className="row-flex" role="radiogroup" aria-label="Data source">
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
            <div className="banner demo" style={{ marginTop: 14, marginBottom: 0 }}>
              <span>
                <strong>Live mode is not configured.</strong> Missing: {missing.join(', ')}.
                No deployment exists yet — set the addresses in <code>.env</code> after a verified
                deployment. Live reads will report UNCONFIGURED until then.
              </span>
            </div>
          ) : null}
          {dataSource === 'demo' ? (
            <p className="secondary" style={{ fontSize: 13, marginTop: 12 }}>
              Demo mode shows fixed sample data for UI development. It is labeled DEMO on every
              screen and never claims to be chain data.
            </p>
          ) : null}
        </Card>

        <Card>
          <CardHead title="Appearance" sub="Dark is the default; your choice persists" />
          <div className="row-flex" role="radiogroup" aria-label="Theme">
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
          <p className="secondary" style={{ fontSize: 13, marginTop: 12 }}>
            Both themes use the same semantic tokens (indigo brand, green only for verified
            success, amber for warnings, red for critical failures).
          </p>
        </Card>
      </div>

      <Card className="section-gap">
        <CardHead title="Network" sub="RPC endpoint for live mode — overridable here, persisted locally" />
        <div className="field-row">
          <div className="field" style={{ flex: 3 }}>
            <label className="field-label" htmlFor="rpc-url">RPC URL</label>
            <input
              id="rpc-url"
              className="input mono"
              value={rpcInput}
              onChange={(e) => setRpcInput(e.target.value)}
              placeholder={config.rpcUrl}
            />
          </div>
          <div className="field" style={{ flex: 1 }}>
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
              if (v && !/^https?:\/\//.test(v)) {
                push('error', 'RPC URL must start with http:// or https://.');
                return;
              }
              onRpcOverride(v || null);
              push('success', v ? 'RPC override saved — live reads now use it.' : 'RPC override cleared — using the configured default.');
            }}
          >
            Save RPC URL
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => { setRpcInput(''); onRpcOverride(null); push('info', 'RPC override cleared.'); }}
          >
            Use default
          </button>
          <span className="muted" style={{ fontSize: 12 }}>
            Default: {config.rpcUrl} · Chain {config.chainId} (Pharos Atlantic Testnet)
          </span>
        </div>
        <p className="muted" style={{ fontSize: 12, marginTop: 10 }}>
          No public bundler exists for Pharos Atlantic (docs/BUNDLER.md). This dashboard performs
          reads only and never needs a bundler.
        </p>
      </Card>

      <Card className="section-gap">
        <CardHead title="Contract addresses" sub="From .env config — read-only here; changing them requires .env + rebuild" />
        <div className="table-wrap">
          <table className="data" style={{ minWidth: 0 }}>
            <thead><tr><th>Contract</th><th>Address</th><th>Status</th></tr></thead>
            <tbody>
              {addresses.map((a) => (
                <tr key={a.env}>
                  <td>{a.label}<div className="muted mono" style={{ fontSize: 11.5 }}>{a.env}</div></td>
                  <td className="mono">{a.value ?? '—'}</td>
                  <td>{a.value ? <Badge tone="success">Configured</Badge> : <Badge tone="warning">Not configured</Badge>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted" style={{ fontSize: 12, marginTop: 10 }}>
          No deployment addresses exist yet. Never hardcode an address: fill in <code>.env</code> only
          after a verified deployment.
        </p>
      </Card>

      <Card className="section-gap">
        <CardHead title="Reset" sub="Clear locally saved dashboard choices" />
        <div className="row-flex">
          <button type="button" className="btn danger" onClick={() => setConfirmReset(true)}>
            Reset saved settings
          </button>
          <span className="secondary" style={{ fontSize: 13 }}>Clears theme, data source, and RPC override from this browser.</span>
        </div>
        <ConfirmDialog
          open={confirmReset}
          title="Reset saved settings?"
          body="This clears your saved theme, data source, and RPC override from this browser and restores the defaults (dark theme, demo mode, default RPC). Contract addresses from .env are not affected."
          confirmLabel="Reset settings"
          danger
          onConfirm={() => {
            clearSavedSettings();
            setConfirmReset(false);
            push('success', 'Saved settings cleared. Reload the page to apply the defaults.');
          }}
          onCancel={() => setConfirmReset(false)}
        />
      </Card>
    </div>
  );
}
