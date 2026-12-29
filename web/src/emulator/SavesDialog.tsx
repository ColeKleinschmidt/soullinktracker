// The saves window: the player's save states (eight slots with a picture of each), the automatic ones, and the game's own save and file. A save state is a picture of
// exactly where the game is: loading one comes back to that moment. Three parts under one row of choices, so the window is one size whichever is showing (the owner: sizes
// that change under your hands are the thing to avoid).
import { useEffect, useMemo, useRef, useState } from "react";
import { Dialog } from "../components/ui";
import { Icon } from "../preview/icons";
import { Button, Choices } from "../preview/parts";
import { AUTO_COUNT, SLOT_COUNT, ago, autoId, slotId, type SlotId, type StateRecord } from "./states";

/** What the window asks the panel to do about the game as a whole (the ones that lose something ask the player first, here). */
export type GameAction = "downloadSav" | "downloadDsv" | "importSave" | "restart" | "another" | "remove" | "deleteSave" | "deleteCloud";

const SAYS: Partial<Record<GameAction, string>> = {
  restart: "Start the game again? What you haven't saved in the game is lost. Your save states stay.",
  another: "Close this game? What you haven't saved in the game is lost. Your save states stay.",
  remove: "Stop keeping this game in this browser? You would choose the file again. Its saves and save states stay.",
  deleteSave: "Delete this game's own save from this browser? Your save states stay.",
  deleteCloud: "Delete the copy of this game's save on your account? The one in this browser stays, and is sent again the next time you save in the game (if keeping a copy is on).",
};

type Confirming = { kind: "replace" | "delete"; slot: SlotId } | { kind: "game"; action: GameAction } | null;
type Part = "states" | "auto" | "game";

const pictureKey = (record: StateRecord) => `${record.key}@${record.at}`;

const readDataUrl = (blob: Blob) => new Promise<string | null>((resolve) => {
  const reader = new FileReader();
  reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : null);
  reader.onerror = () => resolve(null);
  reader.readAsDataURL(blob);
});

/** The pictures as data addresses, each made once and kept while the window is open. (Not object addresses: the site's content rules let a page show images from itself and from
 *  data, not from blob:, so those showed as broken pictures, on the live site and wherever it is served with them.) */
function usePictures(records: readonly StateRecord[]): Map<string, string> {
  const cache = useRef(new Map<string, string>());
  const [, redraw] = useState(0);
  const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  useEffect(() => {
    const wanted = new Set(records.map(pictureKey));
    for (const key of cache.current.keys()) if (!wanted.has(key)) cache.current.delete(key);
    for (const record of records) {
      const key = pictureKey(record);
      if (!record.thumb || cache.current.has(key)) continue;
      cache.current.set(key, "");
      void readDataUrl(record.thumb).then((url) => {
        if (url && cache.current.has(key)) cache.current.set(key, url);
        if (here.current) redraw((n) => n + 1);
      });
    }
  }, [records]);
  return cache.current;
}

