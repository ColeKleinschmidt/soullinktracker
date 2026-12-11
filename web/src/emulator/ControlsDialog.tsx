// The controls window: what each DS button and each hotkey is on the keyboard and on a gamepad, and a way to change them. Click a key or button, press the new one.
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

/** `controls` with one key (or gamepad button) given to one action; the same key or button is taken from any other action, so one press never does two things. */
export function assign(controls: Controls, target: Target, device: Device, value: string | number): Controls {
  const next: Controls = structuredClone(controls);
  for (const group of [next.buttons, next.hotkeys] as Record<string, Binding>[]) {
    for (const binding of Object.values(group)) {
      if (device === "keys") binding.keys = binding.keys.filter((one) => one !== value);
      else binding.pad = binding.pad.filter((one) => one !== value);
    }
  }
  const binding = (next[target.kind] as Record<string, Binding>)[target.id];
  if (device === "keys") binding.keys = [value as string];
  else binding.pad = [value as number];
  return next;
}

/** The action, and which kind of input is being waited for. */
interface Waiting {
  target: Target;
  device: Device;
}

function Cell({ binding, device, waiting, onWait }: { binding: Binding; device: Device; waiting: boolean; onWait: () => void }) {
  const names = device === "keys" ? binding.keys.map(keyName) : binding.pad.map(padName);
  return (
    <button type="button" onClick={onWait} aria-label={waiting ? "Waiting for a press" : `Change ${names.join(" or ") || "nothing"}`}
      className={`min-h-9 w-full truncate rounded-lg border-2 px-2 py-0.5 text-left transition ${waiting ? "border-accent bg-warn-soft text-ink" : "border-line bg-white text-ink hover:bg-raised"}`}>
      {waiting ? (device === "keys" ? "Press a key…" : "Press a button…") : names.join(" / ") || <span className="text-muted">None</span>}
    </button>
  );
}

export function ControlsDialog({ controls, onChange, onClose, pads, showPartner, onShowPartner }: {
  /** Whether the other player is drawn over the game when they are in the same place (absent: there is nothing to show). */
  showPartner?: boolean;
  onShowPartner?: (show: boolean) => void;
  controls: Controls;
  onChange: (controls: Controls) => void;
  onClose: () => void;
  /** How many gamepads are connected. */
  pads: number;
}) {
  const [waiting, setWaiting] = useState<Waiting | null>(null);
  const latest = useRef(controls);
  latest.current = controls;

  // While a press is awaited: the next key (Escape cancels), or the next gamepad button.
  useEffect(() => {
    if (!waiting) return;
    const abort = new AbortController();
    if (waiting.device === "keys") {
      const onKey = (event: KeyboardEvent) => {
        event.preventDefault();
        event.stopPropagation();
        if (event.code !== "Escape") onChange(assign(latest.current, waiting.target, "keys", event.code));
        setWaiting(null);
      };
      window.addEventListener("keydown", onKey, true);
      return () => window.removeEventListener("keydown", onKey, true);
    }
    void nextPadButton(abort.signal).then((index) => {
      if (index !== null) onChange(assign(latest.current, waiting.target, "pad", index));
      setWaiting(null);
    });
    return () => abort.abort();
  }, [waiting, onChange]);

  const row = (target: Target, name: string, binding: Binding) => (
    <li key={`${target.kind}-${target.id}`} className="grid grid-cols-[9.5rem_1fr_1fr] items-center gap-2">
      <span className="truncate">{name}</span>
      {(["keys", "pad"] as const).map((device) => (
        <Cell key={device} binding={binding} device={device} onWait={() => setWaiting({ target, device })}
          waiting={waiting?.target.kind === target.kind && waiting.target.id === target.id && waiting.device === device} />
      ))}
    </li>
  );

  return (
    <Dialog onClose={onClose} label="Controls" className="m-auto w-[min(34rem,calc(100vw-1rem))] rounded-xl border-2! border-ink! shadow-[0_5px_0_#1c294766]">
      <div className="nav-title flex items-center justify-between gap-2 px-3 py-1.5">
        <span className="flex items-center gap-2"><Icon name="pad" className="size-5" />Controls</span>
        <button type="button" aria-label="Close" onClick={onClose} className="grid size-7 place-items-center rounded-md border-2 border-ink bg-white text-ink"><Icon name="close" /></button>
      </div>
      <div className="space-y-3 p-3">
        <p className="text-muted">
          The keys are DeSmuME's own. Click a key or button below, then press the new one.
          {pads > 0 ? ` ${pads === 1 ? "A controller is" : `${pads} controllers are`} connected.` : " Connect a controller and press one of its buttons to use it."}
        </p>
        <div className="grid grid-cols-[9.5rem_1fr_1fr] gap-2 text-muted"><span /><span>Keyboard</span><span>Controller</span></div>
        <ul className="space-y-1.5">{BUTTONS.map((id) => row({ kind: "buttons", id }, BUTTON_NAMES[id], controls.buttons[id]))}</ul>
        <p className="border-t-2 border-line pt-2 text-muted">While you play</p>
        <ul className="space-y-1.5">{HOTKEYS.map((id) => row({ kind: "hotkeys", id }, HOTKEY_NAMES[id], controls.hotkeys[id]))}</ul>
        {onShowPartner && (
          <label className="flex items-start gap-2 border-t-2 border-line pt-2">
            <input type="checkbox" checked={!!showPartner} onChange={(event) => onShowPartner(event.target.checked)} className="mt-1 size-4 accent-accent" />
            <span>Show my partner in the game when we are in the same place. They are drawn over the game; nothing is put into it, so your save is never touched.</span>
          </label>
        )}
        <p className="text-muted">The left stick and the D-pad of a controller always move the D-pad. The touch screen is the lower screen: click or touch it.</p>
        <div className="flex justify-end gap-2">
          <Button onClick={() => onChange(structuredClone(DEFAULT_CONTROLS))}><Icon name="swap" />Back to DeSmuME's keys</Button>
          <Button variant="primary" onClick={onClose}>Done</Button>
        </div>
      </div>
    </Dialog>
  );
}
