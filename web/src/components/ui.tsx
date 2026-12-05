// Small building blocks shared by every screen.
import {
  useEffect, useRef,
  type AnchorHTMLAttributes, type ButtonHTMLAttributes, type MouseEvent, type ReactNode,
} from "react";
import type { User } from "../types";

const BUTTONS = {
  primary: "bg-accent text-white hover:bg-accent-strong",
  secondary: "border border-line bg-raised text-ink hover:border-ink",
  ghost: "text-muted hover:bg-raised hover:text-ink",
  danger: "bg-bad/90 text-white hover:bg-bad",
  discord: "bg-[#5865f2] text-white hover:bg-[#4752c4]",
};

const buttonClass = (variant: keyof typeof BUTTONS, extra = "") =>
  `inline-flex items-center justify-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors disabled:opacity-50 ${BUTTONS[variant]} ${extra}`;

type Variant = { variant?: keyof typeof BUTTONS };

export function Button({ variant = "secondary", className, ...props }:
  ButtonHTMLAttributes<HTMLButtonElement> & Variant) {
  return <button type="button" className={buttonClass(variant, className)} {...props} />;
}

export function LinkButton({ variant = "secondary", className, ...props }:
  AnchorHTMLAttributes<HTMLAnchorElement> & Variant) {
  return <a className={buttonClass(variant, className)} {...props} />;
}

export function Card({ className = "", children }: { className?: string; children: ReactNode }) {
  return <div className={`rounded-2xl border border-line bg-surface ${className}`}>{children}</div>;
}

export function Alert({ tone = "warn", children }: { tone?: "warn" | "bad"; children: ReactNode }) {
  const colors = tone === "bad" ? "border-bad/40 bg-bad/10" : "border-warn/40 bg-warn/10";
  return <div role="alert" className={`rounded-xl border px-4 py-3 text-sm ${colors}`}>{children}</div>;
}

export function Spinner({ label }: { label: string }) {
  return (
    <div role="status" className="flex items-center justify-center gap-3 py-16 text-sm text-muted">
      <span className="size-4 animate-spin rounded-full border-2 border-line border-t-accent" />
      {label}
    </div>
  );
}

export function Avatar({ user, className = "size-8" }: { user: User; className?: string }) {
  return user.avatar_url
    ? <img src={user.avatar_url} alt="" className={`rounded-full ${className}`} />
    : (
      <span aria-hidden className={`grid place-items-center rounded-full bg-accent/25 text-sm font-semibold ${className}`}>
        {user.name.slice(0, 1).toUpperCase()}
      </span>
    );
}

/** A native dialog: it traps focus and closes on Escape. */
/** Clicking the dim area round a window closes it, but only when the press began there too: selecting text in the window and letting go
    outside it must not close it (a click fires on whatever contains both ends of the drag). Spread the result on the backdrop element. */
export function useBackdropClose(onClose: () => void) {
  const pressed = useRef(false);
  return {
    onMouseDown: (event: MouseEvent<HTMLElement>) => { pressed.current = event.target === event.currentTarget; },
    onClick: (event: MouseEvent<HTMLElement>) => {
      const closing = pressed.current && event.target === event.currentTarget;
      pressed.current = false;
      if (closing) onClose();
    },
  };
}

export function Dialog({ onClose, label, className, children }: {
  onClose: () => void;
  label: string;
  className: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const backdrop = useBackdropClose(onClose);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={label}
      className={`border border-line bg-surface p-0 text-ink ${className}`}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      // A click on the dialog itself, not its contents, is on the backdrop (and only if the press began there too).
      {...backdrop}
    >
      {children}
    </dialog>
  );
}
