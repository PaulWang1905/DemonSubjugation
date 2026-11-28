// The world index made fast for big games (format/world.ts: interned path
// states, ends summed up for exits, one build for the authors' texts and
// every script's text, a sliced build for the loading screen) says exactly
// what it said before: the fingerprints below are of the canonical text
// (tests/worldCanon.ts) of the index built by the old code, for the
// templates and for 伏魔记.
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readLib, type LibArchive } from "../src/editor/format/lib";
import { decodeMap } from "../src/editor/format/decode";
import { encodeMap } from "../src/editor/format/encode";
import { assemble } from "../src/editor/format/gut";
import { buildWorld, buildWorldSliced, forgetWorlds, parseKey, withCellEvent } from "../src/editor/format/world";
import { fullTexts, projectWorld } from "../src/editor/format/wizards";
import { lanternPath, lanternPathSources } from "../src/editor/template/demo";
import { silentBell, silentBellSources } from "../src/editor/template/silentBell";
import { blankProject, blankSources } from "../src/editor/template/blank";
import { canonicalWorld, worldFingerprint } from "./worldCanon";

const DATA = process.env.FMJ_DATA_DIR;
const DAT = DATA ? `${DATA}/DAT.LIB` : "";

describe("the index is the same as before", () => {
  it("for the templates", () => {
    expect(worldFingerprint(buildWorld(silentBell(), silentBellSources()))).toBe("59eff8e0-e3f61b44-94267");
    expect(worldFingerprint(buildWorld(lanternPath(), lanternPathSources()))).toBe("f10798a8-63d1c7dc-22109");
    expect(worldFingerprint(buildWorld(blankProject(), blankSources()))).toBe("96e9841e-29711258-5124");
  });

  it.skipIf(!DAT || !existsSync(DAT))("for 伏魔记 (as stored, and with every script's text)", () => {
    const a = readLib(new Uint8Array(readFileSync(DAT)));
    expect(worldFingerprint(buildWorld(a, {}))).toBe("8977c666-48d60436-2010359");
    expect(worldFingerprint(projectWorld({ archive: a, texts: fullTexts(a, {}, {}) }))).toBe("f687e47f-d3a4b0cf-2010174");
  });
});

describe("after an edit", () => {
  /** The index of a project as an edit leaves it, and as it is built from nothing. */
  const both = (a: LibArchive, sources: Record<string, string>) => {
    const kept = canonicalWorld(buildWorld(a, sources));
    forgetWorlds();
    return { kept, fresh: canonicalWorld(buildWorld(a, sources)) };
  };
  const bell = () => ({ a: silentBell(), sources: silentBellSources() });

  it("keeps the paths walked when only tiles change, and says the same as a new index", () => {
    const { a, sources } = bell();
    const before = buildWorld(a, sources);
    const e = a.entries.find((x) => x.resType === 2)!;
    const m = decodeMap(e.data);
    // a tile changed (its event kept)
    const cells = m.cells.map((c, i) => (i === 0 ? { ...c, tile: (c.tile + 1) % 4 } : c));
    e.data = encodeMap({ type: e.type, index: e.index, tileset: m.tileset, name: m.name, width: m.width, height: m.height, cells });
    const after = buildWorld(a, sources);
    expect(after).not.toBe(before);
    // (the same exits, not walked again)
    expect(after.exits).toEqual(before.exits);
    expect(after.exits[0]).toBe(before.exits[0]);
    const { kept, fresh } = both(a, sources);
    expect(kept).toBe(fresh);
  });

  it("walks again when an event cell or a script changes", () => {
    const { a, sources } = bell();
    const before = buildWorld(a, sources);
    const e = a.entries.find((x) => x.resType === 2)!;
    e.data = withCellEvent(e.data, 1, 1, 7);
    const after = buildWorld(a, sources);
    expect(after.exits[0]).not.toBe(before.exits[0]);
    expect(both(a, sources).kept).toBe(both(a, sources).fresh);
    // a script's text changed (a line added at its end)
    const key = "1-1-2";
    const s2 = { ...sources, [key]: `${sources[key].replace(/\n?$/, "\n")}; a note\n` };
    const r = parseKey(key);
    const se = a.entries.find((x) => x.resType === 1 && x.type === r.type && x.index === r.index)!;
    se.data = assemble(s2[key]);
    const edited = buildWorld(a, s2);
    expect(edited.exits[0]).not.toBe(after.exits[0]);
    const { kept, fresh } = both(a, s2);
    expect(kept).toBe(fresh);
  });
});

describe("built once, or a slice at a time", () => {
  it("builds the index with every script's text from the one with the authors' texts", () => {
    const a = silentBell();
    const w = buildWorld(a, silentBellSources());
    const p = projectWorld({ archive: a, texts: fullTexts(a, {}, silentBellSources()) });
    // the same paths and exits (not walked again); only which texts are the author's differs
    expect(p.exits).toBe(w.exits);
    expect(p.maps).toBe(w.maps);
    expect([...w.scripts.values()].every((s) => s.authored)).toBe(true);
    // (the stored scripts' disassembly is other text: another index)
    const bare = buildWorld(a, {});
    expect([...bare.scripts.values()].some((s) => s.authored)).toBe(false);
  });

  it("builds in slices, saying how far it is, and remembers the result", async () => {
    const a = lanternPath();
    // (a project not built yet: one more resource)
    a.entries.push({ resType: 13, type: 1, index: 77, data: new Uint8Array([13, 1, 77]) });
    const parts: number[] = [];
    let pauses = 0;
    const w = await buildWorldSliced(
      a,
      lanternPathSources(),
      async () => void pauses++,
      (p) => parts.push(p),
    );
    expect(pauses).toBeGreaterThan(3);
    expect(parts.every((p, i) => p >= 0 && p <= 1 && (i === 0 || p >= parts[i - 1]))).toBe(true);
    expect(buildWorld(a, lanternPathSources())).toBe(w);
    a.entries.pop();
    expect(worldFingerprint(w)).not.toBe("");
    expect(worldFingerprint(buildWorld(a, lanternPathSources()))).toBe("f10798a8-63d1c7dc-22109");
  });
});
