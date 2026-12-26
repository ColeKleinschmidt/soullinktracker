import { describe, expect, it } from "vitest";
import { parseGame, type Peek } from "./gameReader";
import tableText from "../../../tools/data/reader_platinum.json";
import { PartnerMotion, Trail, followPlace, isWarp, partnerOnScreen, pixelsPerUnit, project, readView, setOpenWorld, sideOnGround, tileCentre, type Camera, type View } from "./partner";

const game = parseGame(tableText as unknown as Record<string, unknown>);

// The camera of a real Platinum overworld (Jubilife City, the player at tile 174, 777), as the game keeps it, and the people standing around: each tile with where its person's
// feet were on the top screen, measured by drawing a cross for every person on top of a screenshot of the emulator (the crosses all fell on the feet).
const camera: Camera = { eye: [2792, 603.508056640625, 12782.90478515625], target: [2792, 32, 12440], up: [0, 1, 0], cot: 0.98999 / 0.140625, aspect: 1.333251953125 };
const people: { tile: [number, number]; screen: [number, number] }[] = [
  { tile: [172, 780], screen: [94.3, 139.34] },
  { tile: [179, 771], screen: [203.53, 18.29] },
  { tile: [174, 771], screen: [128, 18.29] },
  { tile: [184, 769], screen: [275.66, -5.29] },
  { tile: [170, 766], screen: [70.86, -38.73] },
  { tile: [142, 754], screen: [-276.35, -153.19] },
];

describe("where a point of the world is on the screen", () => {
  it("puts the player, whom the camera looks at, in the middle of the top screen", () => {
    const spot = project(camera, [tileCentre(174), 32, tileCentre(777)])!;
    expect(spot.x).toBeCloseTo(128, 0);
    expect(spot.y).toBeCloseTo(96, 0);
  });

  it("puts every person on a real map where the game drew their feet", () => {
    for (const { tile, screen } of people) {
      const spot = project(camera, [tileCentre(tile[0]), 32, tileCentre(tile[1])])!;
      expect(spot.x).toBeCloseTo(screen[0], 0);
      expect(spot.y).toBeCloseTo(screen[1], 0);
    }
  });

  it("makes a tile about 16 pixels across next to the player, and smaller further away", () => {
    const near = project(camera, [tileCentre(174), 32, tileCentre(777)])!;
    expect(16 * pixelsPerUnit(camera, near.depth)).toBeCloseTo(16.2, 0);
    const far = project(camera, [tileCentre(174), 32, tileCentre(760)])!;
    expect(far.depth).toBeGreaterThan(near.depth);
    expect(pixelsPerUnit(camera, far.depth)).toBeLessThan(pixelsPerUnit(camera, near.depth));
  });

  it("says nothing for a point behind the camera", () => {
    expect(project(camera, [2792, 603, 14000])).toBeNull();
  });
});

describe("the partner on the screen", () => {
  const view = { map: 45, x: 174, z: 777, facing: 1, height: 32, state: 0, running: true, at: { x: 174, z: 777 }, camera };
  it("is drawn only when they are on the same map", () => {
    expect(partnerOnScreen(view, { map: 46 }, { x: 174, z: 776 })).toBeNull();
    const spot = partnerOnScreen(view, { map: 45 }, { x: 174, z: 776 })!;
    expect(spot.x).toBeCloseTo(128, 0);
    expect(spot.y).toBeLessThan(96); // one tile up the screen
    expect(spot.scale).toBeGreaterThan(0.9);
  });
});

/** A made-up piece of the DS's memory with the pointers the game keeps, laid out as the table says, to read the camera from. */
function fakeMemory(map: number, camera: { sin: number; cos: number; eye: number[]; target: number[] }, exact?: { x: number; z: number }, running = 1) {
  const ram = new Uint8Array(0x400000);
  const view = new DataView(ram.buffer);
  const set = (address: number, value: number) => view.setUint32(address - 0x02000000, value >>> 0, true);
  const fx = (value: number) => Math.round(value * 4096);
  const save = 0x02200000, fieldSystem = 0x02210000, avatar = 0x02220000, object = 0x02230000, location = 0x02240000, cameraAt = 0x02250000;
  set(game.basePointer, save);
  set(save + game.position!.field_system, fieldSystem);
  set(fieldSystem + game.position!.avatar, avatar);
  set(fieldSystem + game.position!.location, location);
  set(fieldSystem + game.overlay!.camera, cameraAt);
  set(avatar + game.position!.map_object, object);
  set(fieldSystem + game.trade!.field_running_map, running);
  set(location, map);
  set(object + game.position!.x, 174);
  set(object + game.position!.z, 777);
  set(object + game.overlay!.object_pos, fx(exact?.x ?? 174 * 16 + 8));
  set(object + game.overlay!.object_pos + 4, fx(32));
  set(object + game.overlay!.object_pos + 8, fx(exact?.z ?? 777 * 16 + 8));
  set(cameraAt + game.overlay!.camera_sin_fov, fx(camera.sin));
  set(cameraAt + game.overlay!.camera_cos_fov, fx(camera.cos));
  set(cameraAt + game.overlay!.camera_aspect, fx(1.3333));
  camera.eye.forEach((value, i) => set(cameraAt + game.overlay!.camera_eye + i * 4, fx(value)));
  camera.target.forEach((value, i) => set(cameraAt + game.overlay!.camera_target + i * 4, fx(value)));
  [0, 1, 0].forEach((value, i) => set(cameraAt + game.overlay!.camera_up + i * 4, fx(value)));
  const peek: Peek = (address, length) => (address >= 0x02000000 && address + length <= 0x02400000 ? ram.subarray(address - 0x02000000, address - 0x02000000 + length) : null);
  return peek;
}

