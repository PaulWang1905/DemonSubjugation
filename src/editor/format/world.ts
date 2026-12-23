// The world of a project, as a player meets it, read from its scripts and
// resources: for every map the scripts that show it and where they put the
// view, who stands on it (createnpc / createbox, with the line that does it),
// which cells have events and what handles them, where its exits lead; the
// player's start; the story flags and variables used and where; and who
// refers to what, with a renumbering that updates every reference.
//
// How the engine runs scripts (src/engine/fmj/scene/ScreenMainGame.ts,
// script/ScriptVM.ts), which the index follows:
// - A new game clears every flag and variable and starts script 1-1 at its
//   first instruction (not at an event).
// - startchapter starts another script at its first instruction; the map,
//   the view and the party stay, people and objects are cleared, and so are
//   variables 200-239.
// - Talking to (or pressing OK facing) person / object n runs event n of the
//   running script; walking into, or facing, a map cell with event number n
//   runs event 40 + n of whichever script is running, which is often not the
//   one that showed the map: 伏魔记's doors show the next map and switch to
//   that map's own script (runningMaps, MapInfo.runBy).
// - The leader keeps its place on the screen: loadmap moves the view, and the
//   view follows the leader, so the leader stands on map tile view + its
//   screen place, set by the first createactor of the game (usually 4, 3).
import { decodeMap, resourceName, subTypeName } from "./decode";
import { assemble, scriptSource } from "./gut";
import { findEntry, type LibArchive, type LibEntry } from "./lib";
import { fieldsFor, readField, readMagicChain, writeField, type Field } from "./schema";
import { operandRefs, type NameResolver, type ResourceRef } from "./commands";
import {
  entryStep,
  labelTarget,
  parseScript,
  replaceSpan,
  successors,
  toSource,
  type EventGroup,
  type ScriptModel,
  type Span,
} from "./scriptModel";
import { flagName, moveResourceNote, resourceNote, variableName, type ProjectNotes } from "./notes";
import { Lru, projectMemo } from "./memo";

// ---------------------------------------------------------------------------
// Types

/** "resType-type-index", as the editor keys resources. */
export const resKey = (resType: number, type: number, index: number): string => `${resType}-${type}-${index}`;

/** Split a resource key. */
export function parseKey(key: string): { resType: number; type: number; index: number } {
  const [resType, type, index] = key.split("-").map(Number);
  return { resType, type, index };
}

/** A line of a script. */
export interface Where {
  /** The script's key ("1-1-2"). */
  script: string;
  stepId: number;
  /** 1-based line of the script's text. */
  line: number;
  /** The entry label of the event group the line is in (null: start code without a label). */
  group: string | null;
  /** The events that group runs (empty for the start code). */
  events: number[];
  /** The line is in the code run when the script starts. */
  start: boolean;
}

export interface ScriptInfo {
  key: string;
  entry: LibEntry;
  /** The text the editor shows (the author's, else a disassembly). */
  source: string;
  model: ScriptModel;
  /** The source is the author's own (not a disassembly). */
  authored: boolean;
  /** The maps this script shows (loadmap). */
  maps: string[];
  /** The maps it can be the running script on (its events run there; see MapInfo.runBy). */
  runsOn: string[];
}

/** Someone a script puts on a map. */
export interface Placement extends Where {
  kind: "person" | "object";
  /** The number 1-40 it is placed as (talking to it runs event `id`). */
  id: number;
  /** The NPC (3-2-n) or object (3-4-n) resource. */
  resource: string;
  name: string;
  x: number;
  y: number;
  /** The map it is placed on (null when the script loads none). */
  map: string | null;
  /** Not on every path of its code (it depends on a flag, a variable…). */
  conditional: boolean;
}

/** A loadmap: a script showing a map. */
export interface MapLoad extends Where {
  map: string;
  cameraX: number;
  cameraY: number;
}

/** Where a path through the scripts leaves the player. */
export interface Arrival {
  map: string;
  cameraX: number;
  cameraY: number;
  /** The leader's map tile (null when its screen place is unknown). */
  x: number | null;
  y: number | null;
  /** The loadmap that shows the map. */
  load: Where;
  /** The only place the event leads: every way through it ends here (no flag, choice or fight decides). */
  certain: boolean;
}

/** What makes an event run. */
export type Trigger = { kind: "tile"; mapEvent: number; cells: { x: number; y: number }[] } | { kind: "person"; id: number };

/** An event that takes the player to a map (or elsewhere on the same one). */
export interface Exit {
  /** The map the event is on. */
  from: string;
  trigger: Trigger;
  /** The script and event that run. */
  script: string;
  event: number;
  label: string | null;
  /** Where it can lead (several when flags or choices decide). */
  targets: Arrival[];
  /**
   * Some way through it leads where the index cannot follow: a switch to a
   * script that does not exist, or paths too many or too long to walk (the
   * map is then known only at run time). Such an exit may have no targets.
   */
  unknown?: boolean;
}

/** Map cells with one event number, and what runs there. */
export interface CellEvent {
  mapEvent: number;
  cells: { x: number; y: number }[];
  /** Scripts that can be running on the map (runBy) and handle event 40 + n. */
  handlers: { script: string; label: string | null; line: number }[];
}

export interface MapInfo {
  key: string;
  type: number;
  index: number;
  name: string;
  width: number;
  height: number;
  tileset: number;
  loadedBy: MapLoad[];
  /**
   * The scripts that can be the running one while the player walks here: those
   * whose code ends with the map shown (often not the one that loads it: a door
   * loads the map and switches to the map's own script). Their events handle
   * the map's cells.
   */
  runBy: string[];
  people: Placement[];
  /** deletenpc / deletebox lines while the map is shown. */
  removals: (Where & { id: number })[];
  eventCells: CellEvent[];
  exits: Exit[];
  /** Exits of other maps (and this one) that lead here. */
  entrances: Exit[];
}

/** Where a new game puts the player. */
export interface PlayerStart {
  /** The script running when the player first gets control. */
  script: string;
  map: string;
  cameraX: number;
  cameraY: number;
  screenX: number;
  screenY: number;
  /** The leader's map tile. */
  x: number;
  y: number;
  load: Where;
  /** The createactor that set the leader's screen place (null: none, 4, 3 assumed). */
  actor: Where | null;
  /** Flags set on the way (known set afterwards). */
  flagsSet: number[];
}

export interface FlagUse extends Partial<Where> {
  flag: number;
  access: "read" | "set" | "clear";
  /** A resource that uses it (an item that sets it while worn). */
  resource?: string;
}

export interface VariableUse extends Where {
  variable: number;
  access: "read" | "write" | "modify";
}

/** One place that refers to a resource. */
export interface Reference {
  /** The resource that refers ("1-1-2" a script, "3-3-4" a monster…). */
  from: string;
  /** The resource referred to (it may not exist). */
  target: string;
  /** script: an operand; field: a record field; tileset: a map's tileset; spellList: an entry of a spell list; implicit: by number (a party member's portrait). */
  via: "script" | "field" | "tileset" | "spellList" | "implicit";
  /** Script references: the line, operand and (shop lists) the pair. */
  where?: Where;
  operand?: number;
  pair?: number;
  /** Field references: the field. */
  field?: Field;
  /** Spell list references: the position. */
  position?: number;
  /** Implicit references: what it is ("portrait"). */
  note?: string;
}

export interface WorldIndex {
  scripts: Map<string, ScriptInfo>;
  maps: Map<string, MapInfo>;
  /** The player's start, or null when script 1-1 shows no map. */
  start: PlayerStart | null;
  /** All placements, in script order. */
  placements: Placement[];
  exits: Exit[];
  flags: Map<number, FlagUse[]>;
  variables: Map<number, VariableUse[]>;
  /** References by target key. */
  refsTo: Map<string, Reference[]>;
  /** References by referring key. */
  refsFrom: Map<string, Reference[]>;
  /** The leader's screen place assumed for exits (from the start). */
  playerScreen: { x: number; y: number };
}

// ---------------------------------------------------------------------------
// Building

const num = (v: unknown) => v as number;

const groupIndex = new WeakMap<ScriptModel, (EventGroup | undefined)[]>();
function groupAt(model: ScriptModel, i: number): EventGroup | undefined {
  let at = groupIndex.get(model);
  if (!at) {
    at = new Array(model.steps.length);
    for (const g of model.groups) for (let k = g.from; k < g.to; k++) at[k] = g;
    groupIndex.set(model, at);
  }
  return at[i];
}

function whereOf(script: string, model: ScriptModel, i: number): Where {
  const g = groupAt(model, i);
  const s = model.steps[i];
  return { script, stepId: s.id, line: s.line, group: g?.label ?? null, events: g?.events ?? [], start: g?.start ?? false };
}

