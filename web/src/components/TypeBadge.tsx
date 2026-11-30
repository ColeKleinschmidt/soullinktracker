import { TYPE_COLORS } from "../lib/pokemon";

export function TypeBadge({ type }: { type: string }) {
  return (
    <span className="rounded-md px-2 py-0.5 text-[11px] font-semibold text-white [text-shadow:0_1px_1px_#0008]"
      style={{ backgroundColor: TYPE_COLORS[type] }}>
      {type}
    </span>
  );
}
