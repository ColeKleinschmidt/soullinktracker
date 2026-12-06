// What marks a shop: the Poké Mart building of Diamond, Pearl and Platinum (the game's own sprite, from Bulbapedia's
// "Poké Mart DPPt.png", shrunk to 48 pixels like the Pokémon Center). Every shop uses it, the department store too.
import martUrl from "./assets/poke-mart.png";

export const POKE_MART_URL = martUrl;

export function ShopIcon({ className = "size-6" }: { className?: string }) {
  return <img src={martUrl} alt="" aria-hidden className={`shrink-0 ${className}`} />;
}
