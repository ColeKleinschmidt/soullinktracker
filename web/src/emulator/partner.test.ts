import { describe, expect, it } from "vitest";
import { parseGame, type Peek } from "./gameReader";
import tableText from "../../../tools/data/reader_platinum.json";
import { PartnerMotion, Trail, followPlace, partnerOnScreen, pixelsPerUnit, project, readView, tileCentre, type Camera } from "./partner";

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
    const motion = new PartnerMotion(400);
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
    const motion = new PartnerMotion(400);
    motion.push({ map: 1, x: 10, z: 10, facing: 1 }, 0);
    motion.push({ map: 1, x: 11, z: 10, facing: 3 }, 1000);
    motion.push({ map: 1, x: 12, z: 10, facing: 3 }, 1200); // half way to 11
    expect(motion.at(1200).x).toBeCloseTo(10.5);
    expect(motion.at(1600).x).toBeCloseTo(12);
  });

  it("does not start a walk over when told the same tile again", () => {
    const motion = new PartnerMotion(400);
    motion.push({ map: 1, x: 10, z: 10, facing: 1 }, 0);
    motion.push({ map: 1, x: 11, z: 10, facing: 3 }, 1000);
    motion.push({ map: 1, x: 11, z: 10, facing: 3 }, 1200);
    expect(motion.at(1400).x).toBeCloseTo(11);
  });

  it("keeps up with a runner: steps that come quickly are walked at the quick pace, at an even speed", () => {
    const motion = new PartnerMotion(360);
    motion.push({ map: 1, x: 10, z: 10, facing: 3 }, 0);
    motion.push({ map: 1, x: 11, z: 10, facing: 3 }, 1000);
    motion.push({ map: 1, x: 12, z: 10, facing: 3 }, 1130); // 130 ms after the last: running, a tile in 180 ms
    expect(motion.at(1130).x).toBeCloseTo(10.36, 1); // where the figure had got to (130 of 360 ms along the last step)
    // The 1.64 tiles to go are covered at the run's pace, all at the same speed.
    expect(motion.at(1130 + 147.5).x).toBeCloseTo(11.18, 1);
    expect(motion.at(1130 + 295).x).toBeCloseTo(12);
    // A step long after the last is walked at the usual pace, not hurried.
    motion.push({ map: 1, x: 13, z: 10, facing: 3 }, 5000);
    expect(motion.at(5000 + 180).x).toBeCloseTo(12.5);
  });

  it("is there at once after a door, a fly or a change of map", () => {
    const motion = new PartnerMotion(400);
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

  it("starts again for another map or a long way, behind the figure", () => {
    const trail = new Trail();
    trail.push(3, 10, 10, 0, 0);
    trail.push(4, 50, 50, 0, 100);
    expect(trail.behind(1, 100)).toMatchObject({ x: 50, z: 51, moving: false });
    expect(trail.currentMap).toBe(4);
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