/** Per script model: each step's successors, and the map a loadmap shows (null elsewhere). */
const graphs = new WeakMap<ScriptModel, { succ: number[][]; shows: (string | null)[] }>();
function graphOf(model: ScriptModel): { succ: number[][]; shows: (string | null)[] } {
  let g = graphs.get(model);
  if (!g) {
    const succ = model.steps.map((_, i) => successors(model, i));
    const shows = model.steps.map((s) => (s.kind === "instruction" && s.op.name === "loadmap" ? resKey(2, num(s.values[0]), num(s.values[1])) : null));
    graphs.set(model, (g = { succ, shows }));
  }
  return g;
}

/**
 * The maps current at each instruction: from the start (inherited: null) and
 * from each event (the maps the start code leaves). `inherited`: the maps the
 * script can be started on (see runningMaps); events of a script whose start
 * code shows no map run on those (else, failing all, on any map it shows).
 */
function mapsAtSteps(model: ScriptModel, inherited?: ReadonlySet<string>): Map<number, Set<string | null>> {
  const at = new Map<number, Set<string | null>>();
  const { succ, shows } = graphOf(model);
  const run = (entry: number, initial: Set<string | null>) => {
    // (two stacks: the step and the map shown)
    const steps: number[] = [];
    const maps: (string | null)[] = [];
    for (const m of initial) (steps.push(entry), maps.push(m));
    while (steps.length) {
      const i = steps.pop()!;
      const m = maps.pop()!;
      let set = at.get(i);
      if (!set) at.set(i, (set = new Set()));
      if (set.has(m)) continue;
      set.add(m);
      const out = shows[i] ?? m;
      for (const n of succ[i]) (steps.push(n), maps.push(out));
    }
  };
  const entry = entryStep(model);
  // the start code runs on the map the script is started on (unknown: null)
  if (entry >= 0) run(entry, new Set([null, ...(inherited ?? [])]));
  // events run on the map the start code left (or, failing that, any map the script shows)
  const ends = new Set<string | null>();
  for (const [i, set] of at) if (successors(model, i).length === 0) for (const m of set) ends.add(m);
  const loaded = new Set<string>();
  for (const s of model.steps) if (s.kind === "instruction" && s.op.name === "loadmap") loaded.add(resKey(2, num(s.values[0]), num(s.values[1])));
  const endMaps = new Set([...ends].filter((m): m is string => m !== null));
  let initial: Set<string | null>;
  if (inherited) {
    // the start code leaves the map it was started on where it shows none
    const on = new Set<string | null>([...endMaps, ...(ends.has(null) || !ends.size ? inherited : [])]);
    initial = on.size ? on : new Set([null]);
  } else initial = endMaps.size ? endMaps : loaded.size ? new Set(loaded) : new Set([null]);
  for (const e of model.events) {
    if (!e.label) continue;
    const t = labelTarget(model, e.label);
    if (t >= 0) run(t, initial);
  }
  return at;
}

/**
 * The maps each script runs on, for its events: a script started by
 * startchapter / callchapter keeps the map shown when it was started (the
 * hub script of a town is started right after the town's loadmap, by the
 * script of the house the player leaves), so its events happen there and not
 * on the maps its own exits show. Worked out to a fixed point over the
 * scripts; maps a script's start code shows itself come from mapsAtSteps.
 */
function* runningMaps(scripts: Map<string, ScriptInfo>): Generator<void, { inherited: Map<string, Set<string>>; mapsAt: Map<string, Map<number, Set<string | null>>> }> {
  const inherited = new Map<string, Set<string>>([...scripts.keys()].map((k) => [k, new Set<string>()]));
  const mapsAt = new Map<string, Map<number, Set<string | null>>>();
  // scripts to (re)visit: all at first, then those started on more maps than before
  let dirty = new Set(scripts.keys());
  for (let round = 0; dirty.size && round < 200; round++) {
    const next = new Set<string>();
    for (const key of dirty) {
      const info = scripts.get(key)!;
      const at = mapsAtSteps(info.model, inherited.get(key)!);
      mapsAt.set(key, at);
      info.model.steps.forEach((s, i) => {
        if (s.kind !== "instruction" || (s.op.name !== "startchapter" && s.op.name !== "callchapter")) return;
        const target = resKey(1, num(s.values[0]), num(s.values[1]));
        const into = inherited.get(target);
        if (!into) return;
        for (const m of at.get(i) ?? [])
          for (const k of m === null ? inherited.get(key)! : [m])
            if (!into.has(k)) {
              into.add(k);
              next.add(target);
            }
      });
      yield;
    }
    dirty = next;
  }
  return { inherited, mapsAt };
}

/**
 * The maps a script can leave the player in control on, while it is the
 * running script (so its events handle those maps' cells): where its start
 * code ends (callback, return, the end; not a switch to another script), and
 * then where its events end, run from those maps, until nothing new turns up.
 * `inherited`: the maps it is started on (runningMaps).
 */
function controlMaps(model: ScriptModel, inherited: ReadonlySet<string>): Set<string> {
  const out = new Set<string>();
  const { succ, shows } = graphOf(model);
  // the maps each step has been reached with
  const seen: (Set<string | null> | undefined)[] = [];
  const steps: number[] = [];
  const maps: (string | null)[] = [];
  const enter = (i: number, m: string | null) => {
    if (i < 0) return;
    const set = (seen[i] ??= new Set());
    if (set.has(m)) return;
    set.add(m);
    steps.push(i);
    maps.push(m);
  };
  const entry = entryStep(model);
  for (const m of [null, ...inherited]) enter(entry, m);
  const targets = model.events.flatMap((e) => (e.label ? [labelTarget(model, e.label)] : []));
  while (steps.length) {
    const i = steps.pop()!;
    const m = maps.pop()!;
    const s = model.steps[i];
    const next = succ[i];
    const here = shows[i] ?? m;
    for (const n of next) enter(n, here);
    if (next.length || (s.kind === "instruction" && (s.op.name === "startchapter" || s.op.name === "gameover")) || here === null || out.has(here)) continue;
    // the player has control on `here`: any of the script's events can run there
    out.add(here);
    for (const t of targets) enter(t, here);
  }
  return out;
}

/** Scripts in number order ("1-1-2" before "1-1-10"). */
const byScript = (a: string, b: string) => {
  const x = parseKey(a);
  const y = parseKey(b);
  return x.type - y.type || x.index - y.index;
};

/** Whether some path from `entry` to an end avoids step `avoid`. */
function avoidable(model: ScriptModel, entry: number, avoid: number): boolean {
  if (entry === avoid) return false;
  const seen = new Set<number>([entry]);
  const stack = [entry];
  while (stack.length) {
    const i = stack.pop()!;
    const next = successors(model, i);
    if (!next.length) return true;
    for (const n of next) if (n !== avoid && !seen.has(n)) (seen.add(n), stack.push(n));
  }
  return false;
}

/** The entry instruction of a group. */
function groupEntry(model: ScriptModel, g: EventGroup): number {
  if (g.start) return entryStep(model);
  return g.label ? labelTarget(model, g.label) : -1;
}

// --- paths through the scripts ----------------------------------------------
//
// A big game has many paths (伏魔圆梦's events walk over a million states),
// so a state on a path is small: where it is (script, map, view, screen
// place, party, call stack…), shared by the states at the same place, and its
// step, variables and flags, the last two interned (a number stands for each
// distinct set, in its order). Two states are the same when these numbers
// are, exactly as when their text was compared.

/** Where a path ends: its place and what it knows (as the index reads it). */
interface PathState {
  script: string;
  i: number;
  map: string | null;
  cam: [number, number] | null;
  /** The leader's screen place (null: unknown). */
  screen: [number, number] | null;
  /** Party members (null: unknown). */
  party: number | null;
  vars: Map<number, number>;
  flags: Map<number, boolean>;
  load: Where | null;
  actor: Where | null;
  switches: number;
  flagsSet: number[];
}

interface PathEnd {
  state: PathState;
  /** How the path ended: callback / return (the player gets control), gameover, or lost (budget, unknown jump). */
  how: "control" | "gameover" | "lost";
  /** Lost at a script switch (to a missing script, or one switch too many). */
  switching?: boolean;
}

/** The place of a path: what changes seldom along it. */
interface Place {
  script: string;
  model: ScriptModel | undefined;
  map: string | null;
  cam: [number, number] | null;
  screen: [number, number] | null;
  party: number | null;
  /** Flags the path knows nothing of are clear (a new game) rather than unknown. */
  flagsClear: boolean;
  load: Where | null;
  actor: Where | null;
  switches: number;
  /** Where scripts run by callchapter go back to on return (innermost last). */
  calls: { script: string; i: number }[] | undefined;
  /** Variables the path knows nothing of are 0: all of them (a new game), or only 200-239 (another script started). */
  zero: "all" | "locals" | "none";
  /** The script, map, view, screen place, `zero` and calls, interned (PathTables.place). */
  id: number;
  /** The map, view and screen place as text (an exit's target), once asked for. */
  target?: string;
}

/** A state on a path: its place, step, variables and flags (interned), the flags set on the way (when the walk keeps them). */
interface Walker {
  p: Place;
  i: number;
  vid: number;
  fid: number;
  flagsSet: number[];
}

