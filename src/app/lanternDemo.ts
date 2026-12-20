// Lantern Path, the short built-in demo, as an archive: played from the
// Games page (demoGame.ts) and by the launch page's live preview.
import { writeLib } from "../editor/format/lib";
import { lanternPath } from "../editor/template/demo";

let cached: Uint8Array | null = null;

/** Lantern Path's archive (also played by the launch page's preview). */
export function demoArchive(): Uint8Array {
  if (!cached) cached = writeLib(lanternPath());
  return cached;
}
