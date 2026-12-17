// The picture of a Pokémon following a player: loaded from the pokeemerald-expansion project's repository (the art is the project's community's: princess-phoenix, larryturbo,
// kidkatt and others; the site keeps none of it, as it keeps none of the sprites it takes from PokeAPI). Each is square pictures in a row, 32 a side (64 for the biggest Pokémon):
// facing down, up and left, two walking frames each, and on a few two more facing right (spriteBounds.ts). This runs in the page (the worker's own requests are not allowed to
// reach another site) and hands the picture over.
import folders from "./followerFolders.json";

export const FOLLOWER_BASE = "https://raw.githubusercontent.com/rh-hideout/pokeemerald-expansion/master/graphics/pokemon";

/** The address of a species' picture, or null for a number it has none for. */
export function followerUrl(species: number): string | null {
  const folder = (folders as Record<string, string>)[String(species)];
  return folder ? `${FOLLOWER_BASE}/${folder}/overworld.png` : null;
}

const sheets = new Map<number, Promise<HTMLCanvasElement | null>>();

function load(species: number): Promise<HTMLCanvasElement | null> {
  const url = followerUrl(species);
  if (!url) return Promise.resolve(null);
  return new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const draw = canvas.getContext("2d", { willReadFrequently: true });
      if (!draw) return resolve(null);
      draw.drawImage(image, 0, 0);
      // The pictures are indexed: their first colour is the background (it is the colour of the corner), not see-through, so it is made so.
      const pixels = draw.getImageData(0, 0, canvas.width, canvas.height);
      const data = pixels.data;
      const [r, g, b] = [data[0], data[1], data[2]];
      for (let i = 0; i < data.length; i += 4) if (data[i] === r && data[i + 1] === g && data[i + 2] === b) data[i + 3] = 0;
      draw.putImageData(pixels, 0, 0);
      resolve(canvas);
    };
    image.onerror = () => resolve(null);
    image.src = url;
  });
}

/** A picture to hand to the game's worker (each call makes a new one: handing one over uses it up), or null when it cannot be loaded (offline, blocked). */
export async function followerBitmap(species: number): Promise<ImageBitmap | null> {
  if (!sheets.has(species)) sheets.set(species, load(species));
  const canvas = await sheets.get(species)!;
  if (!canvas) {
    // A failure is not kept: it may have been a moment without a connection.
    sheets.delete(species);
    return null;
  }
  return createImageBitmap(canvas);
}

/** Starts loading the picture of a species so that it is there when it is wanted (the party's others: the one put in front next is the one that follows at once). */
export function prefetchFollower(species: number): void {
  if (!sheets.has(species)) sheets.set(species, load(species));
}
