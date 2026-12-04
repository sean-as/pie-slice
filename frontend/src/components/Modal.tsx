import { useEffect, useRef, type ReactNode } from "react";

/**
 * A modal dialog on the native <dialog>: focus trap, Esc to close, and focus
 * returns to the button that opened it. Rendering it opens it; `onClose`
 * fires however it closes, so the parent just unmounts it.
 *
 * The backdrop does not close it, so a stray click can't throw away a
 * half-filled form.
 */
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  return (
    <dialog ref={ref} className="modal" aria-labelledby="modal-title" onClose={onClose}>
      <div className="modal-body">
        <div className="modal-head">
          <h2 id="modal-title">{title}</h2>
          <button type="button" className="secondary" onClick={() => ref.current?.close()}>
            Close
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
