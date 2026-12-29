// The little window that asks for a run's new name. The run menu opens it.
import { useEffect, useState, type FormEvent } from "react";
import { useBackdropClose } from "../components/ui";
import { Button } from "./parts";

/** The longest name the server accepts. */
const MAX = 40;

export function RenameRunDialog({ runName, onRename, onClose }: {
  runName: string; onRename: (name: string) => Promise<void>; onClose: () => void;
}) {
  const [name, setName] = useState(runName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = onClose;
  const backdrop = useBackdropClose(close);
  useEffect(() => {
    const escape = (event: KeyboardEvent) => event.key === "Escape" && close();
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, []);

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await onRename(name);
      close();
    } catch (problem) {
      setError((problem as Error).message);
    }
    setBusy(false);
  }

  return (
    <>
      {(
        <div className="fixed inset-y-0 left-0 right-[var(--emu-right,0px)] z-50 grid place-items-center bg-black/55 p-4" {...backdrop}>
          <form role="dialog" aria-modal="true" aria-label="Rename this run" onClick={(event) => event.stopPropagation()} onSubmit={save}
            className="panel tool-window w-full max-w-md space-y-3 p-4">
            <h2 className="text-2xl">Rename run</h2>
            <input autoFocus value={name} maxLength={MAX} onChange={(event) => setName(event.target.value)} aria-label="Run name" className="w-full" />
            {error && <p role="alert" className="rounded-lg bg-bad-soft p-2">{error}</p>}
            <span className="flex justify-end gap-2">
              <Button type="button" onClick={close}>Cancel</Button>
              <Button type="submit" variant="primary" disabled={busy || !name.trim() || name.trim() === runName}>Save</Button>
            </span>
          </form>
        </div>
      )}
    </>
  );
}
