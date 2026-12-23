// A script whose last line does not end it (a forgotten callback). The device
// runs into whatever bytes come next; here the event ends, and BBK Maker's
// project check says so before the game is played.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createEngine } from "../src/engine";
import { assemble } from "../src/editor/format/gut";
import { putEntry, writeLib } from "../src/editor/format/lib";
import { checkProject } from "../src/editor/format/validate";
import { lanternPath } from "../src/editor/template/demo";
import { ScreenViewType } from "../src/engine/fmj/Global";
import { SaveLoadGame } from "../src/engine/fmj/scene/SaveLoadGame";
import { ScriptResources } from "../src/engine/fmj/script/ScriptResources";
import { memorySaves } from "./helpers";

afterEach(() => vi.restoreAllMocks());

const text = (i: number | string, code: string[]) => [`.gut 1 ${i}`, '.desc "t"', ".events 45", ...code, ""].join("\n");
/** The Lantern demo with these scripts (by index) in place of its own. */
function game(scripts: Record<number, string[]>) {
  const a = lanternPath();
  for (const [i, code] of Object.entries(scripts)) putEntry(a, { resType: 1, type: 1, index: Number(i), data: assemble(text(i, code)) });
  return a;
}
function start(scripts: Record<number, string[]>) {
  const e = createEngine({ resources: { datLib: writeLib(game(scripts)), hzk16: new Uint8Array(267616), asc16: new Uint8Array(4096) }, saves: memorySaves() });
  SaveLoadGame.startNewGame = true;
  e.game.changeScreen(ScreenViewType.SCREEN_MAIN_GAME);
  for (let i = 0; i < 200; i++) e.update();
  return e;
}
const SETUP = ["  loadmap 1, 1, 4, 4", "  createactor 1, 4, 3"];

describe("a script that runs past its last line", () => {
  it("ends there: the player can move", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const e = start({ 1: [...SETUP, "  setevent 7"] });
    expect(ScriptResources.globalEvents[7]).toBe(true);
    expect(e.game.mainScene.scriptProcess.running).toBe(false);
    expect(warn.mock.calls.flat().join(" ")).toMatch(/callback/);
  });

  it("goes back to the script that called it", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const e = start({ 1: [...SETUP, "  callchapter 1, 2", "  setevent 8", "  callback"], 2: ["  setevent 7"] });
    expect([ScriptResources.globalEvents[7], ScriptResources.globalEvents[8]]).toEqual([true, true]);
    expect(e.game.mainScene.scriptProcess.running).toBe(false);
  });

  it("ends an event of it the same way, and the next event still runs", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const e = start({ 1: [".event 41 @a", ".event 42 @b", ...SETUP, "  callback", "@b:", "  setevent 8", "  callback", "@a:", "  setevent 7"] });
    for (const n of [41, 42]) {
      e.game.triggerEvent(n);
      for (let i = 0; i < 20; i++) e.update();
      expect(e.game.mainScene.scriptProcess.running).toBe(false);
    }
    expect([ScriptResources.globalEvents[7], ScriptResources.globalEvents[8]]).toEqual([true, true]);
  });
});

describe("the project check", () => {
  const ends = (scripts: Record<number, string[]>) => checkProject(game(scripts), Object.fromEntries(Object.entries(scripts).map(([i, code]) => [`1-1-${i}`, text(i, code)]))).filter((p) => /runs past its last line/.test(p.message));
  it("finds it, at the line that needs something after it", () => {
    const [p, ...more] = ends({ 1: [...SETUP, "  setevent 7"] });
    expect(more).toEqual([]);
    expect(p).toMatchObject({ level: "error", key: "1-1-1", line: 6 });
  });

  it("finds it in an event, after an if, and by a jump to the end", () => {
    expect(ends({ 1: [".event 41 @a", ...SETUP, "  callback", "@a:", "  setevent 7"] })).toHaveLength(1);
    expect(ends({ 1: [...SETUP, "@x:", "  if 3, @x"] })).toHaveLength(1);
    expect(ends({ 1: [...SETUP, "  if 3, @end", "  callback", "@end:"] })).toMatchObject([{ line: 6 }]);
  });

  it("says nothing of a script that ends, or of a last line nothing gets to", () => {
    expect(ends({ 1: [...SETUP, "  callback"] })).toEqual([]);
    expect(ends({ 1: [...SETUP, "@x:", "  if 3, @y", "  goto @x", "@y:", "  callback"] })).toEqual([]);
    expect(ends({ 1: [...SETUP, "  callback", "  setevent 7"] })).toEqual([]);
    expect(ends({ 1: [...SETUP, "  gameover"] })).toEqual([]);
    expect(ends({ 2: ["  setevent 7", "  return"] })).toEqual([]);
  });
});
