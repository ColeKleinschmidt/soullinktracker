// One consistent set of line icons, drawn here so none depend on emoji support.
import tombstone from "./assets/pokemon-tombstone.png";
import { NavIcon } from "./NavIcon";
const PATHS = {
  camp: "M3 20 12 5l9 15H3Zm6 0 3-5 3 5",
  team: "M12 3 4 6v6c0 4.5 3.4 7.7 8 9 4.6-1.300 8-4.500 8-9V6l-8-3Zm-3.500 9 2.500 2.500 4.500-5",
  box: "M4 8h16v12H4V8Zm-1-4h18v4H3V4Zm6 8h6",
  map: "m3 6 6-2 6 2 6-2v14l-6 2-6-2-6 2V6Zm6-2v14m6-12v14",
  book: "M5 4h12a2 2 0 0 1 2 2v14H7a2 2 0 0 1-2-2V4Zm0 14a2 2 0 0 1 2-2h12M9 8h6",
  window: "M3 5h18v14H3V5Zm0 4h18m-9 3h6v4h-6v-4Z",
  flame: "M12 3c1 4 6 5.500 6 11a6 6 0 0 1-12 0c0-2.500 1.200-4 2.500-5 0 2 1 3 2 3 1.500-2.500 0-6 1.500-9Z",
  link: "M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.700-5.700l-1.500 1.500M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.700 5.700l1.500-1.500",
  spark: "M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2 2-6Zm7 13v4m-2-2h4",
  up: "M12 20V6m-6 6 6-6 6 6M5 3h14",
  badge: "M12 3l7 4v6c0 4-3 6.500-7 8-4-1.500-7-4-7-8V7l7-4Zm0 5 1.200 2.600 2.800.4-2 2 .500 2.800-2.500-1.400-2.500 1.400.500-2.800-2-2 2.800-.4L12 8Z",
  plus: "M12 5v14M5 12h14",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6m4-6v6",
  edit: "M4 20h4L19.500 8.500a2.100 2.100 0 0 0-3-3L5 17v3Zm9.500-12.500 3 3",
  check: "m4 12.500 5 5L20 6.500",
  close: "M6 6l12 12M18 6 6 18",
  alert: "M12 4 2.500 20h19L12 4Zm0 6v4m0 3v.2",
  grave: "", // drawn as pixel art instead
  unlink: "M9 15l-1.500 1.500a3.500 3.500 0 0 1-5-5L5 9m10 0 1.500-1.500a3.500 3.500 0 0 1 5 5L19 15M8 2v3M2 8h3m11 14v-3m6-3h-3",
  moon: "M19 14.500A8 8 0 0 1 9.500 5a8 8 0 1 0 9.500 9.500Z",
  send: "M21 4 3 11l7 3 3 7 8-17ZM10 14l5-5",
  swap: "M7 4 3 8l4 4M3 8h14m0 12 4-4-4-4m4 4H7",
  dice: "M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Zm3.500 4.500v.2m7 7v.2M12 12v.2",
  banner: "M5 3h14v18l-3.500-3-3.500 3-3.500-3L5 21V3Zm3.500 5h7m-7 4h7",
  ball: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM3 12h6m6 0h6m-9-3a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z",
  lock: "M6 11h12v9H6v-9Zm2 0V8a4 4 0 0 1 8 0v3m-4 3v3",
  unlock: "M6 11h12v9H6v-9Zm2 0V8a4 4 0 0 1 7.500-2M12 14v3",
  gear: "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm-2-6h4l.4 2.600 2.100 1.200 2.400-1 2 3.400-2 1.600v2.400l2 1.600-2 3.400-2.400-1-2.100 1.200L14 21h-4l-.4-2.600-2.100-1.200-2.400 1-2-3.400 2-1.600v-2.400l-2-1.600 2-3.400 2.400 1 2.100-1.200L10 3Z",
  left: "m14 6-6 6 6 6",
  right: "m10 6 6 6-6 6",
  // The game player: play and pause, fast forward, sound, full screen, the controller, a file and a restart.
  play: "M7 4v16l13-8L7 4Z",
  pause: "M7 4h3.500v16H7V4Zm6.500 0H17v16h-3.500V4Z",
  fast: "M3 5l8.500 7L3 19V5Zm9 0 8.500 7-8.500 7V5Z",
  sound: "M4 9h4l5-4v14l-5-4H4V9Zm12.500.5a4 4 0 0 1 0 5m2.500-7.500a8 8 0 0 1 0 10",
  muted: "M4 9h4l5-4v14l-5-4H4V9Zm12 1 5 5m0-5-5 5",
  expand: "M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5",
  pad: "M7 8h10a4.500 4.500 0 0 1 4.400 3.600l.6 3.200a2.500 2.500 0 0 1-4.300 2L16 15H8l-1.700 1.800a2.500 2.500 0 0 1-4.300-2l.6-3.200A4.500 4.500 0 0 1 7 8Zm1 2v4m-2-2h4m6.500-1v.2m2 2v.2",
  restart: "M4 12a8 8 0 1 0 2.500-5.800M4 4v5h5",
  download: "M12 4v11m-5-4.500 5 5 5-5M5 20h14",
  upload: "M12 16V5m-5 4.500 5-5 5 5M5 20h14",
  folder: "M3 6h6l2 2h10v11H3V6Z",
  // Save states: a floppy disk, and a step back.
  save: "M5 4h11l3.500 3.500V20H5V4Zm3 0v5h7V4M8 20v-6h8v6",
  undo: "M9 5 4 10l5 5M4 10h10a6 6 0 0 1 0 12h-3",
  keyboard: "M3 7h18v10H3V7Zm3 3h.2m2.800 0h.2m2.800 0h.2m2.800 0h.2m2.800 0h.2M7 14h10",
};

export type IconName = keyof typeof PATHS;

export function Icon({ name, className = "size-4" }: { name: IconName; className?: string }) {
  if (name === "grave") return <img src={tombstone} alt="" className={`sprite shrink-0 ${className}`} />;
  // One check mark everywhere (the Caught filter's chunky pixel tick), in the colour of the text around it.
  if (name === "check") return <NavIcon name="tick" className={`shrink-0 ${className}`} />;
  if (name === "lock" || name === "unlock" || name === "link" || name === "unlink") {
    return <NavIcon name={name} className={`shrink-0 ${className}`} />;
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden className={`shrink-0 ${className}`}>
      <path d={PATHS[name]} />
    </svg>
  );
}
