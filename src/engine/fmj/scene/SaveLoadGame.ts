// Port of fmj/scene/SaveLoadGame.kt — save-file (de)serialisation.
import { NPC } from "../characters/NPC";
import { Player } from "../characters/Player";
import { SceneObj } from "../characters/SceneObj";
import { Combat } from "../combat/Combat";
import { Global } from "../Global";
import type { ScriptProcess } from "../script/ScriptProcess";
import type { Game } from "../views/BaseScreen";
import { readArray, writeArray, type ObjectInput, type ObjectOutput } from "../../java";

/** Marks the block after the device switches (older saves end before it), see writeRest. */
const REST_MARK = 0x4645;

export const SaveLoadGame = {
  /** Start a new game (true) or continue from the loaded save (false). */
  startNewGame: true,
  MapType: 1,
  MapIndex: 1,
  /** Map position of the top-left corner of the screen. */
  MapScreenX: 1,
  MapScreenY: 1,
  ScriptType: 1,
  ScriptIndex: 1,
  SceneName: "",
  NpcObjs: [] as NPC[],
  scriptProcess: null as ScriptProcess | null,

  /** Everything a save sets here, as a new game starts with it. */
  reset(): void {
    SaveLoadGame.startNewGame = true;
    SaveLoadGame.MapType = 1;
    SaveLoadGame.MapIndex = 1;
    SaveLoadGame.MapScreenX = 1;
    SaveLoadGame.MapScreenY = 1;
    SaveLoadGame.ScriptType = 1;
    SaveLoadGame.ScriptIndex = 1;
    SaveLoadGame.SceneName = "";
    SaveLoadGame.NpcObjs = [];
    SaveLoadGame.scriptProcess = null;
  },

  write(game: Game, out: ObjectOutput): void {
    out.writeString(SaveLoadGame.SceneName);
    out.writeInt(game.playerList.length);
    for (const p of game.playerList) out.writeInt(p.index);
    out.writeInt(SaveLoadGame.MapType);
    out.writeInt(SaveLoadGame.MapIndex);
    out.writeInt(SaveLoadGame.MapScreenX);
    out.writeInt(SaveLoadGame.MapScreenY);
    out.writeInt(SaveLoadGame.ScriptType);
    out.writeInt(SaveLoadGame.ScriptIndex);
    game.mainScene.scriptProcess.encode(out);

    out.writeInt(game.playerList.length);
    for (const p of game.playerList) p.encode(out);
    out.writeInt(Player.sMoney);
    Player.sGoodsList.write(out);
    writeArray(out, SaveLoadGame.NpcObjs, (io, obj) => {
      if (obj.isEmpty) {
        io.writeByte(0);
      } else {
        io.writeByte(obj instanceof SceneObj ? 2 : 1);
        obj.encode(io);
      }
    });
    Combat.write(out);
  },

  /**
   * What the layout above has no room for: the money and the event timer (in
   * ms) in full (it keeps their low 16 bits), whether saving is off
   * (DISABLESAVE), and the random fights set while they are off. The device
   * saves them all (bytes 0x1C-0x1F, 0x64-0x67, 0x19-0x1B and 0x20-0x27).
   */
  writeRest(game: Game, out: ObjectOutput): void {
    const p = game.mainScene.scriptProcess;
    out.writeInt(REST_MARK);
    out.writeLong(Player.sMoney);
    out.writeLong(p.timer);
    out.writeLong(p.timerCounter);
    out.writeBoolean(Global.disableSave);
    Combat.writeOff(out);
  },

  readRest(game: Game, coder: ObjectInput): void {
    Global.disableSave = false;
    if (coder.remaining() < 15 || coder.readInt() !== REST_MARK) return;
    Player.sMoney = coder.readLong();
    const p = SaveLoadGame.scriptProcess!;
    p.timer = coder.readLong();
    p.timerCounter = coder.readLong();
    Global.disableSave = coder.readBoolean();
    // (the first saves with this block end here)
    if (coder.remaining() > 0) Combat.readOff(game, coder);
  },

  read(game: Game, coder: ObjectInput): void {
    SaveLoadGame.SceneName = coder.readString();
    let actorNum = coder.readInt();
    while (actorNum-- > 0) coder.readInt();
    SaveLoadGame.MapType = coder.readInt();
    SaveLoadGame.MapIndex = coder.readInt();
    SaveLoadGame.MapScreenX = coder.readInt();
    SaveLoadGame.MapScreenY = coder.readInt();
    SaveLoadGame.ScriptType = coder.readInt();
    SaveLoadGame.ScriptIndex = coder.readInt();
    SaveLoadGame.scriptProcess = game.vm.loadScript(SaveLoadGame.ScriptType, SaveLoadGame.ScriptIndex);
    SaveLoadGame.scriptProcess.decode(coder);

    const size = coder.readInt();
    game.playerList.length = 0;
    for (let i = 0; i < size; i++) {
      const p = new Player();
      p.decode(coder);
      game.playerList.push(p);
    }
    Player.sMoney = coder.readInt();
    Player.sGoodsList.read(coder);

    SaveLoadGame.NpcObjs = readArray(coder, (io) => {
      const type = io.readByte();
      let npc: NPC;
      if (type === 0 || type === 1) npc = new NPC();
      else if (type === 2) npc = new SceneObj();
      else throw new Error("Bad obj type");
      if (type !== 0) npc.decode(io);
      return npc;
    });

    Combat.read(game, coder);
  },
};
