/**
 * native-doctor.test.ts — native (0x53) doctor diagnosis + read wrapper.
 * Fixtures mirror recorded evidence (evidence/native-sponsor-live/):
 * sponsor 0x1f875f…2dB3, 205 PROS locked, 10 gwei cap, reserve
 * 150,000 x 1 gwei = 150,000,000,000,000 wei. No network: the fetch
 * wrapper is tested against a mocked read-only client.
 */
import { describe, expect, it } from 'vitest';
import type { PublicClient } from 'viem';
import {
  diagnoseNativeSponsorship,
  fetchNativeDoctorReads,
  formatNativeDoctorReport,
  type NativeDoctorReads,
} from '../src/index.js';
import {
  evaluateSponsorAudit,
  formatSponsorAuditReport,
  mainAudit,
  mainDoctor,
  parseAuditArgs,
  parseDoctorArgs,
} from '../examples/preflight-cli.js';

const SPONSOR = '0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3' as const;
const SENDER = '0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54' as const;
const TARGET = '0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983' as const;

const readyReads: NativeDoctorReads = {
  chainId: 688689,
  sponsorHasCode: true,
  lockedBalanceWei: 205_000_000_000_000_000_000n,
  registryCapWei: 10_000_000_000n,
  pendingExitWei: 0n,
  frozen: false,
  remainingBudgetWei: 150_000_000_000_000n,
  targetAllowed: true,
  previewDecision: 0,
  previewReserveWei: 150_000_000_000_000n,
  previewRemainingWei: 150_000_000_000_000n,
  gasLimit: 150_000n,
  maxFeePerGasWei: 1_000_000_000n,
};

