import { describe, expect, it } from "vitest";
import { parseGame, type Peek } from "./gameReader";
import tableText from "../../../tools/data/reader_platinum.json";
import { FollowerMotion, PartnerMotion, partnerOnScreen, pixelsPerUnit, project, readView, tileCentre, type Camera } from "./partner";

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
  const view = { map: 45, x: 174, z: 777, facing: 1, height: 32, camera };
  it("is drawn only when they are on the same map", () => {
    expect(partnerOnScreen(view, { map: 46 }, { x: 174, z: 776 })).toBeNull();
    const spot = partnerOnScreen(view, { map: 45 }, { x: 174, z: 776 })!;
    expect(spot.x).toBeCloseTo(128, 0);
    expect(spot.y).toBeLessThan(96); // one tile up the screen
    expect(spot.scale).toBeGreaterThan(0.9);
  });
});

/** A made-up piece of the DS's memory with the pointers the game keeps, laid out as the table says, to read the camera from. */
function fakeMemory(map: number, camera: { sin: number; cos: number; eye: number[]; target: number[] }) {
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
  set(location, map);
  set(object + game.position!.x, 174);
  set(object + game.position!.z, 777);
  set(object + game.overlay!.object_pos + 4, fx(32));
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
  it("aims at the tile the figure left: behind it to start with, then the one it has just walked off", () => {
    const motion = new PartnerMotion();
    expect(motion.followTarget()).toBeNull();
    motion.push({ map: 3, x: 10, z: 10, facing: 3 }, 0);
    expect(motion.followTarget()).toEqual({ x: 9, z: 10 }); // facing right: behind is one tile left
    motion.push({ map: 3, x: 11, z: 10, facing: 3 }, 1000);
    expect(motion.followTarget()).toEqual({ x: 10, z: 10 });
    motion.push({ map: 3, x: 11, z: 9, facing: 0 }, 2000);
    expect(motion.followTarget()).toEqual({ x: 11, z: 10 });
    // A door or another map: behind the figure again.
    motion.push({ map: 4, x: 50, z: 50, facing: 0 }, 5000);
    expect(motion.followTarget()).toEqual({ x: 50, z: 51 });
  });

  it("walks to its target at the figure's pace, an even speed, and faces the way it goes, then the way the figure faces", () => {
    const follower = new FollowerMotion();
    expect(follower.update(0, { x: 9, z: 10 }, 1, 3, 200)).toMatchObject({ x: 9, z: 10, moving: false, facing: 3 });
    // The target moves a tile on: 100 ms is half a tile at 200 ms a tile.
    expect(follower.update(100, { x: 10, z: 10 }, 1, 3, 200)).toMatchObject({ x: 9.5, moving: true, facing: 3 });
    expect(follower.update(200, { x: 10, z: 10 }, 1, 3, 200)).toMatchObject({ x: 10, moving: false });
    // Going up the screen, it faces up; arrived, it turns the figure's way.
    const up = follower.update(300, { x: 10, z: 9 }, 1, 0, 200);
    expect(up).toMatchObject({ z: 9.5, moving: true, facing: 0 });
    expect(follower.update(400, { x: 10, z: 9 }, 1, 2, 200)).toMatchObject({ z: 9, moving: false, facing: 2 });
  });

  it("is put on its target at once for another map or a long way, and a long wait does not throw it across", () => {
    const follower = new FollowerMotion();
    follower.update(0, { x: 9, z: 10 }, 1, 3, 200);
    expect(follower.update(10, { x: 40, z: 10 }, 1, 3, 200)).toMatchObject({ x: 40, moving: false });
    expect(follower.update(20, { x: 5, z: 5 }, 2, 1, 200)).toMatchObject({ x: 5, z: 5 });
    // Two tiles away and the page was hidden for a minute: it is one hundred milliseconds along, not there.
    follower.update(30, { x: 5, z: 5 }, 2, 1, 200);
    expect(follower.update(60_000, { x: 7, z: 5 }, 2, 3, 200).x).toBeCloseTo(5.5);
  });
});
