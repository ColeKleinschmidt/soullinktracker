// An item's page, as a window over whatever screen asked for it: what it does and costs, where it is sold, where it lies in the world,
// which Pokémon hold it and which evolve with it. All from the game's own data (the pack), so a ROM hack's shops, prices and words show.
// It opens from the Items tab and, with a single item named, the Items tab opens it by itself.
import { useMemo } from "react";
import { Dialog } from "../components/ui";
import { ItemIcon } from "../components/PokemonVisuals";
import { spriteUrl } from "../lib/sprites";
import { AreaPlate } from "./AreaPlate";
import { Icon } from "./icons";
import { ITEM_KIND_ONE, itemLook, kindOfItem } from "./mapItems";
import { type MapPack, useMapPack } from "./mapPack";
import { Button, usePreview } from "./parts";
import { Block, WhereBlocks, useWhere } from "./ItemWhere";
import { evolutionPill } from "./Pokedex";
import { machineLabel } from "./MoveSheet";
import { wildPicture } from "./wildMon";

export function ItemSheet({ item, pack, onClose }: { item: number; pack: MapPack; onClose: () => void }) {
  const { openSpecies, openMove, openArea } = usePreview();
  const dex = pack.dex!;
  const { name, picture } = itemLook(pack, item);
  const info = dex.itemInfo?.[String(item)];
  const kind = kindOfItem(item);

  const holders = useMemo(() => Object.entries(dex.species).flatMap(([number, one]) => {
    const [first, second] = one.items;
    if (first !== item && second !== item) return [];
    // Two slots with the same item mean it is always held; otherwise the first is held half the time and the second a twentieth.
    return [{ id: Number(number), name: one.name, chance: first === second ? 100 : first === item ? 50 : 5 }];
  }).sort((a, b) => b.chance - a.chance || a.id - b.id), [dex, item]);

  const evolvers = useMemo(() => Object.entries(dex.species).flatMap(([number, one]) => one.evolves.flatMap(([method, param, target]) => {
    const pill = evolutionPill(dex, method, param);
    return pill.item && param === item ? [{ from: Number(number), to: target, how: pill.text }] : [];
  })), [dex, item]);

  // A TM or HM teaches a move: its name, and how many Pokémon can learn it.
  const machine = item >= 328 && item <= 419 ? item - 327 : item >= 420 && item <= 427 ? item - 420 + 93 : 0;
  const taught = machine ? dex.machines[machine - 1] : 0;
  const learners = useMemo(() => machine ? Object.values(dex.species).filter((one) => one.machines.includes(machine)).length : 0, [dex, machine]);

  // The Pokémon people trade you come holding what the game says (an NPC's Abra holds an Oran Berry): a way to get the item.
  const traded = useMemo(() => pack.areas.flatMap((area) => (area.special ?? []).filter((one) => one.kind === "Trade" && one.held === item)
    .map((one) => ({ area: area.name, species: one.species }))), [pack, item]);

  const where = useWhere(pack, item);
  const { shops, lying } = where;
  // What it costs: the item's price where money buys it, else what the prize counter asks in coins or Battle Points, else nothing ("---").
  const prize = shops.find((one) => !one.money);
  const costText = shops.some((one) => one.money) && info?.[1] ? `₽${info[1].toLocaleString()}` : prize ? prize.note : "---";
  // Why nobody can get it, when that is known (an event that ended, a story item).
  const whyNot = pack.noSource?.[String(item)];
  // How to get it where the game's data says nothing (the Underground, the Berry Master): Bulbapedia's words, from the pack.
  const ways = pack.itemWays?.[String(item)];
  return (
    <Dialog label={name} onClose={onClose}
      className="m-auto max-h-none w-[min(44rem,calc(100vw-1.5rem))] max-w-none overflow-hidden rounded-2xl border-[3px]! border-ink! bg-surface! text-ink!">
      <div className="no-scrollbar relative max-h-[calc(100dvh-2.5rem)] overflow-y-auto">
        <div className="pointer-events-none sticky top-0 z-10 h-0">
          <span className="pointer-events-auto absolute right-2 top-2"><Button variant="quiet" aria-label="Close" onClick={onClose}><Icon name="close" /></Button></span>
        </div>
        <div className="space-y-4 px-4 py-[15px]">
          <div className="flex items-center gap-3 pr-10">
            <ItemIcon name={picture} className="size-14 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-3xl leading-tight">{name}</h2>
              <p className="text-muted">{ITEM_KIND_ONE[kind]}{` · costs ${costText}`}{info?.[1] ? `, sells for ₽${Math.floor(info[1] / 2).toLocaleString()}` : ""}</p>
            </div>
          </div>
          {info?.[0] && <p className="text-lg leading-snug">{info[0]}</p>}
          {whyNot && <p className="rounded-lg border-2 border-[#e0a800] bg-warn-soft px-2 py-1">{whyNot}</p>}
          {taught > 0 && dex.moves[String(taught)] && (
            <p className="flex flex-wrap items-center gap-2">
              <span className="rounded-lg border-2 border-line bg-white px-2 py-0.5">{machineLabel(machine)}</span>
              <span className="text-muted">teaches</span>
              <button type="button" onClick={() => { onClose(); openMove(taught); }} title={`Open ${dex.moves[String(taught)][0]}`}
                className="rounded-md px-1 text-[#2a4fa3] underline decoration-dotted decoration-2 underline-offset-4 hover:bg-[#2a4fa3]/10">{dex.moves[String(taught)][0]}</button>
              <span className="text-muted">to {learners} Pokémon</span>
            </p>
          )}

          <WhereBlocks search={dex.items[String(item)] ?? name} where={where} onClose={onClose} />

          {ways && (
            <Block title="How to get it">
              <p className="rounded-lg border-2 border-line bg-white px-2 py-1">{ways}</p>
              <p className="text-muted">The game's own data does not say where: this is from Bulbapedia.</p>
            </Block>
          )}

          {holders.length > 0 && (
            <Block title="Held by wild Pokémon" count={holders.length}>
              <ul className="grid gap-1 sm:grid-cols-2">
                {holders.map((one) => (
                  <li key={one.id}>
                    <button type="button" onClick={() => { onClose(); openSpecies({ species: one.id }); }}
                      className="flex w-full items-center gap-1 rounded-lg border-2 border-line bg-white py-0.5 pl-0.5 pr-2 text-left hover:border-ink">
                      <img src={spriteUrl(wildPicture(one.id))} alt="" loading="lazy" className="sprite size-8 shrink-0" />
                      <span className="min-w-0 flex-1 truncate">{one.name}</span>
                      <span className="shrink-0 text-muted">{one.chance}%</span>
                    </button>
                  </li>
                ))}
              </ul>
            </Block>
          )}

          {traded.length > 0 && (
            <Block title="Held by a Pokémon you trade for" count={traded.length}>
              <ul className="space-y-1">
                {traded.map((one) => (
                  <li key={`${one.area}-${one.species}`} className="flex items-center gap-2 rounded-lg border-2 border-line bg-white px-1 py-0.5">
                    <button type="button" onClick={() => { onClose(); openSpecies({ species: one.species }); }} className="flex items-center gap-1 rounded-md pr-1 hover:bg-raised">
                      <img src={spriteUrl(wildPicture(one.species))} alt="" loading="lazy" className="sprite size-8 shrink-0" />{dex.species[String(one.species)]?.name}
                    </button>
                    <span className="ml-auto flex w-48 shrink-0 max-sm:w-40"><AreaPlate name={one.area} small slim fill onOpen={() => { onClose(); openArea(one.area); }} /></span>
                  </li>
                ))}
              </ul>
            </Block>
          )}

          {evolvers.length > 0 && (
            <Block title="Evolves with it" count={evolvers.length}>
              <ul className="space-y-1">
                {evolvers.map((one) => (
                  <li key={`${one.from}-${one.to}`} className="flex items-center gap-2 rounded-lg border-2 border-line bg-white px-1 py-0.5">
                    {[one.from, one.to].map((id, index) => (
                      <span key={id} className="contents">
                        {index === 1 && <Icon name="right" className="size-4 shrink-0 text-muted" />}
                        <button type="button" onClick={() => { onClose(); openSpecies({ species: id }); }}
                          className="flex items-center gap-1 rounded-md pr-1 hover:bg-raised">
                          <img src={spriteUrl(wildPicture(id))} alt="" loading="lazy" className="sprite size-8 shrink-0" />{dex.species[String(id)]?.name}
                        </button>
                      </span>
                    ))}
                    <span className="ml-auto text-muted">{one.how}</span>
                  </li>
                ))}
              </ul>
            </Block>
          )}

          {!shops.length && !lying.length && !holders.length && !traded.length && !evolvers.length && !taught && !whyNot && !ways && (
            <p className="text-muted">Nothing in this game's data says where this item can be had.</p>
          )}
        </div>
      </div>
    </Dialog>
  );
}

/** The open item's window: waits for the game's data, then shows the item. */
export function ItemModal({ item, onClose }: { item: number; onClose: () => void }) {
  const { state } = usePreview();
  const { map } = useMapPack(state.game);
  return map?.pack.dex ? <ItemSheet item={item} pack={map.pack} onClose={onClose} /> : null;
}
