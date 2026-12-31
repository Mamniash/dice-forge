import { effectConditions, type Effect } from "./effects";
export type { Effect } from "./effects";
import { getPluginId } from "../plugin/getPluginId";
import { forge, stat } from "./trialRules";

const exhaustionLevels = {
  exhaustionI: "Истощение I",
  exhaustionII: "Истощение II",
  exhaustionIII: "Истощение III",
  exhaustionIV: "Истощение IV",
  exhaustionV: "Истощение V",
} as const;

export const conditions = {
  prone: "Сбит с ног",
  grappled: "Схвачен",
  restrained: "Опутан",
  stunned: "Ошеломлён",
  unconscious: "Без сознания",
  incapacitated: "Недееспособен",
  paralyzed: "Парализован",
  petrified: "Окаменел",
  blinded: "Ослеплён",
  frightened: "Испуган",
  charmed: "Очарован",
  poisoned: "Отравлен",
  invisible: "Невидим",
  concentration: "Концентрация",
  burning: "Горит",
  blessed: "Благословлён",
  cursed: "Проклят",
  ...exhaustionLevels,
} as const;

export type Condition = keyof typeof conditions;
export const conditionIds = Object.keys(conditions) as Condition[];
const levels = Object.keys(exhaustionLevels) as Condition[];
export const conditionKey = getPluginId("conditions");
export const undoKey = getPluginId("health-undo");
type State = Partial<Record<Condition, string[]>>;
type Metadata = Record<string, unknown>;

export function readConditions(metadata: Metadata): State {
  const raw = metadata[conditionKey] as (State & { exhaustion?: string[] }) | undefined;
  const state: State = {};
  for (const id of conditionIds) {
    const sources = raw?.[id] ?? (id === "exhaustionI" ? raw?.exhaustion : undefined);
    if (Array.isArray(sources) && sources.length && sources.every(s => typeof s === "string")) {
      state[id] = [...sources];
    }
  }
  // Keep the highest level if a token was saved with multiple levels.
  const active = levels.filter(id => state[id]);
  for (const id of active.slice(0, -1)) delete state[id];
  return state;
}

export function exhaustionPenalty(metadata: Metadata) {
  const state = readConditions(metadata);
  return 2 * (levels.findIndex(id => state[id]) + 1);
}

function add(state: State, id: Condition, source: string) {
  const sources = state[id] ??= [];
  if (!sources.includes(source)) sources.push(source);
}

function store(metadata: Metadata, state: State) {
  if (Object.keys(state).length) metadata[conditionKey] = state;
  else delete metadata[conditionKey];
}

export function toggleCondition(metadata: Metadata, id: Condition) {
  const state = readConditions(metadata);
  if (state[id]) delete state[id];
  else {
    if (levels.includes(id)) {
      for (const level of levels) delete state[level];
    }
    add(state, id, "manual");
  }
  store(metadata, state);
}

export function removeCondition(metadata: Metadata, id: Condition) {
  const state = readConditions(metadata);
  const sources = state[id];
  if (!sources) return;
  delete state[id];
  const level = levels.indexOf(id);
  if (level > 0) state[levels[level - 1]] = sources;
  store(metadata, state);
}

export function applyCombatConditions(
  metadata: Metadata, ids: Condition[], source: string, undo: boolean,
  previous?: { id: Condition; sources: string[] },
) {
  const state = readConditions(metadata);
  let replaced: typeof previous;
  for (const id of ids) {
    if (undo) {
      if (!state[id]?.includes(source)) continue;
      state[id] = state[id]!.filter(value => value !== source);
      if (!state[id]!.length) {
        delete state[id];
        if (levels.includes(id) && previous) state[previous.id] = previous.sources;
      }
    } else {
      if (levels.includes(id)) {
        const current = levels.find(level => state[level]);
        if (current && current !== id) {
          replaced = { id: current, sources: state[current]! };
          delete state[current];
        }
      }
      add(state, id, source);
    }
  }
  store(metadata, state);
  return replaced;
}

export function applyEffect(metadata: Metadata, effect: Effect, source: string) {
  const state = readConditions(metadata);
  for (const id of effectConditions(effect)) add(state, id, source);
  store(metadata, state);
}

export function resolveSaveEffect(
  metadata: Metadata, effect: Effect, source: string, success: boolean, repeat: boolean,
) {
  if (!repeat) {
    if (!success) applyEffect(metadata, effect, source);
    return;
  }
  if (!success) return;
  const state = readConditions(metadata);
  for (const id of effectConditions(effect)) {
    const sources = state[id];
    if (!sources?.includes(source)) continue;
    state[id] = sources.filter(value => value !== source);
    if (!state[id]?.length) delete state[id];
  }
  store(metadata, state);
}

const heroes = new Set(["Ашёт", "Гон", "Анусрах", "Дон", "Кон Чен Ый"]);
export function heroHp(metadata: Metadata) {
  const name = metadata[forge + "name"];
  if (typeof name !== "string" || !heroes.has(name.trim())) return;
  return stat(metadata[forge + "Z005"]);
}

export function syncHeroConditions(metadata: Metadata, previous?: number, undo = false) {
  const hp = stat(metadata[forge + "Z005"]);
  if (hp === undefined || !metadata[forge + "name"]) return;
  const state = readConditions(metadata);
  if (hp === 0 && previous !== undefined && previous > 0 && heroHp(metadata) !== undefined) {
    if (state.exhaustionV?.includes("fatal-exhaustion")) return;
    add(state, "unconscious", "zero-hp");
    add(state, "prone", "zero-hp");
  } else if (hp > 0 && (previous === 0 || state.unconscious?.includes("zero-hp"))) {
    if (state.unconscious) {
      state.unconscious = state.unconscious.filter(source => source !== "zero-hp");
      if (!state.unconscious.length) delete state.unconscious;
    }
    if (undo && state.prone) {
      state.prone = state.prone.filter(source => source !== "zero-hp");
      if (!state.prone.length) delete state.prone;
    }
    if (previous === 0 && !undo) {
      const current = levels.findIndex(id => state[id]);
      if (current === levels.length - 1) {
        // Forge displays its death marker at zero HP. The last visible level is V.
        metadata[forge + "Z005"] = 0;
        add(state, "exhaustionV", "fatal-exhaustion");
      } else {
        if (current >= 0) delete state[levels[current]];
        add(state, levels[current + 1], "recovery");
      }
    }
  } else return;
  store(metadata, state);
}
