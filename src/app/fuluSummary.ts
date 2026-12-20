// The counts of the Fulu progress list (src/app/fuluGames.ts, fuluSummary()),
// which the site's text shows on every page: kept here so the first page a
// visitor opens does not load the whole list. Written by
// `npx tsx scripts/bbk/fulu-games-doc.mts` from fuluGames.ts: change that
// file, then run the script (tests/fulu-games.test.ts checks this one).
import type { fuluSummary } from "./fuluGames";

export const FULU_SUMMARY: ReturnType<typeof fuluSummary> = {
  total: 138,
  plays: 105,
  ends: 33,
  stops: 0,
  full: 7,
  long: 12,
  play: 119,
  kit: 86,
  handTested: 1,
  scanClean: 138,
  open: 5,
};
