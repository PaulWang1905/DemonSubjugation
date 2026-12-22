// FIGHTENABLE and FIGHTDISENABLE as on the device (engine_cmd_flow.c): a
// switch for random fights only. The monsters INITFIGHT set stay set while it
// is off, a scripted battle neither needs nor changes it, and a save keeps both.
import { afterEach, describe, expect, it } from "vitest";
import { createEngine, Keys, type Engine } from "../src/engine";
import { assemble } from "../src/editor/format/gut";
import { putEntry, writeLib } from "../src/editor/format/lib";
import { lanternPath } from "../src/editor/template/demo";
import { Combat } from "../src/engine/fmj/combat/Combat";
import { EngineSettings } from "../src/engine/fmj/config/EngineSettings";
import { ScreenViewType } from "../src/engine/fmj/Global";
import { SaveLoadGame } from "../src/engine/fmj/scene/SaveLoadGame";
import { SaveLoadOperate, ScreenSaveLoadGame } from "../src/engine/fmj/views/ScreenSaveLoadGame";
import { memorySaves } from "./helpers";

const FIGHTS = "  initfight 1, 2, 0, 0, 0, 0, 0, 0, 1, 0, 0";
const BOSS = "  enterfight 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, @after, @after";

afterEach(() => {
  Combat.resetAll();
  EngineSettings.originalDamageFormula = true;
});

/** The Lantern demo with its start script replaced, played until the script ends or a battle starts. */
function play(code: string[], opts: { saves?: ReturnType<typeof memorySaves>; original?: boolean } = {}) {
  const saves = opts.saves ?? memorySaves();
  const a = lanternPath();
  const script = [".gut 1 1", '.desc "t"', ".events 40", "  loadmap 1, 1, 4, 4", "  createactor 1, 4, 3", ...code, "  callback", ""];
  putEntry(a, { resType: 1, type: 1, index: 1, data: assemble(script.join("\n")) });
  const e = createEngine({ resources: { datLib: writeLib(a), hzk16: new Uint8Array(267616), asc16: new Uint8Array(4096) }, saves });
  EngineSettings.originalDamageFormula = opts.original ?? true;
  SaveLoadGame.startNewGame = true;
  e.game.changeScreen(ScreenViewType.SCREEN_MAIN_GAME);
  run(e, () => Combat.IsActive() || !e.game.mainScene.scriptProcess.running);
  return { e, saves };
}
function run(e: Engine, done: () => boolean): void {
  for (let i = 0; i < 3000 && !done(); i++) e.update();
  expect(done()).toBe(true);
}
/** The monsters a walk meets, or null when it meets none (4 steps in 100 do). */
function walk(): number[] | null {
  for (let i = 0; i < 3000; i++) if (Combat.StartNewRandomCombat()) return (Combat.current as unknown as { mMonsterType: number[] }).mMonsterType;
  return null;
}
function press(e: Engine, k: number): void {
  e.keyDown(k as never);
  e.update();
  e.keyUp(k as never);
  e.update();
}
function saveAndLoad(e: Engine, edit: (hex: string) => string, saves: ReturnType<typeof memorySaves>): void {
  e.game.pushScreen(new ScreenSaveLoadGame(e.game, SaveLoadOperate.SAVE, 1));
  press(e, Keys.ENTER);
  expect(e.game.getCurScreen()).toBe(e.game.mainScene);
  const [path, hex] = [...saves.data][0];
  saves.data.set(path, edit(hex));
  Combat.resetAll();
  e.game.pushScreen(new ScreenSaveLoadGame(e.game, SaveLoadOperate.LOAD));
  press(e, Keys.ENTER);
}

describe("random fights turned off and on again", () => {
  it("come back with the same monsters", () => {
    play([FIGHTS, "  fightdisenable"]);
    expect(walk()).toBeNull();
    play([FIGHTS, "  fightdisenable", "  fightenable"]);
    expect(walk()).toEqual([1, 2]);
  });

  it("stay off until INITFIGHT with the original rules turned off (as fmj.kt)", () => {
    play([FIGHTS, "  fightdisenable", "  fightenable"], { original: false });
    expect(walk()).toBeNull();
  });

  it("are off in a new game, whatever the game before it had", () => {
    const { e } = play([FIGHTS]);
    expect(walk()).not.toBeNull();
    Combat.FightDisable();
    e.game.changeScreen(ScreenViewType.SCREEN_MAIN_GAME); // (SaveLoadGame.startNewGame)
    expect(Combat.current).toBeNull();
    expect(Combat.IsActive()).toBe(false);
  });
});

describe("a scripted battle", () => {
  const finish = (e: Engine) => {
    for (let i = 0; i < 400 && Combat.IsActive(); i++) (Combat.ForceWin(), press(e, Keys.ENTER));
    run(e, () => !Combat.IsActive() && !e.game.mainScene.scriptProcess.running);
  };
  it("does not turn random fights on that a script turned off", () => {
    const { e } = play([FIGHTS, "  fightdisenable", BOSS, "@after:"]);
    expect(Combat.IsActive()).toBe(true);
    finish(e);
    expect(walk()).toBeNull();
    Combat.FightEnable();
    expect(walk()).toEqual([1, 2]);
  });

  it("leaves random fights on that were on", () => {
    const { e } = play([FIGHTS, BOSS, "@after:"]);
    finish(e);
    expect(walk()).toEqual([1, 2]);
  });

  it("goes on when random fights are turned off during it (by an event of the battle)", () => {
    const { e } = play([FIGHTS, BOSS, "@after:"]);
    expect(Combat.IsActive()).toBe(true);
    Combat.FightDisable();
    for (let i = 0; i < 20; i++) e.update();
    expect(Combat.IsActive()).toBe(true);
    EngineSettings.originalDamageFormula = false; // (the option, changed in mid-battle)
    e.update();
    expect(Combat.IsActive()).toBe(true);
    EngineSettings.originalDamageFormula = true;
    finish(e);
    expect(walk()).toBeNull();
  });
});

describe("a save made while random fights are off", () => {
  it("keeps their monsters: turned on after loading, they come back", () => {
    const { e, saves } = play([FIGHTS, "  fightdisenable"]);
    saveAndLoad(e, (hex) => hex, saves);
    expect(walk()).toBeNull();
    Combat.FightEnable();
    expect(walk()).toEqual([1, 2]);
  });

  it("still loads when it is from before that was kept", () => {
    const { e, saves } = play([FIGHTS]);
    saveAndLoad(e, (hex) => hex.slice(0, -2), saves);
    expect(walk()).toEqual([1, 2]);
  });
});