describe("reading the view from the game's memory", () => {
  const real = { sin: 0.140625, cos: 0.98999, eye: [2792, 603.5, 12782.9], target: [2792, 32, 12440] };
  it("finds the map, the player's tile and the camera by the table's offsets", () => {
    const view = readView(fakeMemory(45, real), game)!;
    expect(view).toMatchObject({ map: 45, x: 174, z: 777, facing: 0, height: 32 });
    expect(view.camera.eye[2]).toBeCloseTo(12782.9, 0);
    const spot = project(view.camera, [tileCentre(174), 32, tileCentre(777)])!;
    expect(spot.x).toBeCloseTo(128, 0);
    expect(spot.y).toBeCloseTo(96, 0);
  });

  it("gives nothing while the game is not showing the world (the pointers are empty)", () => {
    expect(readView(() => new Uint8Array(4), game)).toBeNull();
    expect(readView(() => null, game)).toBeNull();
  });

  it("gives nothing for a camera it cannot place anything with", () => {
    expect(readView(fakeMemory(45, { ...real, sin: 0 }), game)).toBeNull();
    expect(readView(fakeMemory(45, { ...real, eye: [2792, 32, 12440] }), game)).toBeNull();
  });
});

describe("the partner walking", () => {
  it("starts where they are, then walks to each new tile over a short time", () => {
    const motion = new PartnerMotion(400, 4, 110, 0);
    motion.push({ map: 1, x: 10, z: 10, facing: 1 }, 0);
    expect(motion.at(0)).toEqual({ x: 10, z: 10 });
    motion.push({ map: 1, x: 11, z: 10, facing: 3 }, 1000);
    expect(motion.at(1000).x).toBeCloseTo(10);
    expect(motion.at(1200).x).toBeCloseTo(10.5);
    expect(motion.at(1400).x).toBeCloseTo(11);
    expect(motion.at(9000).x).toBeCloseTo(11);
    expect(motion.moving(1200)).toBe(true);
    expect(motion.moving(1500)).toBe(false);
    expect(motion.facing).toBe(3);
  });

  it("carries on from where the figure is when a new tile comes mid-walk", () => {
    const motion = new PartnerMotion(400, 4, 110, 0);
    motion.push({ map: 1, x: 10, z: 10, facing: 1 }, 0);
    motion.push({ map: 1, x: 11, z: 10, facing: 3 }, 1000);
    motion.push({ map: 1, x: 12, z: 10, facing: 3 }, 1200); // half way to 11
    expect(motion.at(1200).x).toBeCloseTo(10.5);
    // The step to 12 follows the one to 11 at once it ends (no jump, no stop), at the quick pace it came at (a tile in 200 ms).
    expect(motion.at(1400).x).toBeCloseTo(11);
    expect(motion.at(1500).x).toBeCloseTo(11.5);
    expect(motion.at(1600).x).toBeCloseTo(12);
  });

  it("does not start a walk over when told the same tile again", () => {
    const motion = new PartnerMotion(400, 4, 110, 0);
    motion.push({ map: 1, x: 10, z: 10, facing: 1 }, 0);
    motion.push({ map: 1, x: 11, z: 10, facing: 3 }, 1000);
    motion.push({ map: 1, x: 11, z: 10, facing: 3 }, 1200);
    expect(motion.at(1400).x).toBeCloseTo(11);
  });

  it("keeps up with a runner: steps that come quickly are walked at the quick pace, at an even speed", () => {
    const motion = new PartnerMotion(360, 4, 110, 0);
    motion.push({ map: 1, x: 10, z: 10, facing: 3 }, 0);
    motion.push({ map: 1, x: 11, z: 10, facing: 3 }, 1000);
    motion.push({ map: 1, x: 12, z: 10, facing: 3 }, 1130); // 130 ms after the last: running, a tile in 180 ms
    expect(motion.at(1130).x).toBeCloseTo(10.36, 1); // where the figure had got to (130 of 360 ms along the last step)
    // The step that came quickly is shown when the one before ends, at the run's pace (a tile in 180 ms), all at the same speed.
    expect(motion.at(1360 + 90).x).toBeCloseTo(11.5, 1);
    expect(motion.at(1360 + 180).x).toBeCloseTo(12);
    // A step long after the last is walked at the usual pace, not hurried.
    motion.push({ map: 1, x: 13, z: 10, facing: 3 }, 5000);
    expect(motion.at(5000 + 180).x).toBeCloseTo(12.5);
  });

  it("is there at once after a door, a fly or a change of map", () => {
    const motion = new PartnerMotion(400, 4, 110, 0);
    motion.push({ map: 1, x: 10, z: 10, facing: 1 }, 0);
    motion.push({ map: 1, x: 60, z: 10, facing: 1 }, 1000);
    expect(motion.at(1000)).toEqual({ x: 60, z: 10 });
    motion.push({ map: 2, x: 5, z: 5, facing: 0 }, 2000);
    expect(motion.at(2000)).toEqual({ x: 5, z: 5 });
  });

  it("forgets the partner when told to", () => {
    const motion = new PartnerMotion();
    motion.push({ map: 1, x: 1, z: 1, facing: 1 }, 0);
    motion.clear();
    expect(motion.present).toBe(false);
  });
});

