// One game running: the worker that runs it, the sound it makes, and the buttons that drive it. A new game (or a restart) is a new session with a new worker, so nothing
// of the last one can leak into it.
import type { SyncStatus } from "../lib/sync";
import type { AudioOut } from "./audioOut";
import { InputHub } from "./inputHub";
import type { Controls, Hotkey } from "./input";
import { loadProblem } from "./rom";
import { squeeze } from "./squeeze";
import type { FromWorker, OwnedMon, Stats, ToWorker, TradeTerms, TradeOffer } from "./protocol";
import type { PlateData } from "./screenPlates";
import type { Notice } from "./partnerNotice";
import type { UiButton, UiScreen } from "./ui";

export interface SessionHandlers {
  loaded(info: { title: string; code: string; tracked: boolean; together: boolean; followers: boolean; ownFollower: boolean }): void;
  failed(message: string): void;
  stats(stats: Stats): void;
  /** The game saved: the save in DeSmuME's form, and when the worker read it. */
  saved(bytes: Uint8Array, at: number): void;
  uplink(status: SyncStatus, state: string | null): void;
  /** The live line to the site, and whether the other player is playing now. */
  room(line: boolean, partnerOnline: boolean): void;
  /** The player pressed A next to the partner, or clicked their figure. */
  meet(): void;
  /** A step of a trade came down the live line from the other player. */
  tradeLine(message: Record<string, unknown>): void;
  /** What the site said of a challenge to battle (it came, was refused, was taken back, could not be made, was started). */
  battleLine(message: Record<string, unknown>): void;
  /** The game's own battle began (our menus are gone), or is over: played out (`ok`) or called off, with the game put back and why. */
  battleBegan(battle: number): void;
  battleEnded(battle: number, ok: boolean, why: string): void;
  /** A button was pressed while a menu inside the game was up. */
  uiPress(button: UiButton): void;
  /** A was pressed facing a Pokémon that follows. */
  followerTalk(who: "self" | "partner"): void;
  /** The party changed in the game (a Pokémon put in front, caught, fainted): the national numbers of it, and which follows the player. */
  party(species: number[], lead: number | null): void;
  /** A look at the partner's party ended badly (the game's own screens did not open, or something went wrong): what to tell the player. */
  lookFailed(why: string): void;
  /** Frames are being run unseen, or have just stopped being: no warning of breaking sound for a moment. */
  quiet(): void;
  /** A look ended (the player left the game's screens): the menu that asked for it may come back. */
  lookEnded(): void;
  /** Choosing what to trade, in the game's party screen: the player pressed A on a Pokémon. */
  tradePick(place: number, offer: TradeOffer | null): void;
  /** The party screen for choosing closed: with the Pokémon to offer, or none. */
  tradeChosen(offer: TradeOffer | null, why: string): void;
  hotkey(hotkey: Hotkey): void;
  fastForward(held: boolean): void;
  pads(count: number): void;
  /** The game was started from a save state (`ok`), or the state could not be used and the game must be started again without it. */
  resumed(ok: boolean): void;
}

/** A snapshot of the game, packed (see states.ts). */
export interface Snapshot {
  bytes: Uint8Array;
  /** The two screens side by side as a JPEG, when asked for. */
  picture: Blob | null;
  /** When it was taken. */
  at: number;
  /** A fingerprint of the game's own save as the snapshot holds it. */
  saveHash: string | null;
}

