// The collection browser's knowledge of a folder's games (src/app/collection.ts):
// file names matched to fuluGames.ts, and the quick filters.
import { describe as group, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { describe, describeAll, filterItems, gameInfo, gitSha, inLibrary, normName, START_HERE, storedAs, viewCounts, type CollectionItem } from "../src/app/collection";
import { GAMES } from "../src/app/fuluGames";
import type { RemoteEntry } from "../src/app/remote";

const file = (name: string, size = 1000): RemoteEntry => ({ name, type: "file", url: `https://raw.example/${encodeURIComponent(name)}`, size });

group("collection names", () => {
  it("reduces a name to match: extension, case, full-width forms, spaces and punctuation", () => {
    expect(normName("妖 传说.gam")).toBe("妖传说");
    expect(normName("妖·传说")).toBe("妖传说");
    expect(normName("ＥＲＯＳ方块.GAM")).toBe("eros方块");
    expect(normName("侠客行4988（终曲版）")).toBe(normName("侠客行4988(终曲版).gam"));
    expect(normName("伏魔记-1.2")).not.toBe(normName("伏魔记-1.3"));
  });

  it("keeps every program of the collection apart", () => {
    expect(new Set(GAMES.map((g) => normName(g.name))).size).toBe(GAMES.length);
  });

  it("finds each of the collection's 138 files (as listed on GitHub) in fuluGames", () => {
    for (const g of GAMES) expect(gameInfo(`${g.name}.gam`)).toBe(g);
    expect(GAMES.length).toBe(138);
  });

  it("matches names spelled a little differently, and not other files", () => {
    expect(gameInfo("妖_传说.GAM")?.name).toBe("妖 传说");
    expect(gameInfo("赤壁之战乱世枭雄.gam")?.name).toBe("赤壁之战 乱世枭雄");
    expect(gameInfo("伏魔记.gam")).toBeUndefined();
    expect(gameInfo("catalog.json")).toBeUndefined();
  });

  it("offers well-known games of the collection first", () => {
    for (const n of START_HERE) expect(gameInfo(n)).toBeDefined();
    const items = describeAll([file("一中传奇.gam"), file("三国霸业.gam"), file("伏魔记-1.3.gam"), file("扫雷.gam")]);
    expect(items.map((i) => i.name)).toEqual(["伏魔记-1.3", "三国霸业", "一中传奇", "扫雷"]);
  });
});

group("collection items", () => {
  it("says what each file is and how it does on Fulu", () => {
    const pick = (n: string) => describe(file(n));
    expect(pick("英雄坛说.gam")).toMatchObject({ name: "英雄坛说", kind: "rpg", fulu: "plays", start: true });
    expect(pick("扫雷.gam")).toMatchObject({ kind: "game", fulu: "ends", start: false });
    expect(pick("我的游戏.gam")).toMatchObject({ kind: "program", fulu: "unknown" });
    expect(pick("MYGAME.lib")).toMatchObject({ kind: "rpg", fulu: null });
    expect(pick("HZK16")).toMatchObject({ kind: "font", fulu: null });
  });

  it("knows a file already in the library by its file name", () => {
    const games = [{ id: "a", fileName: "英雄坛说.gam", size: 10 }, { id: "b", fileName: "妖 传说.GAM", size: 20 }];
    expect(inLibrary(games, { name: "英雄坛说.gam" })?.id).toBe("a");
    expect(inLibrary(games, { name: "妖 传说.gam", size: 20 })?.id).toBe("b");
    expect(inLibrary(games, { name: "扫雷.gam" })).toBeUndefined();
  });

  it("tells two games of one name apart: by size, and by contents where the folder gives them", () => {
    const games = [{ id: "a", fileName: "DAT.LIB", size: 10 }];
    expect(inLibrary(games, { name: "DAT.LIB", size: 10 })?.id).toBe("a");
    expect(inLibrary(games, { name: "DAT.LIB", size: 11 })).toBeUndefined();
    const shas = new Map([["a", "aaa"]]);
    expect(inLibrary(games, { name: "DAT.LIB", size: 10, sha: "aaa" }, shas)?.id).toBe("a");
    expect(inLibrary(games, { name: "DAT.LIB", size: 10, sha: "bbb" }, shas)).toBeUndefined();
    // the same game under another name
    expect(inLibrary(games, { name: "伏魔记.lib", size: 10, sha: "aaa" }, shas)?.id).toBe("a");
    // a folder that says neither: DAT.LIB may be any game
    expect(inLibrary(games, { name: "dat.lib" })).toBeUndefined();
  });

  it("reads a file's git blob id as GitHub gives it", async () => {
    const data = new Uint8Array([1, 2, 3, 0, 255]);
    expect(await gitSha(data.buffer)).toBe(createHash("sha1").update("blob 5\0").update(data).digest("hex"));
    expect(await gitSha(new TextEncoder().encode("hello\n").buffer as ArrayBuffer)).toBe("ce013625030ba8dba906f756967f9e9ca394464a"); // git hash-object
  });
});

group("what an import stored", () => {
  it("is the game added from the file, or a font, whose row then says it was added", () => {
    const stored = { games: [{ id: "a", fileName: "扫雷.gam" }], fonts: ["HZK16"] };
    expect(storedAs(stored, "扫雷.gam")).toBe(stored.games[0]);
    expect(storedAs(stored, "HZK16")).toBe(true);
    expect(storedAs(stored, "hzk16.bin")).toBe(true);
    expect(storedAs(stored, "ASC16")).toBeUndefined();
    expect(storedAs(stored, "三国霸业.gam")).toBeUndefined();
  });
});

group("collection filters", () => {
  const items = describeAll(["一中传奇.gam", "三国霸业.gam", "我的游戏.gam", "扫雷.gam", "英雄坛说.gam"].map((n) => file(n)));
  const added = new Set(["一中传奇"]);
  const isAdded = (i: CollectionItem) => added.has(i.name);
  const names = (view: Parameters<typeof filterItems>[1], q = "") => filterItems(items, view, q, isAdded).map((i) => i.name);

  it("shows all, the RPGs, what plays on Fulu, what is not added yet", () => {
    // (the well-known first, in their order; then the rest as listed)
    expect(names("all")).toEqual(["英雄坛说", "三国霸业", "一中传奇", "我的游戏", "扫雷"]);
    expect(names("rpg")).toEqual(["英雄坛说", "一中传奇"]);
    expect(names("plays")).toEqual(["英雄坛说", "三国霸业", "一中传奇"]);
    expect(names("new")).toEqual(["英雄坛说", "三国霸业", "我的游戏", "扫雷"]);
  });

  it("filters by a part of the name, with either filter", () => {
    expect(names("all", "英雄")).toEqual(["英雄坛说"]);
    expect(names("plays", " 三国 ")).toEqual(["三国霸业"]);
    expect(names("rpg", "扫雷")).toEqual([]);
    expect(names("all", "zzz")).toEqual([]);
  });

  it("counts what each quick filter would show", () => {
    expect(viewCounts(items, "", isAdded)).toEqual({ all: 5, rpg: 2, plays: 3, new: 4 });
    expect(viewCounts(items, "一中", isAdded)).toEqual({ all: 1, rpg: 1, plays: 1, new: 0 });
  });
});
