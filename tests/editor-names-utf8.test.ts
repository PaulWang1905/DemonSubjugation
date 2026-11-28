// Names a game stores in UTF-8 by mistake (format/decode.ts nameText): 伏魔圆梦's
// scripts are named in UTF-8, which the lists showed read as GBK ("鏃犳満娲?").
import { describe, expect, it } from "vitest";
import { nameText, resourceName } from "../src/editor/format/decode";
import { gbkBytes, sysGbkDecode } from "../src/engine/java";

const utf8 = (s: string) => new TextEncoder().encode(s);
const bytes = (...b: number[]) => new Uint8Array(b);

describe("names stored in UTF-8", () => {
  it("reads GBK names as before", () => {
    for (const n of ["三清宫", "小偷袁", "鹿皮靴", "原野陌", "陆逊", "ATTACK", "全HP+50", "小偷?"]) expect(nameText(new Uint8Array(gbkBytes(n)))).toBe(n);
  });

  it("reads a whole UTF-8 Chinese name as UTF-8", () => {
    expect(nameText(utf8("钟山"))).toBe("钟山");
    expect(nameText(utf8("海底"))).toBe("海底");
    // (as GBK it was garbled)
    expect(sysGbkDecode(utf8("钟山"))).not.toBe("钟山");
  });

  it("shows a UTF-8 name whose last byte was lost up to the cut letter", () => {
    // 伏魔圆梦's script 1-1: "无机洞" in UTF-8 with its last byte turned into "?"
    const stored = bytes(0xe6, 0x97, 0xa0, 0xe6, 0x9c, 0xba, 0xe6, 0xb4, 0x3f);
    expect(sysGbkDecode(stored)).toBe("鏃犳満娲?");
    expect(nameText(stored)).toBe("无机?");
    // a script's name in its header (2 bytes in, up to 22)
    const script = new Uint8Array(32);
    script.set([1, 1], 0);
    script.set(stored, 2);
    expect(resourceName(1, 1, script)).toBe("无机?");
  });

  it("keeps GBK when a '?' ends a name that is not cut UTF-8", () => {
    expect(nameText(bytes(0x61, 0x62, 0xe6, 0xb4, 0x3f))).toBe(sysGbkDecode(bytes(0x61, 0x62, 0xe6, 0xb4, 0x3f)));
  });
});