/** What a walk did with the walks after script switches: found one (`hit`), started one (`make`), finished it (`set`). */
type MemoOp = { op: "hit"; mk: string; value: Ends } | { op: "make"; mk: string } | { op: "set"; mk: string; value: Ends };

/** A walk for an exit, kept for the next index: where it started, what it read, what it found. */
interface WalkRecord {
  start: string;
  ends: Ends;
  /** The scripts it read, by their text (undefined: no such script). */
  touched: Map<string, string | undefined>;
  log: MemoOp[];
}

/** Two places the same for an exit's target (map, view, screen place, the loadmap). */
function samePlace(a: Place, b: Place): boolean {
  if (a === b) return true;
  const x = a.load;
  const y = b.load;
  return (
    a.map === b.map &&
    String(a.cam) === String(b.cam) &&
    String(a.screen) === String(b.screen) &&
    (x === y || (!!x && !!y && x.script === y.script && x.stepId === y.stepId && x.line === y.line && x.group === y.group && x.start === y.start && String(x.events) === String(y.events)))
  );
}
/** Two walks' ends the same, as an exit reads them. */
function sameEnds(a: Ends, b: Ends): boolean {
  return a === b || (a.stays === b.stays && a.unknown === b.unknown && a.targets.length === b.targets.length && a.targets.every((p, i) => samePlace(p, b.targets[i])));
}

/**
 * Whether a walk kept from the last index would go as it went (the scripts
 * it read are as they were, and every walk after a script switch it found or
 * started is found or missing now as then); if so, the walks it started are
 * put in `memo` as they were, as if it had been walked again.
 */
function replay(r: WalkRecord, scripts: Map<string, ScriptInfo>, memo: Map<string, Ends>, tables: PathTables): boolean {
  for (const [k, text] of r.touched) if (scripts.get(k)?.source !== text) return false;
  const made = new Map<string, Ends>();
  const get = (mk: string) => made.get(mk) ?? memo.get(mk);
  for (const o of r.log) {
    if (o.op === "hit") {
      const v = get(o.mk);
      if (!v || !sameEnds(v, o.value)) return false;
    } else if (o.op === "make") {
      if (get(o.mk)) return false;
      made.set(o.mk, new Ends(tables, false));
    } else made.set(o.mk, o.value);
  }
  for (const [mk, v] of made) memo.set(mk, v);
  return true;
}
/** The walks for exits of the last index built (by where they start, in order). */
let lastWalks = new Map<string, WalkRecord[]>();

/**
 * Where the paths of a walk end. Every end in order (`full`, for the start),
 * or what an exit needs of them: the places the player gets control on with
 * a map shown (the first end for each map, view and screen place, in order),
 * whether some path gives control without showing a map (`stays`), and
 * whether some path is lost after showing a map or switching script
 * (`unknown`).
 */
class Ends {
  readonly list: PathEnd[] = [];
  readonly targets: Place[] = [];
  private keys = new Set<string>();
  stays = false;
  unknown = false;
  constructor(
    private readonly tables: PathTables,
    readonly full: boolean,
  ) {}
  add(w: Walker, how: PathEnd["how"], switching?: boolean): void {
    if (this.full) {
      this.list.push(this.tables.end(w, how, switching));
      return;
    }
    const p = w.p;
    if (how === "lost") {
      if (p.load || p.switches > 0 || switching) this.unknown = true;
    } else if (how === "control") this.target(p);
  }
  private target(p: Place): void {
    if (!p.load || !p.map || !p.cam) {
      this.stays = true;
      return;
    }
    const k = (p.target ??= `${p.map}|${p.cam}|${p.screen}`);
    if (this.keys.has(k)) return;
    this.keys.add(k);
    this.targets.push(p);
  }
  /** The ends of a walk taken from here (after a script switch). */
  merge(sub: Ends): void {
    for (const p of sub.targets) this.target(p);
    if (sub.stays) this.stays = true;
    if (sub.unknown) this.unknown = true;
  }
}

const b8 = (v: number) => v & 0xff;

/** Whether two variable sets have the same entries in the same order (NaN, unknown, equals NaN). */
function sameEntries(a: Map<number, number>, b: Map<number, number>): boolean {
  if (a.size !== b.size) return false;
  const x = a.entries();
  for (const [k, v] of b) {
    const [k2, v2] = x.next().value as [number, number];
    if (k !== k2 || !(v === v2 || (Number.isNaN(v) && Number.isNaN(v2)))) return false;
  }
  return true;
}
const ZERO = { all: 0, locals: 1, none: 2 } as const;

/** The interned variable and flag sets and places of one index's walks (told apart by their text). */
class PathTables {
  private varIds = new Map<number, number[]>();
  private varSets: Map<number, number>[] = [];
  /** By variable set: the set after a change (by the change, a small number). */
  private varSteps: Map<number, number>[] = [];
  private varLocals = new Map<number, number>();
  private flagIds = new Map<string, number>();
  private flagSets: Map<number, boolean>[] = [];
  private flagSteps = new Map<string, number>();
  private placeIds = new Map<string, number>();
  constructor(readonly scripts: Map<string, ScriptInfo>) {}

  /** The id of a variable set (the same entries in the same order, the same id). */
  vars(m: Map<number, number>): number {
    // (by a hash of the entries in order, then compared entry by entry)
    let h = 0x811c9dc5;
    for (const [k, v] of m) {
      h = Math.imul(h ^ k, 0x01000193);
      h = Math.imul(h ^ (Number.isNaN(v) ? 0x1000 : v), 0x01000193);
    }
    h = Math.imul(h ^ m.size, 0x01000193);
    const bucket = this.varIds.get(h);
    if (bucket) {
      for (const id of bucket) if (sameEntries(this.varSets[id], m)) return id;
    }
    const id = this.varSets.length;
    this.varSets.push(m);
    if (bucket) bucket.push(id);
    else this.varIds.set(h, [id]);
    return id;
  }

  flags(m: Map<number, boolean>): number {
    const k = String([...m]);
    let id = this.flagIds.get(k);
    if (id === undefined) {
      id = this.flagSets.length;
      this.flagIds.set(k, id);
      this.flagSets.push(m);
    }
    return id;
  }

  varSet(id: number): Map<number, number> {
    return this.varSets[id];
  }
  flagSet(id: number): Map<number, boolean> {
    return this.flagSets[id];
  }

  /** A variable's value on a path, or undefined when unknown. */
  getVar(w: Walker, k: number): number | undefined {
    const v = this.varSets[w.vid].get(k);
    if (v !== undefined) return Number.isNaN(v) ? undefined : v;
    const z = w.p.zero;
    return z === "all" || (z === "locals" && k >= 200) ? 0 : undefined;
  }

  /** The path's variables with one changed (undefined: now unknown). */
  withVar(w: Walker, k: number, v: number | undefined): number {
    const zero = w.p.zero;
    const key = (ZERO[zero] * 256 + k) * 257 + (v === undefined ? 0 : v + 1);
    const steps = (this.varSteps[w.vid] ??= new Map());
    let id = steps.get(key);
    if (id === undefined) {
      const out = new Map(this.varSets[w.vid]);
      if (v === undefined) {
        out.delete(k);
        // unknown, though `zero` would say 0: keep it unknown by marking it
        if (zero === "all" || (zero === "locals" && k >= 200)) out.set(k, NaN);
      } else out.set(k, v);
      id = this.vars(out);
      steps.set(key, id);
    }
    return id;
  }

  /** The path's variables without 200-239 (another script started). */
  globals(vid: number): number {
    let id = this.varLocals.get(vid);
    if (id === undefined) {
      id = this.vars(new Map([...this.varSets[vid]].filter(([k]) => k < 200)));
      this.varLocals.set(vid, id);
    }
    return id;
  }

  withFlag(fid: number, f: number, set: boolean): number {
    const key = `${fid}|${f}|${set ? 1 : 0}`;
    let id = this.flagSteps.get(key);
    if (id === undefined) {
      id = this.flags(new Map(this.flagSets[fid]).set(f, set));
      this.flagSteps.set(key, id);
    }
    return id;
  }

  /** What the walk under way reads (walkExits keeps it, to know when the walk can be taken again as it was). */
  touched: Map<string, string | undefined> | null = null;
  log: MemoOp[] | null = null;

  /** A script's model (noted as read by the walk under way). */
  model(key: string): ScriptModel | undefined {
    const info = this.scripts.get(key);
    this.touched?.set(key, info?.source);
    return info?.model;
  }

  private varTexts: string[] = [];
  private flagTexts: string[] = [];
  /** A variable set as text (its entries in order), as walks after a script switch are told apart. */
  varText(id: number): string {
    return (this.varTexts[id] ??= String([...this.varSets[id]]));
  }
  flagText(id: number): string {
    return (this.flagTexts[id] ??= String([...this.flagSets[id]]));
  }

