// Write docs/fulu-games.md from src/app/fuluGames.ts (the games Fulu should
// run, those tested by hand, the problems), and src/app/fuluSummary.ts (its
// counts, for the site's text): npx tsx scripts/bbk/fulu-games-doc.mts
// tests/fulu-games.test.ts fails when either is not up to date.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { fuluGamesMarkdown, fuluSummaryModule } from "../../src/app/fuluGamesDoc";

for (const [file, text] of [
  ["../../docs/fulu-games.md", fuluGamesMarkdown()],
  ["../../src/app/fuluSummary.ts", fuluSummaryModule()],
]) {
  const path = fileURLToPath(new URL(file, import.meta.url));
  writeFileSync(path, text);
  console.log(`wrote ${path}`);
}
