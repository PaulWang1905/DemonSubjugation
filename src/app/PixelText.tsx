// Text set in the site's own 16-pixel bitmap font (the Retro set the players
// use, in the device's HZK16 / ASC16 layout): Chinese 16 x 16, Latin 8 x 16,
// drawn once at its true size and shown at whole-pixel scales (CSS --px: 1,
// 2, 3), the way the Longman 4988's screen set it. The glyphs become one SVG
// path of pixel runs, crisp at any scale and filled with the CSS colour
// (currentColor), hover and dark mode included. Until the font has loaded, and for screen
// readers, it is the plain string; a character the font lacks (it covers
// GB2312) is drawn from the system's fonts and cut to one bit, as the
// players' fallback font does.
import { useEffect, useMemo, useState } from "react";
import { loadFontSet } from "./fonts";

type Font = { hzk16: Uint8Array; asc16: Uint8Array };

let font: Font | null = null;
let fontLoad: Promise<Font> | null = null;
function getFont(): Promise<Font> {
  fontLoad ??= loadFontSet("retro").then((f) => (font = f));
  return fontLoad;
}

/** GB2312 character → its glyph number in an HZK16 file (built once). */
let gb: Map<string, number> | null = null;
function gbIndex(): Map<string, number> {
  if (gb) return gb;
  gb = new Map();
  try {
    const d = new TextDecoder("gbk");
    for (let hi = 0xa1; hi <= 0xfe; hi++)
      for (let lo = 0xa1; lo <= 0xfe; lo++) {
        const c = d.decode(new Uint8Array([hi, lo]));
        if (c.length === 1 && c !== "�") gb.set(c, (hi - 0xa1) * 94 + (lo - 0xa1));
      }
  } catch {
    // (no GBK decoder: every Chinese character comes from the system's fonts)
  }
  return gb;
}

const wide = (ch: string) => ch.charCodeAt(0) > 0x7e;
const cells = (s: string) => [...s].reduce((n, ch) => n + (wide(ch) ? 2 : 1), 0);

/** Lines of at most `max` cells: Latin breaks at spaces, Chinese anywhere; "\n" always breaks. */
export function pixelLines(text: string, max = Infinity): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    // words: runs of Latin, single Chinese characters, single spaces
    const words = para.match(/[\x21-\x7e]+|\s|[^\x00-\x7e]/g) ?? [""];
    let line = "";
    for (const w of words) {
      const next = line + w;
      if (line && cells(next.trimEnd()) > max) {
        out.push(line.trimEnd());
        line = w === " " ? "" : w;
      } else line = next;
    }
    out.push(line.trimEnd());
  }
  return out;
}

/** The text's glyphs as an SVG path of pixel runs (one unit a pixel), with its size. */
function draw(lines: string[], f: Font, gap: number): { d: string; w: number; h: number } {
  const w = Math.max(1, ...lines.map(cells)) * 8;
  const h = lines.length * 16 + (lines.length - 1) * gap;
  const on = new Uint8Array(w * h);
  const px = (x: number, y: number) => (on[y * w + x] = 1);
  const index = gbIndex();
  let sys: CanvasRenderingContext2D | null = null;
  lines.forEach((line, row) => {
    let x = 0;
    const y0 = row * (16 + gap);
    for (const ch of line) {
      const code = ch.charCodeAt(0);
      if (!wide(ch)) {
        for (let y = 0; y < 16; y++) {
          const b = f.asc16[code * 16 + y] ?? 0;
          for (let i = 0; i < 8; i++) if (b & (0x80 >> i)) px(x + i, y0 + y);
        }
        x += 8;
        continue;
      }
      const g = index.get(ch);
      if (g !== undefined && (g + 1) * 32 <= f.hzk16.length) {
        for (let y = 0; y < 16; y++)
          for (let i = 0; i < 16; i++) if (f.hzk16[g * 32 + y * 2 + (i >> 3)] & (0x80 >> (i & 7))) px(x + i, y0 + y);
      } else {
        // (not in the font: the system's, cut to one bit)
        sys ??= document.createElement("canvas").getContext("2d", { willReadFrequently: true });
        if (sys) {
          sys.canvas.width = sys.canvas.height = 16;
          sys.font = '15px "PingFang SC", "Microsoft YaHei", "Noto Sans SC", "Noto Sans CJK SC", sans-serif';
          sys.textAlign = "center";
          sys.textBaseline = "middle";
          sys.fillText(ch, 8, 8.5);
          const a = sys.getImageData(0, 0, 16, 16).data;
          for (let y = 0; y < 16; y++) for (let i = 0; i < 16; i++) if (a[(y * 16 + i) * 4 + 3] > 110) px(x + i, y0 + y);
        }
      }
      x += 16;
    }
  });
  let d = "";
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!on[y * w + x]) continue;
      let e = x;
      while (e < w && on[y * w + e]) e++;
      d += `M${x} ${y}h${e - x}v1H${x}z`;
      x = e;
    }
  return { d, w, h };
}

const cache = new Map<string, { d: string; w: number; h: number }>();

/**
 * `text` in the bitmap font. `wrap`: the most cells (8 px each) a line holds;
 * `gap`: pixels between lines. Decorative (the default): hidden from screen
 * readers, for text said elsewhere (a gloss, a label); otherwise the string
 * is read.
 */
export function PixelText({ text, wrap, gap = 2, className, decorative = true, lang }: { text: string; wrap?: number; gap?: number; className?: string; decorative?: boolean; lang?: string }) {
  const lines = useMemo(() => pixelLines(text, wrap), [text, wrap]);
  const key = `${lines.join("\n")}|${gap}`;
  const [art, setArt] = useState(() => (font ? (cache.get(key) ?? null) : null));
  useEffect(() => {
    let alive = true;
    const make = (f: Font) => {
      let a = cache.get(key);
      if (!a) cache.set(key, (a = draw(lines, f, gap)));
      if (alive) setArt(a);
    };
    if (font) make(font);
    else getFont().then(make, () => {}); // (no font: the plain text stays)
    return () => {
      alive = false;
    };
  }, [key, lines, gap]);
  const w = Math.max(1, ...lines.map(cells)) * 8;
  const h = lines.length * 16 + (lines.length - 1) * gap;
  return (
    <span
      className={`px${art ? " px-on" : ""}${className ? ` ${className}` : ""}`}
      style={{ "--pw": w, "--ph": h } as React.CSSProperties}
      aria-hidden={decorative || undefined}
      lang={lang}
    >
      {art && (
        <svg className="px-ink" viewBox={`0 0 ${art.w} ${art.h}`} preserveAspectRatio="none" shapeRendering="crispEdges" focusable="false">
          <path d={art.d} fill="currentColor" />
        </svg>
      )}
      <span className="px-text">{lines.join("\n")}</span>
    </span>
  );
}
