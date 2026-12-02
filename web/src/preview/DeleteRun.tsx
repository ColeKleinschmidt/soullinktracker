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
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => { setOpen(false); setTyped(""); setError(null); };
  useEffect(() => {
    if (!open) return;
    const escape = (event: KeyboardEvent) => event.key === "Escape" && close();
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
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
        className="grid shrink-0 place-items-center rounded-lg border-2 border-white/60 bg-[#0b1226]/75 px-2 py-1 hover:border-white">
        <NavIcon name="trash" className="size-6" />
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
            <label className="block space-y-1">
              <span>Type the run's name to confirm</span>
              <input className="w-full" value={typed} onChange={(event) => setTyped(event.target.value)}
                placeholder={runName} autoComplete="off" spellCheck={false} autoFocus />
            </label>
            {error && <p role="alert" className="rounded-lg bg-bad-soft p-2">{error}</p>}
            <span className="flex justify-end gap-2">
              <Button onClick={close}>Keep it</Button>
              <Button variant="primary" disabled={busy || typed.trim() !== runName} onClick={remove}>Delete run</Button>
            </span>
          </div>
        </div>
      )}
    </>
  );
}
