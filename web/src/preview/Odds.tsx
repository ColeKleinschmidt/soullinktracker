// How likely something is, drawn as on the map's encounter lists: the percent, ten blocks (one for each 10%) and a word for it.

/** How likely an encounter is: the percent, a row of ten blocks (one for each 10%) and a word for it. */
export function Odds({ chance, what = "of encounters", inline = false }: { chance: number; /** What the percent is of, for the tooltip. */ what?: string; /** Everything on one line (the percent, the blocks, the word) instead of stacked. */ inline?: boolean }) {
  const [word, color] = chance >= 30 ? ["Common", "#2fb36e"] : chance >= 15 ? ["Frequent", "#7bbf3a"]
    : chance >= 5 ? ["Uncommon", "#e8a317"] : chance >= 2 ? ["Rare", "#e2662f"] : ["Very rare", "#cf4a42"];
  const blocks = (
    <span aria-hidden className="flex gap-px">
      {Array.from({ length: 10 }, (_, i) => {
        const fill = Math.max(0, Math.min(1, chance / 10 - i));
        return (
          <span key={i} className="block h-2 w-2.5 bg-line" style={{ outline: "1px solid #7a8bb033" }}>
            <span className="block h-full" style={{ width: `${Math.max(fill > 0 ? 25 : 0, fill * 100)}%`, background: color }} />
          </span>
        );
      })}
    </span>
  );
  if (inline) {
    return (
      <span className="flex shrink-0 items-center gap-2 whitespace-nowrap" title={`${chance}% ${what}`}>
        <span className="w-9 text-right tabular-nums">{chance}%</span>
        {blocks}
        <span className="w-[6.5rem] text-sm leading-tight" style={{ color }}>{word}</span>
      </span>
    );
  }
  return (
    <span className="w-28 shrink-0 whitespace-nowrap py-1.5 text-right" title={`${chance}% ${what}`}>
      <span className="block leading-none tabular-nums">{chance}%</span>
      <span aria-hidden className="mt-1 flex justify-end gap-px">
        {Array.from({ length: 10 }, (_, i) => {
          const fill = Math.max(0, Math.min(1, chance / 10 - i));
          return (
            <span key={i} className="block h-2 w-2.5 bg-line" style={{ outline: "1px solid #7a8bb033" }}>
              <span className="block h-full" style={{ width: `${Math.max(fill > 0 ? 25 : 0, fill * 100)}%`, background: color }} />
            </span>
          );
        })}
      </span>
      <span className="block text-sm leading-tight" style={{ color }}>{word}</span>
    </span>
  );
}
