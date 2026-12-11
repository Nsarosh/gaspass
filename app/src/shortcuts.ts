/**
 * shortcuts.ts — keyboard shortcuts + command-palette matching.
 *
 * Pure logic (no React, no DOM) so the guard rules are unit-tested:
 * - Ctrl/⌘+K opens the command palette even while typing (it is the
 *   one shortcut that must work from inside a field).
 * - Every other shortcut is inert while typing in an input, textarea,
 *   select, or contentEditable, and inert with Ctrl/⌘/Alt held — a
 *   plain "p" typed into the policy-ID field must never navigate.
 * - "?" needs Shift on most layouts, so Shift is allowed for it alone.
 */

export type ShortcutAction = 'palette' | 'search' | 'help' | 'proof' | 'overview' | 'security';

export interface ShortcutDef {
  /** Display keys, e.g. "Ctrl / ⌘ + K". */
  keys: string;
  action: string;
}

export const SHORTCUTS: readonly ShortcutDef[] = [
  { keys: 'Ctrl / ⌘ + K', action: 'Open the command palette (search screens, actions, hashes)' },
  { keys: '/', action: 'Focus global search' },
  { keys: '?', action: 'Show this keyboard-shortcuts help' },
  { keys: 'p', action: 'Go to Proof & Verification (evidence record)' },
  { keys: 'o', action: 'Go to Overview' },
  { keys: 's', action: 'Go to Security Center' },
  { keys: '↑ / ↓ + Enter', action: 'Move through command-palette results and open one' },
  { keys: 'Esc', action: 'Close the palette, menus, or this dialog' },
] as const;

export interface ShortcutEventLike {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  /** True when focus is in a text field / select / contentEditable. */
  isTyping?: boolean;
}

export function matchShortcut(e: ShortcutEventLike): ShortcutAction | null {
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if ((e.ctrlKey || e.metaKey) && !e.altKey && key === 'k') return 'palette';
  if (e.ctrlKey || e.metaKey || e.altKey || e.isTyping) return null;
  switch (key) {
    case '/':
      return e.shiftKey ? null : 'search';
    case '?':
      return 'help';
    case 'p':
      return e.shiftKey ? null : 'proof';
    case 'o':
      return e.shiftKey ? null : 'overview';
    case 's':
      return e.shiftKey ? null : 'security';
    default:
      return null;
  }
}

/**
 * Command-palette action filter: an action shows for an empty query or
 * when the query is a substring of its label/keywords (case-insensitive).
 * (The previous reverse-substring check hid actions once the query grew
 * past a keyword, e.g. "refresh all" matched nothing.)
 */
export function paletteActionMatches(query: string, label: string, keywords: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return label.toLowerCase().includes(q) || keywords.toLowerCase().includes(q);
}
