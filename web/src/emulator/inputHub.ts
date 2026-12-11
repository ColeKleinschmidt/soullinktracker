// Brings the keyboard, a gamepad, the touch screen (a finger or the mouse on the lower screen) and the on-screen buttons together into one set of DS buttons held, and
// tells the page when it changes. The rules for what a key or button means are in input.ts, tested without a browser; this part only watches the browser.
import { HOTKEYS, hotkeyForKey, hotkeyHeld, keyMask, padMask, touchPoint, type Controls, type Hotkey, type PadReading } from "./input";

export interface HubEvents {
  /** The buttons held (a bit each) and where the touch screen is touched, if it is. Called only when something changed. */
  input(mask: number, touch: { x: number; y: number } | null): void;
  /** A hotkey was pressed (Fast forward has its own event: it is held, not pressed). */
  hotkey(hotkey: Hotkey): void;
  fastForward(held: boolean): void;
  /** How many gamepads are connected, when that changes. */
  pads(count: number): void;
  /** A click or tap on the top screen (which the game does not take as a touch), at this place in the game's pixels. */
  topClick(x: number, y: number): void;
}

/** The shortest a touch is held for. */
const MIN_TOUCH_MS = 50;

const isEditable = (element: Element) =>
  element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement || (element as HTMLElement).isContentEditable;

function readPads(): PadReading[] {
  return Array.from(navigator.getGamepads?.() ?? [])
    .filter((pad): pad is Gamepad => !!pad && pad.connected)
    .map((pad) => ({ buttons: pad.buttons.map((button) => button.pressed), axes: [...pad.axes] }));
}

export class InputHub {
  private readonly down = new Set<string>();
  private virtual = 0;
  private padBits = 0;
  private pads: PadReading[] = [];
  private touch: { x: number; y: number } | null = null;
  private touchId: number | null = null;
  private touchedAt = 0;
  private lastMask = -1;
  private lastTouch = "";
  private fastHeld = false;
  private padCount = -1;
  private polling = 0;
  /** The hotkeys a gamepad button is holding down now (a press is told once). */
  private readonly padHotkeys = new Set<Hotkey>();
  /** A window is open over the game (controls, saves): nothing goes to the game and no hotkey does anything, so a button pressed to choose a key is only that. */
  private suspended = false;

  constructor(private readonly panel: HTMLElement, private readonly canvas: HTMLCanvasElement, private readonly events: HubEvents, private controls: Controls) {}

  setControls(controls: Controls) {
    this.controls = controls;
    this.update();
  }

  /** While a window is open over the game, the game gets no buttons (all let go) and the hotkeys are quiet. */
  setSuspended(suspended: boolean) {
    if (this.suspended === suspended) return;
    this.suspended = suspended;
    if (suspended) this.down.clear();
    this.update();
  }

  /** The on-screen buttons (a mask). */
  setVirtual(mask: number) {
    this.virtual = mask;
    this.update();
  }

  start() {
    window.addEventListener("keydown", this.keyDown, true);
    window.addEventListener("keyup", this.keyUp, true);
    window.addEventListener("blur", this.releaseAll);
    this.panel.addEventListener("focusout", this.focusOut);
    this.canvas.addEventListener("pointerdown", this.pointerDown);
    this.canvas.addEventListener("pointermove", this.pointerMove);
    this.canvas.addEventListener("pointerup", this.pointerUp);
    this.canvas.addEventListener("pointercancel", this.pointerUp);
    this.canvas.addEventListener("contextmenu", (event) => event.preventDefault());
    window.addEventListener("gamepadconnected", this.padsChanged);
    window.addEventListener("gamepaddisconnected", this.padsChanged);
    this.padsChanged();
  }

  stop() {
    window.removeEventListener("keydown", this.keyDown, true);
    window.removeEventListener("keyup", this.keyUp, true);
    window.removeEventListener("blur", this.releaseAll);
    this.panel.removeEventListener("focusout", this.focusOut);
    this.canvas.removeEventListener("pointerdown", this.pointerDown);
    this.canvas.removeEventListener("pointermove", this.pointerMove);
    this.canvas.removeEventListener("pointerup", this.pointerUp);
    this.canvas.removeEventListener("pointercancel", this.pointerUp);
    window.removeEventListener("gamepadconnected", this.padsChanged);
    window.removeEventListener("gamepaddisconnected", this.padsChanged);
    cancelAnimationFrame(this.polling);
    this.polling = 0;
  }

  /** Whether keys go to the game just now: only while the game (or something in its panel, not a text box) has the focus, so typing in the tracker's search boxes and
   *  using the arrow keys on the tracker's own buttons never moves the player. */
  private capturing(): boolean {
    const active = document.activeElement;
    // A window opened over the game (the controls, the saves) is the player's to use: Enter and the arrows must reach its buttons, not the game.
    return !!active && this.panel.contains(active) && !isEditable(active) && !active.closest("dialog");
  }

  private readonly keyDown = (event: KeyboardEvent) => {
    if (this.suspended || event.ctrlKey || event.metaKey || event.altKey || !this.capturing()) return;
    const hotkey = hotkeyForKey(event.code, this.controls);
    const isButton = keyMask(new Set([event.code]), this.controls) !== 0;
    if (!hotkey && !isButton) return;
    event.preventDefault();
    if (event.repeat) return;
    this.down.add(event.code);
    if (hotkey && hotkey !== "fastForward") this.events.hotkey(hotkey);
    this.update();
  };

  private readonly keyUp = (event: KeyboardEvent) => {
    if (!this.down.delete(event.code)) return;
    if (this.capturing()) event.preventDefault();
    this.update();
  };