  /** A place with some of it changed (its script's model and its id worked out again). */
  place(from: Omit<Place, "id" | "model"> & { model?: ScriptModel }, patch: Partial<Place>): Place {
    const p: Place = { ...from, ...patch, target: undefined } as Place;
    if (patch.script !== undefined || !p.model) p.model = this.model(p.script);
    const k = `${p.script}|${p.map}|${p.cam}|${p.screen}|${p.zero}|${p.calls?.map((c) => `${c.script}:${c.i}`) ?? ""}`;
    let id = this.placeIds.get(k);
    if (id === undefined) this.placeIds.set(k, (id = this.placeIds.size));
    p.id = id;
    return p;
  }

  /** A path end as the index reads it. */
  end(w: Walker, how: PathEnd["how"], switching?: boolean): PathEnd {
    const { p, i, vid, fid, flagsSet } = w;
    const state: PathState = { script: p.script, i, map: p.map, cam: p.cam, screen: p.screen, party: p.party, vars: this.varSets[vid], flags: this.flagSets[fid], load: p.load, actor: p.actor, switches: p.switches, flagsSet };
    return switching === undefined ? { state, how } : { state, how, switching };
  }
}

/** Per script model: the next instruction after each step, and each label's instruction. */
interface Flow {
  fall: Int32Array;
  labels: Map<string, number>;
}
const flows = new WeakMap<ScriptModel, Flow>();
function flowOf(model: ScriptModel): Flow {
  let f = flows.get(model);
  if (!f) {
    const n = model.steps.length;
    const fall = new Int32Array(n);
    let next = -1;
    for (let j = n - 1; j >= 0; j--) {
      fall[j] = next;
      const k = model.steps[j].kind;
      if (k === "instruction" || k === "data") next = j;
    }
    flows.set(model, (f = { fall, labels: new Map() }));
  }
  return f;
}
function labelAt(model: ScriptModel, flow: Flow, v: unknown): number {
  if (typeof v !== "string") return -1;
  let t = flow.labels.get(v);
  if (t === undefined) flow.labels.set(v, (t = labelTarget(model, v)));
  return t;
}


/**
 * The states a walk has seen, by place, step, variables and flags: a hash
 * set of number quadruples (open addressing). Emptied in a moment for the
 * next walk (each slot remembers the walk that filled it), and kept for it:
 * a walk takes one from `seenPool` and gives it back.
 */
class Seen {
  private keys = new Int32Array(1024 * 4);
  private stamp = new Int32Array(1024);
  private now = 1;
  private size = 0;
  clear(): void {
    this.now++;
    this.size = 0;
  }
  /** Add a state; false when it was there. */
  add(a: number, b: number, c: number, d: number): boolean {
    if (this.size * 2 >= this.stamp.length) this.grow();
    return this.put(a, b, c, d);
  }
  private put(a: number, b: number, c: number, d: number): boolean {
    const { keys, stamp, now } = this;
    const mask = stamp.length - 1;
    let h = Math.imul(a ^ Math.imul(b, 0x9e3779b1), 0x85ebca6b);
    h = Math.imul(h ^ c ^ (h >>> 13), 0xc2b2ae35);
    h = Math.imul(h ^ d ^ (h >>> 16), 0x27d4eb2f);
    h ^= h >>> 15;
    for (let j = h & mask; ; j = (j + 1) & mask) {
      const o = j * 4;
      if (stamp[j] !== now) {
        stamp[j] = now;
        keys[o] = a;
        keys[o + 1] = b;
        keys[o + 2] = c;
        keys[o + 3] = d;
        this.size++;
        return true;
      }
      if (keys[o] === a && keys[o + 1] === b && keys[o + 2] === c && keys[o + 3] === d) return false;
    }
  }
  private grow() {
    const { keys, stamp, now } = this;
    this.keys = new Int32Array(keys.length * 2);
    this.stamp = new Int32Array(stamp.length * 2);
    this.size = 0;
    for (let j = 0; j < stamp.length; j++) if (stamp[j] === now) this.put(keys[j * 4], keys[j * 4 + 1], keys[j * 4 + 2], keys[j * 4 + 3]);
  }
}
const seenPool: Seen[] = [];

/** The states a walk has still to take, in parallel lists (no object for each). */
class WalkStack {
  private ps: Place[] = [];
  private is: number[] = [];
  private vids: number[] = [];
  private fids: number[] = [];
  private fsets: number[][] = [];
  n = 0;
  push(p: Place, i: number, vid: number, fid: number, flagsSet: number[]): void {
    const n = this.n++;
    this.ps[n] = p;
    this.is[n] = i;
    this.vids[n] = vid;
    this.fids[n] = fid;
    this.fsets[n] = flagsSet;
  }
  /** Put the state at `k` (from the bottom) into `w`. */
  read(k: number, w: Walker): void {
    w.p = this.ps[k];
    w.i = this.is[k];
    w.vid = this.vids[k];
    w.fid = this.fids[k];
    w.flagsSet = this.fsets[k];
  }
  /** Take the top state into `w`. */
  pop(w: Walker): void {
    this.read(--this.n, w);
  }
}

/**
 * Walk the scripts from a state, following startchapter into other scripts,
 * deciding branches whose flags / variables are known and taking both ways
 * of the others. `firstOnly`: stop at the first end (fallthrough first).
 * `memo`: the walks after a script switch, by the state switched with.
 */
function walk(tables: PathTables, from: Walker, firstOnly: boolean, memo?: Map<string, Ends>, budget = 4000): Ends {
  const seen = seenPool.pop() ?? new Seen();
  seen.clear();
  try {
    return walkWith(tables, from, firstOnly, memo, budget, seen);
  } finally {
    seenPool.push(seen);
  }
}

