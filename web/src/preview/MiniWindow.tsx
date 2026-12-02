// A mock of the small window that would float over the game.
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { Pokemon } from "../types";
import { PARTNER } from "./data";
import { Fit, headerHeight } from "./Fit";
import { Icon } from "./icons";
import { Gender, Health, PetName, Pokeball, usePreview } from "./parts";
import { Peek, PetSprite } from "./pokemon";
import { isDown, moodOf, partyBonds } from "./store";

const WIDTH = 544;

const MARGIN = 8;
const STEP = 24;
const SAVED_AT = "soul-link-preview-mini-window";

interface Spot { x: number; y: number }

const savedSpot = (): Spot | null => {
  try {
    const spot = JSON.parse(localStorage.getItem(SAVED_AT) ?? "null");
    return typeof spot?.x === "number" && typeof spot?.y === "number" ? spot : null;
  } catch {
    return null;
  }
};

/** Lets a window be dragged, or moved with the arrow keys, and stay on screen. */
function useMovable() {
  const ref = useRef<HTMLElement>(null);
  // Until it is first moved it sits in the bottom right corner.
  const [spot, setSpot] = useState<Spot | null>(savedSpot);
  const grab = useRef<Spot | null>(null);
  const moveTo = (x: number, y: number) => {
    const box = ref.current!.getBoundingClientRect();
    const within = (value: number, most: number) => Math.max(MARGIN, Math.min(value, most - MARGIN));
    const next = {
      x: within(x, document.documentElement.clientWidth - box.width),
      y: within(y, window.innerHeight - box.height),
    };
    setSpot(next);
    localStorage.setItem(SAVED_AT, JSON.stringify(next));
  };
  // Bring it back if the window got smaller than where it was left.
  useEffect(() => {
    const keepOnScreen = () => {
      const box = ref.current!.getBoundingClientRect();
      if (savedSpot()) moveTo(box.left, box.top);
    };
    const timer = setTimeout(keepOnScreen, 100);
    window.addEventListener("resize", keepOnScreen);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("resize", keepOnScreen);
    };
  }, []);
  const handle = {
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if ((event.target as Element).closest("button")) return;
      const box = ref.current!.getBoundingClientRect();
      grab.current = { x: event.clientX - box.left, y: event.clientY - box.top };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove: (event: PointerEvent) => {
      if (grab.current) moveTo(event.clientX - grab.current.x, event.clientY - grab.current.y);
    },
    onPointerUp: () => { grab.current = null; },
    onPointerCancel: () => { grab.current = null; },
    onKeyDown: (event: KeyboardEvent) => {
      const by: Record<string, [number, number]> = {
        ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, -STEP], ArrowDown: [0, STEP],
      };
      if (!by[event.key]) return;
      event.preventDefault();
      const box = ref.current!.getBoundingClientRect();
      moveTo(box.left + by[event.key][0], box.top + by[event.key][1]);
    },
  };
  const style = spot ? { left: spot.x, top: spot.y } : { right: 16, bottom: 16 };
  return { ref, style, handle };
}

/** One half of a pair, drawn like a small party slot. */
function Half({ mon, align }: { mon: Pokemon; align: "start" | "end" }) {
  const { motion } = usePreview();
  const inParty = mon.location === "party";
  return (
    <Peek mon={mon} align={align}>
      <span className={`slot flex h-full items-center gap-1.5 px-1.5 py-1 ${isDown(mon) ? "slot-fainted" : ""} ${inParty ? "" : "border-dashed! brightness-75 saturate-50"}`}>
        <PetSprite mon={mon} className="size-12" itemClass="size-5" animate={motion && inParty && !isDown(mon)} />
        <span className="min-w-0 flex-1 space-y-0.5">
          <span className="flex items-center gap-1.5"><PetName mon={mon} /><Gender mon={mon} /></span>
          <span className="flex justify-between gap-1">
            <span>Lv{mon.level}</span>
            {!inParty && <span className="text-[#ffe27a]">{mon.box ? `Box ${mon.box}` : "Away"}</span>}
          </span>
          <span className="block rounded-md bg-white px-1.5 py-0.5 text-ink [text-shadow:none]"><Health mon={mon} /></span>
        </span>
      </span>
    </Peek>
  );
}

export function MiniWindow({ onClose }: { onClose: () => void }) {
  const { state, openBond } = usePreview();
  const { ref, style, handle } = useMovable();
  return (
    <aside ref={ref} style={style} aria-label="Mini window preview" className="fixed z-30">
      <Fit width={WIDTH} spaceX={() => window.innerWidth - 32}
        spaceY={() => window.innerHeight - headerHeight() - 32}>
      <div className="panel overflow-hidden">
      <div {...handle} tabIndex={0} role="group" aria-label="Move the mini window: drag, or use the arrow keys"
        className="title-bar cursor-grab touch-none select-none justify-between py-1! pr-2! active:cursor-grabbing">
        <span className="flex items-center gap-2"><Pokeball className="size-4" />Linked party</span>
        <span aria-hidden className="ml-auto mr-2 opacity-80">:: drag ::</span>
        <button type="button" aria-label="Close mini window" onClick={onClose}
          className="grid size-7 place-items-center rounded-md border-2 border-ink bg-white text-ink">
          <Icon name="close" className="size-3.5" />
        </button>
      </div>
      <div className="party-screen m-2 space-y-1.5 p-2">
        <div className="on-color grid grid-cols-[minmax(0,1fr)_2rem_minmax(0,1fr)] text-center">
          <span>You</span><span /><span>{PARTNER}</span>
        </div>
        <ul className="space-y-1 p-0.5">
          {[...partyBonds(state), ...state.bonds.filter((bond) => bond.fallen
            && [bond.mine, bond.theirs].some((key) => state.mons[key].location === "party"))].map((bond) => {
            const mine = state.mons[bond.mine];
            const theirs = state.mons[bond.theirs];
            const apart = moodOf(state, bond) === "apart";
            const broken = !!bond.fallen;
            return (
              <li key={bond.id} className="grid grid-cols-[minmax(0,1fr)_2rem_minmax(0,1fr)] items-stretch">
                <Half mon={mine} align="start" />
                <button type="button" onClick={() => openBond(bond.id)}
                  aria-label={`${mine.nickname} and ${theirs.nickname}${apart ? ", split" : ""}, details`}
                  className="relative grid place-items-center">
                  {broken
                    // Two stubs with a gap: the link is broken.
                    ? <span aria-hidden className="absolute inset-x-0 top-1/2 h-1 bg-[linear-gradient(90deg,#8a8f9e_42%,transparent_42%_58%,#8a8f9e_58%)]" />
                    : <span aria-hidden className={`absolute inset-x-0 top-1/2 border-t-4 border-dotted ${apart ? "border-[#ffd23f]" : "border-[#7ff5df]"}`} />}
                  {!broken && (
                    <span className={`relative grid size-6 place-items-center rounded-full border-2 border-[#10203a] text-ink ${apart ? "bg-[#ffd23f]" : "bg-[#7ff5df]"}`}>
                      <Icon name={apart ? "alert" : "link"} className="size-3.5" />
                    </span>
                  )}
                </button>
                <Half mon={theirs} align="end" />
              </li>
            );
          })}
        </ul>
      </div>
      </div>
      </Fit>
    </aside>
  );
}
