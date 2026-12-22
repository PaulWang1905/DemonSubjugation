// The 4988 kept between visits (src/app/deviceStore.ts): what a device is
// read back as when a save of it is still under way, and with the debug
// menu's "No random battles" on. (No IndexedDB here: kept in memory.)
import { describe, expect, it } from "vitest";
import { loadSlot, restoreDevice, saveDevice, saveSlot, savedFlash, storeDevice, withOwnBattles } from "../src/app/deviceStore";
import { KitCheats } from "../src/bbk/kitCheats";
import type { Machine, MachineState } from "../src/bbk/machine";
import { writeLib } from "../src/editor/format/lib";
import { silentBell } from "../src/editor/template/silentBell";
import { readLibrary } from "../src/engine";
import { getDevice } from "../src/storage/db";

/** A machine as far as it is kept: its memory (the state) and its flash. */
function machine(flash = 0): Machine {
  const ram = new Uint8Array(0x8000);
  return {
    ram,
    flash: { data: new Uint8Array(64).fill(flash) },
    read: (a: number) => ram[a],
    write: (a: number, v: number) => void (ram[a] = v),
    saveState: () => ({ ram: ram.slice() }) as unknown as MachineState,
    loadState: (s: MachineState) => ram.set(s.ram),
  } as unknown as Machine;
}

describe("a device read back while it is being saved", () => {
  it("is as it was just left: a game left and opened again at once keeps its last save", async () => {
    await saveDevice("race", "os", { machine: machine(1) });
    void saveDevice("race", "os", { machine: machine(2) }); // (the player closes: nothing waits for it)
    const back = machine();
    expect(await restoreDevice("race", "os", { machine: back })).toBe(true);
    expect(back.flash.data[0]).toBe(2);
    void saveDevice("race", "os", { machine: machine(3) });
    expect((await savedFlash("race"))![0]).toBe(3);
  });

  it("is the imported one, not the save under way when it was imported", async () => {
    await saveDevice("file", "os", { machine: machine(9) });
    const file = { ...(await getDevice("file"))!, id: "import" };
    const save = saveDevice("import", "os", { machine: machine(1) });
    await storeDevice(file);
    await save;
    expect((await savedFlash("import"))![0]).toBe(9);
  });
});

describe('"No random battles" and what is kept', () => {
  const ENCOUNTERS = 0x1a96;
  const library = readLibrary(writeLib(silentBell()));
  /** A game of the RPG kit on the library's map 1-1, random battles on (the engine's variables, src/bbk/kitCheats.ts). */
  function game(battles = 1) {
    const m = machine();
    const word = (a: number, v: number) => (m.write(a, v & 255), m.write(a + 1, v >> 8));
    word(0x192f, 0x4a10); // the inventory, from the engine and from the first actor
    word(0x1988 + 0x17, 0x4a10);
    m.write(0x1988 + 1, 1); // the first actor, his stats at $3000: level 1, 10 of 10 HP
    word(0x1988 + 0x11, 0x3000);
    m.write(0x3000, 1);
    word(0x3006, 10);
    word(0x3008, 10);
    [1, 1, 0, 6, 4].forEach((v, i) => m.write(0x1979 + i, v)); // map 1-1, the view at (6, 4)
    m.write(ENCOUNTERS, battles);
    const kit = new KitCheats(m, library);
    expect(kit.ready()).toBe(true);
    return { machine: m, kit };
  }

  it("does not turn them off for good: the device is kept with the game's own setting, and the switch stays on in play", async () => {
    const g = game();
    g.kit.setSwitch("noRandomBattles", true);
    expect(g.machine.ram[ENCOUNTERS]).toBe(0);
    await saveDevice("battles", "os", g);
    await saveSlot("battles", 1, "os", g);
    expect(g.machine.ram[ENCOUNTERS]).toBe(0);
    expect(g.kit.switches().noRandomBattles).toBe(true);
    const back = machine();
    await restoreDevice("battles", "os", { machine: back });
    expect(back.ram[ENCOUNTERS]).toBe(1);
    const slot = machine();
    await loadSlot("battles", 1, "os", { machine: slot });
    expect(slot.ram[ENCOUNTERS]).toBe(1);
  });

  it("leaves them off where the game has them off, in a state loaded with the switch on too", async () => {
    await saveSlot("quiet", 1, "os", game(0));
    const g = game(1);
    g.kit.setSwitch("noRandomBattles", true);
    await loadSlot("quiet", 1, "os", g);
    expect(withOwnBattles(g.kit, () => g.machine.ram[ENCOUNTERS])).toBe(0);
    g.kit.setSwitch("noRandomBattles", false);
    expect(g.machine.ram[ENCOUNTERS]).toBe(0);
  });
});
