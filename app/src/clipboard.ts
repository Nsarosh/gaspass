/**
 * clipboard.ts — copy-to-clipboard that can never throw synchronously.
 *
 * navigator.clipboard is undefined outside secure contexts (plain-http
 * LAN preview, some embedded webviews). Call sites that did
 * `void navigator.clipboard.writeText(...).then(...).catch(...)`
 * threw a TypeError before the promise existed, so the error toast
 * never fired and (in the command palette) the popup never closed.
 * copyText resolves false instead; callers toast honestly.
 */
export async function copyText(
  text: string,
  nav: { clipboard?: { writeText: (t: string) => Promise<void> } } | undefined =
    typeof navigator === 'undefined' ? undefined : navigator,
): Promise<boolean> {
  try {
    // Empty text is not a copy: writing '' succeeds and callers
    // toasted "Copied" for a value that was never there.
    if (!text || !nav?.clipboard?.writeText) return false;
    await nav.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
