// One tick box for everything you can have, or have lost: the same size, shape and place (the end of the row) in every list.
// Green with a check: you have it. Grey with a check: it is gone (someone took it, or you chose another). Empty: still to get.

export type TickState = "empty" | "have" | "gone";

const COLOURS: Record<TickState, string> = {
  have: "border-good text-good",
  gone: "border-muted text-muted",
  empty: "border-line text-transparent enabled:hover:border-ink",
};

export function Tick({ state, onToggle, title, label }: { state: TickState; onToggle?: () => void; title: string; label: string }) {
  return (
    <button type="button" role="checkbox" aria-checked={state !== "empty"} aria-label={label} title={title} disabled={!onToggle}
      onClick={(event) => { event.stopPropagation(); onToggle?.(); }}
      className={`grid size-6 shrink-0 place-items-center rounded-md border-2 bg-white disabled:cursor-default ${COLOURS[state]}`}>
      <svg viewBox="0 0 7 7" shapeRendering="crispEdges" aria-hidden className="size-4"><path d="M0 3h1v1H0zM1 4h1v1H1zM2 5h1v1H2zM3 4h1v1H3zM4 3h1v1H4zM5 2h1v1H5zM6 1h1v1H6z" fill="currentColor" /></svg>
    </button>
  );
}
