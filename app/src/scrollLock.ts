/** Background scroll lock for modal surfaces (mobile drawer,
 * shortcuts dialog, confirm dialog).
 *
 * aria-modal / inert promise the background is not interactable, but
 * without a scroll lock the page behind a modal still scrolls on
 * wheel/touch (measured 2026-12-14 bughunt-s3: drawer, shortcuts
 * and confirm dialogs all let scrollY move ~700-800px behind them),
 * so the reader loses their place and the modal appears to float
 * over moving content.
 *
 * Reference-counted: the shortcuts dialog can open over the mobile
 * drawer ("?" while the drawer is open), and closing the top layer
 * must not unlock the background while the drawer is still modal.
 * The body's previous inline overflow is restored exactly. */
let lockCount = 0;
let previousOverflow: string | null = null;

export function lockBodyScroll(): () => void {
  if (typeof document === 'undefined') return () => undefined;
  if (lockCount === 0) {
    previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  lockCount += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    lockCount = Math.max(0, lockCount - 1);
    if (lockCount === 0) {
      document.body.style.overflow = previousOverflow ?? '';
      previousOverflow = null;
    }
  };
}