describe("the Pokémon that follows", () => {
  it("stays a set distance back along the path the figure walked, whatever its speed", () => {
    const trail = new Trail();
    trail.push(3, 10, 10, 3, 0);
    // Standing: behind, the way it faces (facing right: to the left).
    expect(trail.behind(1, 0)).toMatchObject({ x: 9, z: 10, moving: false });
    // Walks right two tiles, a fifth of a tile a frame: the follower is always exactly one tile back on the same line.
    for (let i = 1; i <= 10; i++) trail.push(3, 10 + i * 0.2, 10, 3, i * 16);
    const back = trail.behind(1, 160)!;
    expect(back.x).toBeCloseTo(11, 5);
    expect(back).toMatchObject({ z: 10, heading: 3, moving: true });
    // The figure has stopped: it stays where it was, one tile back, and is not moving.
    expect(trail.behind(1, 160 + 1000)).toMatchObject({ x: expect.closeTo(11, 5), moving: false });
  });

  it("goes round a corner the way the figure did, and faces the way it goes", () => {
    const trail = new Trail();
    trail.push(3, 10, 10, 3, 0);
    for (let i = 1; i <= 5; i++) trail.push(3, 10 + i * 0.2, 10, 3, i * 16); // right one tile to 11
    for (let i = 1; i <= 5; i++) trail.push(3, 11, 10 - i * 0.2, 0, 100 + i * 16); // then up one tile to z 9
    // The figure is at (11, 9); one tile back along the path is (11, 10), which it reached going up.
    expect(trail.behind(1, 190)).toMatchObject({ z: expect.closeTo(10, 5), heading: 0 });
    // Half a tile on up, the follower is half way round: a half tile back from the corner.
    trail.push(3, 11, 8.5, 0, 220);
    const part = trail.behind(1, 225)!;
    expect(part.z).toBeCloseTo(9.5, 4);
    expect(part.x).toBeCloseTo(11, 4);
  });

  it("starts again for another map (in the doorway) or a long way (behind the figure)", () => {
    const trail = new Trail();
    trail.push(3, 10, 10, 0, 0);
    trail.push(4, 50, 50, 0, 100);
    // Another map is a door: what follows comes out of it, so it is where the figure came in, until they have gone a tile on.
    expect(trail.behind(1, 100)).toMatchObject({ x: 50, z: 50, moving: false });
    expect(trail.currentMap).toBe(4);
    const far = new Trail();
    far.push(3, 10, 10, 0, 0);
    far.push(3, 50, 50, 0, 100);
    expect(far.behind(1, 100)).toMatchObject({ x: 50, z: 51, moving: false });
  });
});

