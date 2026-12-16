/**
 * package-bin.test.ts — npx try-it guard (Round 16).
 *
 * Bare `npx <name>` resolves <name> as a package name, then runs the
 * bin whose name matches the package. The documented try-it command
 * was `npx gaspass-preflight`, but no such package exists on npm
 * (registry 404), so the first command a judge copied failed. The
 * package must therefore ship a bin named exactly like the package
 * (`gaspass-sdk`) so `npx gaspass-sdk ...` works with no clone and
 * no install, while keeping `gaspass-preflight` for installed use.
 * These tests pin that contract and that the READMEs document the
 * command that actually resolves.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { accessSync, constants, copyFileSync, mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const sdkRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(sdkRoot, 'package.json'), 'utf8'));

describe('npx try-it bin contract', () => {
  it('ships a bin named exactly like the package (bare npx resolves it)', () => {
    expect(pkg.name).toBe('gaspass-sdk');
    expect(pkg.bin?.[pkg.name]).toBe('bin/preflight.js');
  });

  it('keeps the gaspass-preflight alias for installed use', () => {
    expect(pkg.bin?.['gaspass-preflight']).toBe('bin/preflight.js');
  });

  it('bin target exists, is executable, and has a node shebang', () => {
    const target = join(sdkRoot, pkg.bin[pkg.name]);
    accessSync(target, constants.X_OK);
    expect(readFileSync(target, 'utf8').startsWith('#!/usr/bin/env node')).toBe(true);
  });

  it('bin file is included in the published tarball file list', () => {
    expect(pkg.files).toContain('bin/preflight.js');
  });

  it('shipped bin has not drifted from the tested TS source', () => {
    // The suite imports examples/preflight-cli.ts; npx users run
    // bin/preflight.js. Without this pin a source fix could ship
    // stale bin code while every test stayed green.
    const out = execFileSync(
      process.execPath,
      [join(sdkRoot, 'scripts', 'build-preflight-bin.mjs'), '--check'],
      { encoding: 'utf8' },
    );
    expect(out).toContain('matches examples/preflight-cli.ts');
  });

  it('fresh clone without install/build gets a fix-it message, not a stack trace', () => {
    // Copy only the bin into a bare tree: no node_modules (viem
    // missing) and no dist/. First-run DX: the error must name the
    // one-time commands instead of dumping ERR_MODULE_NOT_FOUND.
    const root = mkdtempSync(join(tmpdir(), 'gaspass-bin-'));
    try {
      mkdirSync(join(root, 'bin'));
      copyFileSync(join(sdkRoot, 'bin', 'preflight.js'), join(root, 'bin', 'preflight.js'));
      const res = spawnSync(process.execPath, [join(root, 'bin', 'preflight.js'), '--help'], {
        encoding: 'utf8',
      });
      expect(res.status).toBe(1);
      expect(res.stderr).toContain('npm --prefix sdk ci && npm --prefix sdk run build');
      expect(res.stderr).toContain('npx gaspass-sdk --help');
      expect(res.stderr).not.toContain('ERR_MODULE_NOT_FOUND');
      expect(res.stderr).not.toContain('at Object.');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('READMEs document the resolving npx command, not the 404 one', () => {
    const sdkReadme = readFileSync(join(sdkRoot, 'README.md'), 'utf8');
    const rootReadme = readFileSync(join(sdkRoot, '..', 'README.md'), 'utf8');
    for (const doc of [sdkReadme, rootReadme]) {
      expect(doc).toContain('npx gaspass-sdk --gas-limit 150000');
      expect(doc).not.toContain('npx gaspass-preflight');
    }
  });
});