function walkWith(tables: PathTables, from: Walker, firstOnly: boolean, memo: Map<string, Ends> | undefined, budget: number, seen: Seen): Ends {
  // (all the ends for the start, which follows one path; what the exits need for the rest)
  const ends = new Ends(tables, firstOnly);
  const keepFlags = firstOnly;
  const stack = new WalkStack();
  stack.push(from.p, from.i, from.vid, from.fid, from.flagsSet);
  // the state being taken (filled from the stack)
  const w: Walker = { p: from.p, i: 0, vid: 0, fid: 0, flagsSet: from.flagsSet };
  while (stack.n && budget-- > 0) {
    stack.pop(w);
    const p = w.p;
    const model = p.model;
    if (!model || w.i < 0 || w.i >= model.steps.length) {
      ends.add(w, "lost");
      if (firstOnly) break;
      continue;
    }
    if (!seen.add(p.id, w.i, w.vid, w.fid)) continue;
    const s = model.steps[w.i];
    if (s.kind !== "instruction") {
      ends.add(w, "lost");
      if (firstOnly) break;
      continue;
    }
    const v = s.values;
    const flow = flowOf(model);
    // the next instruction in the text
    const fall = flow.fall[w.i];
    const { vid, fid, flagsSet } = w;
    // (pushed last = explored first)
    switch (s.op.name) {
      case "return":
        if (p.calls?.length) {
          // a script run by callchapter hands back to its caller
          const back = p.calls[p.calls.length - 1];
          stack.push(tables.place(p, { script: back.script, calls: p.calls.slice(0, -1) }), back.i, vid, fid, flagsSet);
          continue;
        }
        ends.add(w, "control");
        if (firstOnly) return ends;
        continue;
      case "callback":
        ends.add(w, "control");
        if (firstOnly) return ends;
        continue;
      case "callchapter": {
        // runs another script from its start (the map, people and variables stay), then goes on here
        const target = resKey(1, num(v[0]), num(v[1]));
        const m = tables.model(target);
        if (!m || (p.calls?.length ?? 0) > 4) {
          ends.add(w, "lost", true);
          if (firstOnly) return ends;
          continue;
        }
        stack.push(tables.place(p, { script: target, calls: [...(p.calls ?? []), { script: p.script, i: fall }] }), entryStep(m), vid, fid, flagsSet);
        continue;
      }
      case "gameover":
        ends.add(w, "gameover");
        if (firstOnly) return ends;
        continue;
      case "loadmap":
        if (fall >= 0) stack.push(tables.place(p, { map: resKey(2, num(v[0]), num(v[1])), cam: [num(v[2]), num(v[3])], load: whereOf(p.script, model, w.i) }), fall, vid, fid, flagsSet);
        continue;
      case "createactor": {
        if (fall < 0) continue;
        const party = p.party === null ? null : p.party + 1;
        const q = p.party === 0 ? tables.place(p, { party, screen: [num(v[1]), num(v[2])], actor: whereOf(p.script, model, w.i) }) : tables.place(p, { party });
        stack.push(q, fall, vid, fid, flagsSet);
        continue;
      }
      case "screens": {
        if (fall < 0) continue;
        const cam: [number, number] = [num(v[0]), num(v[1])];
        stack.push(tables.place(p, { cam, screen: p.screen && p.cam ? [p.screen[0] + p.cam[0] - cam[0], p.screen[1] + p.cam[1] - cam[1]] : p.screen }), fall, vid, fid, flagsSet);
        continue;
      }
      case "startchapter": {
        const target = resKey(1, num(v[0]), num(v[1]));
        const m = tables.model(target);
        if (!m || p.switches > 8) {
          ends.add(w, "lost", true);
          if (firstOnly) return ends;
          continue;
        }
        const n: Walker = {
          p: tables.place(p, { script: target, switches: p.switches + 1, calls: undefined, zero: p.zero === "all" ? "all" : "locals" }),
          i: entryStep(m),
          vid: tables.globals(vid),
          fid,
          flagsSet,
        };
        if (!memo || firstOnly) {
          stack.push(n.p, n.i, n.vid, n.fid, n.flagsSet);
          continue;
        }
        // the rest of the path runs in the other script: walk it once for each way in
        const q = n.p;
        const mk = `${target}|${q.map}|${q.cam}|${q.screen}|${q.party}|${q.load?.script}:${q.load?.stepId}|${q.zero}|${tables.varText(n.vid)}|${tables.flagText(n.fid)}`;
        let sub = memo.get(mk);
        if (!sub) {
          tables.log?.push({ op: "make", mk });
          memo.set(mk, new Ends(tables, false)); // a loop of script switches ends here
          sub = walk(tables, n, false, memo, budget);
          memo.set(mk, sub);
          tables.log?.push({ op: "set", mk, value: sub });
        } else tables.log?.push({ op: "hit", mk, value: sub });
        ends.merge(sub);
        continue;
      }
      case "set":
      case "add":
      case "sub": {
        if (fall < 0) continue;
        const k = b8(num(v[0]));
        const old = tables.getVar(w, k);
        const val = s.op.name === "set" ? b8(num(v[1])) : old === undefined ? undefined : b8(s.op.name === "add" ? old + num(v[1]) : old - num(v[1]));
        stack.push(p, fall, tables.withVar(w, k, val), fid, flagsSet);
        continue;
      }
      case "setto":
        if (fall >= 0) stack.push(p, fall, tables.withVar(w, b8(num(v[1])), tables.getVar(w, b8(num(v[0])))), fid, flagsSet);
        continue;
      case "menu":
        if (fall >= 0) stack.push(p, fall, tables.withVar(w, b8(num(v[0])), undefined), fid, flagsSet);
        continue;
      case "setevent":
      case "clrevent": {
        if (fall < 0) continue;
        const set = s.op.name === "setevent";
        stack.push(p, fall, vid, tables.withFlag(fid, num(v[0]), set), set && keepFlags ? [...flagsSet, num(v[0])] : flagsSet);
        continue;
      }
      case "if": {
        const known = tables.flagSet(fid).get(num(v[0])) ?? (p.flagsClear ? false : undefined);
        const j = labelAt(model, flow, v[1]);
        if (known === true) {
          if (j >= 0) stack.push(p, j, vid, fid, flagsSet);
        } else if (known === false) {
          if (fall >= 0) stack.push(p, fall, vid, fid, flagsSet);
        } else {
          if (j >= 0) stack.push(p, j, vid, fid, flagsSet);
          if (fall >= 0) stack.push(p, fall, vid, fid, flagsSet);
        }
        continue;
      }
      case "ifcmp": {
        const known = tables.getVar(w, b8(num(v[0])));
        if (known !== undefined) {
          const j = known === b8(num(v[1])) ? labelAt(model, flow, v[2]) : fall;
          if (j >= 0) stack.push(p, j, vid, fid, flagsSet);
        } else {
          const j = labelAt(model, flow, v[2]);
          if (j >= 0) stack.push(p, j, vid, fid, flagsSet);
          if (fall >= 0) stack.push(p, fall, vid, fid, flagsSet);
        }
        continue;
      }
      case "discmp": {
        const known = tables.getVar(w, b8(num(v[0])));
        const value = b8(num(v[1]));
        if (known !== undefined) {
          const j = known < value ? labelAt(model, flow, v[2]) : known > value ? labelAt(model, flow, v[3]) : fall;
          if (j >= 0) stack.push(p, j, vid, fid, flagsSet);
        } else {
          const c = labelAt(model, flow, v[3]);
          if (c >= 0) stack.push(p, c, vid, fid, flagsSet);
          const b = labelAt(model, flow, v[2]);
          if (b >= 0) stack.push(p, b, vid, fid, flagsSet);
          if (fall >= 0) stack.push(p, fall, vid, fid, flagsSet);
        }
        continue;
      }
      case "enterfight": {
        const b = labelAt(model, flow, v[13]);
        if (b >= 0) stack.push(p, b, vid, fid, flagsSet);
        const a = labelAt(model, flow, v[14]);
        if (a >= 0) stack.push(p, a, vid, fid, flagsSet);
        continue;
      }
      default: {
        if (s.command.flow === "branch") {
          const args = s.op.args;
          for (let a = args.length - 1; a >= 0; a--) {
            if (args[a] !== "addr") continue;
            const j = labelAt(model, flow, v[a]);
            if (j >= 0) stack.push(p, j, vid, fid, flagsSet);
          }
          if (fall >= 0) stack.push(p, fall, vid, fid, flagsSet);
          continue;
        }
        const succ = successors(model, w.i);
        if (!succ.length) {
          ends.add(w, "lost");
          if (firstOnly) return ends;
          continue;
        }
        for (let k = succ.length - 1; k >= 0; k--) stack.push(p, succ[k], vid, fid, flagsSet);
      }
    }
  }
  // out of budget: the ways not walked lead somewhere unknown
  for (let k = 0; k < stack.n; k++) {
    stack.read(k, w);
    ends.add(w, "lost");
  }
  return ends;
}

/** A new path at a script's step. */
function pathAt(
  tables: PathTables,
  script: string,
  i: number,
  o: { map?: string; screen?: [number, number]; flags?: Map<number, boolean>; zero?: Place["zero"]; party?: number; flagsClear?: boolean } = {},
): Walker {
  const p = tables.place(
    { script, map: o.map ?? null, cam: null, screen: o.screen ?? null, party: o.party ?? null, flagsClear: o.flagsClear ?? false, load: null, actor: null, switches: 0, calls: undefined, zero: o.zero ?? "none" },
    { script },
  );
  return { p, i, vid: tables.vars(new Map()), fid: tables.flags(o.flags ?? new Map()), flagsSet: [] };
}

/** Script 1-1 from a new game: every flag clear, every variable 0, no party. */
function findStart(scripts: Map<string, ScriptInfo>, tables: PathTables): PlayerStart | null {
  const first = scripts.get("1-1-1");
  if (!first) return null;
  const ends = walk(tables, pathAt(tables, "1-1-1", entryStep(first.model), { zero: "all", party: 0, flagsClear: true }), true).list;
  const end = ends.find((e) => e.how === "control") ?? ends[0];
  if (!end || !end.state.map || !end.state.cam || !end.state.load) return null;
  const screen = end.state.screen ?? [4, 3];
  const s = end.state;
  return {
    script: s.script,
    map: s.map!,
    cameraX: s.cam![0],
    cameraY: s.cam![1],
    screenX: screen[0],
    screenY: screen[1],
    x: s.cam![0] + screen[0],
    y: s.cam![1] + screen[1],
    load: s.load!,
    actor: s.actor,
    flagsSet: [...new Set(s.flagsSet)],
  };
}

/**
 * Index a project. `sources` are the authors' script texts by key (the text
 * the editor shows is the author's while it assembles to the stored bytes,
 * else a disassembly).
 */
export function buildWorld(archive: LibArchive, sources: Record<string, string> = {}): WorldIndex {
  return worldMemo(archive, sources);
}

/**
 * buildWorld a slice at a time, for a loading screen: `pause` is awaited
 * between slices (it decides when to let the page paint; a slice is a few
 * scripts, or one event's paths), `progress` hears how far it is (0-1). The
 * index is remembered as buildWorld's is.
 */
export async function buildWorldSliced(
  archive: LibArchive,
  sources: Record<string, string>,
  pause: () => Promise<void>,
  progress?: (part: number) => void,
): Promise<WorldIndex> {
  const had = worldMemo.peek(archive, sources);
  if (had) return had;
  const texts = shownTexts(archive, sources);
  let core = coreMemo.peek(archive, texts);
  if (!core) {
    const steps = indexSteps(archive, texts);
    for (;;) {
      const r = steps.next();
      if (r.done) {
        core = r.value;
        break;
      }
      progress?.(r.value);
      await pause();
    }
    coreMemo.put(archive, texts, core);
  }
  const w = withAuthored(core, sources);
  worldMemo.put(archive, sources, w);
  return w;
}

// (the editor asks for the same project's index from many places: it is
// built once per content, memo.ts; its readers never change it. It is built
// from the text each script is shown with, so the index with the authors'
// texts and the one with every script's text (wizards.ts projectWorld) are
// built once; only which texts are the authors' own differs.)
const worldMemo = projectMemo((a, sources) => withAuthored(coreMemo(a, shownTexts(a, sources)), sources), 6);
const coreMemo = projectMemo((a, texts) => runSteps(indexSteps(a, texts)), 4);

