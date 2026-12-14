/** Keyboard-shortcuts help dialog (opened with "?" or the topnav
 * help button / command palette). Focus moves to the close button on
 * open; Escape and backdrop click close it and Layout returns focus
 * to the element that opened it. Tab is trapped inside while open:
 * aria-modal promises the background is inert, so keyboard focus must
 * not walk into it (same trap as ConfirmDialog in ui.tsx). */
import { useEffect, useRef } from 'react';
import { SHORTCUTS } from '../shortcuts';
import { lockBodyScroll } from '../scrollLock';

export function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    // aria-modal: the background must not scroll behind the dialog.
    const unlockScroll = lockBodyScroll();
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || !dialogRef.current) return;
      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input, select, textarea, [tabIndex]:not([tabIndex="-1"])'),
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      // Pull stray focus (overlay click, browser-chrome round-trip)
      // back inside: aria-modal promises the background is inert.
      if (!dialogRef.current.contains(document.activeElement)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      unlockScroll();
    };
  }, [open ]);

  if (!open) return null;
  return (
    <div className="dialog-overlay" onClick={onClose}>
      <div
        ref={dialogRef}
        className="dialog shortcuts-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-title"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="shortcuts-title">Keyboard shortcuts</h2>
        <div className="dialog-body">
          <table className="shortcuts-table">
            <tbody>
              {SHORTCUTS.map((s) => (
                <tr key={s.keys}>
                  <th scope="row">
                    <kbd>{s.keys}</kbd>
                  </th>
                  <td>{s.action}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p style={{ marginTop: 12 }}>
            Single-key shortcuts are disabled while you type in a field, so entering a
            policy ID or address never navigates away. Ctrl/⌘+K works everywhere.
          </p>
        </div>
        <div className="dialog-actions">
          <button type="button" className="btn primary" ref={closeRef} onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
