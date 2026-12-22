// The player starts its game again when the visitor's own fonts change
// (Player.tsx); the site reads them again after every change to the library,
// noting when a game was played included, so the same files must be the same object.
import { describe, expect, it } from "vitest";
import { keepFonts } from "../src/app/uploadedFonts";

const file = (...bytes: number[]) => new Uint8Array(bytes).buffer;

describe("the uploaded fonts read again", () => {
  it("are the same object when nothing changed, so a game just started is not started again", () => {
    const none = keepFonts(null, { hzk16: null, asc16: null });
    expect(keepFonts(none, { hzk16: null, asc16: null })).toBe(none);
    const both = keepFonts(none, { hzk16: file(1, 2, 3), asc16: file(4) });
    expect(both).not.toBe(none);
    expect(keepFonts(both, { hzk16: file(1, 2, 3), asc16: file(4) })).toBe(both);
  });

  it("are new ones when a file was added or replaced", () => {
    const one = keepFonts(null, { hzk16: file(1, 2, 3), asc16: null });
    expect(keepFonts(one, { hzk16: file(1, 2, 3), asc16: file(4) })).not.toBe(one);
    expect(keepFonts(one, { hzk16: file(1, 2, 4), asc16: null })).not.toBe(one);
    expect(keepFonts(one, { hzk16: file(1, 2), asc16: null })).not.toBe(one);
  });
});