  private readonly focusOut = (event: FocusEvent) => {
    // Focus moving to another place inside the panel keeps the keys; leaving the panel lets go of everything held.
    if (!(event.relatedTarget instanceof Node && this.panel.contains(event.relatedTarget))) this.releaseAll();
  };

  private readonly releaseAll = () => {
    this.down.clear();
    this.touch = null;
    this.touchId = null;
    this.update();
  };

  private point(event: PointerEvent) {
    const box = this.canvas.getBoundingClientRect();
    return touchPoint(event.clientX - box.left, event.clientY - box.top, box.width, box.height);
  }

  private readonly pointerDown = (event: PointerEvent) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    this.canvas.focus({ preventScroll: true });
    const point = this.point(event);
    if (!point) {
      // The top screen is not touched, but a click on it may be on something drawn over the game (the partner).
      const box = this.canvas.getBoundingClientRect();
      const x = event.clientX - box.left;
      const y = event.clientY - box.top;
      if (box.width > 0 && y >= 0 && y < box.height / 2) this.events.topClick((x / box.width) * 256, (y / (box.height / 2)) * 192);
      return;
    }
    event.preventDefault();
    this.canvas.setPointerCapture(event.pointerId);
    this.touchId = event.pointerId;
    this.touchedAt = performance.now();
    this.touch = point;
    this.update();
  };

  private readonly pointerMove = (event: PointerEvent) => {
    if (event.pointerId !== this.touchId) return;
    // Dragged off the lower screen, the stylus stays on its edge: clamp rather than let go.
    const box = this.canvas.getBoundingClientRect();
    this.touch = touchPoint(event.clientX - box.left, Math.max(event.clientY - box.top, box.height / 2), box.width, box.height) ?? this.touch;
    this.update();
  };

  private readonly pointerUp = (event: PointerEvent) => {
    if (event.pointerId !== this.touchId) return;
    this.touchId = null;
    // The game looks at the touch screen once a frame (about every 17 ms): a quick tap is held for a few frames so that it is never over before the game has looked.
    const held = performance.now() - this.touchedAt;
    const release = () => {
      if (this.touchId !== null) return; // a new touch began meanwhile
      this.touch = null;
      this.update();
    };
    if (held >= MIN_TOUCH_MS) release();
    else setTimeout(release, MIN_TOUCH_MS - held);
  };

  private readonly padsChanged = () => {
    this.pads = readPads();
    if (this.pads.length !== this.padCount) {
      this.padCount = this.pads.length;
      this.events.pads(this.pads.length);
    }
    // A gamepad has to be looked at (the browser does not tell us when a button goes down); only while one is connected, a frame at a time.
    if (this.pads.length && !this.polling) this.polling = requestAnimationFrame(this.poll);
  };

  private readonly poll = () => {
    this.polling = 0;
    this.pads = readPads();
    if (!this.pads.length) {
      this.padBits = 0;
      this.padsChanged();
      this.update();
      return;
    }
    this.padBits = this.pads.reduce((mask, pad) => mask | padMask(pad, this.controls), 0);
    this.checkPadHotkeys();
    this.update();
    this.polling = requestAnimationFrame(this.poll);
  };

  /** A hotkey given a gamepad button is pressed with it (once, not while it is held); Fast Forward is held, and is looked at in `update`. */
  private checkPadHotkeys() {
    for (const hotkey of HOTKEYS) {
      if (hotkey === "fastForward") continue;
      const bound = this.controls.hotkeys[hotkey].pad;
      const down = bound.length > 0 && this.pads.some((pad) => bound.some((index) => pad.buttons[index]));
      if (!down) this.padHotkeys.delete(hotkey);
      else if (!this.padHotkeys.has(hotkey)) {
        this.padHotkeys.add(hotkey);
        if (!this.suspended) this.events.hotkey(hotkey);
      }
    }
  }

  private update() {
    const mask = this.suspended ? 0 : keyMask(this.down, this.controls) | this.padBits | this.virtual;
    const touchKey = this.touch ? `${this.touch.x},${this.touch.y}` : "";
    if (mask !== this.lastMask || touchKey !== this.lastTouch) {
      this.lastMask = mask;
      this.lastTouch = touchKey;
      this.events.input(mask, this.touch);
    }
    const fast = !this.suspended && hotkeyHeld("fastForward", this.down, this.pads, this.controls);
    if (fast !== this.fastHeld) {
      this.fastHeld = fast;
      this.events.fastForward(fast);
    }
  }
}

/** The number of the next gamepad button pressed (for choosing a button in the controls window), or null if it is cancelled first. A button already held when this starts (the
 *  one that was just pressed to start it, a trigger resting a little down) is not taken: it has to be let go, then pressed. */
export function nextPadButton(cancel: AbortSignal): Promise<number | null> {
  return new Promise((resolve) => {
    let frame = 0;
    let settled = false;
    const done = (value: number | null) => {
      if (settled) return;
      settled = true;
      cancelAnimationFrame(frame);
      resolve(value);
    };
    cancel.addEventListener("abort", () => done(null), { once: true });
    const heldAtStart = new Set<string>();
    readPads().forEach((pad, padIndex) => pad.buttons.forEach((down, index) => { if (down) heldAtStart.add(`${padIndex}:${index}`); }));
    const look = () => {
      if (settled) return;
      const pads = readPads();
      for (const [padIndex, pad] of pads.entries()) {
        for (const [index, down] of pad.buttons.entries()) {
          const key = `${padIndex}:${index}`;
          if (!down) heldAtStart.delete(key);
          else if (!heldAtStart.has(key)) return done(index);
        }
      }
      frame = requestAnimationFrame(look);
    };
    look();
  });
}