/** Forget every index built (and the paths walked), so the next is built from nothing (tests). */
export function forgetWorlds(): void {
  worldMemo.clear();
  coreMemo.clear();
  pathsKept.length = 0;
  lastWalks = new Map();
}

/** Every script's text as the editor shows it (the author's while it assembles to the bytes, else a disassembly). */
function shownTexts(archive: LibArchive, sources: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const e of archive.entries) {
    if (e.resType !== 1) continue;
    const key = resKey(1, e.type, e.index);
    out[key] = scriptSource(e.data, sources[key]);
  }
  return out;
}

/** The index with the scripts whose text is the author's own marked so. */
function withAuthored(w: WorldIndex, sources: Record<string, string>): WorldIndex {
  let any = false;
  for (const [k, s] of w.scripts) if (s.source === sources[k]) any = true;
  if (!any) return w;
  return { ...w, scripts: new Map([...w.scripts].map(([k, s]) => [k, s.source === sources[k] ? { ...s, authored: true } : s])) };
}

/** A generator's steps as how far the work is (`at`), and its result. */
function* steps<R>(g: Generator<void, R>, at: () => number): Generator<number, R> {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
    yield at();
  }
}

/** Run a generator to its end. */
function runSteps<R>(g: Generator<unknown, R>): R {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
}

// (and each script's model by its text: the index with the authors' texts
// and the one with every script's text read the same scripts; models are
// never changed, edits make new ones)
const models = new Lru<string, ScriptModel>(2000);
export function modelOf(source: string): ScriptModel {
  let m = models.get(source);
  if (!m) models.set(source, (m = parseScript(source)));
  return m;
}

/**
 * Index a project whose scripts are shown with `texts` (shownTexts; none is
 * marked the author's: withAuthored). It yields now and then, how far it is
 * (0-1): a script read, a script's lines indexed, an event's paths walked.
 */
function* indexSteps(archive: LibArchive, texts: Record<string, string>): Generator<number, WorldIndex> {
  const scripts = new Map<string, ScriptInfo>();
  const scriptCount = archive.entries.filter((e) => e.resType === 1).length;
  // (how far: reading, indexing and walking each script, the walks weighing most)
  const work = Math.max(1, scriptCount * 6);
  let done = 0;
  for (const e of archive.entries) {
    if (e.resType !== 1) continue;
    const key = resKey(1, e.type, e.index);
    const source = texts[key] ?? scriptSource(e.data);
    const model = modelOf(source);
    const maps = new Set<string>();
    for (const s of model.steps) if (s.kind === "instruction" && s.op.name === "loadmap") maps.add(resKey(2, num(s.values[0]), num(s.values[1])));
    scripts.set(key, { key, entry: e, source, model, authored: false, maps: [...maps], runsOn: [] });
    yield ++done / work;
  }

  const maps = new Map<string, MapInfo>();
  const cellsOf = new Map<string, Map<number, { x: number; y: number }[]>>();
  for (const e of archive.entries) {
    if (e.resType !== 2) continue;
    const key = resKey(2, e.type, e.index);
    let m;
    try {
      m = decodeMap(e.data);
    } catch {
      continue;
    }
    const cells = new Map<number, { x: number; y: number }[]>();
    m.cells.forEach((c, i) => {
      if (!c.event) return;
      const list = cells.get(c.event) ?? [];
      list.push({ x: i % m.width, y: Math.floor(i / m.width) });
      cells.set(c.event, list);
    });
    cellsOf.set(key, cells);
    maps.set(key, { key, type: e.type, index: e.index, name: m.name, width: m.width, height: m.height, tileset: m.tileset, loadedBy: [], runBy: [], people: [], removals: [], eventCells: [], exits: [], entrances: [] });
  }

  const placements: Placement[] = [];
  const flags = new Map<number, FlagUse[]>();
  const variables = new Map<number, VariableUse[]>();
  const push = <K, V>(m: Map<K, V[]>, k: K, v: V) => {
    const list = m.get(k);
    if (list) list.push(v);
    else m.set(k, [v]);
  };
  const addFlag = (u: FlagUse) => push(flags, u.flag, u);
  const addVar = (u: VariableUse) => push(variables, u.variable, u);
  const refsTo = new Map<string, Reference[]>();
  const refsFrom = new Map<string, Reference[]>();
  const addRef = (r: Reference) => {
    push(refsTo, r.target, r);
    push(refsFrom, r.from, r);
  };
  const nameOf = (resType: number, type: number, index: number) => {
    const e = findEntry(archive, resType, type, index);
    return e ? resourceName(resType, type, e.data) : "";
  };

  // (the paths through the scripts depend only on the scripts' texts and the
  // maps' event cells: an edit to anything else, such as painting tiles or a
  // record, finds them walked)
  const flowIn: FlowInput = { keys: [...scripts.keys()], texts: [...scripts.values()].map((x) => x.source), cells: cellsText(cellsOf) };
  const known = pathsKept.find((f) => sameFlowInput(f.input, flowIn))?.paths;

  // the maps each script runs on (a hub script on the map it is started on)
  const running = known ? known.running : yield* steps(runningMaps(scripts), () => done / work);
  let runsOn = known?.runsOn;
  if (!runsOn) {
    runsOn = new Map<string, Set<string>>();
    for (const [key, inherited] of running.inherited) {
      for (const m of controlMaps(scripts.get(key)!.model, inherited)) runsOn.set(m, new Set([...(runsOn.get(m) ?? []), key]));
      yield done / work;
    }
  }
  const mapsAtOf = new Map<string, Map<number, Set<string | null>>>();
  for (const info of scripts.values()) {
    const { model, key } = info;
    const mapsAt = running.mapsAt.get(key) ?? new Map<number, Set<string | null>>();
    mapsAtOf.set(key, mapsAt);
    const entries = new Map(model.groups.map((g) => [g, groupEntry(model, g)]));
    model.steps.forEach((s, i) => {
      if (s.kind !== "instruction") return;
      const where = () => whereOf(key, model, i);
      const v = s.values;
      const here = [...(mapsAt.get(i) ?? new Set<string | null>())];
      const map = here.find((m) => m !== null) ?? (info.maps.length === 1 ? info.maps[0] : null);
      switch (s.op.name) {
        case "loadmap": {
          const mk = resKey(2, num(v[0]), num(v[1]));
          maps.get(mk)?.loadedBy.push({ ...where(), map: mk, cameraX: num(v[2]), cameraY: num(v[3]) });
          break;
        }
        case "createnpc":
        case "createbox": {
          const person = s.op.name === "createnpc";
          const g = groupAt(model, i);
          const entry = g ? entries.get(g) ?? -1 : -1;
          const p: Placement = {
            ...where(),
            kind: person ? "person" : "object",
            id: num(v[0]),
            resource: resKey(3, person ? 2 : 4, num(v[1])),
            name: nameOf(3, person ? 2 : 4, num(v[1])),
            x: num(v[2]),
            y: num(v[3]),
            map,
            conditional: entry < 0 || avoidable(model, entry, i),
          };
          placements.push(p);
          const on = here.filter((x): x is string => x !== null);
          for (const m of new Set(on.length ? on : map ? [map] : [])) maps.get(m)?.people.push(m === map ? p : { ...p, map: m });
          break;
        }
        case "deletenpc":
        case "deletebox":
          if (map) maps.get(map)?.removals.push({ ...where(), id: num(v[0]) });
          break;
        case "if":
          addFlag({ ...where(), flag: num(v[0]), access: "read" });
          break;
        case "setevent":
          addFlag({ ...where(), flag: num(v[0]), access: "set" });
          break;
        case "clrevent":
          addFlag({ ...where(), flag: num(v[0]), access: "clear" });
          break;
        case "set":
        case "menu":
          addVar({ ...where(), variable: num(v[0]), access: "write" });
          break;
        case "add":
        case "sub":
          addVar({ ...where(), variable: num(v[0]), access: "modify" });
          break;
        case "setto":
          addVar({ ...where(), variable: num(v[0]), access: "read" });
          addVar({ ...where(), variable: num(v[1]), access: "write" });
          break;
        case "ifcmp":
        case "discmp":
          addVar({ ...where(), variable: num(v[0]), access: "read" });
          break;
      }
      for (const r of operandRefs(s.op.name, v)) addRef({ from: key, target: resKey(r.resType, r.type, r.index), via: "script", where: where(), operand: r.operand, ...(r.pair !== undefined ? { pair: r.pair } : {}) });
    });
    yield ++done / work;
  }

  // resources: fields, tilesets, spell lists, by-number links
  for (const e of archive.entries) {
    const from = resKey(e.resType, e.type, e.index);
    if (e.resType === 2) {
      if (e.data.length > 2) addRef({ from, target: resKey(7, 1, e.data[2]), via: "tileset" });
      continue;
    }
    if (e.resType === 12 && e.type === 1) {
      try {
        readMagicChain(e.data).forEach((s, position) => addRef({ from, target: resKey(4, s.type, s.index), via: "spellList", position }));
      } catch {
        /* a damaged list */
      }
      continue;
    }
    const fields = fieldsFor(e.resType, e.type);
    if (fields) {
      for (const f of fields) {
        if (f.key === "event" && e.resType === 6) {
          const n = Number(readField(e.data, f));
          if (n) addFlag({ flag: n, access: "set", resource: from });
        }
        if (!f.ref) continue;
        const v = Number(readField(e.data, f));
        const type = typeof f.ref.type === "number" ? f.ref.type : e.data[f.ref.type.at];
        if (!v || !type) continue;
        addRef({ from, target: resKey(f.ref.resType, type, v), via: "field", field: f });
      }
    }
    if (e.resType === 3 && e.type === 1) {
      addRef({ from, target: resKey(11, 1, e.index), via: "implicit", note: "portrait" });
      addRef({ from, target: resKey(11, 3, e.index), via: "implicit", note: "battle sprite" });
      addRef({ from, target: resKey(12, 2, e.index), via: "implicit", note: "level table" });
    }
  }

  yield done / work;
  const paths: Paths = known ?? { running, runsOn, ...(yield* walkExits(scripts, cellsOf, running, flags, () => done, work)) };
  if (!known) {
    pathsKept.unshift({ input: flowIn, paths });
    pathsKept.length = Math.min(pathsKept.length, 4);
  }
  const { start, exits } = paths;
  for (const exit of exits) {
    maps.get(exit.from)?.exits.push(exit);
    for (const tk of new Set(exit.targets.map((x) => x.map))) maps.get(tk)?.entrances.push(exit);
  }
  done += 4 * scripts.size;
  yield done / work;

  for (const [mk, map] of maps) {
    const cells = cellsOf.get(mk) ?? new Map();
    // the scripts that can be running while the player walks here handle its cells
    map.runBy = [...(runsOn.get(mk) ?? [])].sort(byScript);
    for (const s of map.runBy) scripts.get(s)?.runsOn.push(mk);
    for (const [n, list] of [...cells].sort((a, b) => a[0] - b[0])) {
      const handlers = map.runBy.flatMap((s) => {
        const m = scripts.get(s)!.model;
        const e = m.events.find((x) => x.number === n + 40);
        if (!e) return [];
        const line = m.steps.find((x) => x.id === e.stepId)?.line ?? 0;
        return [{ script: s, label: e.label, line }];
      });
      map.eventCells.push({ mapEvent: n, cells: list, handlers });
    }
  }

  const playerScreen = start ? { x: start.screenX, y: start.screenY } : { x: 4, y: 3 };
  return { scripts, maps, start, placements, exits, flags, variables, refsTo, refsFrom, playerScreen };
}

