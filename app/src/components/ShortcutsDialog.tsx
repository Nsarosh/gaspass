/** Keyboard-shortcuts help dialog (opened with "?" or the topnav
 * help button / command palette). Focus moves to the close button on
 * open; Escape and backdrop click close it and Layout returns focus
 * to the element that opened it. */
import { useEffect, useRef } from 'react';
import { SHORTCUTS } from '../shortcuts';

export function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (open) closeRef.current?.focus();
  }, [open ]);

  if (!open) return null;
  return (
    <div className="dialog-overlay" onClick={onClose}>
      <div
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
