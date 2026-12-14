// The controls window: what each DS button and each hotkey is on the keyboard and on a gamepad, and a way to change them. Click a key or button, press the new one (Esc
// leaves it as it was, Delete or Backspace clears it). A key already used for something else is swapped with it, so nothing is left without one by accident.
import { useEffect, useRef, useState } from "react";
import { Dialog } from "../components/ui";
import { Icon } from "../preview/icons";
import { Button } from "../preview/parts";
import {
  BUTTONS, BUTTON_NAMES, DEFAULT_CONTROLS, HOTKEYS, HOTKEY_NAMES, keyName, padName, type Binding, type Button as DsButton, type Controls, type Hotkey,
} from "./input";
import { nextPadButton } from "./inputHub";

type Target = { kind: "buttons"; id: DsButton } | { kind: "hotkeys"; id: Hotkey };
type Device = "keys" | "pad";

const everyTarget = (): Target[] => [...BUTTONS.map((id) => ({ kind: "buttons" as const, id })), ...HOTKEYS.map((id) => ({ kind: "hotkeys" as const, id }))];
const bindingOf = (controls: Controls, target: Target): Binding => (controls[target.kind] as Record<string, Binding>)[target.id];
const sameTarget = (a: Target, b: Target) => a.kind === b.kind && a.id === b.id;
const nameOf = (target: Target) => (target.kind === "buttons" ? BUTTON_NAMES[target.id] : HOTKEY_NAMES[target.id]);
const heldBy = (binding: Binding, device: Device, value: string | number) => (device === "keys" ? binding.keys.includes(value as string) : binding.pad.includes(value as number));

/** `controls` with one key (or gamepad button) given to one action, and who had it before: that action is given what the target had (a swap), so one press never does two things
 *  and nothing is left empty for no reason. */
export function assignKey(controls: Controls, target: Target, device: Device, value: string | number): { controls: Controls; took: Target | null } {
  const next: Controls = structuredClone(controls);
  const mine = bindingOf(next, target);
  const previous = device === "keys" ? mine.keys[0] : mine.pad[0];
  let took: Target | null = null;
  for (const other of everyTarget()) {
    if (sameTarget(other, target)) continue;
    const binding = bindingOf(next, other);
    if (!heldBy(binding, device, value)) continue;
    took = other;
    if (device === "keys") binding.keys = binding.keys.filter((one) => one !== value);
    else binding.pad = binding.pad.filter((one) => one !== value);
    // The one that lost it gets the target's old one in its place (only when the target had one, and the other has none left).
    if (previous !== undefined && previous !== value) {
      if (device === "keys" && binding.keys.length === 0) binding.keys = [previous as string];
      if (device === "pad" && binding.pad.length === 0) binding.pad = [previous as number];
    }
  }
  if (device === "keys") mine.keys = [value as string];
  else mine.pad = [value as number];
  return { controls: next, took };
}

export const assign = (controls: Controls, target: Target, device: Device, value: string | number): Controls => assignKey(controls, target, device, value).controls;

/** `controls` with nothing on a key or button for one action. */
export function clearBinding(controls: Controls, target: Target, device: Device): Controls {
  const next: Controls = structuredClone(controls);
  const binding = bindingOf(next, target);
  if (device === "keys") binding.keys = [];
  else binding.pad = [];
  return next;
}

function Cell({ binding, device, waiting, onWait, onClear, label }: { binding: Binding; device: Device; waiting: boolean; onWait: () => void; onClear: () => void; label: string }) {
  const names = device === "keys" ? binding.keys.map(keyName) : binding.pad.map(padName);
  return (
    <span className="relative block min-w-0">
      <button type="button" onClick={onWait} aria-label={waiting ? `${label}: waiting for a press` : `${label}: ${names.join(" or ") || "nothing"}. Change`}
        className={`min-h-9 w-full truncate rounded-lg border-2 py-0.5 pl-2 pr-7 text-left transition ${waiting ? "border-accent bg-warn-soft text-ink" : "border-line bg-white text-ink hover:bg-raised"}`}>
        {waiting ? (device === "keys" ? "Press a key…" : "Press a button…") : names.join(" / ") || <span className="text-muted">None</span>}
      </button>
      {!waiting && names.length > 0 && (
        <button type="button" onClick={onClear} aria-label={`Clear ${label}`} title="Clear"
          className="absolute right-1 top-1/2 grid size-5 -translate-y-1/2 place-items-center rounded text-muted hover:bg-raised hover:text-ink"><Icon name="close" className="size-3.5" /></button>
      )}
    </span>
  );
}

