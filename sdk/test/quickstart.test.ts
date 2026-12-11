/**
 * quickstart.test.ts — the evaluator quickstart example stays runnable
 * and its printed claims stay true (offline; no chain access).
 */
import { describe, expect, it } from 'vitest';
import { runQuickstart } from '../examples/quickstart.js';

describe('evaluator quickstart example', () => {
  it('simulates the exact/over quota edge and reconciles real evidence', () => {
    const summary = runQuickstart();
    expect(summary.exactEdgeVerdict).toBe('accept');
    expect(summary.exactEdgeDecisionCode).toBe(0);
    expect(summary.overEdgeVerdict).toBe('reject');
    expect(summary.overEdgeDecisionCode).toBe(9);
    expect(summary.boundaryVerdict).toBe('reconciled');
    expect(summary.controlVerdict).toBe('reconciled');
    expect(summary.tamperedVerdict).toBe('mismatch');
    expect(summary.lines.join('\n')).toContain('Quickstart OK');
  });
});