describe('diagnoseNativeSponsorship', () => {
  it('ready when every read passes, with the exact reserve', () => {
    const report = diagnoseNativeSponsorship(readyReads);
    expect(report.overall).toBe('ready');
    expect(report.reserveWei).toBe(150_000_000_000_000n);
    // Locked balance is warn, not a silent pass: the registry
    // water level cannot be read (no getter), so it is not checked.
    // Warn alone does not flip ready -> unknown/blocked.
    expect(report.checks.filter((c) => c.id !== 'locked-balance').every((c) => c.status === 'pass')).toBe(true);
    const locked = report.checks.find((c) => c.id === 'locked-balance');
    expect(locked?.status).toBe('warn');
    expect(locked?.detail).toContain('water level not checked');
    expect(locked?.detail).toContain('registry cap=10000000000 wei');
  });

  it('locked >= reserve with unknown water level warns, never silently passes', () => {
    const report = diagnoseNativeSponsorship(readyReads);
    const locked = report.checks.find((c) => c.id === 'locked-balance');
    expect(locked?.status).toBe('warn');
    expect(locked?.detail).toMatch(/water level not checked/);
    expect(locked?.detail).toMatch(/stay above the registry water level/);
    expect(locked?.fix).toMatch(/water level/);
    // Documented semantics: warn alone keeps overall ready (existing
    // ready/blocked/unknown behaviour for tested cases is preserved).
    expect(report.overall).toBe('ready');
    expect(formatNativeDoctorReport(report)).toContain('[warn] locked-balance');
  });

  it('locked >= reserve without a known registry cap still warns about the water level', () => {
    const { registryCapWei: _cap, ...rest } = readyReads;
    const report = diagnoseNativeSponsorship(rest);
    const locked = report.checks.find((c) => c.id === 'locked-balance');
    expect(locked?.status).toBe('warn');
    expect(locked?.detail).toContain('water level not checked');
    expect(locked?.detail).not.toContain('registry cap=');
    // Registry-cap check itself is unknown, so overall stays unknown.
    expect(report.overall).toBe('unknown');
  });

  it('locked below reserve still fails (warn does not soften a short lock)', () => {
    const report = diagnoseNativeSponsorship({ ...readyReads, lockedBalanceWei: 1n });
    expect(report.checks.find((c) => c.id === 'locked-balance')?.status).toBe('fail');
    expect(report.overall).toBe('blocked');
  });

  it('unknown water level carries a structured warning beside warn status', () => {
    const report = diagnoseNativeSponsorship(readyReads);
    const locked = report.checks.find((c) => c.id === 'locked-balance');
    expect(locked?.status).toBe('warn');
    expect(locked?.warning).toContain('water level unknown/not checked');
    expect(locked?.warning).toContain('registry cap=10000000000 wei');
    expect(locked?.warning).toContain('supply waterLevelWei');
    expect(formatNativeDoctorReport(report)).toContain('warning: water level unknown');
  });

  it('supplied water level below the lock passes with no warning', () => {
    const report = diagnoseNativeSponsorship({
      ...readyReads,
      waterLevelWei: 200_000_000_000_000_000_000n,
    });
    expect(report.overall).toBe('ready');
    const locked = report.checks.find((c) => c.id === 'locked-balance');
    expect(locked?.status).toBe('pass');
    expect(locked?.detail).toContain('locked above water level');
    expect(locked?.warning).toBeUndefined();
  });

  it('locked >= reserve but not above a supplied water level blocks by name', () => {
    const below = diagnoseNativeSponsorship({
      ...readyReads,
      lockedBalanceWei: 1_000_000_000_000_000_000n,
      waterLevelWei: 2_000_000_000_000_000_000n,
    });
    expect(below.overall).toBe('blocked');
    const locked = below.checks.find((c) => c.id === 'locked-balance');
    expect(locked?.status).toBe('fail');
    expect(locked?.detail).toContain('not above the registry water level');
    expect(locked?.fix).toContain('stays above the water level');
    expect(locked?.warning).toBeUndefined();
    const equal = diagnoseNativeSponsorship({
      ...readyReads,
      waterLevelWei: 205_000_000_000_000_000_000n,
    });
    expect(equal.overall).toBe('blocked');
    expect(equal.checks.find((c) => c.id === 'locked-balance')?.status).toBe('fail');
  });

  it('waterLevelWei is uint256-validated and fetch passes a supplied level through', async () => {
    expect(() => diagnoseNativeSponsorship({ ...readyReads, waterLevelWei: -1n })).toThrow();
    expect(() =>
      diagnoseNativeSponsorship({ ...readyReads, waterLevelWei: 1n << 256n }),
    ).toThrow(/uint256/);
    const { client, calls } = mockClient();
    const reads = await fetchNativeDoctorReads({
      client, sponsor: SPONSOR, sender: SENDER, target: TARGET,
      gasLimit: 150_000n, maxFeePerGasWei: 1_000_000_000n,
      waterLevelWei: 200_000_000_000_000_000_000n,
    });
    expect(reads.waterLevelWei).toBe(200_000_000_000_000_000_000n);
    const report = diagnoseNativeSponsorship(reads);
    expect(report.checks.find((c) => c.id === 'locked-balance')?.warning).toBeUndefined();
    const bad = mockClient();
    await expect(fetchNativeDoctorReads({
      client: bad.client, sponsor: SPONSOR, sender: SENDER, target: TARGET,
      gasLimit: 150_000n, maxFeePerGasWei: 1_000_000_000n, waterLevelWei: -1n,
    })).rejects.toThrow();
    expect(bad.calls).toEqual([]);
    expect(calls.length).toBeGreaterThan(0);
  });

  it('exact budget edge passes; 1 wei over blocks with a fix', () => {
    const over = diagnoseNativeSponsorship({
      ...readyReads,
      remainingBudgetWei: 149_999_999_999_999n,
    });
    expect(over.overall).toBe('blocked');
    const budget = over.checks.find((c) => c.id === 'sender-budget');
    expect(budget?.status).toBe('fail');
    expect(budget?.fix).toContain('grantSenderBudget');
  });

  it('missing reads are unknown, never ready', () => {
    const report = diagnoseNativeSponsorship({ gasLimit: 150_000n, maxFeePerGasWei: 1_000_000_000n });
    expect(report.overall).toBe('unknown');
    expect(report.checks.every((c) => c.status === 'unknown')).toBe(true);
  });

  it('fee above the 10 gwei registry cap blocks even with budget', () => {
    const report = diagnoseNativeSponsorship({
      ...readyReads,
      maxFeePerGasWei: 10_000_000_001n,
      remainingBudgetWei: 999_999_999_999_999_999n,
      lockedBalanceWei: 999_999_999_999_999_999n,
    });
    expect(report.overall).toBe('blocked');
    expect(report.checks.find((c) => c.id === 'registry-cap')?.status).toBe('fail');
  });

  it('wrong chain, codeless sponsor, frozen, pending exit each block by name', () => {
    for (const [patch, id] of [
      [{ chainId: 1 }, 'chain'],
      [{ sponsorHasCode: false }, 'sponsor-code'],
      [{ frozen: true }, 'not-frozen'],
      [{ pendingExitWei: 1n }, 'vault-not-exiting'],
      [{ targetAllowed: false }, 'target-allowlist'],
      [{ lockedBalanceWei: 1n }, 'locked-balance'],
    ] as const) {
      const report = diagnoseNativeSponsorship({ ...readyReads, ...patch });
      expect(report.overall).toBe('blocked');
      expect(report.checks.find((c) => c.id === id)?.status).toBe('fail');
    }
  });

  it('non-zero preview Decision blocks and is reported verbatim', () => {
    const report = diagnoseNativeSponsorship({ ...readyReads, previewDecision: 9 });
    expect(report.overall).toBe('blocked');
    expect(report.checks.find((c) => c.id === 'checkpayment-preview')?.detail).toContain('Decision 9');
  });

  it('Decision 0 with a mismatched preview reserve blocks, never ready (preview parity)', () => {
    const report = diagnoseNativeSponsorship({ ...readyReads, previewReserveWei: 1n });
    expect(report.overall).toBe('blocked');
    const preview = report.checks.find((c) => c.id === 'checkpayment-preview');
    expect(preview?.status).toBe('fail');
    expect(preview?.detail).toContain('MISMATCH');
    expect(preview?.fix).toContain('until parity holds');
    expect(() =>
      diagnoseNativeSponsorship({ ...readyReads, previewReserveWei: -1n }),
    ).toThrow();
    expect(() =>
      diagnoseNativeSponsorship({ ...readyReads, previewRemainingWei: 1n << 256n }),
    ).toThrow(/uint256/);
  });

  it('Decision 0 with preview remaining disagreeing with remainingBudget blocks (preview parity)', () => {
    const report = diagnoseNativeSponsorship({
      ...readyReads,
      previewRemainingWei: 149_999_999_999_999n,
    });
    expect(report.overall).toBe('blocked');
    const preview = report.checks.find((c) => c.id === 'checkpayment-preview');
    expect(preview?.status).toBe('fail');
    expect(preview?.detail).toContain('preview remaining=149999999999999 wei');
    expect(preview?.detail).toContain('MISMATCH');
  });

  it('approval without preview parity fields warns, never a silent pass; fetch supplies both', async () => {
    const { previewReserveWei: _r, previewRemainingWei: _m, ...noParity } = readyReads;
    const report = diagnoseNativeSponsorship(noParity);
    const preview = report.checks.find((c) => c.id === 'checkpayment-preview');
    expect(preview?.status).toBe('warn');
    expect(preview?.warning).toContain('preview parity not checked');
    // Warn alone does not flip the verdict (water-level semantics);
    // the live fetch always supplies both fields from the tuple.
    expect(report.overall).toBe('ready');
    const { client } = mockClient();
    const reads = await fetchNativeDoctorReads({
      client, sponsor: SPONSOR, sender: SENDER, target: TARGET,
      gasLimit: 150_000n, maxFeePerGasWei: 1_000_000_000n,
    });
    expect(reads.previewReserveWei).toBe(150_000_000_000_000n);
    expect(reads.previewRemainingWei).toBe(150_000_000_000_000n);
    expect(
      diagnoseNativeSponsorship(reads).checks.find((c) => c.id === 'checkpayment-preview')?.status,
    ).toBe('pass');
  });

  it('a fail outranks an unknown (blocked, not unknown)', () => {
    const report = diagnoseNativeSponsorship({
      gasLimit: 150_000n,
      maxFeePerGasWei: 1_000_000_000n,
      frozen: true,
    });
    expect(report.overall).toBe('blocked');
  });

  it('rejects typo keys, zero gas, and above-uint256 amounts', () => {
    expect(() =>
      diagnoseNativeSponsorship({ ...readyReads, remainingBudget: 1n } as NativeDoctorReads),
    ).toThrow(/unknown option/);
    expect(() => diagnoseNativeSponsorship({ ...readyReads, gasLimit: 0n })).toThrow();
    expect(() =>
      diagnoseNativeSponsorship({ ...readyReads, lockedBalanceWei: 1n << 256n }),
    ).toThrow(/uint256/);
  });


  it('provenance is shape-validated; live-read is earned by a pinned block (A-Z S1)', () => {
    expect(() =>
      diagnoseNativeSponsorship({ ...readyReads, provenance: { blockNumber: -1n } }),
    ).toThrow();
    expect(() =>
      diagnoseNativeSponsorship({
        ...readyReads,
        provenance: { rpcHost: 'https://user:fixture-secret@rpc.example/v2/fixture-secret' },
      }),
    ).toThrow(/bare host/);
    expect(() =>
      diagnoseNativeSponsorship({
        ...readyReads,
        provenance: { blockNumber: 1n, extra: true } as unknown as { blockNumber: bigint },
      }),
    ).toThrow(/unknown option/);
    expect(
      diagnoseNativeSponsorship({ ...readyReads, provenance: { rpcHost: 'rpc.example:8545' } })
        .provenance.source,
    ).toBe('supplied');
    expect(
      diagnoseNativeSponsorship({ ...readyReads, provenance: { blockNumber: 34_574_573n } })
        .provenance.source,
    ).toBe('live-read');
  });

  it('format names the verdict, reserve, and point-in-time limit', () => {
    const text = formatNativeDoctorReport(
      diagnoseNativeSponsorship({
        ...readyReads,
        provenance: { blockNumber: 34_574_573n, rpcHost: 'atlantic.dplabs-internal.com' },
      }),
    );
    expect(text).toContain('Verdict: ready');
    expect(text).toContain('150000000000000');
    expect(text).toContain('not a reservation');
    expect(text).toContain('no transaction sent');
  });
});

