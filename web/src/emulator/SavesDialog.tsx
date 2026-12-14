// The saves window: the player's save states (eight slots with a picture of each), the automatic ones, and the game's own save and file. A save state is a picture of
// exactly where the game is: loading one comes back to that moment.
import { useEffect, useMemo, useState } from "react";
import { Dialog } from "../components/ui";
import { Icon } from "../preview/icons";
import { Button } from "../preview/parts";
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

/** Object addresses for the pictures, made while the window is open and let go of when it closes. */
function usePictures(records: readonly StateRecord[]): Map<string, string> {
  const [pictures, setPictures] = useState(() => new Map<string, string>());
  useEffect(() => {
    const made = new Map<string, string>();
    for (const record of records) if (record.thumb) made.set(`${record.key}@${record.at}`, URL.createObjectURL(record.thumb));
    setPictures(made);
    return () => made.forEach((url) => URL.revokeObjectURL(url));
  }, [records]);
  return pictures;
}

export function SavesDialog({
  title, states, quickSlot, canUndo, resume, cloud, keys, importing, busy, onSave, onLoad, onDelete, onDownload, onAddFile, onUndo, onQuickSlot, onResume, onGame, onUseImported, onKeepMine, added, onClose,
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
  /** What adding a state from a file just did, and the slot it went into (shown here because the page's toast is behind this window). */
  added: { text: string; slot: SlotId | null } | null;
  onClose: () => void;
}) {
  const [confirming, setConfirming] = useState<Confirming>(null);
  const [now] = useState(() => Date.now());
  const pictures = usePictures(states);
  const bySlot = useMemo(() => new Map(states.map((record) => [record.slot, record])), [states]);
  const picture = (record: StateRecord | undefined) => (record ? pictures.get(`${record.key}@${record.at}`) : undefined);

  const ask = (kind: "replace" | "delete", slot: SlotId) => setConfirming({ kind, slot });
  const is = (kind: "replace" | "delete", slot: SlotId) => confirming?.kind === kind && confirming.slot === slot;

  const gameButton = (action: GameAction, icon: "download" | "upload" | "restart" | "folder" | "close" | "trash", label: string) => (
    <Button onClick={() => (SAYS[action] ? setConfirming({ kind: "game", action }) : onGame(action))}><Icon name={icon} className="size-4" />{label}</Button>
  );

  const pictureBox = (record: StateRecord | undefined, label: string, className: string) => (
    <div className={`overflow-hidden rounded-lg bg-raised ${className}`}>
      {picture(record)
        ? <img src={picture(record)} alt={label} className="size-full object-cover [image-rendering:pixelated]" />
        : <div className="grid size-full place-items-center text-muted">{record ? "No picture" : "Empty"}</div>}
    </div>
  );

  const slotCard = (number: number) => {
    const slot = slotId(number);
    const record = bySlot.get(slot);
    const quick = number === quickSlot;
    return (
      <li key={slot} className={`rounded-xl border-2 bg-white p-2 ${added?.slot === slot ? "border-ink ring-2 ring-[#ff9f1c]" : quick ? "border-accent" : "border-line"}`}>
        {pictureBox(record, record ? `Slot ${number}, saved ${ago(record.at, now)}` : `Slot ${number} is empty`, "aspect-[8/3] w-full")}
        <div className="mt-1 flex items-center justify-between gap-2">
          <span className="min-w-0 truncate">Slot {number}{record && <span className="text-muted"> · {ago(record.at, now)}</span>}</span>
          {quick
            ? <span title={`${keys.save} saves here, ${keys.load} loads from here`} className="shrink-0 rounded-full bg-accent px-2 text-white">{keys.save} / {keys.load}</span>
            : <button type="button" onClick={() => onQuickSlot(number)} title={`Make ${keys.save} and ${keys.load} use this slot`} className="shrink-0 rounded-full border-2 border-line px-2 text-muted hover:bg-raised">Use keys</button>}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-1">
          {is("replace", slot) || is("delete", slot) ? (
            <>
              <span className="mr-auto">{is("replace", slot) ? "Replace it?" : "Delete it?"}</span>
              <Button onClick={() => setConfirming(null)}>No</Button>
              <Button variant="primary" onClick={() => { setConfirming(null); if (record && is("delete", slot)) onDelete(record); else onSave(slot); }}>Yes</Button>
            </>
          ) : (
            <>
              <Button disabled={busy} onClick={() => (record ? ask("replace", slot) : onSave(slot))}><Icon name="save" className="size-4" />Save</Button>
              <Button disabled={busy || !record} onClick={() => record && onLoad(record)}><Icon name="play" className="size-4" />Load</Button>
              <span className="ml-auto flex gap-1">
                <button type="button" aria-label={`Download slot ${number} as a file`} title="Download as a file" disabled={!record} onClick={() => record && onDownload(record)}
                  className="grid size-8 place-items-center rounded-lg border-2 border-line bg-white hover:bg-raised disabled:opacity-45"><Icon name="download" className="size-4" /></button>
                <button type="button" aria-label={`Delete slot ${number}`} title="Delete" disabled={!record} onClick={() => ask("delete", slot)}
                  className="grid size-8 place-items-center rounded-lg border-2 border-line bg-white hover:bg-raised disabled:opacity-45"><Icon name="trash" className="size-4" /></button>
              </span>
            </>
          )}
        </div>
      </li>
    );
  };

  const autos = Array.from({ length: AUTO_COUNT }, (_, index) => ({ number: index + 1, record: bySlot.get(autoId(index + 1)) }))
    .flatMap(({ number, record }) => (record ? [{ number, record }] : []))
    .sort((a, b) => b.record.at - a.record.at);

  return (
    <Dialog onClose={onClose} label="Saves" className="m-auto w-[min(44rem,calc(100vw-1rem))] rounded-xl border-2! border-ink! shadow-[0_5px_0_#1c294766]">
      <div className="nav-title flex items-center justify-between gap-2 px-3 py-1.5">
        <span className="flex min-w-0 items-center gap-2"><Icon name="save" className="size-5 shrink-0" /><span className="truncate">Saves{title ? ` · ${title}` : ""}</span></span>
        <button type="button" aria-label="Close" onClick={onClose} className="grid size-7 shrink-0 place-items-center rounded-md border-2 border-ink bg-white text-ink"><Icon name="close" /></button>
      </div>

      <div className="max-h-[calc(100vh-6rem)] space-y-4 overflow-y-auto p-3">
        {/* What adding a state from a file did, at the top where it is seen (the button that did it is far below). */}
        {added && <p role="status" className="sticky top-0 z-10 rounded-lg border-2 border-ink bg-warn-soft p-2 shadow-[0_3px_0_#1c2947]">{added.text}</p>}
        {/* A save file the player just chose: asked about at the top, where it cannot be missed (the part of the window it is about is far below). */}
        {importing && (
          <div role="alertdialog" aria-label="Use this save?" className="sticky top-0 z-10 space-y-1 rounded-lg border-2 border-ink bg-warn-soft p-2 shadow-[0_3px_0_#1c2947]">
            <p>Use this save for {title || "this game"}? The game starts again from it, and the save kept in this browser is replaced. Your save states stay.</p>
            <div className="flex gap-2"><Button onClick={onKeepMine}>Keep mine</Button><Button variant="primary" onClick={onUseImported}>Use it</Button></div>
          </div>
        )}
        <section aria-label="Save states" className="space-y-2">
          <h3 className="text-accent">Save states</h3>
          <p className="text-muted">
            A save state remembers exactly where you are, mid-step or mid-battle. Load it to come back to that moment. {keys.save} saves to the slot marked
            {" "}{keys.save} / {keys.load}, {keys.load} loads it, {keys.next} moves to the next slot. Loading also puts back the game's own save as it was then.
          </p>
          {canUndo && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg bg-warn-soft p-2">
              <span className="mr-auto">You loaded a state. Not what you wanted?</span>
              <Button onClick={onUndo}><Icon name="undo" className="size-4" />Undo the load</Button>
            </div>
          )}
          <ul className="grid gap-2 sm:grid-cols-2">{Array.from({ length: SLOT_COUNT }, (_, index) => slotCard(index + 1))}</ul>
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={onAddFile}><Icon name="upload" className="size-4" />Add a state from a file…</Button>
          </div>
        </section>

        <section aria-label="Automatic states" className="space-y-2 border-t-2 border-line pt-3">
          <h3 className="text-accent">Automatic</h3>
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={resume} onChange={(event) => onResume(event.target.checked)} className="mt-1 size-4 accent-accent" />
            <span>Pick up where I left off. A state is kept every minute and whenever you pause or leave the page, and the game starts from the newest.</span>
          </label>
          {autos.length === 0
            ? <p className="text-muted">{resume ? "None yet. The first comes a minute or so into the game." : "Off, so none are kept."}</p>
            : (
              <ul className="space-y-1.5">
                {autos.map(({ record, number }) => (
                  <li key={record.slot} className="flex items-center gap-2 rounded-lg border-2 border-line bg-white p-1.5">
                    {pictureBox(record, `Automatic state, ${ago(record.at, now)}`, "h-12 w-32 shrink-0")}
                    <span className="min-w-0 flex-1 truncate">{ago(record.at, now)}<span className="text-muted"> · automatic {number}</span></span>
                    <Button disabled={busy} onClick={() => onLoad(record)}><Icon name="play" className="size-4" />Load</Button>
                    <button type="button" aria-label="Delete this automatic state" title="Delete" onClick={() => onDelete(record)}
                      className="grid size-8 place-items-center rounded-lg border-2 border-line bg-white hover:bg-raised"><Icon name="trash" className="size-4" /></button>
                  </li>
                ))}
              </ul>
            )}
        </section>

        <section aria-label="The game's own save" className="space-y-2 border-t-2 border-line pt-3">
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

        <section aria-label="The game" className="space-y-2 border-t-2 border-line pt-3">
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
      </div>
    </Dialog>
  );
}
