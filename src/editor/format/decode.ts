// Lightweight decoders used by the editor UI (previews, forms). They mirror
// the engine's setData() code but return plain data.
import { sysGbkDecode } from "../../engine/java";
import type { Frame, MapCell, SrsFrame } from "./encode";

function cstr(b: Uint8Array, start: number, max: number): string {
  let e = start;
  while (e < b.length && e < start + max && b[e] !== 0) e++;
  return nameText(b.subarray(start, e));
}

let utf8: TextDecoder | null = null;
/** Chinese (and ASCII) text only: what a name stored as UTF-8 by mistake decodes to. */
const CHINESE = /^[\x00-\x7f\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]*$/;
function chineseUtf8(b: Uint8Array): string | null {
  // (ASCII and three-byte letters only, checked before decoding: most names are GBK, which seldom passes)
  for (let i = 0; i < b.length; i++) {
    const x = b[i];
    if (x < 0x80) continue;
    if (x < 0xe0 || x > 0xef || i + 2 >= b.length || (b[i + 1] & 0xc0) !== 0x80 || (b[i + 2] & 0xc0) !== 0x80) return null;
    i += 2;
  }
  utf8 ??= new TextDecoder("utf-8");
  const t = utf8.decode(b);
  return CHINESE.test(t) ? t : null;
}

/**
 * A stored name as text. Names are GBK, as the device shows them, but a game
 * made with a tool that wrote UTF-8 has some in UTF-8: 伏魔圆梦's scripts
 * are named "无机洞" in UTF-8 bytes, which read as GBK are "鏃犳満娲?" (the
 * device shows that, but the game never shows a script's name). Bytes that
 * read as Chinese in UTF-8 are taken as UTF-8 (no GBK name in 140 games
 * does). Such a name often lost its last byte (UTF-8 read as GBK and
 * written back turned the odd byte into "?"): it is shown up to the cut
 * letter, then "?" ("无机?").
 */
export function nameText(b: Uint8Array): string {
  if (b.every((x) => x < 0x80)) return sysGbkDecode(b);
  const whole = chineseUtf8(b);
  if (whole !== null) return whole;
  if (b.length > 1 && b[b.length - 1] === 0x3f) {
    // the cut letter: its lead byte and the continuation bytes kept
    let k = b.length - 2;
    while (k > 0 && (b[k] & 0xc0) === 0x80 && b.length - 1 - k < 3) k--;
    if (b[k] >= 0xe0) {
      const head = chineseUtf8(b.subarray(0, k));
      if (head !== null && /[^\x00-\x7f]/.test(head)) return `${head}?`;
    }
  }
  return sysGbkDecode(b);
}

/** Decode a ResImage into frames (0 white, 1 black, 2 transparent). */
export function decodeImage(b: Uint8Array, offset = 0): { frames: Frame[]; size: number } {
  const width = b[offset + 2];
  const height = b[offset + 3];
  const number = b[offset + 4];
  const transparent = b[offset + 5] === 2;
  const rowBytes = Math.ceil(width / 8) * (transparent ? 2 : 1);
  const frames: Frame[] = [];
  let p = offset + 6;
  for (let n = 0; n < number; n++) {
    const pixels = new Uint8Array(width * height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (transparent) {
          const bit = x * 2;
          const v = b[p + (bit >> 3)] ?? 0;
          const t = (v << (bit & 7)) & 0x80;
          const c = (v << ((bit & 7) + 1)) & 0x80;
          pixels[y * width + x] = t ? 2 : c ? 1 : 0;
        } else {
          const v = b[p + (x >> 3)] ?? 0;
          pixels[y * width + x] = (v << (x & 7)) & 0x80 ? 1 : 0;
        }
      }
      p += rowBytes;
    }
    frames.push({ width, height, pixels });
  }
  return { frames, size: p - offset };
}

export interface DecodedMap {
  type: number;
  index: number;
  tileset: number;
  name: string;
  width: number;
  height: number;
  cells: MapCell[];
}

export function decodeMap(b: Uint8Array): DecodedMap {
  const width = b[0x10];
  const height = b[0x11];
  const cells: MapCell[] = [];
  for (let i = 0; i < width * height; i++) {
    const lo = b[0x12 + i * 2] ?? 0;
    cells.push({ tile: lo & 0x7f, walkable: (lo & 0x80) !== 0, event: b[0x13 + i * 2] ?? 0 });
  }
  return { type: b[0], index: b[1], tileset: b[2], name: cstr(b, 3, 13), width, height, cells };
}

export interface DecodedSrs {
  type: number;
  index: number;
  /** Header bytes 4-5; the engine reads but never uses them. */
  start: number;
  end: number;
  frames: SrsFrame[];
  /** Each image's raw ResImage bytes (the engine draws slice 1 of each). */
  images: Uint8Array[];
  /**
   * Some archives declare more images than they store. These are kept as-is
   * so an unedited animation re-encodes byte for byte.
   */
  missingImages: number;
  tail: Uint8Array;
}