function mockClient(overrides: Record<string, unknown> = {}) {
  const calls: string[] = [];
  const client = {
    getChainId: async () => { calls.push('getChainId'); return 688689; },
    getCode: async () => { calls.push('getCode'); return '0x6000'; },
    getBlockNumber: async () => { calls.push('getBlockNumber'); return 34_574_573n; },
    getTransactionCount: async () => { calls.push('getTransactionCount'); return 7; },
    readContract: async ({ functionName }: { functionName: string }) => {
      calls.push(`readContract:${functionName}`);
      switch (functionName) {
        case 'vaultStatus':
          return [205_000_000_000_000_000_000n, 10_000_000_000n, 0n, 0n, 256n];
        case 'remainingBudget':
          return 150_000_000_000_000n;
        case 'frozen':
        case 'senderFrozen':
          return false;
        case 'targetAllowlistEnabled':
        case 'targetAllowed':
          return true;
        case 'checkPayment':
          return [0, 150_000_000_000_000n, 150_000_000_000_000n];
        default:
          throw new Error(`unexpected read ${functionName}`);
      }
    },
    ...overrides,
  };
  return { client: client as unknown as PublicClient, calls };
}

describe('fetchNativeDoctorReads', () => {
  it('fetches live reads (view only) that diagnose ready', async () => {
    const { client, calls } = mockClient();
    const reads = await fetchNativeDoctorReads({
      client, sponsor: SPONSOR, sender: SENDER, target: TARGET,
      gasLimit: 150_000n, maxFeePerGasWei: 1_000_000_000n,
    });
    expect(diagnoseNativeSponsorship(reads).overall).toBe('ready');
    expect(reads.provenance?.blockNumber).toBe(34_574_573n);
    // Read-only guarantee: only chain/code/block/nonce reads + view calls.
    expect(calls.every((c) =>
      ['getChainId', 'getCode', 'getBlockNumber', 'getTransactionCount'].includes(c) ||
      c.startsWith('readContract:'),
    )).toBe(true);
    expect(calls).toContain('readContract:checkPayment');
  });

  it('failed reads stay absent and diagnose unknown, never ready', async () => {
    const { client } = mockClient({
      readContract: async () => { throw new Error('rpc down'); },
      getCode: async () => { throw new Error('rpc down'); },
    });
    const reads = await fetchNativeDoctorReads({
      client, sponsor: SPONSOR, sender: SENDER, target: TARGET,
      gasLimit: 150_000n, maxFeePerGasWei: 1_000_000_000n,
    });
    expect(reads.lockedBalanceWei).toBeUndefined();
    expect(reads.sponsorHasCode).toBeUndefined();
    expect(diagnoseNativeSponsorship(reads).overall).toBe('unknown');
  });

  it('codeless sponsor (getCode undefined) is a fail, not unknown', async () => {
    const { client } = mockClient({ getCode: async () => undefined });
    const reads = await fetchNativeDoctorReads({
      client, sponsor: SPONSOR, sender: SENDER, target: TARGET,
      gasLimit: 150_000n, maxFeePerGasWei: 1_000_000_000n,
    });
    expect(reads.sponsorHasCode).toBe(false);
    expect(diagnoseNativeSponsorship(reads).overall).toBe('blocked');
  });

  it('partial frozen/allowlist reads never flatter into a pass', async () => {
    const { client } = mockClient({
      readContract: async ({ functionName }: { functionName: string }) => {
        if (functionName === 'senderFrozen' || functionName === 'targetAllowlistEnabled') {
          throw new Error('rpc down');
        }
        if (functionName === 'vaultStatus') return [205_000_000_000_000_000_000n, 10_000_000_000n, 0n, 0n, 256n];
        if (functionName === 'remainingBudget') return 150_000_000_000_000n;
        if (functionName === 'checkPayment') return [0, 150_000_000_000_000n, 150_000_000_000_000n];
        return false; // frozen=false, targetAllowed=false
      },
    });
    const reads = await fetchNativeDoctorReads({
      client, sponsor: SPONSOR, sender: SENDER, target: TARGET,
      gasLimit: 150_000n, maxFeePerGasWei: 1_000_000_000n,
    });
    // frozen unknown (one read missing), allowlist unknown (enabled
    // unknown + not allowed): overall unknown, never ready.
    expect(reads.frozen).toBeUndefined();
    expect(reads.targetAllowed).toBeUndefined();
    expect(diagnoseNativeSponsorship(reads).overall).toBe('unknown');
  });

  it('rejects zero addresses before any read', async () => {
    const { client, calls } = mockClient();
    await expect(fetchNativeDoctorReads({
      client,
      sponsor: '0x0000000000000000000000000000000000000000',
      sender: SENDER, target: TARGET,
      gasLimit: 150_000n, maxFeePerGasWei: 1_000_000_000n,
    })).rejects.toThrow();
    expect(calls).toEqual([]);
  });

  it('pins every state read to one fetched block; unreadable block fails closed (A-Z S1)', async () => {
    const seen: Array<{ fn: string; blockNumber: unknown }> = [];
    const { client } = mockClient({
      getCode: async (a: { blockNumber?: unknown }) => {
        seen.push({ fn: 'getCode', blockNumber: a.blockNumber });
        return '0x6000';
      },
      getTransactionCount: async (a: { blockNumber?: unknown }) => {
        seen.push({ fn: 'getTransactionCount', blockNumber: a.blockNumber });
        return 7;
      },
      readContract: async (a: { functionName: string; blockNumber?: unknown }) => {
        seen.push({ fn: a.functionName, blockNumber: a.blockNumber });
        switch (a.functionName) {
          case 'vaultStatus':
            return [205_000_000_000_000_000_000n, 10_000_000_000n, 0n, 0n, 256n];
          case 'remainingBudget':
            return 150_000_000_000_000n;
          case 'frozen':
          case 'senderFrozen':
            return false;
          case 'targetAllowlistEnabled':
          case 'targetAllowed':
            return true;
          case 'checkPayment':
            return [0, 150_000_000_000_000n, 150_000_000_000_000n];
          default:
            throw new Error(`unexpected read ${a.functionName}`);
        }
      },
    });
    const reads = await fetchNativeDoctorReads({
      client, sponsor: SPONSOR, sender: SENDER, target: TARGET,
      gasLimit: 150_000n, maxFeePerGasWei: 1_000_000_000n,
    });
    expect(diagnoseNativeSponsorship(reads).overall).toBe('ready');
    // Code, nonce, every view call, and the preview: one block.
    expect(seen.length).toBeGreaterThanOrEqual(9);
    expect(seen.every((entry) => entry.blockNumber === 34_574_573n)).toBe(true);

    // No readable block number -> no state reads at all, never a
    // mixed-state verdict assembled from unpinned reads.
    const down = mockClient({
      getBlockNumber: async () => { throw new Error('rpc down'); },
    });
    const unpinned = await fetchNativeDoctorReads({
      client: down.client, sponsor: SPONSOR, sender: SENDER, target: TARGET,
      gasLimit: 150_000n, maxFeePerGasWei: 1_000_000_000n,
    });
    expect(unpinned.lockedBalanceWei).toBeUndefined();
    expect(unpinned.previewDecision).toBeUndefined();
    expect(diagnoseNativeSponsorship(unpinned).overall).toBe('unknown');
    expect(down.calls.some((c) => c.startsWith('readContract:'))).toBe(false);
  });

  it('malformed RPC return shapes stay unknown, never throw or flatter (A-Z S1)', async () => {
    const { client } = mockClient({
      getChainId: async () => '688689',
      getCode: async () => 123,
      getTransactionCount: async () => 1.5,
      readContract: async ({ functionName }: { functionName: string }) => {
        switch (functionName) {
          case 'vaultStatus':
            return 'not-a-tuple';
          case 'remainingBudget':
            return '150000000000000';
          case 'checkPayment':
            return ['0', 150_000_000_000_000n, 150_000_000_000_000n];
          default:
            return 'false';
        }
      },
    });
    const reads = await fetchNativeDoctorReads({
      client, sponsor: SPONSOR, sender: SENDER, target: TARGET,
      gasLimit: 150_000n, maxFeePerGasWei: 1_000_000_000n, nonce: 7n,
    });
    expect(reads.chainId).toBeUndefined();
    expect(reads.sponsorHasCode).toBeUndefined();
    expect(reads.lockedBalanceWei).toBeUndefined();
    expect(reads.remainingBudgetWei).toBeUndefined();
    expect(reads.frozen).toBeUndefined();
    expect(reads.previewDecision).toBeUndefined();
    expect(diagnoseNativeSponsorship(reads).overall).toBe('unknown');
  });

  it('a hung RPC is bounded by timeoutMs and diagnoses unknown (A-Z S1)', async () => {
    const hang = () => new Promise<never>(() => {});
    const { client } = mockClient({
      getChainId: hang,
      getBlockNumber: hang,
      getCode: hang,
      getTransactionCount: hang,
      readContract: hang,
    });
    const reads = await fetchNativeDoctorReads({
      client, sponsor: SPONSOR, sender: SENDER, target: TARGET,
      gasLimit: 150_000n, maxFeePerGasWei: 1_000_000_000n, timeoutMs: 25,
    });
    expect(reads.chainId).toBeUndefined();
    expect(diagnoseNativeSponsorship(reads).overall).toBe('unknown');
    await expect(fetchNativeDoctorReads({
      client, sponsor: SPONSOR, sender: SENDER, target: TARGET,
      gasLimit: 150_000n, maxFeePerGasWei: 1_000_000_000n, timeoutMs: 2_147_483_648,
    })).rejects.toThrow(/timeoutMs/);
  });
});

