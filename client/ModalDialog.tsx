import {useEffect,useId,useRef,type ReactNode} from 'react';

interface ModalDialogProps {
  title: string;
  onClose: () => void;
  lightDismiss?: boolean;
  children: ReactNode;
}

/** Native modal <dialog> with built-in top layer, focus containment, Esc close, and focus return. */
export function ModalDialog({title, onClose, lightDismiss = true, children}: ModalDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    const handleClose = () => onCloseRef.current();
    dialog.addEventListener('close', handleClose);

    let cleanupFallback: (() => void) | undefined;
    if (lightDismiss && !('closedBy' in HTMLDialogElement.prototype)) {
      const outside = (e: PointerEvent) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      let pressedOutside = false;
      const onDown = (e: PointerEvent) => { pressedOutside = outside(e); };
      const onUp = (e: PointerEvent) => { if (pressedOutside && outside(e)) dialog.close(); };
      dialog.addEventListener('pointerdown', onDown);
      dialog.addEventListener('pointerup', onUp);
      cleanupFallback = () => {
        dialog.removeEventListener('pointerdown', onDown);
        dialog.removeEventListener('pointerup', onUp);
      };
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
      cleanupFallback?.();
    };
  }, [lightDismiss]);

  return (
    <dialog
      ref={ref}
      className="relay-dialog panel"
      aria-labelledby={titleId}
      {...({closedby: lightDismiss ? 'any' : 'closerequest'} as Record<string, string>)}
    >
      <button className="close" type="button" onClick={() => ref.current?.close()}>Close</button>
      <h1 id={titleId} className="dialog-title">{title}</h1>
      {children}
    </dialog>
  );
}
