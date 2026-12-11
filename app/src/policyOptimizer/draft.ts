/**
 * Saved Policy Optimizer draft (localStorage) — shape validation.
 *
 * Phase 8.5.84 (S3): the draft was previously loaded with a blind
 * `JSON.parse(...) as SavedDraft` cast. A corrupted, hand-edited, or
 * older-version value (e.g. `{"savedAt":"x"}`) then crashed the screen
 * on `savedDraft.policyId.slice(...)` / `new Date(...).toISOString()`.
 * Parsing now validates every field and returns null for anything
 * malformed — the screen simply shows no saved draft.
 *
 * `source` records whether the draft was derived from demo sample
 * data or live reads, so a demo-derived draft can never be presented
 * in live mode as if it came from chain measurements. Drafts saved
 * before this field existed parse with source 'unknown' and are
 * labelled as such.
 */
export interface SavedDraft {
  savedAt: string;
  policyId: string;
  source: 'demo' | 'live' | 'unknown';
  recommendations: { field: string; from: string; to: string }[];
}

const POLICY_ID_RE = /^0x[0-9a-fA-F]{64}$/;

export function parseSavedDraft(raw: string | null): SavedDraft | null {
  if (!raw) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.savedAt !== 'string' || Number.isNaN(Date.parse(v.savedAt))) {
    return null;
  }
  if (typeof v.policyId !== 'string' || !POLICY_ID_RE.test(v.policyId)) {
    return null;
  }
  if (!Array.isArray(v.recommendations)) return null;
  const recommendations: SavedDraft['recommendations'] = [];
  for (const item of v.recommendations) {
    if (typeof item !== 'object' || item === null) return null;
    const r = item as Record<string, unknown>;
    if (
      typeof r.field !== 'string' ||
      typeof r.from !== 'string' ||
      typeof r.to !== 'string'
    ) {
      return null;
    }
    recommendations.push({ field: r.field, from: r.from, to: r.to });
  }
  const source =
    v.source === 'demo' || v.source === 'live' ? v.source : 'unknown';
  return { savedAt: v.savedAt, policyId: v.policyId, source, recommendations };
}