describe('gaspass-sdk doctor CLI', () => {
  const argv = ['--sender', SENDER, '--gas-limit', '150000', '--fee-gwei', '1'];

  it('parses with recorded sponsor/target defaults', () => {
    const options = parseDoctorArgs(argv);
    expect(options.sponsor).toBe(SPONSOR);
    expect(options.target).toBe(TARGET);
    expect(options.maxFeePerGasWei).toBe(1_000_000_000n);
  });

  it('ready exits 0, blocked exits 2, unknown exits 3, usage exits 1', async () => {
    const sink = { out: (_t: string) => {}, err: (_t: string) => {} };
    const ready = mockClient();
    await expect(mainDoctor(argv, sink, ready.client)).resolves.toBe(0);

    const blocked = mockClient({
      readContract: async ({ functionName }: { functionName: string }) => {
        if (functionName === 'vaultStatus') return [205_000_000_000_000_000_000n, 10_000_000_000n, 0n, 0n, 256n];
        if (functionName === 'remainingBudget') return 0n;
        if (functionName === 'checkPayment') return [9, 150_000_000_000_000n, 0n];
        return functionName === 'targetAllowlistEnabled' || functionName === 'targetAllowed';
      },
    });
    await expect(mainDoctor(argv, sink, blocked.client)).resolves.toBe(2);

    const down = mockClient({
      getChainId: async () => { throw new Error('rpc down'); },
      getCode: async () => { throw new Error('rpc down'); },
      readContract: async () => { throw new Error('rpc down'); },
    });
    await expect(mainDoctor(argv, sink, down.client)).resolves.toBe(3);

    await expect(mainDoctor(['--gas-limit', '150000'], sink)).resolves.toBe(1);
    await expect(mainDoctor(['--help'], sink)).resolves.toBe(0);
  });

  it('water-level + timeout flags parse (audit parity, bug-hunt 2026-12-16)', () => {
    const byWei = parseDoctorArgs([...argv, '--water-level-wei', '123', '--timeout-ms', '5000']);
    expect(byWei.waterLevelWei).toBe(123n);
    expect(byWei.timeoutMs).toBe(5000);
    const byPros = parseDoctorArgs([...argv, '--water-level-pros', '1.5']);
    expect(byPros.waterLevelWei).toBe(1_500_000_000_000_000_000n);
    expect(byPros.timeoutMs).toBe(30_000);
    expect(parseDoctorArgs(argv).waterLevelWei).toBeUndefined();
    expect(() => parseDoctorArgs([...argv, '--water-level-wei', '1', '--water-level-pros', '1']))
      .toThrow(/at most one/);
    expect(() => parseDoctorArgs([...argv, '--timeout-ms', '0'])).toThrow(/--timeout-ms/);
    expect(() => parseDoctorArgs([...argv, '--timeout-ms', '2147483648'])).toThrow(/--timeout-ms/);
    expect(() => parseDoctorArgs([...argv, '--water-level-wei', (2n ** 256n).toString()]))
      .toThrow(/uint256/);
  });

  it('--json emits a machine-readable report with string bigints', async () => {
    const lines: string[] = [];
    const { client } = mockClient();
    const code = await mainDoctor([...argv, '--json'], {
      out: (t) => lines.push(t),
      err: (_t) => {},
    }, client);
    expect(code).toBe(0);
    const parsed = JSON.parse(lines.join('\n'));
    expect(parsed.tool).toBe('gaspass-doctor');
    expect(parsed.verdict).toBe('ready');
    expect(parsed.reserveWei).toBe('150000000000000');
    expect(parsed.transactionSent).toBe(false);
  });

  it('invalid --rpc-url never echoes the raw value or its credentials (A-Z S1)', () => {
    for (const url of [
      'ftp://user:fixture-secret@rpc.example/v2/fixture-secret?apiKey=fixture-secret',
      'https://user:fixture-secret@exa mple.invalid/path',
    ]) {
      let message = '';
      try {
        parseDoctorArgs([...argv, '--rpc-url', url]);
      } catch (error) {
        message = error instanceof Error ? error.message : String(error);
      }
      expect(message).toContain('--rpc-url expects an http(s) URL.');
      expect(message).not.toContain('fixture-secret');
      expect(message).not.toContain('user:');
    }
    // A valid credential-carrying URL still parses; only its host is
    // ever recorded in provenance/output.
    const options = parseDoctorArgs([
      ...argv, '--rpc-url', 'https://user:fixture-secret@rpc.example:8545/v2/fixture-secret',
    ]);
    expect(new URL(options.rpcUrl).host).toBe('rpc.example:8545');
  });
});

