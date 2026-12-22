// Saving a BBK Maker project from more than one browser tab (projectSave.ts):
// no tab writes over what another one saved. (Without IndexedDB, as here,
// storage/db.ts keeps the projects in memory: the "tabs" share it.)
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ProjectSaver } from "../src/editor/ui/projectSave";
import { deleteProject, getProject, listProjects } from "../src/storage/db";

const project = (name: string, byte = 0) => ({ id: "p1", name, data: new Uint8Array([byte]).buffer as ArrayBuffer });
const byteOf = async (id: string) => new Uint8Array((await getProject(id))!.data)[0];

describe("one project in two tabs", () => {
  let copies = 0;
  const tab = () => new ProjectSaver(() => `copy${++copies}`);
  beforeEach(async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    copies = 0;
    for (const p of await listProjects()) await deleteProject(p.id);
  });

  it("saves again and again to the same project from one tab", async () => {
    const a = tab();
    for (const n of [1, 2, 3]) expect(await a.save(project("Game", n))).toEqual({ id: "p1", name: "Game" });
    expect(await byteOf("p1")).toBe(3);
    expect(await listProjects()).toHaveLength(1);
  });

  it("keeps the other tab's later work: this tab's becomes a project of its own", async () => {
    const a = tab();
    await a.save(project("Game", 1));
    const b = tab();
    b.opened((await getProject("p1"))!);
    await a.save(project("Game", 2));
    // b still has the first version, and changes it
    expect(await b.save(project("Game", 9))).toEqual({ id: "copy1", name: "Game (2)", copied: true });
    expect(await byteOf("p1")).toBe(2);
    expect(await byteOf("copy1")).toBe(9);
    // both go on, each in its own project
    await b.save(project("Game", 10));
    await a.save(project("Game", 3));
    expect([await byteOf("p1"), await byteOf("copy1")]).toEqual([3, 10]);
    expect(await listProjects()).toHaveLength(2);
  });

  it("saves over what the other tab did once it was opened again", async () => {
    const a = tab();
    await a.save(project("Game", 1));
    const b = tab();
    b.opened((await getProject("p1"))!);
    await b.save(project("Game", 2));
    a.opened((await getProject("p1"))!);
    expect(await a.save(project("Game", 3))).toEqual({ id: "p1", name: "Game" });
    expect(await byteOf("p1")).toBe(3);
  });

  it("keeps the copy when the original is opened again in the same tab: each goes on by itself", async () => {
    const a = tab();
    await a.save(project("Game", 1));
    const b = tab();
    b.opened((await getProject("p1"))!);
    await a.save(project("Game", 2));
    await b.save(project("Game", 9)); // copy1, "Game (2)"
    b.opened((await getProject("p1"))!);
    expect(await b.save(project("Game", 3))).toMatchObject({ id: "p1", name: "Game" });
    expect([await byteOf("p1"), await byteOf("copy1")]).toEqual([3, 9]);
  });

  it("keeps the copy's name for a save that was on its way when it got one", async () => {
    const a = tab();
    await a.save(project("Game", 1));
    const b = tab();
    b.opened((await getProject("p1"))!);
    await a.save(project("Game", 2));
    await b.save(project("Game", 9));
    await b.save(project("Game", 10)); // (still by the old id and name)
    expect(await getProject("copy1")).toMatchObject({ name: "Game (2)" });
  });
});
