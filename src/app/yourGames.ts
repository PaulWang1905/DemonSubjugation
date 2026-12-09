// The order of your games on the Games page, and the one its Continue card offers.
import type { StoredGame } from "../storage/db";

type Dated = Pick<StoredGame, "addedAt" | "playedAt">;

/** Your games, the last played (or, never played, added) first. */
export function byRecent<G extends Dated>(games: readonly G[]): G[] {
  return [...games].sort((a, b) => (b.playedAt ?? b.addedAt) - (a.playedAt ?? a.addedAt));
}

/** The game to continue: the one played last; none before a game has been played. */
export function lastPlayed<G extends Dated>(games: readonly G[]): G | undefined {
  let last: G | undefined;
  for (const g of games) if (g.playedAt && (!last || g.playedAt > last.playedAt!)) last = g;
  return last;
}

/**
 * What the top bar's Play button plays: the game the Games page's Continue
 * card offers (the one played last, of the games still here), else The
 * Silent Bell (a first visit, or the played games removed).
 */
export function topBarPlay<G extends Dated>(games: readonly G[]): { kind: "continue"; game: G } | { kind: "bell" } {
  const game = lastPlayed(games);
  return game ? { kind: "continue", game } : { kind: "bell" };
}