/** True when the frame table runs past the end of the data (a damaged resource). */
export function srsDamaged(b: Uint8Array): boolean {
  return b.length < 6 || 6 + b[2] * 5 > b.length;
}

/** Split an SRS animation into its frame list and raw images. */
export function decodeSrs(b: Uint8Array): DecodedSrs {
  const frameNum = b[2] ?? 0;
  const imageNum = b[3] ?? 0;
  const frames: SrsFrame[] = [];
  for (let i = 0; i < frameNum; i++) {
    const o = 6 + i * 5;
    frames.push({ x: b[o] ?? 0, y: b[o + 1] ?? 0, show: b[o + 2] ?? 0, next: b[o + 3] ?? 0, image: b[o + 4] ?? 0 });
  }
  const images: Uint8Array[] = [];
  let p = 6 + frameNum * 5;
  while (images.length < imageNum && p + 6 <= b.length) {
    const { size } = decodeImage(b, p);
    if (p + size > b.length) break;
    images.push(b.slice(p, p + size));
    p += size;
  }
  const missingImages = imageNum - images.length;
  return {
    type: b[0],
    index: b[1],
    start: b[4] ?? 0,
    end: b[5] ?? 0,
    frames,
    images,
    missingImages,
    tail: missingImages > 0 ? b.slice(Math.min(p, b.length)) : new Uint8Array(0),
  };
}

/** Problems the engine tolerates but that are probably mistakes. */
export function srsWarnings(d: DecodedSrs): string[] {
  const out: string[] = [];
  if (d.frames.length === 0) out.push("The animation has no frames.");
  if (d.missingImages > 0) out.push(`The header lists ${d.missingImages} more image(s) than are stored.`);
  d.frames.forEach((f, i) => {
    const n = i + 1;
    if (f.image >= d.images.length) out.push(`Frame ${n} uses image ${f.image + 1}, which does not exist (nothing is drawn).`);
    if (f.show === 0 && i > 0) out.push(`Frame ${n} shows for 0 ticks, so it never appears.`);
    if (i < d.frames.length - 1) {
      if (f.next === 0) out.push(`Frame ${n} has Next 0, so the animation stops after it.`);
      else if (f.next > f.show) out.push(`Frame ${n} has Next larger than Show, so the animation stops after it.`);
    }
  });
  return out;
}

/** Human-readable name of a resource, read from its bytes. */
export function resourceName(resType: number, type: number, b: Uint8Array): string {
  try {
    switch (resType) {
      case 1:
        return cstr(b, 2, 22);
      case 2:
        return cstr(b, 3, 13);
      case 3:
        return type === 1 ? cstr(b, 0x0a, 12) : type === 3 ? cstr(b, 6, 12) : cstr(b, 9, 12);
      case 4:
      case 6:
        return cstr(b, 6, 12);
      case 5:
        return srsDamaged(b) ? "damaged" : `${b[2]} frame${b[2] === 1 ? "" : "s"}`;
      default:
        return "";
    }
  } catch {
    return "";
  }
}

export const KIND_NAMES: Record<number, string> = {
  1: "Scripts",
  2: "Maps",
  3: "Characters",
  4: "Magic",
  5: "Animations",
  6: "Items",
  7: "Tilesets",
  8: "Sprites",
  9: "Item icons",
  10: "Effect images",
  11: "Pictures",
  12: "Tables",
};

/** What the resource filter matches: number, name, kind and sub-kind ("monster", "npc", "tileset"…). */
export function filterLabel(e: { resType: number; type: number; index: number; data: Uint8Array }): string {
  return `${e.type}-${e.index} ${resourceName(e.resType, e.type, e.data)} ${KIND_NAMES[e.resType] ?? ""} ${subTypeName(e.resType, e.type)}`.toLowerCase();
}

export function subTypeName(resType: number, type: number): string {
  if (resType === 3) return ["", "Party", "NPC", "Monster", "Object"][type] ?? `type ${type}`;
  if (resType === 4) return ["", "Attack", "Enhance", "Restore", "Revive", "Special"][type] ?? `type ${type}`;
  if (resType === 6)
    return (
      ["", "Hat", "Clothes", "Shoes", "Armour", "Bracers", "Decoration", "Weapon", "Thrown", "Medicine", "Revival", "Elixir", "Stimulant", "Escape", "Story"][type] ??
      `type ${type}`
    );
  if (resType === 8) return ["", "Party walk", "NPC walk", "Monster battle", "Object"][type] ?? `type ${type}`;
  if (resType === 9 && type >= 1 && type <= 14) return `${subTypeName(6, type)} icon`;
  if (resType === 11)
    return ["", "Portraits", "System UI", "Party battle", "Battle backgrounds", "Story pictures"][type] ?? `type ${type}`;
  if (resType === 12) return ["", "Spell lists", "Level tables"][type] ?? `type ${type}`;
  return `type ${type}`;
}
