/**
 * auditfix-s3-scripts-20261215.test.ts — Sergeant 3 audit-fix
 * regressions (2026-12-15, scripts/gates/bundle evidence). Each case
 * failed before its fix:
 * - encodePaymasterData accepted validUntil=0, which the paymaster
 *   rejects on-chain with InvalidPaymasterData (8.5-CRIT-1).
 * - willpay-preview-matrix live mode printed LIVE lines but exited 0
 *   on mismatch/UNKNOWN — a caller checking only the exit code read
 *   a failed live re-verification as a pass.
 * - check-csp script-src was a denylist: any external origin
 *   (https://evil.example) passed beside 'self' + hashes, and a
 *   stale hash matching no inline script passed as dead allowlist.
 */
import { execFile, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ConfigurationError,
  encodePaymasterAndData,
  encodePaymasterData,
} from '../src/index.js';

const POLICY_ID = `0x${'ab'.repeat(32)}` as const;
const PAYMASTER = '0x1111111111111111111111111111111111111111' as const;
const repoRoot = new URL('../..', import.meta.url);

describe('auditfix-s3 encodePaymasterData zero anchor', () => {
  it('rejects validUntil=0 like the contract (InvalidPaymasterData)', () => {
    expect(() => encodePaymasterData(POLICY_ID, 0n)).toThrow(ConfigurationError);
    expect(() => encodePaymasterData(POLICY_ID, 0n)).toThrow(/must not be 0/);
    expect(() =>
      encodePaymasterAndData(PAYMASTER, 300_000n, 500_000n, POLICY_ID, 0n),
    ).toThrow(ConfigurationError);
    // A real anchor still encodes.
    expect(encodePaymasterData(POLICY_ID, 1n)).toHaveLength(2 + 64 * 2);
  });
});

// --- willpay live matrix against a local mock RPC ---------------------

interface BoundaryCheck {
  name: string;
  calldata: string;
  returnData: string;
  decision: { code: number };
}

const evidence = JSON.parse(
  readFileSync(new URL('../../evidence/native-willpay-adapter/results.json', import.meta.url), 'utf8'),
) as { boundaryChecks: BoundaryCheck[] };

const word = (n: bigint): string => n.toString(16).padStart(64, '0');
const decisionData = (code: number): string =>
  '0x' + [BigInt(code), 0n, 0n, 0n, 0n, 0n].map(word).join('');

/** calldata -> returnData for a fully-matching live run. Derived rows
 *  are answered by their predicted code, keyed by gasLimit/fee/user
 *  shape via the recorded-calldata fallthrough below. */
function matchingResponses(): Map<string, string> {
  const map = new Map<string, string>();
  for (const c of evidence.boundaryChecks) {
    map.set(c.calldata.toLowerCase(), c.returnData);
  }
  return map;
}

async function runMatrix(
  respond: (calldata: string) => { result?: string; error?: unknown },
): Promise<{ status: number; stdout: string }> {
  const server: Server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      const parsed = JSON.parse(body) as { params: [{ data: string }, string] };
      const out = respond(parsed.params[0].data.toLowerCase());
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ jsonrpc: '2.0', id: 1, ...out }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('mock RPC bind failed');
  try {
    return await new Promise((resolve) => {
      execFile(
        process.execPath,
        ['scripts/willpay-preview-matrix.mjs', '--rpc', `http://127.0.0.1:${address.port}`],
        { cwd: repoRoot },
        (err, stdout) => {
          const status = err === null ? 0 : ((err as { code?: number }).code ?? -1);
          resolve({ status, stdout });
        },
      );
    });
  } finally {
    server.close();
  }
}

/** Derived rows (not in the recorded map): answer by predicted code.
 *  derived-spoof-unknown-user is the only row whose user word is the
 *  dead address; the other two derived rows predict code 0. */
function derivedAnswer(calldata: string): string {
  return decisionData(calldata.includes('000000000000000000000000000000000000dead') ? 9 : 0);
}

describe('auditfix-s3 willpay live matrix exit code', () => {
  it('exits 0 when every live decision matches recorded/predicted', async () => {
    const map = matchingResponses();
    const { status, stdout } = await runMatrix((data) => ({
      result: map.get(data) ?? derivedAnswer(data),
    }));
    expect(stdout).toContain('preview-matrix live: 9 match, 0 mismatch/unknown');
    expect(status).toBe(0);
  });

  it('exits non-zero on live mismatch and on live UNKNOWN', async () => {
    const map = matchingResponses();
    const first = evidence.boundaryChecks[0] as BoundaryCheck;
    const mismatch = await runMatrix((data) => ({
      result: data === first.calldata.toLowerCase()
        ? decisionData(first.decision.code === 0 ? 9 : 0)
        : (map.get(data) ?? derivedAnswer(data)),
    }));
    expect(mismatch.stdout).toContain('MISMATCH vs recorded');
    expect(mismatch.status).toBe(1);

    const unknown = await runMatrix(() => ({ error: { code: -32000, message: 'boom' } }));
    expect(unknown.stdout).toContain('UNKNOWN');
    expect(unknown.stdout).toContain('0 match, 9 mismatch/unknown');
    expect(unknown.status).toBe(1);
  });
});

// --- CSP gate allowlist ------------------------------------------------

describe('auditfix-s3 CSP gate script-src allowlist', () => {
  const base =
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
    "style-src-elem 'self'; style-src-attr 'unsafe-inline'; img-src 'self' data:; " +
    "font-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; " +
    "form-action 'none'; frame-src 'none'; worker-src 'none'; connect-src 'self' " +
    'https://atlantic.dplabs-internal.com http://localhost:* http://127.0.0.1:*';
  const shell = (csp: string): string =>
    `<html><head><meta http-equiv="Content-Security-Policy" content="${csp}"></head></html>`;
  const runCsp = (csp: string): number => {
    const dir = mkdtempSync(join(tmpdir(), 'gaspass-csp-s3-'));
    writeFileSync(join(dir, 'index.html'), shell(csp));
    writeFileSync(join(dir, '404.html'), shell(csp));
    try {
      execFileSync(process.execPath, ['scripts/check-csp.mjs', dir], {
        cwd: repoRoot,
        stdio: 'pipe',
      });
      return 0;
    } catch (err) {
      return (err as { status?: number }).status ?? -1;
    }
  };

  it('rejects an external origin in script-src', () => {
    expect(runCsp(base.replace("script-src 'self'", "script-src 'self' https://evil.example"))).toBe(1);
    expect(runCsp(base.replace("script-src 'self'", "script-src 'self' https:"))).toBe(1);
    expect(runCsp(base)).toBe(0);
  });

  it('rejects a stale sha hash matching no inline script', () => {
    const stale = `'sha256-${'A'.repeat(43)}='`;
    expect(runCsp(base.replace("script-src 'self'", `script-src 'self' ${stale}`))).toBe(1);
  });
});