describe("where the Pokémon that follows is placed", () => {
  it("is exactly one tile behind, with no step sideways, at every moment of a walk round a corner", () => {
    const trail = new Trail();
    trail.push(3, 10, 10, 3, 0);
    let now = 0;
    const walk = (dx: number, dz: number, facing: number, steps: number) => {
      for (let i = 0; i < steps; i++) {
        const head = trail.head!;
        now += 33;
        trail.push(3, head.x + dx * 0.125, head.z + dz * 0.125, facing, now);
        const place = followPlace(trail, now)!;
        // Along the path it is a tile behind; as the crow flies it is no further, and it never jumps more than the figure's own step.
        expect(Math.hypot(place.place.x - head.x, place.place.z - head.z)).toBeLessThanOrEqual(1.0001);
      }
    };
    walk(1, 0, 3, 16);
    const before = followPlace(trail, now)!.place;
    walk(0, -1, 0, 1);
    const after = followPlace(trail, now)!.place;
    // The turn does not move it sideways by itself: it carries on along the line it was on, by the figure's one step.
    expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeLessThan(0.14);
    walk(0, -1, 0, 7);
    // Stopped a tile up from the corner: it stands on the corner's tile, exactly behind.
    now += 1000;
    const rest = followPlace(trail, now)!;
    expect(rest.place.x).toBeCloseTo(trail.head!.x, 5);
    expect(rest.place.z).toBeCloseTo(trail.head!.z + 1, 5);
    expect(rest).toMatchObject({ moving: false, facing: 0, step: false });
  });

  it("takes the step after its owner into a door and is gone into it: the game hides the owner on the door's tile", () => {
    const trail = new Trail();
    trail.push(3, 180, 777, 0, 0);
    // The owner steps up onto the door's tile (776) and then is hidden by the game.
    for (let i = 1; i <= 8; i++) trail.push(3, 180, 777 - i / 8, 0, i * 33);
    let now = 8 * 33 + 400;
    trail.push(3, 180, 776, 0, now);
    expect(followPlace(trail, now)!.place.z).toBeCloseTo(777, 5);
    // Hidden from now: it walks the tile in a walk's time, facing the way it goes, its feet stepping, and then it is not there.
    trail.push(3, 180, 776, 0, now + 16, 0, true);
    const quarter = followPlace(trail, now + 16 + 70)!;
    expect(quarter.place.z).toBeGreaterThan(776.5);
    expect(quarter.place.z).toBeLessThan(777);
    expect(quarter).toMatchObject({ moving: true, facing: 0 });
    expect(followPlace(trail, now + 16 + 200)!.step).toBe(true);
    expect(followPlace(trail, now + 16 + 400)).toBeNull();
    // Shown again once the game shows its owner (a scene that hid them for a moment).
    trail.push(3, 180, 776, 0, now + 1000, 0, false);
    expect(followPlace(trail, now + 1000)!.place.z).toBeCloseTo(777, 5);
  });

  it("steps its feet with the ground it covers: standing for half a tile, stepping for half", () => {
    const trail = new Trail();
    trail.push(3, 10, 10, 3, 0);
    const steps: boolean[] = [];
    for (let i = 1; i <= 24; i++) {
      trail.push(3, 10 + i * 0.125, 10, 3, i * 33);
      steps.push(followPlace(trail, i * 33)!.step);
    }
    // The follower has not started to walk for the first tile (it is a tile behind), then four updates (half a tile) of each, alternating.
    expect(steps.slice(0, 11).every((one) => !one)).toBe(true);
    expect(steps.slice(11, 15)).toEqual([true, true, true, true]);
    expect(steps.slice(15, 19)).toEqual([false, false, false, false]);
    expect(steps.slice(19, 23)).toEqual([true, true, true, true]);
  });

  it("uses where the camera is as the player's place, the same as the picture does, not the memory a frame ahead", () => {
    const camera = { sin: 0.140625, cos: 0.98999, eye: [2792, 603.5, 12782.9], target: [2792, 32, 12440] };
    // The game's memory has the player an eighth of a tile on, and the camera has not caught up with it yet.
    expect(readView(fakeMemory(3, camera, { x: 174 * 16 + 8 + 2, z: 777 * 16 + 8 }), game)!.at.x).toBeCloseTo(174, 5);
    // A camera that is nowhere near the player (a scene) is not what places the player.
    expect(readView(fakeMemory(3, camera, { x: 190 * 16 + 8, z: 777 * 16 + 8 }), game)!.at.x).toBeCloseTo(190, 5);
  });
});

