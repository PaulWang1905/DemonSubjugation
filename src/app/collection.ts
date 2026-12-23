// What the site knows about a folder's games, for the collection browser
// (RemoteAdd.tsx): each file matched by name to the bbk-games collection's
// programs in fuluGames.ts (made with BBK's RPG kit or not, how it does on
// Fulu), whether it is in your library already, and the quick filters.

import { GAMES, type FuluGame, type OnFulu } from "./fuluGames";
import type { RemoteEntry } from "./remote";

/** What a file is: an RPG (BBK's kit, or an fmj .lib), another 4988 game, a 4988 program not in our list, a font. */
export type ItemKind = "rpg" | "game" | "program" | "font";

export interface CollectionItem {
  entry: RemoteEntry;
  /** The name to show: the file name without .gam or .lib. */
  name: string;
  kind: ItemKind;
  /** How it does on Fulu: from the play test, "unknown" for a 4988 program not in it; null where Fulu does not apply (a .lib, a font). */
  fulu: OnFulu | "unknown" | null;
  /** One of the well-known games offered first. */
  start: boolean;
  info?: FuluGame;
}

/** Quick filters: everything, the RPGs, what plays right through on Fulu, what is not in your library yet. */
export type View = "all" | "rpg" | "plays" | "new";

/** The well-known ones, offered first ("Start here"), in this order. */
export const START_HERE = ["伏魔记完美版1.0", "伏魔记-1.3", "英雄坛说", "三国霸业", "异世大陆", "新仙剑奇侠传"];

/** The name without its extension. */
export function baseName(file: string): string {
  return file.replace(/\.(gam|lib)$/i, "");
}

/**
 * A name reduced for matching: full-width forms folded (NFKC), case,
 * spaces, middle dots, dashes, underscores and brackets dropped, so
 * "妖 传说", "妖·传说" and "妖_传说.GAM" are one name.
 */
export function normName(s: string): string {
  return baseName(s.normalize("NFKC").trim())
    .toLowerCase()
    .replace(/[\s·・•.\-_—–~～()（）[\]【】<>《》「」『』'"‘’“”]/g, "");
}

const exact = new Map(GAMES.map((g) => [g.name, g]));
const loose = new Map(GAMES.map((g) => [normName(g.name), g]));

/** The collection program a file is, by its name (exactly, or as normName reduces it). */
export function gameInfo(file: string): FuluGame | undefined {
  return exact.get(baseName(file)) ?? loose.get(normName(file));
}

const starts = new Map(START_HERE.map((n, i) => [normName(n), i]));

export function describe(entry: RemoteEntry): CollectionItem {
  const name = baseName(entry.name);
  const info = gameInfo(entry.name);
  const gam = /\.gam$/i.test(entry.name), lib = /\.lib$/i.test(entry.name);
  const kind: ItemKind = info ? (info.kit ? "rpg" : "game") : lib ? "rpg" : gam ? "program" : "font";
  return { entry, name, kind, fulu: info ? info.onFulu : gam ? "unknown" : null, start: !!info && starts.has(normName(name)), info };
}

/** The folder's files described, the well-known ones first (in START_HERE's order), then the rest as listed (by name). */
export function describeAll(entries: RemoteEntry[]): CollectionItem[] {
  const items = entries.filter((e) => e.type === "file").map(describe);
  const first = items.filter((i) => i.start).sort((a, b) => starts.get(normName(a.name))! - starts.get(normName(b.name))!);
  return [...first, ...items.filter((i) => !i.start)];
}

/** A file's git blob id, to compare with GitHub's listing. */
export async function gitSha(data: ArrayBuffer): Promise<string> {
  const head = new TextEncoder().encode(`blob ${data.byteLength}\0`);
  const all = new Uint8Array(head.length + data.byteLength);
  all.set(head);
  all.set(new Uint8Array(data), head.length);
  return [...new Uint8Array(await crypto.subtle.digest("SHA-1", all))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The name every game made with BBK's kit has for its library: it says nothing of which game it is. */
const ANY_GAME = /^dat\.lib$/i;

/**
 * The game in your library that is this file. By its contents where both are
 * known (`shas`: the games' git blob ids, by game id); else by its name, with
 * the same size when the folder says it.
 */
export function inLibrary<G extends { id: string; fileName: string; size: number }>(games: G[], file: Pick<RemoteEntry, "name" | "size" | "sha">, shas?: ReadonlyMap<string, string>): G | undefined {
  const n = normName(file.name);
  const same = (g: G) => {
    const sha = file.sha && shas?.get(g.id);
    if (sha) return sha === file.sha;
    if (file.size === undefined ? ANY_GAME.test(file.name) : g.size !== file.size) return false;
    return normName(g.fileName) === n;
  };
  return games.find((g) => g.fileName === file.name && same(g)) ?? games.find(same);
}

/**
 * What an import stored of the file named `file`: the game, true for a font
 * (or when the importer does not say), undefined when it was not stored.
 */
export function storedAs<G extends { fileName: string }>(stored: { games: G[]; fonts: string[] } | undefined, file: string): G | true | undefined {
  if (!stored) return true;
  return stored.games.find((g) => g.fileName === file) ?? (stored.fonts.includes(file.replace(/\.(bin|dat)$/i, "").toUpperCase()) || undefined);
}

export function matchesView(item: CollectionItem, view: View, added: boolean): boolean {
  return view === "all" || (view === "rpg" ? item.kind === "rpg" : view === "plays" ? item.fulu === "plays" : !added);
}

/** Whether a name filter matches: a part of the name, ignoring case, spaces and punctuation. */
export function matchesQuery(item: CollectionItem, query: string): boolean {
  const q = normName(query);
  return !q || normName(item.name).includes(q) || item.name.toLowerCase().includes(query.trim().toLowerCase());
}

/** The items a view and a name filter show. */
export function filterItems(items: CollectionItem[], view: View, query: string, isAdded: (i: CollectionItem) => boolean): CollectionItem[] {
  return items.filter((i) => matchesQuery(i, query) && matchesView(i, view, isAdded(i)));
}

/** How many each quick filter would show with this name filter (a view with none in the whole folder is not offered). */
export function viewCounts(items: CollectionItem[], query: string, isAdded: (i: CollectionItem) => boolean): Record<View, number> {
  const q = items.filter((i) => matchesQuery(i, query));
  return {
    all: q.length,
    rpg: q.filter((i) => i.kind === "rpg").length,
    plays: q.filter((i) => i.fulu === "plays").length,
    new: q.filter((i) => !isAdded(i)).length,
  };
}