/** What the paths through the scripts give: the maps scripts run on, the start, the exits (an index's, kept for the next). */
interface Paths {
  running: { inherited: Map<string, Set<string>>; mapsAt: Map<string, Map<number, Set<string | null>>> };
  runsOn: Map<string, Set<string>>;
  start: PlayerStart | null;
  exits: Exit[];
}
/** What the paths depend on: the scripts (in order) and their texts, and the maps' event cells. */
interface FlowInput {
  keys: string[];
  texts: string[];
  cells: string;
}
const pathsKept: { input: FlowInput; paths: Paths }[] = [];
const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
const sameFlowInput = (a: FlowInput, b: FlowInput) => a.cells === b.cells && sameList(a.keys, b.keys) && sameList(a.texts, b.texts);
/** The maps (in order) and their event cells, as text. */
function cellsText(cellsOf: Map<string, Map<number, { x: number; y: number }[]>>): string {
  const out: string[] = [];
  for (const [k, cells] of cellsOf) out.push(`${k}:${[...cells].map(([n, list]) => `${n}=${list.map((c) => `${c.x},${c.y}`).join(";")}`).join("/")}`);
  return out.join("|");
}

/**
 * The player's start and the exits: every event's paths walked from each map
 * it can happen on (yielding how far, from `doneAt()` of `work`).
 */
function* walkExits(
  scripts: Map<string, ScriptInfo>,
  cellsOf: Map<string, Map<number, { x: number; y: number }[]>>,
  running: Paths["running"],
  flags: Map<number, FlagUse[]>,
  doneAt: () => number,
  work: number,
): Generator<number, { start: PlayerStart | null; exits: Exit[] }> {
  let done = doneAt();
  const tables = new PathTables(scripts);
  const start = findStart(scripts, tables);
  const playerScreen = start ? { x: start.screenX, y: start.screenY } : { x: 4, y: 3 };
  // flags the start sets stay set for exits, unless some script clears them
  // again (the first quest's flag is cleared once it is done, and the way it
  // blocked opens)
  const startFlags = new Map((start?.flagsSet ?? []).filter((f) => !flags.get(f)?.some((u) => u.access === "clear")).map((f) => [f, true]));

  // cell events and exits
  const exits: Exit[] = [];
  const memo = new Map<string, Ends>();
  const records: WalkRecord[] = [];
  for (const info of scripts.values()) {
    const { model, key } = info;
    const mapsAt = running.mapsAt.get(key)!;
    let evDone = 0;
    for (const ev of model.events) {
      if (evDone++) yield (done + (4 * evDone) / model.events.length) / work;
      if (!ev.label) continue;
      const t = labelTarget(model, ev.label);
      if (t < 0) continue;
      // the maps the event happens on: those shown when it starts, else the
      // ones the script is started on, else (never started) any it shows
      const on = [...(mapsAt.get(t) ?? [])].filter((m): m is string => m !== null);
      const inherited = [...running.inherited.get(key)!];
      let froms = on.length ? on : inherited.length ? inherited : info.maps;
      // a map cell event can only happen on maps that have such cells
      if (ev.number > 40) {
        const withCells = froms.filter((m) => cellsOf.get(m)?.get(ev.number - 40)?.length);
        if (withCells.length) froms = withCells;
      }
      for (const [f, from] of froms.entries()) {
        if (f) yield (done + (4 * evDone) / model.events.length) / work;
        let trigger: Trigger;
        if (ev.number > 40) {
          const cells = cellsOf.get(from)?.get(ev.number - 40) ?? [];
          trigger = { kind: "tile", mapEvent: ev.number - 40, cells };
        } else trigger = { kind: "person", id: ev.number };
        // where the ways through it end: maps shown (the first way to each place), the
        // same map, or lost after showing a map or switching script (somewhere the index cannot tell)
        // (a walk of the last index, when it would go as it went: an edit walks again only what it changed)
        const at = `${key}|${t}|${from}|${playerScreen.x},${playerScreen.y}|${String([...startFlags])}`;
        const old = lastWalks.get(at)?.shift();
        let ends: Ends;
        if (old && replay(old, scripts, memo, tables)) {
          ends = old.ends;
          records.push(old);
        } else {
          tables.touched = new Map();
          tables.log = [];
          ends = walk(tables, pathAt(tables, key, t, { map: from, screen: [playerScreen.x, playerScreen.y], flags: startFlags }), false, memo);
          records.push({ start: at, ends, touched: tables.touched, log: tables.log });
          tables.touched = null;
          tables.log = null;
        }
        const { stays, unknown } = ends;
        const targets: Arrival[] = ends.targets.map((s) => ({
          map: s.map!,
          cameraX: s.cam![0],
          cameraY: s.cam![1],
          x: s.screen ? s.cam![0] + s.screen[0] : null,
          y: s.screen ? s.cam![1] + s.screen[1] : null,
          load: s.load!,
          certain: false,
        }));
        // certain: every way through the event ends there
        if (targets.length === 1 && !stays && !unknown) targets[0].certain = true;
        if (targets.length || unknown) {
          const exit: Exit = { from, trigger, script: key, event: ev.number, label: ev.label, targets, ...(unknown ? { unknown } : {}) };
          exits.push(exit);
        }
      }
    }
    done += 4;
    yield done / work;
  }
  lastWalks = new Map();
  for (const r of records) lastWalks.set(r.start, [...(lastWalks.get(r.start) ?? []), r]);
  return { start, exits };
}

// ---------------------------------------------------------------------------
// Names

/** Names for sentences (commands.ts): resources by their own names (or the notes'), flags and variables by the notes. */
export function projectNames(archive: LibArchive, notes?: ProjectNotes): NameResolver {
  return {
    resource(resType, type, index) {
      const e = findEntry(archive, resType, type, index);
      const noted = resourceNote(notes, resKey(resType, type, index))?.name;
      if (!e) return null;
      return noted ?? resourceName(resType, type, e.data);
    },
    flag: (n) => flagName(notes, n),
    variable: (n) => variableName(notes, n),
  };
}

/** Names for one script's sentences: also who stands under each person / object number, and what each event is. */
export function scriptNames(world: WorldIndex, archive: LibArchive, script: string, notes?: ProjectNotes): NameResolver {
  const base = projectNames(archive, notes);
  const byId = new Map<number, Set<string>>();
  for (const p of world.placements) if (p.script === script) byId.set(p.id, new Set([...(byId.get(p.id) ?? []), p.name || `${p.kind} ${parseKey(p.resource).index}`]));
  const who = (id: number) => {
    const s = byId.get(id);
    return s && s.size === 1 ? [...s][0] : undefined;
  };
  return {
    ...base,
    npcId: (id) => who(id),
    event: (n) => {
      if (n > 40) return `map event ${n - 40}`;
      const w = who(n);
      return w ? `talking to ${w}` : `person or object #${n}`;
    },
  };
}

