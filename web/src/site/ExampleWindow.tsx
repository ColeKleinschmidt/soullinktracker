// The example run on the start page: the app itself, in a frame of this same site, showing the run anyone can look at (the server's /api/example, made by tools/publish_example.py).
// Nothing here is drawn by hand: the owner (2026-12-28) wanted the pictures and screens to look just like the application, and the way to be sure is for the application to draw them.
// The frame loads when it comes near the screen. Inside it the site is only the example run (SiteApp, EMBEDDED); its tabs, pictures and pop-ups are the app's own.
export function ExampleWindow({ onOpen }: { onOpen: () => void }) {
  return (
    <figure className="lp-window">
      <iframe className="lp-app" src="/#party" title="The app, showing an example run" loading="lazy" />
      <figcaption className="lp-caption">
        <span>The app itself, with an example run: made up, and early in Pokémon Platinum. Try the tabs.</span>
        <button type="button" onClick={onOpen}>Open it full size</button>
      </figcaption>
    </figure>
  );
}
