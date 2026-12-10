// An example of what a scenario looks like: open a Pokémon's page and its Pickup dialog.
//   SHOTS=./shots node tools/browser_check/drive.mjs tools/browser_check/scenarios.example.mjs pickup 1400 1000
export const scenarios = {
  async pickup({ shot, click, type, go, sleep }) {
    await go("pokemon");
    await type("input[type=search]", "Munchlax");
    await click("button", "Munchlax");
    await sleep(800);
    await click("button", "pick up an item");
    await shot("pickup");
  },
};

/** Makes the run's reply say where the partner is in their game (map number, tile), before the page loads: the mock run has no live game, so the partner's marker,
    the "Find" buttons and the "is here" line in a place's panel only show with this. Give it to `send` before `go`. Use `url.includes`, not a regular expression:
    backslashes in a command line are changed on their way. Map 3 is Jubilife City's overworld and 6 its Pokémon Center 1F (`pack.maps`, `pack.submaps`); outdoors
    x and z are tiles of the whole overworld, so work them out from `whereIs` in web/src/preview/mapPack.ts. */
export const spoofPartner = (map, x, z) => `(() => { const real = window.fetch.bind(window); window.fetch = async (...args) => { const reply = await real(...args); const url = String(args[0]); if (!url.includes("/run?run=")) return reply; const body = await reply.clone().json(); body.partner.location = { map: ${map}, x: ${x}, z: ${z}, facing: 0 }; return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } }); }; })()`;

//   scenarios.partner = async ({ send, go, shot, sleep }) => {
//     await send("Page.addScriptToEvaluateOnNewDocument", { source: spoofPartner(6, 8, 6) });
//     await go("map"); await sleep(3000); await shot("partner");
//   };
