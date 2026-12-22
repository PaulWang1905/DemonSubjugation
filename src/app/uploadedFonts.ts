// The visitor's own font files (HZK16, ASC16), as the site's frame keeps
// them for the player: the player starts its game again when they change, so
// reading the same files again must give the same object.

export interface UploadedFonts {
  hzk16: ArrayBuffer | null;
  asc16: ArrayBuffer | null;
}

function same(a: ArrayBuffer | null, b: ArrayBuffer | null): boolean {
  if (!a || !b || a === b) return a === b;
  if (a.byteLength !== b.byteLength) return false;
  const x = new Uint8Array(a), y = new Uint8Array(b);
  return x.every((v, i) => v === y[i]);
}

/** The fonts now stored: `was` itself when they are the ones it holds (null: not read before). */
export function keepFonts(was: UploadedFonts | null, now: UploadedFonts): UploadedFonts {
  return was && same(was.hzk16, now.hzk16) && same(was.asc16, now.asc16) ? was : now;
}
