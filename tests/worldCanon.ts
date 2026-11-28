// A world index (src/editor/format/world.ts) as canonical text: everything
// it says, in its own order (maps, lists and objects as built), without the
// parsed script models and resource bytes. Two indexes that say the same are
// the same text; used to check that speeding the index up changes nothing.
import { bytesHash } from "../src/editor/format/memo";
import type { WorldIndex } from "../src/editor/format/world";

function plain(v: unknown): unknown {
  if (v instanceof Map) return { map: [...v].map(([k, x]) => [plain(k), plain(x)]) };
  if (v instanceof Set) return { set: [...v].map(plain) };
  if (Array.isArray(v)) return v.map(plain);
  if (typeof v === "number" && Number.isNaN(v)) return "NaN";
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) {
      // a record field reference: the field by its key
      if (k === "field" && x && typeof x === "object" && "key" in x) out[k] = (x as { key: string }).key;
      else out[k] = plain(x);
    }
    return out;
  }
  return v;
}

/** The index as canonical JSON. */
export function canonicalWorld(w: WorldIndex): string {
  const scripts = [...w.scripts].map(([k, s]) => [k, { source: bytesHash(new TextEncoder().encode(s.source)), authored: s.authored, maps: s.maps, runsOn: s.runsOn }]);
  return JSON.stringify(plain({ ...w, scripts }));
}

/** A short fingerprint of the canonical JSON (two FNV-1a hashes and the length). */
export function worldFingerprint(w: WorldIndex): string {
  const text = canonicalWorld(w);
  const bytes = new TextEncoder().encode(text);
  const rev = bytes.slice().reverse();
  return `${bytesHash(bytes).toString(16)}-${bytesHash(rev).toString(16)}-${bytes.length}`;
}
