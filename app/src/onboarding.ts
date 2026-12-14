/**
 * onboarding.ts — first-visit judge checklist state.
 *
 * Pure state logic over the existing "Verify in 2 minutes" judge path
 * (`judgePath.ts` JUDGE_STEPS): no new claims are introduced, each step
 * keeps its stated not-proven boundary, and checking a step records
 * only that the visitor marked it visited — it never asserts the
 * underlying claim was verified by the app.
 *
 * Persisted state is untrusted input (any script or a stale build may
 * have written it): parsing validates shape, drops unknown step ids,
 * and falls back to a fresh, visible checklist on anything malformed.
 */
import { JUDGE_STEPS, type JudgeStep } from './judgePath.ts';

export const GUIDE_STORAGE_KEY = 'gaspass-judge-guide-v1';
/** Window event the command palette / footer dispatch to reopen the guide. */
export const GUIDE_SHOW_EVENT = 'gaspass:show-judge-guide';
/** Session flag paired with GUIDE_SHOW_EVENT: the event alone is lost
 *  when Overview has not mounted yet (adapter chunk still loading), so
 *  the request is also queued here and consumed by Overview on mount. */
export const GUIDE_SHOW_STORAGE_KEY = 'gaspass-judge-guide-show-request';

/** Ask Overview to open the judge checklist and scroll to it, from any
 *  route. Queues the request (survives Overview mounting late) and
 *  dispatches the event (covers Overview already mounted). */
export function requestJudgeChecklist(): void {
  try {
    sessionStorage.setItem(GUIDE_SHOW_STORAGE_KEY, '1');
  } catch {
    /* storage unavailable — the event still covers the mounted case */
  }
  window.dispatchEvent(new Event(GUIDE_SHOW_EVENT));
}

/** Round 8 S3: command palette -> Overview guide sections. These
 * constants live here (not judgeGuide.ts) so the shell can import
 * them without pulling the FAQ/diagram data into the index chunk. */
export const JUDGE_GUIDE_EVENT = 'gaspass:judge-guide';
export const JUDGE_GUIDE_STORAGE_KEY = 'gaspass-judge-guide-request';
export type JudgeGuideTarget = 'narrative' | 'architecture' | 'faq';
export interface JudgeGuideRequest {
  target: JudgeGuideTarget;
  /** Optional FAQ search prefill (only meaningful for target 'faq'). */
  query?: string;
}

/**
 * Parse the command-palette -> guide handoff from sessionStorage
 * (Round 9 S1). Persisted state is untrusted input: the previous
 * inline `JSON.parse(...) as JudgeGuideRequest` cast validated only
 * `target`, so a corrupted/hand-edited entry with a non-string
 * `query` reached `searchFaq(query)` and threw inside the effect
 * (query.trim on a non-string), breaking the Overview guide instead
 * of falling back to the deep link. Shape-validate everything:
 * known target, string query only, length-capped.
 */
export function parseJudgeGuideRequest(raw: string | null): JudgeGuideRequest | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const record = parsed as Record<string, unknown>;
    if (
      record.target !== 'narrative' &&
      record.target !== 'architecture' &&
      record.target !== 'faq'
    ) {
      return null;
    }
    const query =
      typeof record.query === 'string' ? record.query.trim().slice(0, 200) : '';
    return query ? { target: record.target, query } : { target: record.target };
  } catch {
    return null;
  }
}

export interface GuideStep extends JudgeStep {
  id: string;
}

export const GUIDE_STEPS: readonly GuideStep[] = JUDGE_STEPS.map((step, i) => ({
  ...step,
  id: `step-${i + 1}`,
}));

export interface GuideState {
  version: 1;
  dismissed: boolean;
  /** Step ids the visitor marked visited. */
  done: string[];
}

export const FRESH_GUIDE_STATE: GuideState = { version: 1, dismissed: false, done: [] };

const KNOWN_IDS = new Set(GUIDE_STEPS.map((s) => s.id));

export function parseGuideState(raw: string | null): GuideState {
  if (!raw) return { ...FRESH_GUIDE_STATE, done: [] };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return { ...FRESH_GUIDE_STATE, done: [] };
    const record = parsed as Record<string, unknown>;
    if (record.version !== 1) return { ...FRESH_GUIDE_STATE, done: [] };
    const done = Array.isArray(record.done)
      ? [...new Set(record.done.filter((id): id is string => typeof id === 'string' && KNOWN_IDS.has(id)))]
      : [];
    return { version: 1, dismissed: record.dismissed === true, done };
  } catch {
    return { ...FRESH_GUIDE_STATE, done: [] };
  }
}

export function toggleGuideStep(state: GuideState, id: string): GuideState {
  if (!KNOWN_IDS.has(id)) return state;
  const done = state.done.includes(id)
    ? state.done.filter((d) => d !== id)
    : [...state.done, id];
  return { ...state, done };
}

export function markGuideStepDone(state: GuideState, id: string): GuideState {
  if (!KNOWN_IDS.has(id) || state.done.includes(id)) return state;
  return { ...state, done: [...state.done, id] };
}

export function dismissGuide(state: GuideState): GuideState {
  return { ...state, dismissed: true };
}

export function reopenGuide(state: GuideState): GuideState {
  return { ...state, dismissed: false };
}

export function resetGuide(): GuideState {
  return { version: 1, dismissed: false, done: [] };
}

export function guideProgress(state: GuideState): { done: number; total: number; complete: boolean } {
  const done = state.done.filter((id) => KNOWN_IDS.has(id)).length;
  return { done, total: GUIDE_STEPS.length, complete: done === GUIDE_STEPS.length };
}
