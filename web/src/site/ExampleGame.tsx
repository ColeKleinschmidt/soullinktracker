// Where the game goes on the Home page of the example run. Nobody is signed in there, so there is no game to play: this card stands in for the game's place, with the words the real
// one has before a game is chosen, and the way in. It makes the example's bar and Home page the same as a real run's (the owner, 2026-12-31: "the nuzlocke tab has no play tab?").
import { DiscordMark } from "./DiscordMark";

export function ExampleGame({ signedIn = false }: { /** Someone signed in is looking (from the run setup): no sign-in to offer. */ signedIn?: boolean }) {
  return (
    <section aria-label="Play the game" className="emu-panel panel relative flex flex-col" style={{ width: 380, maxWidth: "100%" }}>
      <div className="nav-title flex items-center gap-2 rounded-t-[0.6rem] px-3 py-1.5"><span className="min-w-0 flex-1 truncate">Play</span></div>
      <div className="flex h-full flex-col items-center gap-2 p-1">
        <div className="grid w-full gap-3 rounded-xl border-2 border-dashed border-line bg-white/60 p-3">
          <p>Play your Nintendo DS game here. Nothing to install.</p>
          {!signedIn && (
            <div className="flex flex-wrap items-center gap-2">
              <a href="/auth/discord/login" className="inline-flex items-center justify-center gap-2 rounded-lg border-2 border-ink bg-action px-3.5 py-1.5 text-white shadow-[0_3px_0_#1c2947] transition hover:brightness-110 active:translate-y-0.5 active:shadow-none">
                <DiscordMark className="size-5" />Sign in with Discord
              </a>
            </div>
          )}
          <p className="text-muted">You need your own copy of the game (a .nds file). It stays in this browser: it is never sent to anyone.</p>
        </div>
      </div>
    </section>
  );
}