export function SavesDialog({
  title, states, quickSlot, canUndo, resume, cloud, keys, importing, busy, problem, notice, onSave, onLoad, onDelete, onDownload, onAddFile, onUndo, onQuickSlot, onResume, onGame, onUseImported, onKeepMine, onDismissProblem, added, onClose,
}: {
  title: string;
  states: StateRecord[];
  quickSlot: number;
  canUndo: boolean;
  resume: boolean;
  /** Keeping a copy of the game's own save on the player's account (null: there is no account here, so nothing to say). */
  cloud: { on: boolean; onChange: (on: boolean) => void } | null;
  /** The keys, as the player reads them, for Quick save, Quick load and Next slot. */
  keys: { save: string; load: string; next: string };
  /** A save file was chosen and waits for a yes. */
  importing: boolean;
  /** A state is being saved or loaded: the buttons wait. */
  busy: boolean;
  /** Why states are not being kept (the browser has no room, another tab holds the storage...), in words; null when all is well. */
  problem: string | null;
  /** What the page just said in its passing message (saved, loaded, deleted...): its own is behind this window. */
  notice: string | null;
  onSave: (slot: SlotId) => void;
  onLoad: (record: StateRecord) => void;
  onDelete: (record: StateRecord) => void;
  onDownload: (record: StateRecord) => void;
  onAddFile: () => void;
  onUndo: () => void;
  onQuickSlot: (number: number) => void;
  onResume: (on: boolean) => void;
  onGame: (action: GameAction) => void;
  onUseImported: () => void;
  onKeepMine: () => void;
  onDismissProblem: () => void;
  /** What adding a state from a file just did, and the slot it went into (shown here because the page's toast is behind this window). */
  added: { text: string; slot: SlotId | null } | null;
  onClose: () => void;
}) {
  const [part, setPart] = useState<Part>("states");
  const [confirming, setConfirming] = useState<Confirming>(null);
  const [now, setNow] = useState(() => Date.now());
  // "5 minutes ago" is read again now and then while the window stays open (not per frame: every 15 seconds).
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(timer); }, []);
  const pictures = usePictures(states);
  const bySlot = useMemo(() => new Map(states.map((record) => [record.slot, record])), [states]);
  const picture = (record: StateRecord | undefined) => (record ? pictures.get(pictureKey(record)) || undefined : undefined);

  const ask = (kind: "replace" | "delete", slot: SlotId) => setConfirming({ kind, slot });
  const is = (kind: "replace" | "delete", slot: SlotId) => confirming?.kind === kind && confirming.slot === slot;

  const gameButton = (action: GameAction, icon: "download" | "upload" | "restart" | "folder" | "close" | "trash", label: string) => (
    <Button onClick={() => (SAYS[action] ? setConfirming({ kind: "game", action }) : onGame(action))}><Icon name={icon} className="size-4" />{label}</Button>
  );

  /** The two screens side by side, or why there is no picture (an empty slot; one still being read; a state kept without one). */
  const pictureBox = (record: StateRecord | undefined, label: string, className: string) => (
    <div className={`overflow-hidden bg-raised ${className}`}>
      {picture(record)
        ? <img src={picture(record)} alt={label} className="size-full object-cover [image-rendering:pixelated]" />
        : <div role="img" aria-label={label} className="grid size-full place-items-center text-muted">{record ? (record.thumb ? "" : "No picture") : "Empty"}</div>}
    </div>
  );

  const iconButton = (label: string, icon: "download" | "trash" | "keyboard", onClick: () => void, extra = "") => (
    <button type="button" aria-label={label} title={label} onClick={onClick}
      className={`grid size-8 shrink-0 place-items-center rounded-lg border-2 border-line bg-white hover:bg-raised disabled:opacity-45 ${extra}`}><Icon name={icon} className="size-4" /></button>
  );

  const slotCard = (number: number) => {
    const slot = slotId(number);
    const record = bySlot.get(slot);
    const quick = number === quickSlot;
    const asking = is("replace", slot) || is("delete", slot);
    return (
      <li key={slot} aria-label={`Slot ${number}`} className={`overflow-hidden rounded-xl border-2 bg-white ${added?.slot === slot ? "border-ink ring-2 ring-[#ff9f1c]" : quick ? "border-accent" : "border-line"}`}>
        <div className="relative">
          {pictureBox(record, record ? `Slot ${number}, saved ${ago(record.at, now)}` : `Slot ${number} is empty`, "aspect-[8/3] w-full")}
          <span className="absolute left-1 top-1 grid h-6 min-w-6 place-items-center rounded-md bg-ink px-1 text-white">{number}</span>
          {quick
            ? <span title={`${keys.save} saves here, ${keys.load} loads from here`} className="absolute right-1 top-1 rounded-md bg-action px-1.5 text-white">{keys.save} / {keys.load}</span>
            : (
              <button type="button" aria-label={`Make ${keys.save} and ${keys.load} use slot ${number}`} title={`Make ${keys.save} and ${keys.load} use this slot`} onClick={() => onQuickSlot(number)}
                className="absolute right-1 top-1 grid size-6 place-items-center rounded-md bg-ink/70 text-white transition hover:bg-ink"><Icon name="keyboard" className="size-4" /></button>
            )}
          {record && <span className="absolute bottom-1 right-1 rounded-md bg-ink/85 px-1.5 text-white">{ago(record.at, now)}</span>}
        </div>
        <div className="flex flex-wrap items-center gap-1 p-1.5">
          {asking ? (
            <>
              <span className="mr-auto">{is("replace", slot) ? "Replace it?" : "Delete it?"}</span>
              <Button onClick={() => setConfirming(null)}>No</Button>
              <Button variant="primary" onClick={() => { setConfirming(null); if (record && is("delete", slot)) onDelete(record); else onSave(slot); }}>Yes</Button>
            </>
          ) : record ? (
            <>
              <Button variant="primary" disabled={busy} onClick={() => onLoad(record)}><Icon name="play" className="size-4" />Load</Button>
              <Button disabled={busy} onClick={() => ask("replace", slot)} title="Save over this slot"><Icon name="save" className="size-4" />Save</Button>
              <span className="ml-auto flex gap-1">
                {iconButton(`Download slot ${number} as a file`, "download", () => onDownload(record))}
                {iconButton(`Delete slot ${number}`, "trash", () => ask("delete", slot))}
              </span>
            </>
          ) : (
            <Button disabled={busy} onClick={() => onSave(slot)}><Icon name="save" className="size-4" />Save here</Button>
          )}
        </div>
      </li>
    );
  };

  const autos = Array.from({ length: AUTO_COUNT }, (_, index) => ({ record: bySlot.get(autoId(index + 1)) }))
    .flatMap(({ record }) => (record ? [record] : []))
    .sort((a, b) => b.at - a.at);

  const section = "space-y-2 rounded-xl border-2 border-line bg-white p-2.5";

  return (
    <Dialog onClose={onClose} label="Saves" className="m-auto h-[min(46rem,calc(100vh-2rem))] w-[min(60rem,calc(100vw-1rem))] overflow-hidden rounded-xl border-2! border-ink! shadow-[0_5px_0_#1c294766]">
      <div className="flex h-full flex-col">
        <div className="nav-title flex shrink-0 items-center justify-between gap-2 px-3 py-1.5">
          <span className="flex min-w-0 items-center gap-2"><Icon name="save" className="size-5 shrink-0" /><span className="truncate">Saves{title ? ` · ${title}` : ""}</span></span>
          <button type="button" aria-label="Close" onClick={onClose} className="grid size-7 shrink-0 place-items-center rounded-md border-2 border-ink bg-white text-ink"><Icon name="close" /></button>
        </div>

        <div className="shrink-0 px-3 pt-3">
          <Choices label="Part of the saves window" value={part} onChange={setPart} full tight
            options={[["states", "Save states"], ["auto", autos.length ? `Automatic (${autos.length})` : "Automatic"], ["game", "The game"]]}
            icons={{ states: <Icon name="save" className="size-4" />, auto: <Icon name="restart" className="size-4" />, game: <Icon name="folder" className="size-4" /> }} />
        </div>

        {/* What needs seeing whichever part is showing: a problem, what was just done, a save file waiting for a yes, the undo. They sit above the scrolling part, so the window stays one size. */}
        {(problem || notice || added || importing || (canUndo && part === "states")) && (
          <div className="shrink-0 space-y-1.5 px-3 pt-2">
            {problem && (
              <div role="alert" className="flex flex-wrap items-center gap-2 rounded-lg border-2 border-ink bg-warn-soft p-2">
                <span className="min-w-0 flex-1">{problem}</span>
                <Button onClick={onDismissProblem}>OK</Button>
              </div>
            )}
            {notice && !added && <p role="status" className="rounded-lg border-2 border-line bg-white px-2 py-1">{notice}</p>}
            {added && <p role="status" className="rounded-lg border-2 border-ink bg-warn-soft p-2">{added.text}</p>}
            {importing && (
              <div role="alertdialog" aria-label="Use this save?" className="space-y-1 rounded-lg border-2 border-ink bg-warn-soft p-2">
                <p>Use this save for {title || "this game"}? The game starts again from it, and the save kept in this browser is replaced. Your save states stay.</p>
                <div className="flex gap-2"><Button onClick={onKeepMine}>Keep mine</Button><Button variant="primary" onClick={onUseImported}>Use it</Button></div>
              </div>
            )}
            {canUndo && part === "states" && (
              <div className="flex flex-wrap items-center gap-2 rounded-lg bg-warn-soft p-2">
                <span className="mr-auto">You loaded a state. Not what you wanted?</span>
                <Button onClick={onUndo}><Icon name="undo" className="size-4" />Undo the load</Button>
              </div>
            )}
          </div>
        )}

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
          {part === "states" && (
            <section aria-label="Save states" className="space-y-2">
              <p className="text-muted">
                A save state remembers exactly where you are, mid-step or mid-battle. {keys.save} saves to the marked slot, {keys.load} loads it, {keys.next} moves to the next. Loading also
                brings back the game's own save as it was then.
              </p>
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(17rem,1fr))] gap-2">
                {Array.from({ length: SLOT_COUNT }, (_, index) => slotCard(index + 1))}
                <li className="grid">
                  <button type="button" onClick={onAddFile}
                    className="grid min-h-24 place-items-center gap-1 rounded-xl border-2 border-dashed border-line p-2 text-muted transition hover:border-ink hover:bg-raised hover:text-ink">
                    <span className="grid justify-items-center gap-1"><Icon name="upload" className="size-5" />Add a state from a file…</span>
                  </button>
                </li>
              </ul>
            </section>
          )}

          {part === "auto" && (
            <section aria-label="Automatic states" className="space-y-2">
              <label className="flex items-start gap-2">
                <input type="checkbox" checked={resume} onChange={(event) => onResume(event.target.checked)} className="mt-1 size-4 accent-accent" />
                <span>Pick up where I left off. The game keeps its place every 20 seconds, and starts from the newest the next time you play it. The last few minutes stay here.</span>
              </label>
              {autos.length === 0
                ? <p className="text-muted">{resume ? "None yet. The first is kept about half a minute into the game." : "Off, so none are kept."}</p>
                : (
                  <ul className="space-y-1.5">
                    {autos.map((record, index) => (
                      <li key={record.slot} className="flex items-center gap-2 rounded-xl border-2 border-line bg-white p-1.5">
                        {pictureBox(record, `Automatic state, ${ago(record.at, now)}`, "aspect-[8/3] w-40 shrink-0 rounded-lg")}
                        <span className="min-w-0 flex-1 truncate">{ago(record.at, now)}{index === 0 && <span className="text-muted"> · newest</span>}</span>
                        <Button variant={index === 0 ? "primary" : "soft"} disabled={busy} onClick={() => onLoad(record)}><Icon name="play" className="size-4" />Load</Button>
                        {iconButton("Delete this automatic state", "trash", () => onDelete(record))}
                      </li>
                    ))}
                  </ul>
                )}
            </section>
          )}

          {part === "game" && (
            <>
              <section aria-label="The game's own save" className={section}>
                <h3 className="text-accent">The game's own save</h3>
                <p className="text-muted">What you save with the game's own Save option is kept in this browser by itself, and that is what the tracker reads. A state is kept apart from it.</p>
                {cloud && (
                  <label className="flex items-start gap-2">
                    <input type="checkbox" checked={cloud.on} onChange={(event) => cloud.onChange(event.target.checked)} className="mt-1 size-4 accent-accent" />
                    <span>Keep a copy on my account, so I can continue on another computer. It is sent to the site each time you save in the game.</span>
                  </label>
                )}
                <div className="flex flex-wrap gap-1.5">
                  {gameButton("downloadSav", "download", "Download (.sav)")}
                  {gameButton("downloadDsv", "download", "Download for DeSmuME (.dsv)")}
                  {gameButton("importSave", "upload", "Use a save from a file…")}
                  {gameButton("deleteSave", "trash", "Delete the save kept here")}
                  {cloud && gameButton("deleteCloud", "trash", "Delete the copy on my account")}
                </div>
              </section>

              <section aria-label="The game" className={section}>
                <h3 className="text-accent">The game</h3>
                <div className="flex flex-wrap gap-1.5">
                  {gameButton("restart", "restart", "Start the game again")}
                  {gameButton("another", "folder", "Choose another game")}
                  {gameButton("remove", "close", "Stop keeping this game here")}
                </div>
              </section>

              {confirming?.kind === "game" && (
                <div role="alertdialog" aria-label="Are you sure?" className="sticky bottom-0 space-y-1 rounded-lg border-2 border-ink bg-white p-2 shadow-[0_3px_0_#1c2947]">
                  <p>{confirming.action === "another" && resume ? "Close this game? Where you are is kept: the next time you play it, you pick up from here. Your save states stay." : SAYS[confirming.action]}</p>
                  <div className="flex gap-2">
                    <Button onClick={() => setConfirming(null)}>Keep</Button>
                    <Button variant="primary" onClick={() => { const { action } = confirming; setConfirming(null); onGame(action); }}>Yes</Button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </Dialog>
  );
}
