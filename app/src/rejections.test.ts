/**
 * rejections.test.ts — tests for the dashboard rejection reference.
 *
 * Runnable WITHOUT any test framework or new dependency:
 *   node src/rejections.test.ts
 * (Node >= 22.18 strips types natively; viem is already a dependency.)
 *
 * Coverage (F-SDK-RES-1, Phase 8.4): the mandatory-reservation
 * rejections resolve to typed dashboard entries instead of the generic
 * UNKNOWN_ERROR fallback — verified against the actual contract error
 * (GasPassPaymaster.sol check 10b, `ReservationRequired(bytes32,
 * bytes32)`) and the generated paymaster ABI, not against a hardcoded
 * copy of the mapping:
 *  - the entries exist with the right category / source / step;
 *  - the TransactionExplorer lookup path (`find` by code) resolves, so
 *    the detail view shows the typed title/description/source/step
 *    instead of "No further detail.";
 *  - the reconciliation map names the contract error for each code;
 *  - the generated ABI carries each error with the exact signature,
 *    and its selector is keccak256 of that signature.
 * The SDK side (errors.ts RESERVATION_REQUIRED / RESERVATION_REQUIRED
 * decoder entry) was verified by the Phase 8.4 audit and is not
 * re-asserted here — the dashboard has no dependency on the SDK
 * package, so this file checks the dashboard half only.
 */
import { encodeErrorResult, keccak256, toHex } from 'viem';
import { REJECTION_REASONS, REJECTION_REASON_COUNT } from './rejections.ts';
import { REJECTION_CONTRACT_ERRORS } from './rejections-reconciliation.ts';
import { gasPassPaymasterAbi } from './abis.generated.ts';

let passed = 0;
let failed = 0;
const failures: string[] = [];