describe("a Pokémon that follows, as in HeartGold and SoulSilver", () => {
  const walkRight = (trail: Trail, tiles: number, from = 10) => {
    for (let i = 1; i <= tiles * 8; i++) trail.push(3, from + i * 0.125, 10, 3, i * 33);
    return tiles * 8 * 33;
  };

  it("keeps facing the way it last walked when its owner stops and turns on the spot", () => {
    const trail = new Trail();
    trail.push(3, 10, 10, 3, 0);
    const now = walkRight(trail, 2);
    // The owner stops, then turns to face up and then left without moving: the Pokémon is not turned by it.
    for (const facing of [3, 0, 2, 1]) {
      trail.push(3, 12, 10, facing, now + 1000);
      expect(followPlace(trail, now + 1000)).toMatchObject({ facing: 3, moving: false });
    }
  });

  it("turns when it walks: up after the owner goes up", () => {
    const trail = new Trail();
    trail.push(3, 10, 10, 3, 0);
    let now = walkRight(trail, 1);
    for (let i = 1; i <= 16; i++) trail.push(3, 11, 10 - i * 0.125, 0, now + i * 33);
    now += 16 * 33 + 1000;
    expect(followPlace(trail, now)).toMatchObject({ facing: 0 });
  });

  it("looks at the player talking to it, and goes back to the way it walked after", () => {
    const trail = new Trail();
    trail.push(3, 10, 10, 3, 0);
    const now = walkRight(trail, 2);
    const owner = trail.head!;
    // It is a tile to the left of its owner: toward the owner is right.
    expect(followPlace(trail, now + 1000, owner)).toMatchObject({ facing: 3 });
    // A tile above its owner, it looks down.
    const up = new Trail();
    up.push(3, 10, 10, 0, 0);
    for (let i = 1; i <= 16; i++) up.push(3, 10, 10 - i * 0.125, 0, i * 33);
    expect(followPlace(up, 5000, up.head!)).toMatchObject({ facing: 0 });
    expect(followPlace(up, 5000, { x: 10, z: 7 })).toMatchObject({ facing: 0 });
    expect(followPlace(up, 5000, { x: 10, z: 20 })).toMatchObject({ facing: 1 });
  });

  it("stands as high as the ground it is on: the height the owner had where it is, not the height the owner has now", () => {
    const trail = new Trail();
    trail.push(3, 10, 10, 0, 0, 32);
    // Climbs a stair: two tiles, rising from 32 to 48.
    for (let i = 1; i <= 16; i++) trail.push(3, 10, 10 - i * 0.125, 0, i * 33, 32 + i);
    const place = followPlace(trail, 16 * 33 + 1000)!;
    // The owner is at 48 now; a tile back along the path (eight steps of an eighth of a tile) the ground was at 40.
    expect(place.height).toBeCloseTo(40, 3);
    expect(place.height).toBeLessThan(48);
  });
});

describe("whether the game's world is on the screen", () => {
  const camera = { sin: 0.140625, cos: 0.98999, eye: [2792, 603.5, 12782.9], target: [2792, 32, 12440] };
  it("is read from the field system's running flag: a battle or the party screen leaves the camera where it was, so nothing may be drawn by it", () => {
    expect(readView(fakeMemory(3, camera), game)!.running).toBe(true);
    expect(readView(fakeMemory(3, camera, undefined, 0), game)!.running).toBe(false);
  });
});

describe("the partner walking smoothly", () => {
  /** A walk whose steps come each 267 ms apart plus a wobble (late and early, as a line's are), played in the order things happen: the speed of the figure at each 16 ms. */
  function walk(delay: number, wobble: number[]) {
    const motion = new PartnerMotion(267, 4, 110, delay);
    motion.push({ map: 1, x: 10, z: 10, facing: 3 }, 0);
    const arrivals = wobble.map((late, i) => ({ at: 1000 + i * 267 + late, x: 11 + i }));
    const speeds: number[] = [];
    let last = 10;
    for (let t = 16; t < 1000 + 267 * wobble.length; t += 16) {
      for (const one of arrivals) if (one.at > t - 16 && one.at <= t) motion.push({ map: 1, x: one.x, z: 10, facing: 3 }, one.at);
      const now = motion.at(t).x;
      // Only the middle of the walk: the start (it waits for the first step) and the end are not what is asked about.
      if (t > 1000 + 267 * 3 && t < 1000 + 267 * (wobble.length - 2)) speeds.push((now - last) / 16);
      last = now;
    }
    return speeds;
  }

  it("goes at an even speed when the steps come at uneven times", () => {
    const wobble = [0, 40, -20, 60, 10, -30, 50, 0, 35, -10, 45, 5];
    const buffered = walk(90, wobble);
    const unbuffered = walk(0, wobble);
    const spread = (values: number[]) => Math.max(...values) - Math.min(...values);
    // With the wait, the figure never stops and never hurries: its speed stays one number. Without it, it stops for the late steps.
    expect(spread(buffered)).toBeLessThan(1e-3);
    expect(Math.min(...buffered)).toBeGreaterThan(0.0035);
    expect(Math.min(...unbuffered)).toBeLessThan(0.001);
  });

  it("does not fall behind a player who is faster than its pace: it hurries to catch up and never more than a few tiles behind", () => {
    const motion = new PartnerMotion(267, 4, 110, 90);
    motion.push({ map: 1, x: 10, z: 10, facing: 3 }, 0);
    // Six steps arrive within a second (a run on top of a slow line).
    for (let i = 0; i < 6; i++) motion.push({ map: 1, x: 11 + i, z: 10, facing: 3 }, 1000 + i * 150);
    expect(motion.tile.x).toBe(16);
    expect(motion.at(1000 + 5 * 150 + 1200).x).toBeCloseTo(16, 1);
  });
});

