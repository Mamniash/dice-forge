import { Condition } from "./conditions";

// Original 24-unit line drawings, shared by the picker and the map.
const paths: Record<Condition, string> = {
  prone: "M3 19H21 M6 13a2 2 0 1 0 0 .1 M8 13l6 1 3-4 4 5 M10 14l-2 3",
  grappled: "M9 15l6-6 M10 7l3-3a5 5 0 0 1 7 7l-3 3 M14 17l-3 3a5 5 0 0 1-7-7l3-3",
  restrained: "M5 5l14 14 M5 12l7 7 M12 5l7 7 M19 5L5 19 M12 5l-7 7 M19 12l-7 7",
  stunned: "M3 12c0-5 5-9 10-9s8 4 8 8-4 7-8 7-7-3-7-6 2-5 5-5 5 2 5 4-2 4-4 3-2-3 0-3 M5 18l-2 3 M10 20v2",
  unconscious: "M4 5h7l-7 7h7 M13 13h7l-7 7h7",
  incapacitated: "M5 8h14v8H5z M3 12h2 M19 12h2 M8 12h2",
  paralyzed: "M4 7h16 M4 17h16 M7 4v16 M17 4v16 M10 12h4",
  petrified: "M3 19l3-12 8-4 7 8-2 9H5z M6 7l7 6 8-2 M13 13l-2 7",
  blinded: "M2 12Q12-2 22 12Q12 26 2 12 M12 9a3 3 0 1 0 .1 0 M3 3l18 18",
  deafened: "M5 10a7 7 0 1 1 14 0c0 4-5 5-5 9s-6 3-6 0 M9 10a3 3 0 0 1 6 0 M3 3l18 18",
  frightened: "M12 2a10 10 0 1 0 .1 0 M7 8l2 2 M17 8l-2 2 M12 13a2 3 0 1 0 .1 0",
  charmed: "M12 20L5 13C-2 5 8 1 12 8C16 1 26 5 19 13Z",
  poisoned: "M8 3h8 M10 3v6L4 18q-1 3 2 3h12q3 0 2-3l-6-9V3 M7 14h10 M10 17h1",
  invisible: "M3 12l3-4 M9 6l3-1 3 1 M18 8l3 4 M3 12l3 4 M9 18l3 1 3-1 M18 16l3-4 M12 10a2 2 0 1 0 .1 0",
  exhaustion: "M5 5l7 6 7-6 M5 13l7 6 7-6",
  dead: "M7 16Q3 15 3 10a9 8 0 0 1 18 0q0 5-4 6v4H7z M9 10a1 1 0 1 0 .1 0 M15 10a1 1 0 1 0 .1 0 M12 17v3",
  concentration: "M12 5a7 7 0 1 0 .1 0 M12 2v5 M12 17v5 M2 12h5 M17 12h5 M12 11a1 1 0 1 0 .1 0",
  burning: "M12 2Q21 10 19 16a7 7 0 1 1-14-2l3-6 2 4Q13 8 12 2 M10 20q-1-3 3-6l2 5",
  blessed: "M12 2l2 8 8 2-8 2-2 8-2-8-8-2 8-2z M5 5l1 1 M18 18l1 1",
  cursed: "M12 3a9 9 0 1 0 .1 0 M12 3l-4 9 11 6-14-1 11-5z",
};

export function conditionIcon(id: Condition) {
  const color = ["blessed", "concentration"].includes(id) ? "#ffd379"
    : ["burning", "dead", "cursed"].includes(id) ? "#ff858d"
    : ["grappled", "restrained", "prone"].includes(id) ? "#81daff" : "#dfceff";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 32 32">
    <circle cx="16" cy="16" r="15" fill="#222638" stroke="${color}" stroke-width="1.5"/>
    <path transform="translate(4 4)" d="${paths[id]}" fill="none" stroke="${color}" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`;
  return "data:image/svg+xml," + encodeURIComponent(svg);
}
