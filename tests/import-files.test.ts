// What a file dropped on the Games page is taken for (src/app/importFiles.ts).
import { describe, expect, it } from "vitest";
import { importFiles } from "../src/app/importFiles";

const file = (name: string, data: Uint8Array) => new File([data as BlobPart], name);
const kinds = async (f: File) => {
  const { items, errors } = await importFiles([f]);
  return [items.map((i) => (i.kind === "font" ? i.font : i.kind)), errors.length];
};

describe("fonts", () => {
  // (HZK16 begins with the full-width space: 32 empty bytes)
  const hzk = new Uint8Array(267_616).fill(0x18, 32);

  it("are known by name, or HZK16 under another name by its contents", async () => {
    expect(await kinds(file("HZK16", hzk))).toEqual([["HZK16"], 0]);
    expect(await kinds(file("hzk16.bin", hzk))).toEqual([["HZK16"], 0]);
    expect(await kinds(file("chinese.fon", hzk))).toEqual([["HZK16"], 0]);
    expect(await kinds(file("ASC16", new Uint8Array(4096)))).toEqual([["ASC16"], 0]);
  });

  it("are not any other file of about their size: a picture, or a device's exported saves, does not replace the font", async () => {
    const png = new Uint8Array(250_016).fill(0x55);
    png.set([0x89, 0x50, 0x4e, 0x47]);
    expect(await kinds(file("screenshot.png", png))).toEqual([[], 1]);
    const saves = new TextEncoder().encode(`{"format":"fmj-react-4988-device","flash":{"b":"${"A".repeat(260_000)}"}}`);
    expect(await kinds(file("Game-saves-2026-01-01.json", saves))).toEqual([[], 1]);
  });
});