function test(name: string, fn: () => void): void {
  try {
    fn();
    passed++;
    console.log(`  ok - ${name}`);
  } catch (e) {
    failed++;
    failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`);
    console.log(`  FAIL - ${name}: ${e instanceof Error ? e.message : String(e)}`);
  }
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}
function eq<T>(a: T, b: T, msg: string): void {
  if (a !== b) throw new Error(`${msg} (got ${String(a)}, want ${String(b)})`);
}

/** The TransactionExplorer detail lookup, verbatim (screens/TransactionExplorer.tsx). */
function lookupRejection(code: string | undefined) {
  return code ? REJECTION_REASONS.find((r) => r.code === code) : undefined;
}

function errorFragment(name: string) {
  const frag = (gasPassPaymasterAbi as readonly unknown[]).find(
    (e): e is { type: string; name: string; inputs: { name: string; type: string }[] } =>
      typeof e === 'object' &&
      e !== null &&
      (e as { type?: unknown }).type === 'error' &&
      (e as { name?: unknown }).name === name,
  );
  assert(frag !== undefined, `generated paymaster ABI has no error named ${name}`);
  return frag;
}

function selectorOf(signature: string): string {
  return keccak256(toHex(signature)).slice(0, 10);
}

const POLICY_ID = `0x${'ab'.repeat(32)}` as const;
const USER_OP_HASH = `0x${'cd'.repeat(32)}` as const;

console.log('rejections.test.ts — F-SDK-RES-1 dashboard mapping');

test('RESERVATION_REQUIRED entry exists with the check-10b fields', () => {
  const r = REJECTION_REASONS.find((x) => x.code === 'RESERVATION_REQUIRED');
  assert(r !== undefined, 'no RESERVATION_REQUIRED entry in REJECTION_REASONS');
  eq(r.category, 'Policy violations', 'category');
  eq(r.source, 'GasPassPaymaster', 'source');
  eq(r.validationStep, 10, 'validationStep (check 10b)');
  assert(r.fallback !== true, 'RESERVATION_REQUIRED must not be the fallback');
  assert(r.title.length > 0 && r.description.length > 0, 'title/description must be non-empty');
  assert(
    r.description.includes('mandatory') && r.description.includes('worst-case cost'),
    'description must name the mandatory requirement and the worst-case-cost bar',
  );
});

test('RESERVATION_NOT_CONFIGURED entry exists with the check-10b fields', () => {
  const r = REJECTION_REASONS.find((x) => x.code === 'RESERVATION_NOT_CONFIGURED');
  assert(r !== undefined, 'no RESERVATION_NOT_CONFIGURED entry in REJECTION_REASONS');
  eq(r.category, 'Policy violations', 'category');
  eq(r.source, 'GasPassPaymaster', 'source');
  eq(r.validationStep, 10, 'validationStep (check 10b)');
  assert(r.fallback !== true, 'RESERVATION_NOT_CONFIGURED must not be the fallback');
  assert(r.title.length > 0 && r.description.length > 0, 'title/description must be non-empty');
});

test('TransactionExplorer lookup resolves both codes (no generic fallback)', () => {
  for (const code of ['RESERVATION_REQUIRED', 'RESERVATION_NOT_CONFIGURED'] as const) {
    const reason = lookupRejection(code);
    assert(reason !== undefined, `lookup for ${code} returned undefined — the detail view would show generic text`);
    assert(reason.description.length > 0, `${code} description must be non-empty`);
  }
  // Control: an unknown code still resolves to nothing (generic path unchanged).
  eq(lookupRejection('NO_SUCH_CODE'), undefined, 'unknown code lookup');
});

test('reconciliation maps ReservationRequired -> RESERVATION_REQUIRED', () => {
  eq(
    JSON.stringify(REJECTION_CONTRACT_ERRORS['RESERVATION_REQUIRED']),
    JSON.stringify(['ReservationRequired']),
    'REJECTION_CONTRACT_ERRORS[RESERVATION_REQUIRED]',
  );
  eq(
    JSON.stringify(REJECTION_CONTRACT_ERRORS['RESERVATION_NOT_CONFIGURED']),
    JSON.stringify(['ReservationNotConfigured']),
    'REJECTION_CONTRACT_ERRORS[RESERVATION_NOT_CONFIGURED]',
  );
});

test('generated ABI carries ReservationRequired(bytes32,bytes32) with the right selector', () => {
  const frag = errorFragment('ReservationRequired');
  eq(
    JSON.stringify(frag.inputs.map((i) => `${i.name}:${i.type}`)),
    JSON.stringify(['policyId:bytes32', 'userOpHash:bytes32']),
    'ReservationRequired inputs (GasPassPaymaster.sol:582)',
  );
  const encoded = encodeErrorResult({
    abi: gasPassPaymasterAbi,
    errorName: 'ReservationRequired',
    args: [POLICY_ID, USER_OP_HASH],
  });
  eq(
    encoded.slice(0, 10),
    selectorOf('ReservationRequired(bytes32,bytes32)'),
    'selector is keccak256 of the contract signature',
  );
});

test('generated ABI carries ReservationNotConfigured() with the right selector', () => {
  const frag = errorFragment('ReservationNotConfigured');
  eq(frag.inputs.length, 0, 'ReservationNotConfigured takes no arguments');
  const encoded = encodeErrorResult({
    abi: gasPassPaymasterAbi,
    errorName: 'ReservationNotConfigured',
    args: [],
  });
  eq(encoded.slice(0, 10), selectorOf('ReservationNotConfigured()'), 'selector check');
});

test('REJECTION_REASON_COUNT matches the non-fallback entries; codes are unique', () => {
  const real = REJECTION_REASONS.filter((r) => !r.fallback);
  eq(REJECTION_REASON_COUNT, real.length, 'REJECTION_REASON_COUNT');
  const codes = REJECTION_REASONS.map((r) => r.code);
  eq(new Set(codes).size, codes.length, 'duplicate code in REJECTION_REASONS');
  eq(
    REJECTION_REASONS.filter((r) => r.fallback).map((r) => r.code).join(','),
    'UNKNOWN_ERROR',
    'the only fallback code is UNKNOWN_ERROR',
  );
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) {
  console.log('failures:');
  for (const f of failures) console.log(`  - ${f}`);
  // Throw (not process.exit): the app has no @types/node, and this is
  // the convention engine.test.ts uses — a throw still fails the run.
  throw new Error(`${failed} rejection test(s) failed`);
}
