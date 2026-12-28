// What a game's table says about a battle with the partner (tools/data/reader_<game>.json, block `battle`): the game's own "a trainer wants to battle" task and the first bytes of it (nothing
// is run unless they are exactly there), the link battle's client functions, and where the data the battle is given and the battle itself keep what we need. Addresses and offsets are
// hex text, as in the table's other address blocks; the small numbers (the intro effect, the music, a page of the save) are plain JSON numbers. A block with a part missing or of the
// wrong kind is refused as a whole (`SpecError`): battling is then off for that game.
import { SpecError, obj, optional, type Obj } from "./specParse";

export interface BattleSpec {
  encounterTask: number;
  encounterSignature: Uint8Array;
  /** The battle type word. Its FRONTIER bit (0x80) is an invariant: see the table's `_about`. */
  battleType: number;
  introEffect: number;
  music: number;
  background: number;
  terrain: number;
  /** The link battle's six client functions (the menus: command, move, target, bag, party, yes or no), and the first bytes of each, checked once the battle's code is in memory. */
  linkClients: { address: number; signature: Uint8Array }[];
  /** Which pages of the save the battle is given copies of, and at most how many bytes of each. */
  pages: { player: number; party: number; bag: number; pokedex: number; records: number };
  copyBytes: { bag: number; pokedex: number; records: number };
  /** The Options word's bits for fast text and the battle scene off: `(word & ~mask) | value`. */
  fastOptions: { mask: number; value: number };
  /** Where each thing is in the data the battle is given (the game's FieldBattleDTO). */
  dto: Record<"battleType" | "parties" | "result" | "trainerIds" | "trainers" | "trainerInfo" | "bag" | "bagCursor" | "pokedex" | "chatot" | "options" | "capture" | "records" | "background" | "terrain" | "visitedHall" | "metBebe" | "seed" | "subscreen", number>;
  /** A trainer's record in it (what the battle says of each side): its size, the party count, the name, the sentences for winning and losing, and the id (in the DTO's second trainer id) that makes the game use them. */
  trainer: { size: number; partyCount: number; name: number; win: number; lose: number; sentenceType: number; sentenceWords: number[]; id: number };
  /** The game's party record: the header before the Pokémon, the size of one, the size of a whole one, and one trainer's Chatot cry. */
  party: { header: number; slotBytes: number; stride: number; chatotBytes: number };
  /** The running battle (the game's BattleSystem), its message rings and indices (read, write, end: three words) and the random state. */
  system: { battleType: number; context: number; battlers: number; serverRing: number; clientRing: number; ringBytes: number; serverIndices: number; clientIndices: number; random: number; seed: number };
  /** A battler: where its six client functions are, its side of the screen (0 ours, 1 theirs) and its boot state. */
  battler: { funcs: number; funcCount: number; type: number; boot: number };
  /** In the battle's context: each battler's hit points now and at most, and the distance from one battler's to the next. */
  hp: { current: number; max: number; stride: number };
  /** The numbers the server's messages to a client begin with (the menu to show), and the words a client answers with. */
  asks: { selectCommand: number; selectMove: number; selectTarget: number; bag: number; party: number; yesNo: number; fight: number; switch: number; moves: number; cancel: number };
}

const hexOf = (from: Obj, key: string, where: string): number => {
  const value = from[key];
  if (typeof value !== "string" || !/^(0x)?[0-9a-fA-F]+$/.test(value)) throw new SpecError(`${where}.${key} is not hex text`);
  return Number.parseInt(value, 16);
};
const numOf = (from: Obj, key: string, where: string): number => {
  const value = from[key];
  if (typeof value !== "number" || !Number.isFinite(value)) throw new SpecError(`${where}.${key} is not a number`);
  return value;
};
const bytesOf = (from: Obj, key: string, where: string, length: number): Uint8Array => {
  const value = from[key];
  if (typeof value !== "string" || value.length !== length * 2 || !/^[0-9a-fA-F]+$/.test(value)) throw new SpecError(`${where}.${key} is not ${length} bytes of hex`);
  return Uint8Array.from(value.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));
};
const hexList = (from: Obj, key: string, where: string): string[] => {
  const value = from[key];
  if (!Array.isArray(value) || value.some((one) => typeof one !== "string")) throw new SpecError(`${where}.${key} is not a list of text`);
  return value as string[];
};

