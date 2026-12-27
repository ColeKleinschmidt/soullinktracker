// The DS's buttons, and what the keyboard and a gamepad press. Pure functions, so they are tested without a browser; the panel feeds them what it sees.

/** The DS's twelve buttons. */
export const BUTTONS = ["up", "down", "left", "right", "a", "b", "x", "y", "l", "r", "start", "select"] as const;
export type Button = (typeof BUTTONS)[number];

/** The bit of each button in the mask the emulator takes (DeSmuME's NDS_setPad order: right, left, down, up, start, select, B, A, Y, X, L, R). */
export const BIT: Record<Button, number> = { right: 0, left: 1, down: 2, up: 3, start: 4, select: 5, b: 6, a: 7, y: 8, x: 9, l: 10, r: 11 };

/** The things the player can do besides press a DS button. */
export const HOTKEYS = ["fastForward", "fastForwardToggle", "faster", "slower", "normalSpeed", "pause", "mute", "fullscreen", "quickSave", "quickLoad", "nextSlot", "partnerMenu"] as const;
export type Hotkey = (typeof HOTKEYS)[number];

export interface Binding {
  /** `KeyboardEvent.code` values (the key's place on the keyboard, whatever the layout). */
  keys: string[];
  /** Gamepad button numbers (the standard layout's). */
  pad: number[];
}

export interface Controls {
  buttons: Record<Button, Binding>;
  hotkeys: Record<Hotkey, Binding>;
  /** How far a stick must lean to count as a direction. */
  deadzone: number;
}

const bind = (keys: string[], pad: number[] = []): Binding => ({ keys, pad });

/** DeSmuME's own keyboard (arrows, X is A, Z is B, S is X, A is Y, Q and W are L and R, Enter is Start, Right Shift is Select, Tab fast-forwards), and the standard gamepad
 *  laid out as the DS is: the face button in each place is the DS's button in that place (bottom is B, right is A, left is Y, top is X). */
export const DEFAULT_CONTROLS: Controls = {
  buttons: {
    up: bind(["ArrowUp"], [12]), down: bind(["ArrowDown"], [13]), left: bind(["ArrowLeft"], [14]), right: bind(["ArrowRight"], [15]),
    a: bind(["KeyX"], [1]), b: bind(["KeyZ"], [0]), x: bind(["KeyS"], [3]), y: bind(["KeyA"], [2]),
    l: bind(["KeyQ"], [4]), r: bind(["KeyW"], [5]),
    start: bind(["Enter"], [9]), select: bind(["ShiftRight"], [8]),
  },
  hotkeys: {
    fastForward: bind(["Tab"], [7]), fastForwardToggle: bind(["Backquote"]), faster: bind(["Equal", "NumpadAdd"]), slower: bind(["Minus", "NumpadSubtract"]), normalSpeed: bind(["Digit0", "Numpad0"]),
    pause: bind(["KeyP"]), mute: bind(["KeyM"]), fullscreen: bind(["KeyF"]),
    quickSave: bind(["F5"]), quickLoad: bind(["F8"]), nextSlot: bind(["F9"]), partnerMenu: bind(["KeyT"], [10]),
  },
  deadzone: 0.5,
};

export const BUTTON_NAMES: Record<Button, string> = {
  up: "Up", down: "Down", left: "Left", right: "Right", a: "A", b: "B", x: "X", y: "Y", l: "L", r: "R", start: "Start", select: "Select",
};
export const HOTKEY_NAMES: Record<Hotkey, string> = {
  fastForward: "Fast forward (hold)", fastForwardToggle: "Fast forward (on and off)", faster: "Faster", slower: "Slower", normalSpeed: "Normal speed", pause: "Pause", mute: "Mute", fullscreen: "Full screen",
  quickSave: "Quick save", quickLoad: "Quick load", nextSlot: "Next save slot", partnerMenu: "Partner menu (their party, trading)",
};

/** A key as the player reads it: "X", "Enter", "Right Shift", "Arrow Up". */
export function keyName(code: string): string {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (code.startsWith("Numpad")) return `Num ${code.slice(6)}`.replace("Add", "+").replace("Subtract", "-");
  const named: Record<string, string> = { Equal: "=", Minus: "-", Backspace: "Backspace", Tab: "Tab", Space: "Space", Escape: "Esc", Comma: ",", Period: ".", Slash: "/", Backquote: "`", Backslash: "\\", BracketLeft: "[", BracketRight: "]", Semicolon: ";", Quote: "'" };
  if (named[code]) return named[code];
  return code.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^(Left|Right) (Shift|Control|Alt)$/, "$1 $2");
}

