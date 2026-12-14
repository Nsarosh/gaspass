/**
 * examples-0x53.test.ts — slim native example drift guards.
 *
 * examples/pharos-gaspass-0x53/ ships copies of the native sponsor so
 * a judge can compile/test it with no submodules. A copy that drifts
 * from contracts/native/ would silently teach stale policy, so the
 * copies are pinned byte-for-byte here. The 20-line quickstart is
 * imported and executed (offline simulation only) so a broken example
 * cannot ship green, and its line budget is pinned.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const sdkRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = join(sdkRoot, '..');
const exampleRoot = join(repoRoot, 'examples', 'pharos-gaspass-0x53');
const read = (path: string) => readFileSync(path, 'utf8');

describe('examples/pharos-gaspass-0x53', () => {
  it('sponsor + interface copies are byte-identical to contracts/native', () => {
    for (const file of ['GasPassNativeSponsor.sol', 'ISponsor.sol']) {
      expect(read(join(exampleRoot, 'src', file))).toBe(
        read(join(repoRoot, 'contracts', 'native', file)),
      );
    }
  });

  it('quickstart stays within 20 lines, typechecks, and approves exactly', () => {
    const quickstart = join(exampleRoot, 'quickstart.ts');
    const lines = read(quickstart).trimEnd().split('\n');
    expect(lines.length).toBeLessThanOrEqual(20);
    // Compile check: a broken example must not ship. (Importing it
    // here would break the SDK tsconfig rootDir; spawn tsc/tsx from
    // the SDK's own devDependencies instead.)
    execFileSync(
      join(sdkRoot, 'node_modules', '.bin', 'tsc'),
      [
        '--noEmit', '--strict', '--skipLibCheck', '--target', 'es2022',
        '--module', 'nodenext', '--moduleResolution', 'nodenext', quickstart,
      ],
      { encoding: 'utf8' },
    );
    const out = execFileSync(
      join(sdkRoot, 'node_modules', '.bin', 'tsx'),
      [quickstart],
      { encoding: 'utf8' },
    );
    expect(out.trim()).toBe('accept 0 150000000000000');
    // tsc over the SDK graph is slow on small machines; give this
    // one test room instead of weakening the compile check.
  }, 180_000);

  it('boundary test covers run(0) revert-kept and run(1) control', () => {
    const boundary = read(join(exampleRoot, 'test', 'Boundary.t.sol'));
    expect(boundary).toContain('test_run0_approvedThenReverts_reserveKept');
    expect(boundary).toContain('test_run1_approvedAndExecutes');
    expect(boundary).toContain('test_unlistedTarget_decision2');
  });

  it('README states the dated baseline and never claims live balance', () => {
    const readme = read(join(exampleRoot, 'README.md'));
    expect(readme).toContain('205 PROS were locked');
    expect(readme).toContain('204.999772581 PROS');
    expect(readme).toContain('UNKNOWN without a fresh RPC read');
    expect(readme).toContain('not** the organizer');
  });

  it('deploy script is chain-gated and funds/registers nothing', () => {
    const script = read(join(exampleRoot, 'script', 'DeployExample.s.sol'));
    expect(script).toContain('UnsupportedChain');
    expect(script).toContain('688689');
    expect(script).not.toContain('fundAndLock');
    expect(script).not.toContain('setVaultMaxGasPrice');
  });
});
