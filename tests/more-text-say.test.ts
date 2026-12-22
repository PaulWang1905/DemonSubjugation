// More text (src/fulu/moreText.ts) while a dialogue is open: the setting
// changed, or a saved state loaded. A small hand-made program shows a
// dialogue as the RPG kit's engine does (its box cleared, two lines a page
// printed, a key waited for), its string at the interpreter's pointer.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Key } from "../src/bbk/keys";
import { decodeLcd, LCD_STRIDE } from "../src/bbk/lcd";
import { CPU_HZ } from "../src/bbk/machine";
import { FuluDevice } from "../src/fulu/device";
import { gamePages, type SmallFont } from "../src/fulu/moreText";

const SAY = Array.from({ length: 80 }, (_, i) => `w${String(i).padStart(2, "0")}`).join(" ");
const small = (size: 10 | 12): SmallFont => ({
  size,
  hzk: new Uint8Array(readFileSync(`public/fonts/small/cjk${size}.bin`)),
  asc: new Uint8Array(readFileSync(`public/fonts/small/latin${size}.bin`)),
});

/** Waits for a key after "TITLE" and after "START", shows SAY, clears the screen, then prints "END" and waits. */
function program(): Uint8Array {
  const text = new TextEncoder().encode(SAY), data: number[] = [0, 0, ...text, 0], code: number[] = [];
  const string = (s: Iterable<number>) => {
    const at = 0x9000 + data.length;
    data.push(...s, 0);
    return at;
  };
  const lda = (v: number) => code.push(0xa9, v & 0xff);
  /** A far call to an OS function with A and these bytes on the software stack. */
  const call = (entry: number, a: number, args: number[]) => {
    args.forEach((v, i) => (lda(v), code.push(0x8d, i, 0x17))); // to $1700
    (lda(0x00), code.push(0x85, 0x28), lda(0x17), code.push(0x85, 0x29));
    lda(a);
    code.push(0xa2, entry & 0xff, 0x86, 0x26, 0xa2, entry >> 8, 0x86, 0x27, 0x20, 0xf6, 0xd2);
  };
  const print = (x: number, y: number, s: Iterable<number>) => {
    const at = string(s);
    call(0xe79a, x, [y, at & 0xff, at >> 8]);
  };
  /** GuiGetMsg(&$3000) until a key. */
  const key = () => {
    const start = code.length;
    call(0xe935, 0, [0x00, 0x30]);
    code.push(0xad, 0x00, 0x30, 0xc9, 1); // LDA $3000 / CMP #1
    code.push(0xd0, (start - code.length - 2) & 0xff);
  };
  const ascii = (s: string) => new TextEncoder().encode(s);
  // the interpreter: its code at $9000, its PC past the string's 0
  const pc = 2 + text.length + 1;
  [[0x1aa0, pc], [0x1aa1, pc >> 8], [0x1aa2, 0x00], [0x1aa3, 0x90]].forEach(([a, v]) => (lda(v), code.push(0x8d, a & 0xff, a >> 8)));
  print(0, 0, ascii("TITLE"));
  key();
  print(0, 0, ascii("START"));
  key();
  const game = gamePages(new Int8Array([...text, 0]), 0);
  for (let p = 0; p < game.pages; p++) {
    call(0xe85d, 9, [0x37, 0x95, 0x5f]);
    print(0x0e, 0x3a, text.subarray(30 * p, 30 * p + 15));
    if (text.length > 30 * p + 15) print(0x0e, 0x4a, text.subarray(30 * p + 15, 30 * p + 30));
    key();
  }
  call(0xe85d, 0, [0, 158, 95]);
  print(0, 0, ascii("END"));
  key();
  code.push(0x60);
  const g = new Uint8Array(0x9000);
  g.set([0x47, 0x41, 0x4d, 0]);
  g.set(ascii("TEST"), 6);
  g.set([0x50, 0x50, 0x00, 0x80, 0x00], 0x40);
  g.set(code, 0x50);
  g.set(data, 0x8000);
  return g;
}

/** ASCII glyphs that differ from one another. */
const asc16 = Uint8Array.from({ length: 256 * 16 }, (_, i) => (i >> 4) ^ (i & 15) * 17);

function start(font: SmallFont | null): FuluDevice {
  const d = new FuluDevice({ hzk16: new Uint8Array(0), asc16 });
  d.launch(d.install(program())!);
  d.fulu.moreText.font = font;
  d.machine.run(CPU_HZ / 2);
  return d;
}
const enter = (d: FuluDevice) => (d.press(Key.enter), d.machine.run(CPU_HZ / 2));
/** What the screen shows as text, in reading order: the program's own (16 px high), or Fulu's small text. */
const shown = (d: FuluDevice, small: boolean) => {
  const out = new Uint8Array(LCD_STRIDE * 96);
  decodeLcd(d.machine.ram, out);
  const marks = d.fulu.textMarks.marks(out).filter((m) => (m.h < 16) === small);
  return marks.sort((a, b) => a.y - b.y || a.x - b.x).map((m) => m.text).join("");
};
const DIALOGUE = SAY.replace(/ /g, "");

describe("More text, with a dialogue open", () => {
  it.each([
    ["turned off", 12, null],
    ["from 10 px to 12", 10, 12],
    ["from 12 px to 10", 12, 10],
  ] as const)("the setting %s: the dialogue goes on to its end as it began", (_, from, to) => {
    const d = start(small(from));
    enter(d);
    enter(d);
    let seen = shown(d, true);
    expect(DIALOGUE.startsWith(seen) && seen.length > 30, seen).toBe(true); // Fulu's first page
    d.fulu.moreText.font = to && small(to);
    for (let n = 0; n < 20 && seen.length < DIALOGUE.length; n++) {
      enter(d);
      seen += shown(d, true);
    }
    expect(seen).toBe(DIALOGUE);
    enter(d);
    expect(shown(d, false)).toBe("END");
  });

  it("a state saved before the dialogue is loaded: what the program shows then is not taken for it", () => {
    const d = start(small(12)), lcd = () => [...d.machine.ram.subarray(0x400, 0x1001)].join();
    const saved = d.machine.saveState(); // at "TITLE"
    enter(d);
    const next = lcd(); // "START"
    enter(d);
    expect(shown(d, true).length).toBeGreaterThan(30); // the dialogue's first page
    d.machine.loadState(saved);
    d.resumed();
    enter(d);
    expect(lcd() === next).toBe(true);
    // and the dialogue is taken again when it comes
    enter(d);
    expect(DIALOGUE.startsWith(shown(d, true)) && shown(d, true).length > 30).toBe(true);
  });
});