/** A gamepad button as the player reads it: "Button 1" (the layouts differ too much to name them better). */
export const padName = (index: number) => (index >= 12 && index <= 15 ? ["D-pad up", "D-pad down", "D-pad left", "D-pad right"][index - 12] : `Button ${index}`);

/** The mask for the DS buttons the pressed keys hold. */
export function keyMask(down: ReadonlySet<string>, controls: Controls = DEFAULT_CONTROLS): number {
  let mask = 0;
  for (const button of BUTTONS) {
    if (controls.buttons[button].keys.some((code) => down.has(code))) mask |= 1 << BIT[button];
  }
  return mask;
}

/** What a gamepad reports: a list of pressed buttons and the stick's axes (the standard layout's first two are the left stick). */
export interface PadReading {
  buttons: readonly boolean[];
  axes: readonly number[];
}

/** The mask for the DS buttons a gamepad holds: its buttons as bound, and the left stick as the D-pad. */
export function padMask(pad: PadReading, controls: Controls = DEFAULT_CONTROLS): number {
  let mask = 0;
  for (const button of BUTTONS) {
    if (controls.buttons[button].pad.some((index) => pad.buttons[index])) mask |= 1 << BIT[button];
  }
  const [x = 0, y = 0] = pad.axes;
  if (x <= -controls.deadzone) mask |= 1 << BIT.left;
  if (x >= controls.deadzone) mask |= 1 << BIT.right;
  if (y <= -controls.deadzone) mask |= 1 << BIT.up;
  if (y >= controls.deadzone) mask |= 1 << BIT.down;
  return mask;
}

/** Whether a hotkey is held, by the keyboard or any gamepad. */
export function hotkeyHeld(hotkey: Hotkey, down: ReadonlySet<string>, pads: readonly PadReading[], controls: Controls = DEFAULT_CONTROLS): boolean {
  const binding = controls.hotkeys[hotkey];
  return binding.keys.some((code) => down.has(code)) || pads.some((pad) => binding.pad.some((index) => pad.buttons[index]));
}

/** The hotkey a key press (not a hold) triggers, if any. */
export function hotkeyForKey(code: string, controls: Controls = DEFAULT_CONTROLS): Hotkey | null {
  return HOTKEYS.find((hotkey) => controls.hotkeys[hotkey].keys.includes(code)) ?? null;
}

/** Touch-screen coordinates for a point on the canvas that shows both screens one above the other (the top screen first): null above the bottom screen. */
export function touchPoint(x: number, y: number, width: number, height: number): { x: number; y: number } | null {
  const half = height / 2;
  if (width <= 0 || height <= 0 || y < half) return null;
  return { x: Math.min(255, Math.max(0, Math.floor((x / width) * 256))), y: Math.min(191, Math.max(0, Math.floor(((y - half) / half) * 192))) };
}

/** Controls as saved: anything missing or wrong falls back to the default, so a saved copy from an older version still works. */
export function readControls(text: string | null): Controls {
  const fresh: Controls = structuredClone(DEFAULT_CONTROLS);
  if (!text) return fresh;
  try {
    const saved = JSON.parse(text) as Partial<Controls>;
    const clean = (value: unknown, fallback: Binding): Binding => {
      const one = value as Partial<Binding> | undefined;
      const keys = Array.isArray(one?.keys) && one.keys.every((k) => typeof k === "string") ? one.keys.slice(0, 3) : fallback.keys;
      const pad = Array.isArray(one?.pad) && one.pad.every((n) => Number.isInteger(n) && n >= 0 && n < 64) ? one.pad.slice(0, 3) : fallback.pad;
      return { keys, pad };
    };
    for (const button of BUTTONS) fresh.buttons[button] = clean(saved.buttons?.[button], fresh.buttons[button]);
    for (const hotkey of HOTKEYS) fresh.hotkeys[hotkey] = clean(saved.hotkeys?.[hotkey], fresh.hotkeys[hotkey]);
    if (typeof saved.deadzone === "number" && saved.deadzone >= 0.1 && saved.deadzone <= 0.95) fresh.deadzone = saved.deadzone;
  } catch {
    // A damaged copy: start again from the defaults.
  }
  return fresh;
}
