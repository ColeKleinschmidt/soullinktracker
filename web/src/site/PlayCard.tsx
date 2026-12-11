// The first way to connect a game: play it in the browser. Nothing to install; the game player sits in the column on the right (emulator/EmulatorPanel.tsx).
import { OPEN_PLAY } from "../preview/emu";
import { Button } from "../preview/parts";
import type { TrackerState } from "../types";

export function PlayCard({ tracker }: { tracker: Pick<TrackerState, "status" | "via"> | null }) {
  const playing = tracker?.via === "emulator" && tracker.status === "ok";
  return (
    <section className="overflow-hidden rounded-xl border-2 border-line bg-white/90">
      <div className="nav-title px-3 py-1.5">Play in your browser</div>
      <div className="flex flex-wrap items-center gap-3 p-3">
        <p className="min-w-[16rem] flex-1">
          {playing
            ? "You're playing in your browser, and your game is connected."
            : "Choose your own copy of the game and play it right here, with the tracker beside it. Nothing to download or install, on Windows, Mac or Linux."}
        </p>
        <Button variant="primary" onClick={() => window.dispatchEvent(new Event(OPEN_PLAY))}>{playing ? "Open the game" : "Play here"}</Button>
      </div>
    </section>
  );
}
