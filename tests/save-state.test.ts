// What saves keep, and what a new game or a loaded save must not take over
// from the game played before it (the engine keeps its state in globals).
import { describe, expect, it } from "vitest";
import { createEngine, Keys, type Engine } from "../src/engine";
import { assemble } from "../src/editor/format/gut";
import { putEntry, writeLib } from "../src/editor/format/lib";
import { lanternPath } from "../src/editor/template/demo";
import { Combat } from "../src/engine/fmj/combat/Combat";
import { Global, ScreenViewType } from "../src/engine/fmj/Global";
import { Player } from "../src/engine/fmj/characters/Player";
import { ScriptResources } from "../src/engine/fmj/script/ScriptResources";
import { SaveLoadGame } from "../src/engine/fmj/scene/SaveLoadGame";
import { SaveLoadOperate, ScreenSaveLoadGame } from "../src/engine/fmj/views/ScreenSaveLoadGame";
import { memorySaves } from "./helpers";

const START = ["  loadmap 1, 1, 4, 4", "  createactor 1, 4, 3"];

/** The Lantern demo with its start script replaced, played until the script ends. */
function play(code: string[], saves = memorySaves()): { e: Engine; saves: ReturnType<typeof memorySaves> } {
  const a = lanternPath();
  putEntry(a, { resType: 1, type: 1, index: 1, data: assemble([".gut 1 1", '.desc "t"', ".events 40", ...code, "  callback", ""].join("\n")) });
  const e = createEngine({ resources: { datLib: writeLib(a), hzk16: new Uint8Array(267616), asc16: new Uint8Array(4096) }, saves, random: () => 0.99 });
  newGame(e);
  return { e, saves };
}
function newGame(e: Engine): void {
  SaveLoadGame.startNewGame = true;
  e.game.changeScreen(ScreenViewType.SCREEN_MAIN_GAME);
  for (let i = 0; i < 200 && e.game.mainScene.scriptProcess.running; i++) e.update();
  expect(e.game.mainScene.scriptProcess.running).toBe(false);
}
function press(e: Engine, k: number): void {
  e.keyDown(k as never);
  e.update();
  e.keyUp(k as never);
  e.update();
}
/** Save in the first slot (as GAMESAVE does). */
const save = (e: Engine) => {
  e.game.pushScreen(new ScreenSaveLoadGame(e.game, SaveLoadOperate.SAVE, 1));
  press(e, Keys.ENTER);
  if (e.game.getCurScreen().constructor.name === "ScreenMessageBox") press(e, Keys.ENTER);
  expect(e.game.getCurScreen()).toBe(e.game.mainScene);
};
/** Pick the first slot of the load screen, opened over the game. */
const load = (e: Engine) => {
  e.game.pushScreen(new ScreenSaveLoadGame(e.game, SaveLoadOperate.LOAD));
  press(e, Keys.ENTER);
};

describe("a save keeps", () => {
  it("money past 65535 (the device holds up to 65951, some games more)", () => {
    for (const money of [65951, 200000, 12]) {
      const { e } = play(START);
      Player.sMoney = money;
      save(e);
      Player.sMoney = 0;
      load(e);
      expect(Player.sMoney).toBe(money);
    }
  });

  it("an event timer longer than 65 seconds", () => {
    const { e } = play([...START, "  seteventtimer 3, 240"]);
    const left = e.game.mainScene.scriptProcess.timerCounter;
    save(e);
    load(e);
    const p = e.game.mainScene.scriptProcess;
    expect([p.timer, p.timerEventId]).toEqual([120000, 3]);
    expect(Math.abs(p.timerCounter - left)).toBeLessThan(1000);
  });

  it("the scene's name, for SHOWSCENENAME, and DISABLESAVE", () => {
    const { e, saves } = play([...START, '  setscenename "GLADE"', "  disablesave"]);
    save(e);
    const { e: e2 } = play(START, saves);
    load(e2);
    expect(e2.game.mainScene.sceneName).toMatch(/^GLADE/);
    expect(Global.disableSave).toBe(true);
  });

  it("the money's low 16 bits where older versions of the site read it: they still load it", () => {
    const { e, saves } = play(START);
    Player.sMoney = 500;
    save(e);
    // a save from before the last block: the same bytes without it
    const [path, hex] = [...saves.data][0];
    saves.data.set(path, hex.slice(0, -2 * 15));
    Player.sMoney = 0;
    Global.disableSave = true;
    load(e);
    expect(Player.sMoney).toBe(500);
    expect(Global.disableSave).toBe(false);
  });
});

describe("a new game takes nothing over from the one before", () => {
  it("its scene name, place, DISABLESAVE and odd event numbers", () => {
    const { e } = play([...START, '  setscenename "GLADE"', "  disablesave", "  setevent 0", "  setevent 2500"]);
    expect(Global.disableSave).toBe(true);
    SaveLoadGame.MapIndex = 9;
    ScriptResources.globalEvents[7] = true;
    // the title menu, then New Game: this time the start script does nothing before it is asked to save
    SaveLoadGame.startNewGame = true;
    e.game.changeScreen(ScreenViewType.SCREEN_MAIN_GAME);
    expect(Global.disableSave).toBe(false);
    expect(SaveLoadGame.SceneName).toBe("");
    expect(SaveLoadGame.MapIndex).toBe(1);
    expect(ScriptResources.globalEvents.some(Boolean)).toBe(false);
  });
});

describe("loading a save", () => {
  it("made with fights off does not bring back the fights of the game before it", () => {
    const { e } = play(START);
    save(e);
    Combat.InitFight(e.game, [1, 2, 3], 1, 0, 0);
    expect(Combat.current).not.toBeNull();
    load(e);
    Combat.FightEnable(); // a script's FIGHTENABLE
    expect(Combat.current).toBeNull();
    expect(Combat.IsActive()).toBe(false);
  });

  it("that cannot be read leaves the game being played as it was", () => {
    const { e } = play([...START, "  gaingoods 9, 1", "  setevent 5"]);
    // the save holds an item the game no longer has (its author removed it): the party and money before it read well
    Player.sGoodsList.goodsList[0].index = 99;
    save(e);
    Player.sGoodsList.goodsList[0].index = 1;
    Player.sMoney = 777;
    ScriptResources.variables[3] = 8;
    const state = () => ({ party: [...e.game.playerList], money: Player.sMoney, items: Player.sGoodsList.goodsList.map((g) => [g.type, g.index, g.goodsNum]), map: SaveLoadGame.MapIndex, npcs: SaveLoadGame.NpcObjs, process: SaveLoadGame.scriptProcess, v: ScriptResources.variables[3], flag: ScriptResources.globalEvents[5] });
    const before = state();
    load(e);
    const after = state();
    expect(after.party[0]).toBe(before.party[0]);
    expect(after.npcs).toBe(before.npcs);
    expect({ ...after, party: 0, npcs: 0 }).toEqual({ ...before, party: 0, npcs: 0 });
  });
});