describe('gaspass-sdk audit CLI (sponsor-level, address alone)', () => {
  const OWNER = '0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54';
  const REGISTRY = '0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983';

  function auditMockClient(overrides: Record<string, unknown> = {}) {
    const seen: Array<{ fn: string; blockNumber: unknown }> = [];
    const client = {
      getChainId: async () => 688689,
      getBlockNumber: async () => 34_574_573n,
      getCode: async (a: { blockNumber?: unknown }) => {
        seen.push({ fn: 'getCode', blockNumber: a.blockNumber });
        return '0x6000';
      },
      readContract: async (a: { functionName: string; blockNumber?: unknown }) => {
        seen.push({ fn: a.functionName, blockNumber: a.blockNumber });
        switch (a.functionName) {
          case 'vaultStatus':
            return [204_997_850_803_999_797_148n, 10_000_000_000n, 0n, 0n, 256n];
          case 'frozen':
            return false;
          case 'paused':
            // The native sponsor exposes no paused() view: the read
            // reverts, and the audit must report UNKNOWN, not false.
            throw new Error('execution reverted');
          case 'targetAllowlistEnabled':
            return true;
          case 'owner':
            return OWNER;
          case 'sponsorRegistry':
            return REGISTRY;
          case 'perTxReserveCap':
            return 0n;
          default:
            throw new Error(`unexpected read ${a.functionName}`);
        }
      },
      ...overrides,
    };
    return { client: client as unknown as PublicClient, seen };
  }

  const healthyReads = {
    chainId: 688689,
    sponsorHasCode: true,
    lockedBalanceWei: 204_997_850_803_999_797_148n,
    registryCapWei: 10_000_000_000n,
    pendingExitWei: 0n,
    frozen: false,
    targetAllowlistEnabled: true,
  };

  it('parses from the sponsor address alone; malformed input is a usage error', () => {
    const options = parseAuditArgs(['--sponsor', SPONSOR]);
    expect(options.sponsor).toBe(SPONSOR);
    expect(options.waterLevelWei).toBeUndefined();
    expect(parseAuditArgs([`--sponsor=${SPONSOR}`, '--json']).json).toBe(true);
    expect(parseAuditArgs(['--sponsor', SPONSOR, '--water-level-pros', '200']).waterLevelWei)
      .toBe(200_000_000_000_000_000_000n);
    expect(parseAuditArgs(['--help']).help).toBe(true);
    expect(() => parseAuditArgs([])).toThrow('--sponsor is required');
    expect(() => parseAuditArgs(['--sponsor', 'not-an-address'])).toThrow('0x address');
    expect(() =>
      parseAuditArgs(['--sponsor', '0x0000000000000000000000000000000000000000']),
    ).toThrow('zero address');
    expect(() => parseAuditArgs(['--sponsor', SPONSOR, '--sender', SENDER])).toThrow(
      'Unknown argument',
    );
    expect(() =>
      parseAuditArgs([
        '--sponsor', SPONSOR,
        '--water-level-wei', '1', '--water-level-pros', '1',
      ]),
    ).toThrow('at most one of --water-level-wei');
    expect(() => parseAuditArgs(['--sponsor', SPONSOR, '--timeout-ms', '0'])).toThrow(
      '--timeout-ms must be between',
    );
    // A credential-carrying RPC URL is never echoed in the error.
    let message = '';
    try {
      parseAuditArgs(['--sponsor', SPONSOR, '--rpc-url', 'ftp://user:fixture-secret@rpc.example/']);
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain('--rpc-url expects an http(s) URL.');
    expect(message).not.toContain('fixture-secret');
  });

  it('healthy sponsor warns on unknown water level and unreadable paused, never silently passes', async () => {
    const lines: string[] = [];
    const { client, seen } = auditMockClient();
    const code = await mainAudit(['--sponsor', SPONSOR, '--json'], {
      out: (t) => lines.push(t),
      err: (_t) => {},
    }, client);
    expect(code).toBe(0);
    const parsed = JSON.parse(lines.join('\n'));
    expect(parsed.tool).toBe('gaspass-audit');
    expect(parsed.readOnly).toBe(true);
    expect(parsed.transactionSent).toBe(false);
    expect(parsed.verdict).toBe('healthy-with-warnings');
    expect(parsed.lockedBalanceWei).toBe('204997850803999797148');
    expect(parsed.lockedBalancePros).toBe('204.997850803999797148');
    expect(parsed.registryCapWei).toBe('10000000000');
    expect(parsed.registryCapGwei).toBe('10');
    expect(parsed.frozen).toBe(false);
    // paused() reverted (not exposed): UNKNOWN null, not false.
    expect(parsed.paused).toBeNull();
    expect(parsed.pausedNote).toContain('UNKNOWN');
    expect(parsed.waterLevel.status).toBe('unknown');
    expect(parsed.waterLevel.warning).toContain('water level unknown/not checked');
    expect(parsed.warnings.join('\n')).toContain('water level unknown');
    expect(parsed.warnings.join('\n')).toContain('paused state unknown');
    expect(parsed.checks.find((c: { id: string }) => c.id === 'locked-balance').status)
      .toBe('warn');
    expect(parsed.provenance.blockNumber).toBe('34574573');
    // Every state read pinned to the one fetched block; view only.
    expect(seen.length).toBeGreaterThanOrEqual(8);
    expect(seen.every((entry) => entry.blockNumber === 34_574_573n)).toBe(true);
  });

  it('supplied water level below the lock and a readable paused=false audit healthy', () => {
    const report = evaluateSponsorAudit(SPONSOR, {
      ...healthyReads,
      paused: false,
      waterLevelWei: 200_000_000_000_000_000_000n,
    });
    expect(report.verdict).toBe('healthy');
    expect(report.warnings).toEqual([]);
    expect(report.waterLevel.status).toBe('verified-above');
    expect(report.checks.find((c) => c.id === 'locked-balance')?.status).toBe('pass');
    const text = formatSponsorAuditReport(report);
    expect(text).toContain('Verdict: healthy');
    expect(text).toContain('Locked balance: 204997850803999797148 wei (204.997850803999797148 PROS)');
    expect(text).toContain('Registry cap: 10000000000 wei (10 gwei)');
    expect(text).toContain('no transaction sent');
    expect(text).toContain('gaspass-sdk doctor');
  });

  it('blocked by name: frozen, paused, zero lock, zero cap, pending exit, water level not exceeded', () => {
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ frozen: true }, 'not-frozen'],
      [{ paused: true }, 'not-paused'],
      [{ lockedBalanceWei: 0n }, 'locked-balance'],
      [{ registryCapWei: 0n }, 'registry-cap'],
      [{ pendingExitWei: 1n }, 'vault-not-exiting'],
      [{ sponsorHasCode: false }, 'sponsor-code'],
      [{ chainId: 1 }, 'chain'],
      // Equality with the water level fails: the lock must stay above it.
      [{ waterLevelWei: 204_998_666_748_000_000_000n }, 'locked-balance'],
      [{ waterLevelWei: 205_000_000_000_000_000_000n }, 'locked-balance'],
    ];
    for (const [patch, id] of cases) {
      const report = evaluateSponsorAudit(SPONSOR, { ...healthyReads, paused: false, ...patch });
      expect(report.verdict).toBe('blocked');
      expect(report.checks.find((c) => c.id === id)?.status).toBe('fail');
    }
    const water = evaluateSponsorAudit(SPONSOR, {
      ...healthyReads,
      paused: false,
      waterLevelWei: 205_000_000_000_000_000_000n,
    });
    expect(water.waterLevel.status).toBe('not-above');
  });

  it('disabled target allowlist warns; missing reads audit unknown, never healthy', async () => {
    const warn = evaluateSponsorAudit(SPONSOR, {
      ...healthyReads,
      paused: false,
      waterLevelWei: 1n,
      targetAllowlistEnabled: false,
    });
    expect(warn.verdict).toBe('healthy-with-warnings');
    expect(warn.warnings.join('\n')).toContain('target allowlist disabled');

    const sink = { out: (_t: string) => {}, err: (_t: string) => {} };
    const down = auditMockClient({
      getChainId: async () => { throw new Error('rpc down'); },
      getBlockNumber: async () => { throw new Error('rpc down'); },
      getCode: async () => { throw new Error('rpc down'); },
      readContract: async () => { throw new Error('rpc down'); },
    });
    await expect(mainAudit(['--sponsor', SPONSOR], sink, down.client)).resolves.toBe(3);
    // No readable block -> no state reads at all (never mixed-state).
    expect(down.seen).toEqual([]);

    const malformed = auditMockClient({
      getChainId: async () => '688689',
      getCode: async () => 123,
      readContract: async () => 'not-a-shape',
    });
    const lines: string[] = [];
    const code = await mainAudit(['--sponsor', SPONSOR, '--json'], {
      out: (t) => lines.push(t),
      err: (_t) => {},
    }, malformed.client);
    expect(code).toBe(3);
    const parsed = JSON.parse(lines.join('\n'));
    expect(parsed.verdict).toBe('unknown');
    expect(parsed.lockedBalanceWei).toBeNull();
    expect(parsed.frozen).toBeNull();

    await expect(mainAudit([], sink)).resolves.toBe(1);
    await expect(mainAudit(['--help'], sink)).resolves.toBe(0);
  });
});
