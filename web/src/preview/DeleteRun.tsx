// The question asked before deleting a run. The run menu's trash can opens it.
import { useEffect, useState } from "react";
import { PARTNER } from "./data";
import { useBackdropClose } from "../components/ui";
import { Button } from "./parts";

export function DeleteRunDialog({ runName, alone, solo = false, onDelete, onClose }: {
  runName: string;
  /** A Nuzlocke: there are no links or pairs to lose, only fallen Pokémon. */
  solo?: boolean;
  /** Nobody else is in the run, so only you lose it. */
  alone: boolean;
  onDelete: () => Promise<void>;
  onClose: () => void;
}) {
  const open = true;
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = onClose;
  const backdrop = useBackdropClose(close);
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
      {open && (
        <div className="fixed inset-y-0 left-0 right-[var(--emu-right,0px)] z-50 grid place-items-center bg-black/55 p-4" {...backdrop}>
          <div role="dialog" aria-modal="true" aria-label="Delete this run" onClick={(event) => event.stopPropagation()}
            className="panel tool-window w-full max-w-md space-y-3 p-4">
            <h2 className="text-2xl">Delete {runName}?</h2>
            <p>
              This deletes the run for {alone ? "you" : `you and ${PARTNER}`}: {solo ? "its fallen Pokémon" : "its links, fallen pairs"}, rules and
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