export function ControlsDialog({ controls, onChange, onClose, pads, showPartner, onShowPartner, showFollowers, onShowFollowers }: {
  /** Whether the other player is drawn over the game when they are in the same place (absent: there is nothing to show). */
  showPartner?: boolean;
  showFollowers?: boolean;
  onShowFollowers?: (on: boolean) => void;
  onShowPartner?: (show: boolean) => void;
  controls: Controls;
  onChange: (controls: Controls) => void;
  onClose: () => void;
  /** How many gamepads are connected. */
  pads: number;
}) {
  const [waiting, setWaiting] = useState<{ target: Target; device: Device } | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  // The latest of these, so a key being waited for is not lost when the panel under this window draws again (it does, twice a second).
  const latest = useRef({ controls, onChange });
  latest.current = { controls, onChange };

  // While a press is awaited: the next key or gamepad button. Esc leaves things as they were; Delete or Backspace clears.
  useEffect(() => {
    if (!waiting) return;
    const { target, device } = waiting;
    const apply = (value: string | number | null) => {
      const { controls: now, onChange: change } = latest.current;
      if (value === null) {
        change(clearBinding(now, target, device));
        setSaid(`${nameOf(target)} has no ${device === "keys" ? "key" : "button"} now.`);
      } else {
        const { controls: next, took } = assignKey(now, target, device, value);
        change(next);
        const shown = device === "keys" ? keyName(value as string) : padName(value as number);
        const gave = bindingOf(next, took ?? target);
        setSaid(took
          ? `${shown} was ${nameOf(took)}'s. ${nameOf(took)} now has ${(device === "keys" ? gave.keys.map(keyName) : gave.pad.map(padName)).join(" / ") || "nothing"}.`
          : null);
      }
      setWaiting(null);
    };
    const abort = new AbortController();
    const onKey = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      if (event.code === "Escape") setWaiting(null);
      else if (event.code === "Delete" || event.code === "Backspace") apply(null);
      else if (device === "keys") apply(event.code);
    };
    window.addEventListener("keydown", onKey, true);
    if (device === "pad") {
      void nextPadButton(abort.signal).then((index) => {
        if (!abort.signal.aborted && index !== null) apply(index);
      });
    }
    return () => {
      abort.abort();
      window.removeEventListener("keydown", onKey, true);
    };
  }, [waiting]);

  const row = (target: Target) => {
    const name = nameOf(target);
    const binding = bindingOf(controls, target);
    return (
      <li key={`${target.kind}-${target.id}`} className="grid grid-cols-[9.5rem_1fr_1fr] items-center gap-2">
        <span className="truncate">{name}</span>
        {(["keys", "pad"] as const).map((device) => (
          <Cell key={device} binding={binding} device={device} label={`${name}, ${device === "keys" ? "keyboard" : "controller"}`}
            onWait={() => { setSaid(null); setWaiting({ target, device }); }} onClear={() => { setSaid(null); onChange(clearBinding(controls, target, device)); }}
            waiting={!!waiting && sameTarget(waiting.target, target) && waiting.device === device} />
        ))}
      </li>
    );
  };

  return (
    <Dialog onClose={onClose} label="Controls" className="m-auto w-[min(34rem,calc(100vw-1rem))] rounded-xl border-2! border-ink! shadow-[0_5px_0_#1c294766] open:flex open:flex-col">
      <div className="nav-title flex shrink-0 items-center justify-between gap-2 px-3 py-1.5">
        <span className="flex items-center gap-2"><Icon name="pad" className="size-5" />Controls</span>
        <button type="button" aria-label="Close" onClick={onClose} className="grid size-7 place-items-center rounded-md border-2 border-ink bg-white text-ink"><Icon name="close" /></button>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        <p className="text-muted">
          The keys are DeSmuME's own. Click a key or button below, then press the new one (Esc to leave it, Delete to clear it).
          {pads > 0 ? ` ${pads === 1 ? "A controller is" : `${pads} controllers are`} connected.` : " Connect a controller and press one of its buttons to use it."}
        </p>
        <div role="status" className={`min-h-6 ${said ? "rounded-lg bg-warn-soft px-2 py-1" : ""}`}>{said}</div>
        <div className="grid grid-cols-[9.5rem_1fr_1fr] gap-2 text-muted"><span /><span>Keyboard</span><span>Controller</span></div>
        <ul className="space-y-1.5">{BUTTONS.map((id) => row({ kind: "buttons", id }))}</ul>
        <p className="border-t-2 border-line pt-2 text-muted">While you play</p>
        <ul className="space-y-1.5">{HOTKEYS.map((id) => row({ kind: "hotkeys", id }))}</ul>
        {onShowPartner && (
          <label className="flex items-start gap-2 border-t-2 border-line pt-2">
            <input type="checkbox" checked={!!showPartner} onChange={(event) => onShowPartner(event.target.checked)} className="mt-1 size-4 accent-accent" />
            <span>Show my partner in the game when we are in the same place. They are drawn over the game; nothing is put into it, so your save is never touched.</span>
          </label>
        )}
        {onShowFollowers && (
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={!!showFollowers} onChange={(event) => onShowFollowers(event.target.checked)} className="mt-1 size-4 accent-accent" />
            <span>Show the first Pokémon of each of us following behind, as the game's own party icon. Drawn over the game like the partner, so your save is never touched.</span>
          </label>
        )}
        <p className="text-muted">The left stick and the D-pad of a controller always move the D-pad. The touch screen is the lower screen: click or touch it.</p>
      </div>
      <div className="flex shrink-0 justify-end gap-2 border-t-2 border-line bg-surface p-3">
        <Button onClick={() => { setSaid(null); onChange(structuredClone(DEFAULT_CONTROLS)); }}><Icon name="swap" />Back to DeSmuME's keys</Button>
        <Button variant="primary" onClick={onClose}>Done</Button>
      </div>
    </Dialog>
  );
}