describe("a Pokémon that follows through a door", () => {
  it("is not there on the other side until the figure has taken a step, then comes out of the doorway after them", () => {
    const trail = new Trail();
    trail.push(3, 10, 10, 0, 0, 32);
    // Through a door: another map, the figure facing up on the tile inside.
    trail.push(6, 8, 12, 0, 1000, 32);
    expect(followPlace(trail, 1000)).toBeNull();
    // A step on (an eighth of a tile at a time, the game's own): still not there until a good part of a tile.
    for (let i = 1; i <= 2; i++) trail.push(6, 8, 12 - i * 0.125, 0, 1000 + i * 33, 32);
    expect(followPlace(trail, 1100)).toBeNull();
    for (let i = 3; i <= 5; i++) trail.push(6, 8, 12 - i * 0.125, 0, 1000 + i * 33, 32);
    // Half a tile on it is in the doorway, where the figure came in, facing the way they walked.
    expect(followPlace(trail, 1170)).toMatchObject({ place: { x: 8, z: 12 }, facing: 0 });
    // A whole tile and more on, it walks behind them as usual.
    for (let i = 6; i <= 12; i++) trail.push(6, 8, 12 - i * 0.125, 0, 1000 + i * 33, 32);
    const behind = followPlace(trail, 1400)!;
    expect(behind.place.x).toBe(8);
    expect(behind.place.z).toBeCloseTo(trail.head!.z + 1, 3);
  });

  it("is put straight behind the figure after a jump on the same map (a fly, a teleport), not in a doorway", () => {
    const trail = new Trail();
    trail.push(3, 10, 10, 0, 0, 32);
    trail.push(3, 80, 40, 0, 1000, 32);
    expect(followPlace(trail, 1000)).toMatchObject({ place: { x: 80, z: 41 } });
  });
});

describe("walking over the border between two maps of the open world", () => {
  it("is not a warp: a step across keeps the path, a door, stairs or a fly does not", () => {
    setOpenWorld(game.openWorld);
    expect(isWarp(3, 343, 1)).toBe(false);
    expect(isWarp(3, 343, 0.125)).toBe(false);
    // Into the Pokémon Center (6 is not on the open world), however small the jump.
    expect(isWarp(3, 6, 170)).toBe(true);
    expect(isWarp(3, 6, 0.5)).toBe(true);
    // Up the stairs inside a building: two maps with coordinates of their own, though the position may hardly move.
    expect(isWarp(6, 7, 1)).toBe(true);
    expect(isWarp(3, 3, 2)).toBe(false);
    expect(isWarp(3, 3, 40)).toBe(true);
    // A fly from one town to another.
    expect(isWarp(3, 343, 40)).toBe(true);
  });

  it("knows Platinum's open world from the game's table: Jubilife and the route under it, not the inside of a building", () => {
    expect(game.openWorld).toContain(3);
    expect(game.openWorld).toContain(343);
    expect(game.openWorld).not.toContain(6);
  });

  it("keeps the Pokémon that follows there the whole way over: never gone, never out of place", () => {
    setOpenWorld([3, 343]);
    const trail = new Trail();
    trail.push(3, 175, 790, 0, 0, 0);
    let worst = 0;
    let before: { x: number; z: number } | null = null;
    for (let i = 1; i <= 120; i++) {
      // Up the road an eighth of a tile a frame; the map's number changes half way (the coordinates go on).
      trail.push(i < 60 ? 3 : 343, 175, 790 - i * 0.125, 0, i * 16.7, 0);
      const found = followPlace(trail, i * 16.7);
      if (i > 12) {
        expect(found).not.toBeNull();
        expect(trail.cameThroughDoor).toBe(false);
        // Exactly a tile behind its owner, every frame, over the border too.
        expect(found!.place.z - (790 - i * 0.125)).toBeCloseTo(1, 3);
        if (before) worst = Math.max(worst, Math.hypot(found!.place.x - before.x, found!.place.z - before.z));
        before = found!.place;
      }
    }
    expect(worst).toBeLessThan(0.14);
    expect(trail.currentMap).toBe(343);
  });

  it("keeps a partner walking when they cross, and shows them from the next map over but not from inside a building", () => {
    setOpenWorld([3, 343]);
    const motion = new PartnerMotion(267, 4, 110, 0);
    motion.push({ map: 3, x: 175, z: 780, facing: 0 }, 0);
    motion.push({ map: 343, x: 175, z: 779, facing: 0 }, 300);
    // Walking to the next tile over the border, not there at once.
    const mid = motion.at(300 + 133);
    expect(mid.z).toBeGreaterThan(779);
    expect(mid.z).toBeLessThan(780);
    const view = { map: 3, x: 175, z: 777, facing: 0, at: { x: 175, z: 777 }, state: 0, running: true, height: 0, camera } as View;
    expect(partnerOnScreen(view, { map: 343 }, { x: 175, z: 779 })).not.toBeNull();
    expect(partnerOnScreen(view, { map: 6 }, { x: 175, z: 779 })).toBeNull();
    setOpenWorld([]);
    expect(partnerOnScreen(view, { map: 343 }, { x: 175, z: 779 })).toBeNull();
  });
});

