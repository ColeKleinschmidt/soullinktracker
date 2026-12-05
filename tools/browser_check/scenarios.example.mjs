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
