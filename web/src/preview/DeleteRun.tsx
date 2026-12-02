// The trash can beside the run's name, and the question it asks before deleting.
import { useEffect, useState } from "react";
import { PARTNER } from "./data";
import { NavIcon } from "./NavIcon";
import { Button } from "./parts";

export function DeleteRunButton({ runName, alone, onDelete }: {
  runName: string;
  /** Nobody else is in the run, so only you lose it. */
  alone: boolean;
  onDelete: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => { setOpen(false); setReady(false); setError(null); };
  useEffect(() => {
    if (!open) return;
    // The delete button only appears after a pause, so it can't be hit by accident.
    const timer = window.setTimeout(() => setReady(true), 2000);
    const escape = (event: KeyboardEvent) => event.key === "Escape" && close();
    window.addEventListener("keydown", escape);
    return () => { window.clearTimeout(timer); window.removeEventListener("keydown", escape); };
  }, [open]);

  async function remove() {
    setBusy(true);
    try {
      await onDelete();
    } catch (problem) {
      setError((problem as Error).message);
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" aria-label="Delete this run" title="Delete this run" onClick={() => setOpen(true)}
        className="grid shrink-0 place-items-center rounded-lg border-2 border-white/60 bg-[#0b1226]/75 px-2.5 hover:border-white">
        <NavIcon name="trash" className="size-5" />
      </button>
      {open && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/55 p-4" onClick={close}>
          <div role="dialog" aria-modal="true" aria-label="Delete this run" onClick={(event) => event.stopPropagation()}
            className="panel w-full max-w-md space-y-3 p-4 text-ink">
            <h2 className="text-2xl">Delete {runName}?</h2>
            <p>
              This deletes the run for {alone ? "you" : `you and ${PARTNER}`}: its links, fallen pairs, rules and
              history, and the saved copies of the games it has read. Your games themselves are not touched.
              It can't be undone.
            </p>
            {error && <p role="alert" className="rounded-lg bg-bad-soft p-2">{error}</p>}
            <span className="flex justify-end gap-2">
              <Button onClick={close}>Keep it</Button>
              <Button variant="primary" disabled={busy || !ready} onClick={remove}
                className={`transition-opacity duration-700 ${ready ? "opacity-100" : "pointer-events-none opacity-0"}`}>Delete run</Button>
            </span>
          </div>
        </div>
      )}
    </>
  );
}