/** The battle block of a table, or null when the game's table has none or it is incomplete (battling is off for it). */
export function parseBattle(data: unknown): BattleSpec | null {
  return optional(() => {
    const from = obj(data, "battle");
    const clients = hexList(from, "link_clients", "battle");
    const signatures = hexList(from, "link_signatures", "battle");
    if (clients.length !== 6 || signatures.length !== 6) throw new SpecError("battle.link_clients is not six functions");
    const pages = obj(from.pages, "battle.pages");
    const copy = obj(from.copy_bytes, "battle.copy_bytes");
    const fast = obj(from.fast_options, "battle.fast_options");
    const dto = obj(from.dto, "battle.dto");
    const trainer = obj(from.trainer, "battle.trainer");
    const party = obj(from.party, "battle.party");
    const system = obj(from.system, "battle.system");
    const battler = obj(from.battler, "battle.battler");
    const hp = obj(from.hp, "battle.hp");
    const asks = obj(from.asks, "battle.asks");
    const words = hexList(trainer, "sentence_words", "battle.trainer").map((one) => Number.parseInt(one, 16));
    if (words.length !== 2 || words.some((one) => !Number.isFinite(one))) throw new SpecError("battle.trainer.sentence_words is not two offsets");
    return {
      encounterTask: hexOf(from, "encounter_task", "battle"),
      encounterSignature: bytesOf(from, "encounter_signature", "battle", 16),
      battleType: hexOf(from, "battle_type", "battle"),
      introEffect: numOf(from, "intro_effect", "battle"),
      music: numOf(from, "music", "battle"),
      background: numOf(from, "background", "battle"),
      terrain: numOf(from, "terrain", "battle"),
      linkClients: clients.map((address, i) => ({ address: Number.parseInt(address, 16), signature: bytesOf({ one: signatures[i] }, "one", `battle.link_signatures[${i}]`, 16) })),
      pages: { player: numOf(pages, "player", "battle.pages"), party: numOf(pages, "party", "battle.pages"), bag: numOf(pages, "bag", "battle.pages"), pokedex: numOf(pages, "pokedex", "battle.pages"), records: numOf(pages, "records", "battle.pages") },
      copyBytes: { bag: hexOf(copy, "bag", "battle.copy_bytes"), pokedex: hexOf(copy, "pokedex", "battle.copy_bytes"), records: hexOf(copy, "records", "battle.copy_bytes") },
      fastOptions: { mask: hexOf(fast, "mask", "battle.fast_options"), value: hexOf(fast, "value", "battle.fast_options") },
      dto: {
        battleType: hexOf(dto, "battle_type", "battle.dto"), parties: hexOf(dto, "parties", "battle.dto"), result: hexOf(dto, "result", "battle.dto"), trainerIds: hexOf(dto, "trainer_ids", "battle.dto"),
        trainers: hexOf(dto, "trainers", "battle.dto"), trainerInfo: hexOf(dto, "trainer_info", "battle.dto"), bag: hexOf(dto, "bag", "battle.dto"), bagCursor: hexOf(dto, "bag_cursor", "battle.dto"),
        pokedex: hexOf(dto, "pokedex", "battle.dto"), chatot: hexOf(dto, "chatot", "battle.dto"), options: hexOf(dto, "options", "battle.dto"), capture: hexOf(dto, "capture", "battle.dto"),
        records: hexOf(dto, "records", "battle.dto"), background: hexOf(dto, "background", "battle.dto"), terrain: hexOf(dto, "terrain", "battle.dto"), visitedHall: hexOf(dto, "visited_hall", "battle.dto"),
        metBebe: hexOf(dto, "met_bebe", "battle.dto"), seed: hexOf(dto, "seed", "battle.dto"), subscreen: hexOf(dto, "subscreen", "battle.dto"),
      },
      trainer: {
        size: hexOf(trainer, "size", "battle.trainer"), partyCount: hexOf(trainer, "party_count", "battle.trainer"), name: hexOf(trainer, "name", "battle.trainer"), win: hexOf(trainer, "win", "battle.trainer"),
        lose: hexOf(trainer, "lose", "battle.trainer"), sentenceType: numOf(trainer, "sentence_type", "battle.trainer"), sentenceWords: words, id: numOf(trainer, "id", "battle.trainer"),
      },
      party: { header: hexOf(party, "header", "battle.party"), slotBytes: hexOf(party, "slot_bytes", "battle.party"), stride: hexOf(party, "stride", "battle.party"), chatotBytes: hexOf(party, "chatot_bytes", "battle.party") },
      system: {
        battleType: hexOf(system, "battle_type", "battle.system"), context: hexOf(system, "context", "battle.system"), battlers: hexOf(system, "battlers", "battle.system"), serverRing: hexOf(system, "server_ring", "battle.system"),
        clientRing: hexOf(system, "client_ring", "battle.system"), ringBytes: hexOf(system, "ring_bytes", "battle.system"), serverIndices: hexOf(system, "server_indices", "battle.system"),
        clientIndices: hexOf(system, "client_indices", "battle.system"), random: hexOf(system, "random", "battle.system"), seed: hexOf(system, "seed", "battle.system"),
      },
      battler: { funcs: hexOf(battler, "funcs", "battle.battler"), funcCount: numOf(battler, "func_count", "battle.battler"), type: hexOf(battler, "type", "battle.battler"), boot: hexOf(battler, "boot", "battle.battler") },
      hp: { current: hexOf(hp, "current", "battle.hp"), max: hexOf(hp, "max", "battle.hp"), stride: hexOf(hp, "stride", "battle.hp") },
      asks: {
        selectCommand: numOf(asks, "select_command", "battle.asks"), selectMove: numOf(asks, "select_move", "battle.asks"), selectTarget: numOf(asks, "select_target", "battle.asks"), bag: numOf(asks, "bag", "battle.asks"),
        party: numOf(asks, "party", "battle.asks"), yesNo: numOf(asks, "yes_no", "battle.asks"), fight: numOf(asks, "fight", "battle.asks"), switch: numOf(asks, "switch", "battle.asks"),
        moves: numOf(asks, "moves", "battle.asks"), cancel: numOf(asks, "cancel", "battle.asks"),
      },
    } satisfies BattleSpec;
  });
}
