"use strict";

// Sprites are loaded from PokeAPI's public sprite repository. Without an
// internet connection the cards simply show no picture.
const SPRITE_URL = "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/";
const TYPES = ["Normal", "Fire", "Water", "Electric", "Grass", "Ice", "Fighting", "Poison",
  "Ground", "Flying", "Psychic", "Bug", "Rock", "Ghost", "Dragon", "Dark", "Steel"];

// Listed in the order the game's summary screen uses.
const STATS = [["hp", "HP"], ["attack", "Attack"], ["defense", "Defense"],
  ["sp_attack", "Sp. Atk"], ["sp_defense", "Sp. Def"], ["speed", "Speed"]];
const GENDERS = { male: ["♂", "Male"], female: ["♀", "Female"], none: ["", "Genderless"] };

const byId = (id) => document.getElementById(id);
const openCards = new Set();
let state = null;
let drawnRevision = null;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function typeBadge(type) {
  return element("span", `type type-${type.toLowerCase()}`, type);
}

function hpBar(mon) {
  const ratio = mon.max_hp ? mon.hp / mon.max_hp : 0;
  const wrapper = element("div", "hp");
  const bar = element("div", "bar");
  const fill = element("div", ratio > 0.5 ? "fill high" : ratio > 0.2 ? "fill mid" : "fill low");
  fill.style.width = `${Math.round(ratio * 100)}%`;
  bar.append(fill);
  wrapper.append(bar, element("span", null, `${mon.hp}/${mon.max_hp} HP`));
  return wrapper;
}

function natureText(mon) {
  const label = Object.fromEntries(STATS);
  if (!mon.nature_raises) return `${mon.nature} (neutral)`;
  return `${mon.nature} (+${label[mon.nature_raises]}, −${label[mon.nature_lowers]})`;
}

function statTable(mon) {
  const table = element("table", "stats");
  const header = element("tr");
  header.append(element("th", null, "Stat"), element("th", null, "IV"), element("th", null, "EV"));
  table.append(header);
  for (const [key, label] of STATS) {
    const row = element("tr");
    const name = element("td", null, label);
    if (key === mon.nature_raises) {
      name.className = "raised";
      name.textContent += " ▲";
    } else if (key === mon.nature_lowers) {
      name.className = "lowered";
      name.textContent += " ▼";
    }
    row.append(name, element("td", null, mon.ivs[key]), element("td", null, mon.evs[key]));
    table.append(row);
  }
  const total = Object.values(mon.evs).reduce((sum, value) => sum + value, 0);
  const footer = element("tr");
  footer.append(element("td", null, "EV total"), element("td"), element("td", null, `${total}/510`));
  table.append(footer);
  return table;
}

function card(mon) {
  const fainted = mon.location === "party" && mon.hp === 0 && !mon.is_egg;
  const node = element("article", fainted ? "card fainted" : "card");

  const sprite = element("img", "sprite");
  sprite.alt = "";
  sprite.loading = "lazy";
  sprite.src = SPRITE_URL + (mon.is_egg ? "egg" : mon.species_id) + ".png";
  sprite.addEventListener("error", () => { sprite.style.visibility = "hidden"; });

  const summary = element("div", "summary");
  const title = element("h3", null, mon.nickname);
  // Pokémon saved by an older version may lack newer details.
  const [symbol, genderName] = GENDERS[mon.gender] || ["", "Unknown"];
  if (symbol && !mon.is_egg) {
    const gender = element("span", `gender ${mon.gender}`, ` ${symbol}`);
    gender.title = genderName;
    title.append(gender);
  }
  if (mon.is_shiny && !mon.is_egg) title.append(element("span", "shiny", " ★"));
  summary.append(title);

  if (mon.is_egg) {
    summary.append(element("p", "sub", "Not hatched yet"));
  } else {
    summary.append(element("p", "sub", `${mon.species} · Lv. ${mon.level}`));
    const types = element("p");
    types.append(...mon.types.map(typeBadge));
    summary.append(types);
    summary.append(element("p", "sub", natureText(mon)));
  }
  summary.append(element("p", "route", mon.met_location));
  if (mon.location === "box") summary.append(element("p", "sub", `Slot ${mon.slot}`));
  if (mon.location === "party" && !mon.is_egg) summary.append(hpBar(mon));
  if (fainted) summary.append(element("p", "flag", "Fainted"));
  else if (mon.status) summary.append(element("p", "flag", mon.status));

  const top = element("div", "top");
  top.append(sprite, summary);
  node.append(top);

  if (!mon.is_egg) {
    const details = element("details");
    details.open = openCards.has(mon.key);
    details.addEventListener("toggle", () => {
      if (details.open) openCards.add(mon.key);
      else openCards.delete(mon.key);
    });
    const list = element("dl");
    const rows = [
      ["Gender", genderName],
      ["Nature", natureText(mon)],
      ["Ability", mon.ability],
      ["Item", mon.held_item || "None"],
      ["Moves", mon.moves.join(", ") || "None"],
      ["Met", `${mon.met_location}, Lv. ${mon.met_level}`],
      ["Trainer", mon.original_trainer],
    ];
    if (mon.egg_location) rows.push(["Egg from", mon.egg_location]);
    for (const [label, value] of rows) {
      list.append(element("dt", null, label), element("dd", null, value));
    }
    details.append(element("summary", null, "Details"), list);
    if (mon.ivs && mon.evs) details.append(statTable(mon));
    node.append(details);
  }
  return node;
}