export class EmulatorSession {
  private readonly worker = new Worker(new URL("./core.worker.ts", import.meta.url), { type: "module" });
  private readonly hub: InputHub;
  private readonly waiting = new Map<number, (bytes: Uint8Array) => void>();
  private readonly waitingStates = new Map<number, (snapshot: Snapshot | null) => void>();
  private readonly waitingLoads = new Map<number, (result: { ok: boolean; canUndo: boolean }) => void>();
  private readonly answers = new Map<number, (value: never) => void>();
  private ticket = 0;
  private ended = false;
  private scale = 1;
  private fast = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    panel: HTMLElement,
    private readonly audio: AudioOut,
    private readonly handlers: SessionHandlers,
    controls: Controls,
  ) {
    this.hub = new InputHub(panel, canvas, {
      input: (keys, touch) => this.send({ type: "input", keys, touch }),
      hotkey: (hotkey) => handlers.hotkey(hotkey),
      fastForward: (held) => handlers.fastForward(held),
      pads: (count) => handlers.pads(count),
      topClick: (x, y) => this.send({ type: "click", x, y }),
    }, controls);
  }

  // Trading (see tradeController.ts) --------------------------------------------------

  private answered(ticket: number, value: unknown) {
    const done = this.answers.get(ticket);
    this.answers.delete(ticket);
    (done as ((value: unknown) => void) | undefined)?.(value);
  }

  private ask<T>(message: (ticket: number) => ToWorker, otherwise: T, seconds = 8): Promise<T> {
    return new Promise((resolve) => {
      const ticket = ++this.ticket;
      this.answers.set(ticket, resolve as (value: never) => void);
      this.send(message(ticket));
      setTimeout(() => { if (this.answers.delete(ticket)) resolve(otherwise); }, seconds * 1000);
    });
  }

  tradeList(): Promise<{ idle: boolean; mons: OwnedMon[] }> {
    return this.ask((ticket) => ({ type: "tradeList", ticket }), { idle: false, mons: [] });
  }

  tradeSay(step: Record<string, unknown>) {
    this.send({ type: "tradeSay", step });
  }

  // Battling the partner (see battleController.ts) ---------------------------------------

  /** Challenge the partner, or take their challenge: the worker makes this player's party and says it up the line. */
  battleOffer(what: "challenge" | "accept", battle?: number): Promise<{ ok: boolean; why: string }> {
    return this.ask((ticket) => ({ type: "battleOffer", ticket, what, battle }), { ok: false, why: "The game did not answer." });
  }

  battleSay(what: "decline" | "cancel") {
    this.send({ type: "battleSay", what });
  }

  tradeCheck(terms: TradeTerms): Promise<{ ok: boolean; why: string }> {
    return this.ask((ticket) => ({ type: "tradeCheck", ticket, ...terms }), { ok: false, why: "the game did not answer" });
  }

  tradeApply(terms: TradeTerms): Promise<{ ok: boolean; why: string; gave: string | null; got: string | null }> {
    return this.ask((ticket) => ({ type: "tradeApply", ticket, ...terms }), { ok: false, why: "the game did not answer", gave: null, got: null });
  }

  tradeRollback(): Promise<boolean> {
    return this.ask((ticket) => ({ type: "tradeRollback", ticket }), false);
  }

  tradeRelease() {
    this.send({ type: "tradeRelease" });
  }

  /** Asks the partner for their party and shows it in the game's own Pokémon screens (partyView.ts). Resolves when it is on its way or why not; a long wait for the partner's page. */
  lookAsk(): Promise<{ ok: boolean; why: string }> {
    return this.ask((ticket) => ({ type: "lookAsk", ticket }), { ok: false, why: "The game did not answer." }, 12);
  }

  lookStop() {
    this.send({ type: "lookStop" });
  }

  /** What a Pokémon that follows does now that it was talked to (a movement and a bubble; `quiet`: it says nothing, only does it). */
  followerReact(who: "self" | "partner", emote: string, motion: string, quiet: boolean) {
    this.send({ type: "followerReact", who, emote, motion, quiet });
  }

  /** What to draw on the game's own party screen and summary (the level cap, the link of each Pokémon): the page's half of screenPlates.ts. */
  setPlates(plates: PlateData) {
    this.send({ type: "plates", cap: plates.cap, links: plates.links });
  }

  /** Asks for the menu about the partner from wherever the player stands (it opens only when the game is free for it). */
  meetMenu() {
    this.send({ type: "meetMenu" });
  }

  /** What the player would offer from a place in a PC box (a Pokémon made whole as the game makes it when it is taken out), or why not. */
  tradeBoxOffer(box: number, slot: number): Promise<{ offer: TradeOffer | null; why: string }> {
    return this.ask((ticket) => ({ type: "tradeBoxOffer", ticket, box, slot }), { offer: null, why: "The game did not answer." });
  }

  /** Opens the player's party screen to choose what to trade (partyView.ts). */
  tradeChoose(): Promise<{ ok: boolean; why: string }> {
    return this.ask((ticket) => ({ type: "tradeChoose", ticket }), { ok: false, why: "The game did not answer." });
  }

  tradeAnswer(choice: "summary" | "trade" | "cancel", place: number) {
    this.send({ type: "tradeAnswer", choice, place });
  }

  /** The partner's offered Pokémon in the game's own summary screen. */
  tradeShow(party: string): Promise<{ ok: boolean; why: string }> {
    return this.ask((ticket) => ({ type: "tradeShow", ticket, party }), { ok: false, why: "The game did not answer." });
  }

  /** The game's own trade animation and evolution; resolves when it is over (the evolution and new moves wait for the player, so it can take minutes). */
  tradeScene(): Promise<{ ok: boolean; why: string; species: number | null; changed: boolean }> {
    return this.ask((ticket) => ({ type: "tradeScene", ticket }), { ok: false, why: "The game did not answer.", species: null, changed: false }, 900);
  }

  tradeSave(): Promise<{ ok: boolean; why: string }> {
    return this.ask((ticket) => ({ type: "tradeSave", ticket }), { ok: false, why: "The game did not answer." }, 120);
  }

  private send(message: ToWorker, transfer: Transferable[] = []) {
    if (!this.ended) this.worker.postMessage(message, transfer);
  }

  /** Starts the game. `rom` is handed to the worker (it cannot be used here afterwards). `player` is who to upload the game's progress for (null: nobody). */
  async start(rom: ArrayBuffer, save: Uint8Array | null, player: string | null, state: Uint8Array | null = null, roomUrl: string | null = null) {
    const sound = await this.audio.start();
    const offscreen = this.canvas.transferControlToOffscreen();
    this.worker.onmessage = ({ data }: MessageEvent<FromWorker>) => this.heard(data, rom, save, state);
    this.worker.onerror = () => this.handlers.failed("The game stopped unexpectedly. Start it again.");
    this.send({ type: "init", canvas: offscreen, audioPort: sound?.port ?? null, sampleRate: sound?.sampleRate ?? 48000, player, coreUrl: new URL("/emulator/nds.js", location.href).href, roomUrl },
      sound ? [offscreen, sound.port] : [offscreen]);
    this.hub.start();
  }

  private heard(message: FromWorker, rom: ArrayBuffer, save: Uint8Array | null, state: Uint8Array | null) {
    switch (message.type) {
      case "ready": this.send({ type: "load", rom, save, state }, [rom]); break;
      case "loaded": this.handlers.loaded(message); break;
      case "failed": this.handlers.failed(message.code === -1 ? "The game stopped unexpectedly. Start it again." : loadProblem(message.code)); break;
      case "stats": this.handlers.stats(message.stats); break;
      case "save": this.handlers.saved(message.bytes, message.at); break;
      case "savedCopy": this.waiting.get(message.ticket)?.(message.bytes); this.waiting.delete(message.ticket); break;
      case "uplink": this.handlers.uplink(message.status, message.state); break;
      case "room": this.handlers.room(message.line, message.partnerOnline); break;
      case "meet": this.handlers.meet(); break;
      case "tradeLine": this.handlers.tradeLine(message.message); break;
      case "battleLine": this.handlers.battleLine(message.message); break;
      case "battleOffered": this.answered(message.ticket, { ok: message.ok, why: message.why }); break;
      case "battleBegan": this.handlers.battleBegan(message.battle); break;
      case "battleEnded": this.handlers.battleEnded(message.battle, message.ok, message.why); break;
      case "uiPress": this.handlers.uiPress(message.button); break;
      case "followerTalk": this.handlers.followerTalk(message.who); break;
      case "party": this.handlers.party(message.species, message.lead); break;
      case "tradeOwned": this.answered(message.ticket, { idle: message.idle, mons: message.mons }); break;
      case "tradeChecked": this.answered(message.ticket, { ok: message.ok, why: message.why }); break;
      case "lookAsked": this.answered(message.ticket, { ok: message.ok, why: message.why }); break;
      case "lookEnded":
        if (!message.ok) this.handlers.lookFailed(message.why);
        else this.handlers.lookEnded();
        break;
      case "tradeChoosing": this.answered(message.ticket, { ok: message.ok, why: message.why }); break;
      case "tradeBoxOffered": this.answered(message.ticket, { offer: message.offer, why: message.why }); break;
      case "tradePick": this.handlers.tradePick(message.place, message.offer); break;
      case "tradeChosen": this.handlers.tradeChosen(message.offer, message.ok ? "" : message.why); break;
      case "tradeSceneDone": this.answered(message.ticket, { ok: message.ok, why: message.why, species: message.species, changed: message.changed }); break;
      case "tradeSaved": this.answered(message.ticket, { ok: message.ok, why: message.why }); break;
      case "quiet": this.handlers.quiet(); break;
      case "tradeApplied": this.answered(message.ticket, { ok: message.ok, why: message.why, gave: message.gave, got: message.got }); break;
      case "tradeRolledBack": this.answered(message.ticket, message.ok); break;
      case "state": {
        const done = this.waitingStates.get(message.ticket);
        this.waitingStates.delete(message.ticket);
        if (!done) break;
        if (!message.bytes) { done(null); break; }
        // The game has gone on already; the snapshot is squeezed on another thread (squeeze.ts) and the answer comes when it is.
        const { picture, at, saveHash } = message;
        void squeeze(message.bytes).then((bytes) => done(bytes ? { bytes, picture, at, saveHash } : null));
        break;
      }
      case "stateLoaded": {
        if (message.ticket === 0) { this.handlers.resumed(message.ok); break; }
        const done = this.waitingLoads.get(message.ticket);
        this.waitingLoads.delete(message.ticket);
        done?.({ ok: message.ok, canUndo: message.canUndo });
        break;
      }
    }
  }

  /** A snapshot of the game as it is now; null when it could not be made. */
  saveState(picture: boolean): Promise<Snapshot | null> {
    return new Promise((resolve) => {
      const ticket = ++this.ticket;
      this.waitingStates.set(ticket, resolve);
      this.send({ type: "saveState", ticket, picture });
      setTimeout(() => { if (this.waitingStates.delete(ticket)) resolve(null); }, 8000);
    });
  }

  /** Puts the game back as a snapshot was. `canUndo`: what it was can be had back with `undoLoad`. */
  loadState(bytes: Uint8Array): Promise<{ ok: boolean; canUndo: boolean }> {
    return this.answer((ticket) => this.send({ type: "loadState", ticket, bytes }));
  }

  undoLoad(): Promise<{ ok: boolean; canUndo: boolean }> {
    return this.answer((ticket) => this.send({ type: "undoLoad", ticket }));
  }

  private answer(ask: (ticket: number) => void): Promise<{ ok: boolean; canUndo: boolean }> {
    return new Promise((resolve) => {
      const ticket = ++this.ticket;
      this.waitingLoads.set(ticket, resolve);
      ask(ticket);
      setTimeout(() => { if (this.waitingLoads.delete(ticket)) resolve({ ok: false, canUndo: false }); }, 8000);
    });
  }

  /** The save as it is now. */
  takeSave(): Promise<Uint8Array | null> {
    return new Promise((resolve) => {
      const ticket = ++this.ticket;
      this.waiting.set(ticket, resolve);
      this.send({ type: "takeSave", ticket });
      setTimeout(() => {
        if (this.waiting.delete(ticket)) resolve(null);
      }, 3000);
    });
  }

  setControls(controls: Controls) {
    this.hub.setControls(controls);
  }

  setVirtual(mask: number) {
    this.hub.setVirtual(mask);
  }

  /** A window is open over the game: it gets no buttons and the hotkeys are quiet. */
  setSuspended(suspended: boolean) {
    this.hub.setSuspended(suspended);
  }

  /** Normal speed is 1; `fast` runs as fast as the computer can. */
  setSpeed(scale: number, fast: boolean) {
    this.scale = scale;
    this.fast = fast;
    this.send({ type: "speed", scale, fast });
    this.audio.setSpeed(scale, fast);
  }

  /** Where the other player is (see `partner` in protocol.ts). */
  setPartner(partner: Extract<ToWorker, { type: "partner" }>["partner"]) {
    this.send({ type: "partner", partner });
  }

  /** The Pokémon that follow the players (see `followers` in protocol.ts). */
  setFollowers(shown: boolean, self: number | null, partner: number | null) {
    this.send({ type: "followers", shown, self, partner });
  }

  /** Shows a menu inside the game (null: takes it away). */
  setUi(screen: UiScreen | null) {
    this.send({ type: "ui", screen });
  }

  /** Tells the game that the partner is waiting on the player (null: nothing is). */
  setNotice(notice: Notice | null) {
    this.send({ type: "notice", notice });
  }

  /** The picture of a Pokémon that follows (it is handed over, so it cannot be used again here). */
  sendFollowerArt(species: number, bitmap: ImageBitmap) {
    this.send({ type: "followerArt", species, bitmap }, [bitmap]);
  }

  /** Whether the page can be seen (see `shown` in protocol.ts). */
  setShown(shown: boolean) {
    this.send({ type: "shown", shown });
  }

  /** How many times the game's own size the picture is drawn at (see the protocol). */
  setResolution(factor: number) {
    this.send({ type: "resolution", factor });
  }

  setPaused(paused: boolean) {
    this.send({ type: "pause", paused });
    if (!paused) this.audio.setSpeed(this.scale, this.fast);
  }

  destroy() {
    this.hub.stop();
    this.send({ type: "stop" });
    this.ended = true;
    // The worker closes itself when told to stop; this is for one that did not hear.
    setTimeout(() => this.worker.terminate(), 500);
  }
}