/** "Map 1-2 GLADE", "Item 9-1 Herb": a resource for lists. */
export function describeKey(archive: LibArchive, key: string): string {
  const { resType, type, index } = parseKey(key);
  const e = findEntry(archive, resType, type, index);
  const kind = resType === 3 ? (["Character", "Party member", "Person", "Monster", "Object"][type] ?? "Character") : ({ 1: "Script", 2: "Map", 4: "Spell", 5: "Animation", 6: "Item", 7: "Tileset", 8: "Sprite", 9: "Item icon", 10: "Effect image", 11: "Picture", 12: "Table" } as Record<number, string>)[resType] ?? "Resource";
  const name = e && resType !== 5 ? resourceName(resType, type, e.data) : "";
  const sub = resType === 6 || resType === 11 || resType === 8 ? ` (${subTypeName(resType, type).toLowerCase()})` : "";
  return `${kind} ${type}-${index}${name ? ` ${name}` : ""}${sub}${e ? "" : " (missing)"}`;
}

// ---------------------------------------------------------------------------
// Map cells

/** A map's bytes with the event number of cell x, y set (0 = none). */
export function withCellEvent(mapData: Uint8Array, x: number, y: number, event: number): Uint8Array {
  const w = mapData[0x10];
  const h = mapData[0x11];
  if (x < 0 || y < 0 || x >= w || y >= h) throw new Error(`cell ${x}, ${y} is outside the ${w}×${h} map`);
  if (!Number.isInteger(event) || event < 0 || event > 255) throw new Error("map events are 0-255");
  const out = mapData.slice();
  out[0x13 + (y * w + x) * 2] = event;
  return out;
}

// ---------------------------------------------------------------------------
// Renumbering

export interface RenumberResult {
  archive: LibArchive;
  sources: Record<string, string>;
  notes?: ProjectNotes;
  /** Keys of the resources changed (the moved one under its new key). */
  changed: string[];
  warnings: string[];
}

export interface RenumberOptions {
  /** Party members: also move their portrait (11-1-n), battle sprite (11-3-n) and level table (12-2-n). Default true. */
  companions?: boolean;
  /** Notes to move with the resource. */
  notes?: ProjectNotes;
}

/**
 * Give a resource another number and update every reference to it: script
 * operands (scripts' text, reassembled), record fields, maps' tilesets and
 * spell lists. The archive, sources and notes passed in are not changed.
 */
export function renumberResource(archive: LibArchive, sources: Record<string, string>, target: { resType: number; type: number; index: number }, to: number, opts: RenumberOptions = {}): RenumberResult {
  const { resType, type, index: from } = target;
  if (!Number.isInteger(to) || to < 1 || to > 255) throw new Error("Numbers are 1-255.");
  const entry = findEntry(archive, resType, type, from);
  if (!entry) throw new Error(`${resKey(resType, type, from)} does not exist`);
  if (to === from) return { archive, sources, notes: opts.notes, changed: [], warnings: [] };
  if (findEntry(archive, resType, type, to)) throw new Error(`${type}-${to} is already used`);

  const warnings: string[] = [];
  const changed = new Set<string>();
  let entries = archive.entries.map((e) => e);
  let srcs = { ...sources };
  const oldKey = resKey(resType, type, from);
  const newKey = resKey(resType, type, to);

  // the resource itself (resources store their own number in byte 1)
  const moved = entry.data.slice();
  if (moved.length > 1) moved[1] = to;
  entries = entries.map((e) => (e === entry ? { ...e, index: to, data: moved } : e));
  changed.add(newKey);
  if (resType === 1) {
    const text = srcs[oldKey];
    delete srcs[oldKey];
    if (text !== undefined) srcs[newKey] = text.replace(/^(\s*\.gut\s+\d+\s+)\d+/m, `$1${to}`);
    if (oldKey === "1-1-1") warnings.push("Script 1-1 starts the game: a new game now needs another script 1-1.");
  }

  // scripts: operands that refer to it
  const matches = (r: ResourceRef) => r.resType === resType && r.type === type && r.index === from;
  for (let k = 0; k < entries.length; k++) {
    const e = entries[k];
    if (e.resType !== 1) continue;
    const key = resKey(1, e.type, e.index);
    const source = scriptSource(e.data, srcs[key]);
    let model = parseScript(source);
    const edits: { id: number; span: Span }[] = [];
    for (const s of model.steps) {
      if (s.kind !== "instruction") continue;
      for (const r of operandRefs(s.op.name, s.values)) {
        if (!matches(r)) continue;
        const a = r.pair !== undefined ? s.args[r.pair] : s.args[r.operand];
        if (!a) continue;
        edits.push({ id: s.id, span: a.kind === "pair" ? a.indexSpan : a.span });
      }
    }
    if (!edits.length) continue;
    // right to left within a line, so earlier spans stay put
    edits.sort((x, y) => x.id - y.id || y.span.start - x.span.start);
    for (const ed of edits) model = replaceSpan(model, ed.id, ed.span, String(to));
    const text = toSource(model);
    entries[k] = { ...e, data: assemble(text) };
    srcs = { ...srcs, [key]: text };
    changed.add(key);
  }

  // record fields, maps' tilesets, spell lists
  entries = entries.map((e) => {
    let data = e.data;
    const fields = fieldsFor(e.resType, e.type);
    if (fields) {
      for (const f of fields) {
        if (!f.ref || f.ref.resType !== resType) continue;
        const t = typeof f.ref.type === "number" ? f.ref.type : data[f.ref.type.at];
        if (t !== type || Number(readField(data, f)) !== from) continue;
        data = writeField(data, f, to);
      }
      // equipment: who may use it is a bit per party member 1-4
      if (resType === 3 && type === 1 && e.resType === 6) {
        const users = fields.find((f) => f.key === "users");
        if (users && from <= 8 && to <= 8) {
          const v = data[users.at];
          const bit = (n: number) => 1 << (n - 1);
          if (v !== 0xff && v & bit(from)) {
            data = data.slice();
            data[users.at] = (v & ~bit(from)) | bit(to);
          }
        }
      }
    }
    if (resType === 7 && type === 1 && e.resType === 2 && data[2] === from) {
      data = data.slice();
      data[2] = to;
    }
    if (resType === 4 && e.resType === 12 && e.type === 1) {
      const n = data[2] ?? 0;
      for (let i = 0; i < n; i++) {
        if (data[3 + i * 2] === type && data[4 + i * 2] === from) {
          if (data === e.data) data = data.slice();
          data[4 + i * 2] = to;
        }
      }
    }
    if (data === e.data) return e;
    changed.add(resKey(e.resType, e.type, e.index));
    return { ...e, data };
  });

  let notes = opts.notes ? moveResourceNote(opts.notes, oldKey, newKey) : undefined;
  let result: RenumberResult = { archive: { ...archive, entries }, sources: srcs, notes, changed: [...changed], warnings };

  if (resType === 3 && type === 1) {
    if (to > 4) warnings.push(`Party member ${to}: only members 1-4 can use equipment.`);
    if (opts.companions !== false) {
      for (const [rt, t, what] of [
        [11, 1, "portrait"],
        [11, 3, "battle sprite"],
        [12, 2, "level table"],
      ] as const) {
        if (!findEntry(result.archive, rt, t, from)) continue;
        if (findEntry(result.archive, rt, t, to)) {
          warnings.push(`The ${what} ${t}-${to} already exists, so ${t}-${from} was not moved: party member ${to} uses ${t}-${to}.`);
          continue;
        }
        const r = renumberResource(result.archive, result.sources, { resType: rt, type: t, index: from }, to, { notes });
        notes = r.notes;
        result = { archive: r.archive, sources: r.sources, notes, changed: [...new Set([...result.changed, ...r.changed])], warnings: [...warnings, ...r.warnings] };
      }
    } else warnings.push(`Party member ${to} now uses portrait 1-${to}, battle sprite 3-${to} and level table 2-${to}.`);
  }
  return { ...result, warnings: [...new Set([...warnings, ...result.warnings])] };
}

/** Every reference to a resource, with the places (an index built by buildWorld). */
export function referencesTo(world: WorldIndex, key: string): Reference[] {
  return world.refsTo.get(key) ?? [];
}

/** Keys of resources nothing refers to (scripts 1-1 and system pictures excepted), for "unused" lists. */
export function unreferenced(world: WorldIndex, archive: LibArchive): string[] {
  return archive.entries
    .map((e) => resKey(e.resType, e.type, e.index))
    .filter((k) => k !== "1-1-1" && !k.startsWith("11-2-") && !k.startsWith("10-") && !(world.refsTo.get(k)?.length));
}