function matches(mon) {
  const query = byId("search").value.trim().toLowerCase();
  const type = byId("type").value;
  // Eggs hide their species, so they must not match on it.
  const fields = mon.is_egg ? [mon.nickname, mon.met_location]
    : [mon.nickname, mon.species, mon.met_location];
  if (type && (mon.is_egg || !mon.types.includes(type))) return false;
  return !query || fields.some((value) => value.toLowerCase().includes(query));
}

function fill(container, mons, emptyText) {
  container.replaceChildren(...mons.map(card));
  if (!mons.length) container.append(element("p", "note", emptyText));
}

function draw() {
  if (!state) return;
  const bySlot = (a, b) => (a.box - b.box) || (a.slot - b.slot);
  const inArea = (area) => state.pokemon.filter((m) => m.location === area);
  const filtering = byId("search").value.trim() !== "" || byId("type").value !== "";
  const emptyText = filtering ? "No matches." : "Nothing here yet.";

  const party = inArea("party");
  byId("party-count").textContent = `${party.length}/6`;
  fill(byId("party"), party.filter(matches).sort(bySlot), emptyText);

  const boxed = inArea("box");
  byId("box-count").textContent = boxed.length;
  const shown = boxed.filter(matches).sort(bySlot);
  const groups = new Map();
  for (const mon of shown) {
    if (!groups.has(mon.box)) groups.set(mon.box, []);
    groups.get(mon.box).push(mon);
  }
  const sections = [...groups].map(([box, mons]) => {
    const section = element("div", "box");
    const grid = element("div", "grid");
    grid.append(...mons.map(card));
    section.append(element("h4", null, `Box ${box}`), grid);
    return section;
  });
  byId("boxes").replaceChildren(...sections);
  if (!sections.length) byId("boxes").append(element("p", "note", emptyText));

  const missing = inArea("missing");
  byId("missing-section").hidden = !missing.length;
  byId("missing-count").textContent = missing.length;
  fill(byId("missing"), missing.filter(matches), emptyText);

  const warning = byId("warning");
  warning.hidden = !state.unreadable.length;
  warning.textContent = `Could not read: ${state.unreadable.join(", ")}.`;
}

async function poll() {
  const status = byId("status");
  try {
    const response = await fetch("/api/state", { cache: "no-store" });
    // Signed out, or no longer in a run: start again from the top.
    if (response.status === 401 || response.status === 409) {
      location.reload();
      return;
    }
    if (!response.ok) throw new Error(response.statusText);
    state = await response.json();
    const who = state.trainer ? ` Trainer ${state.trainer.name} (ID ${state.trainer.id}).` : "";
    status.className = `status ${state.status}`;
    status.textContent = state.message + who;
    // Redraw only on changes so open details and scrolling are left alone.
    if (state.revision !== drawnRevision) {
      drawnRevision = state.revision;
      draw();
    }
  } catch {
    status.className = "status error";
    status.textContent = "The server is not responding.";
    drawnRevision = null;
  }
  setTimeout(poll, 1000);
}

for (const type of TYPES) byId("type").append(new Option(type, type));
byId("search").addEventListener("input", draw);
byId("type").addEventListener("change", draw);
window.startDashboard = poll;
