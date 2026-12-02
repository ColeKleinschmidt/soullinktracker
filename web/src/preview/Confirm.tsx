// A little window that pops out beside a button to ask before doing something.
// It floats over the page, so nothing moves to make room for it.
import { useEffect, useRef, type ReactNode } from "react";
import { Button } from "./parts";

export function Confirm({ action, cancel = "Keep", side, onConfirm, onCancel }: {
  /** The words on the button that goes ahead. */
  action: ReactNode;
  cancel?: string;
  /** Which side of its button it opens on. */
  side: "above" | "below";
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const box = useRef<HTMLSpanElement>(null);
  const close = useRef(onCancel);
  close.current = onCancel;
  useEffect(() => {
    const away = (event: PointerEvent) => {
      // The button that opened it handles its own clicks, to close it again.
      const target = event.target as Element;
      if (!box.current!.contains(target) && !target.closest("[data-confirm-toggle]")) close.current();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault(); // so a dialog behind it stays open
      close.current();
    };
    window.addEventListener("pointerdown", away);
    window.addEventListener("keydown", escape, true);
    return () => {
      window.removeEventListener("pointerdown", away);
      window.removeEventListener("keydown", escape, true);
    };
  }, []);
  return (
    <span ref={box} role="group" aria-label="Confirm" className={`confirm-pop confirm-pop-${side}`}>
      <Button variant="primary" className="py-0!" onClick={onConfirm}>{action}</Button>
      <Button className="py-0!" onClick={onCancel}>{cancel}</Button>
    </span>
  );
}