describe("which side of the player a Pokémon on a stair is", () => {
  it("is behind them a tile up the stair even where its own distance from the camera is the shorter", () => {
    const hero = { x: 174, z: 777 };
    const above = { x: 174, z: 776 };
    const climb = 16;
    const heroSpot = project(camera, [tileCentre(hero.x), 32, tileCentre(hero.z)])!;
    const followerSpot = project(camera, [tileCentre(above.x), 32 + climb, tileCentre(above.z)])!;
    // The plain distance says the Pokémon is nearer than the player (the stair lifts it toward the camera more than the tile takes it away): drawn by that, it covers its owner.
    expect(followerSpot.depth).toBeLessThan(heroSpot.depth);
    // The ground says it is behind them, which is what decides.
    expect(sideOnGround(camera, hero, above)).toBe(1);
    expect(sideOnGround(camera, hero, { x: 174, z: 778 })).toBe(-1);
    expect(sideOnGround(camera, hero, { x: 175, z: 777 })).toBe(0);
  });
});

describe("the partner's walk played back from timed positions", () => {
  /** A page that looks at its player every 50 ms: where they are (a walk is a tile in `tileMs`), and each word arriving `late(i)` ms after it was said. Returns what is shown every 16 ms. */
  function play(tileMs: number, late: (i: number) => number, frames = 3000, start = 1000) {
    const motion = new PartnerMotion();
    const where = (t: number) => 10 + Math.min(12, Math.max(0, (t - start) / tileMs));
    const sent: { at: number; t: number; x: number }[] = [];
    let previous = NaN;
    for (let i = 0, t = 0; t < frames; i++, t += 50) {
      const x = Math.round(where(t) * 100) / 100;
      if (x !== previous) sent.push({ at: t + late(i), t, x });
      previous = x;
    }
    sent.sort((a, b) => a.at - b.at);
    const shown: { t: number; x: number; moving: boolean; running: boolean }[] = [];
    let next = 0;
    for (let now = 0; now < frames; now += 16) {
      for (; next < sent.length && sent[next].at <= now; next++) {
        const one = sent[next];
        // Their frame count goes with their walk: in Fast Forward the frames pass as much faster as the tiles do.
        motion.push({ map: 1, x: Math.round(one.x), z: 10, facing: 3, fx: one.x, fz: 10, ms: one.t + 5000, f: Math.round((where(one.t) - 10) * 16 + one.t / 1000) }, one.at);
      }
      if (!motion.present) continue;
      const x = motion.at(now).x;
      const stride = motion.stride(now);
      shown.push({ t: now, x, moving: stride.moving, running: stride.running });
    }
    return { shown, where };
  }
  const speeds = (shown: { t: number; x: number }[], from: number, to: number) => shown.slice(1).map((one, i) => ({ t: one.t, v: (one.x - shown[i].x) / 16 })).filter((one) => one.t > from && one.t < to).map((one) => one.v);

  it("walks at an even speed on a line that delivers unevenly, a little behind", () => {
    const wobble = [5, 40, 15, 60, 10, 55, 20, 5, 45, 30];
    const { shown, where } = play(267, (i) => wobble[i % wobble.length]);
    const v = speeds(shown, 1600, 3000);
    // A walk is 1/267 of a tile a millisecond: never stopped, never hurried.
    expect(Math.min(...v)).toBeGreaterThan(0.9 / 267);
    expect(Math.max(...v)).toBeLessThan(1.1 / 267);
    const later = shown.find((one) => one.t >= 2400)!;
    expect(where(later.t) - later.x).toBeGreaterThan(0);
    expect(where(later.t) - later.x).toBeLessThan(0.9);
    expect(shown.some((one) => one.running)).toBe(false);
  });

  it("stays where they stood until they set off, then walks (no slow crawl across the standing time)", () => {
    const { shown } = play(267, () => 10, 3000, 2000);
    expect(shown.filter((one) => one.t < 1900).every((one) => one.x === 10 && !one.moving)).toBe(true);
    expect(shown.find((one) => one.t > 2500)!.x).toBeGreaterThan(10.8);
  });

  it("keeps up with a player in Fast Forward, without falling behind", () => {
    const { shown } = play(67, () => 10, 2400, 500);
    // Twelve tiles at four times a walk take them 0.8 s; a quarter of a second later the figure is there too.
    expect(shown.find((one) => one.t > 1600)!.x).toBeCloseTo(22, 5);
  });

  it("is there at once through a door, and shows a run as a run", () => {
    const motion = new PartnerMotion();
    motion.push({ map: 3, x: 180, z: 776, facing: 0, fx: 180, fz: 776, ms: 0, f: 0 }, 1000);
    motion.push({ map: 6, x: 8, z: 12, facing: 0, fx: 8, fz: 12, ms: 50, f: 3 }, 1050);
    motion.at(2000);
    expect(motion.map).toBe(6);
    expect(motion.tile).toEqual({ map: 6, x: 8, z: 12 });
    for (let i = 1; i <= 10; i++) motion.push({ map: 6, x: 8, z: 12 - i, facing: 0, fx: 8, fz: 12 - i * 0.375, ms: 1000 + i * 50, f: 60 + i * 3 }, 2000 + i * 50);
    motion.at(2500);
    expect(motion.stride(2500).running).toBe(true);
  });

  it("says how high they stand when their game said so (a stair, a ramp), played back with the walk", () => {
    const motion = new PartnerMotion();
    motion.push({ map: 3, x: 3, z: 10, facing: 0, fx: 3, fz: 10, ms: 0, f: 0, hy: 0 }, 1000);
    motion.push({ map: 3, x: 2, z: 10, facing: 0, fx: 2, fz: 10, ms: 300, f: 18, hy: 8 }, 1300);
    motion.push({ map: 3, x: 2, z: 10, facing: 0, fx: 2, fz: 10, ms: 700, f: 42, hy: 8 }, 1700);
    expect(motion.height(1050)).toBe(0);
    expect(motion.height(1390)).toBeGreaterThan(0);
    expect(motion.height(1390)).toBeLessThan(8);
    expect(motion.height(2200)).toBe(8);
    // A page that says nothing of it (an older build): not known, so this player's own is used.
    const old = new PartnerMotion();
    old.push({ map: 3, x: 1, z: 1, facing: 0, fx: 1, fz: 1, ms: 0, f: 0 }, 1000);
    expect(old.height(1500)).toBeNull();
  });

  it("says they are hidden (gone into a door) when their game said so, as it was when they were there, and not before", () => {
    const motion = new PartnerMotion();
    // They walk up to the door's tile; their game hides them there; the map changes a moment later.
    motion.push({ map: 3, x: 180, z: 778, facing: 0, fx: 180, fz: 778, ms: 0, f: 0, hid: 0 }, 1000);
    motion.push({ map: 3, x: 180, z: 777, facing: 0, fx: 180, fz: 777, ms: 270, f: 16, hid: 0 }, 1270);
    motion.push({ map: 3, x: 180, z: 777, facing: 0, fx: 180, fz: 777, ms: 400, f: 24, hid: 1 }, 1400);
    expect(motion.hidden(1050)).toBe(false);
    // Played back a little behind (110 ms to start with): not hidden while they are still walking onto the tile, hidden once the playback has passed the sample that says so.
    expect(motion.hidden(1380)).toBe(false);
    expect(motion.hidden(1600)).toBe(true);
    // The other side of the door is not hidden.
    motion.push({ map: 6, x: 8, z: 12, facing: 0, fx: 8, fz: 12, ms: 1100, f: 70, hid: 0 }, 2100);
    expect(motion.hidden(2600)).toBe(false);
    // A page that says nothing of it (an older build) is never hidden.
    const old = new PartnerMotion();
    old.push({ map: 3, x: 1, z: 1, facing: 0, fx: 1, fz: 1, ms: 0, f: 0 }, 1000);
    old.push({ map: 3, x: 1, z: 1, facing: 0, fx: 1, fz: 1, ms: 400, f: 24 }, 1400);
    expect(old.hidden(1900)).toBe(false);
  });
});
