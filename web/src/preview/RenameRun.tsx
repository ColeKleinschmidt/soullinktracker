// The pencil beside the run's name, and the little window that asks for the new one.
import { useEffect, useState, type FormEvent } from "react";
import { NavIcon } from "./NavIcon";
import { Button } from "./parts";

/** The longest name the server accepts. */
const MAX = 40;

export function RenameRunButton({ runName, onRename }: { runName: string; onRename: (name: string) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(runName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => { setOpen(false); setError(null); };
  useEffect(() => {
    if (!open) return;
    const escape = (event: KeyboardEvent) => event.key === "Escape" && close();
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [open]);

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
      <button type="button" aria-label="Rename this run" title="Rename this run" onClick={() => { setName(runName); setOpen(true); }}
        className="grid shrink-0 place-items-center rounded-lg border-2 border-white/60 bg-[#0b1226]/75 px-2.5 hover:border-white">
        <NavIcon name="pencil" className="size-5" />
      </button>
      {open && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/55 p-4" onClick={close}>
          <form role="dialog" aria-modal="true" aria-label="Rename this run" onClick={(event) => event.stopPropagation()} onSubmit={save}
            className="panel w-full max-w-md space-y-3 p-4 text-ink">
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
