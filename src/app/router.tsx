// A small client-side router: each page of the site has its own address
// (/, /games, /guide, /fulu, /fulu/progress, /about, /editor), links change it without reloading,
// and the browser's back and forward buttons work. A game being played has
// its own address too (/play/…, see PlayTarget), and so has a project open
// in BBK Maker (/editor/<project id>): a reload reopens them. Vercel serves
// index.html at each of these addresses (vercel.json), so a page can be
// opened or reloaded directly; any other address gets 404.html (the same
// app, with a 404 status), which shows the "page not found" page.
import { useMemo, useSyncExternalStore, type MouseEvent, type ReactNode } from "react";

export type Page = "home" | "games" | "guide" | "fulu" | "fulu-progress" | "about" | "editor" | "play" | "notfound";

/**
 * What a /play address plays:
 *
 *   /play/bell, /play/lantern          a built-in demo (FMJ React)
 *   /play/4988                         the emulated Longman 4988 itself
 *   /play/<game id>                    a stored game on FMJ React
 *   /play/<game id>/fulu, …/original   a stored .gam on Fulu, or on the original OS
 *   /editor/<project id>/playtest      a playtest from BBK Maker (not stored: a reload goes back to the project)
 */
export type PlayTarget =
  | { kind: "demo"; demo: "bell" | "lantern" }
  | { kind: "device" }
  | { kind: "game"; id: string; engine: "react" | "fulu" | "original" }
  | { kind: "playtest"; project: string };

/** An address read: its page, what it plays, and the project open in BBK Maker. */
export interface Route {
  page: Page;
  play?: PlayTarget;
  project?: string;
}

/** The site's pages; one with a parent is a tab of that page, not in the site's menu. */
export const PAGES: { page: Page; path: string; label: string; title: string; parent?: Page }[] = [
  { page: "home", path: "/", label: "Home", title: "BUBU: BUBU's Unofficial BBK Universe" },
  { page: "games", path: "/games", label: "Games", title: "Games · BUBU" },
  { page: "guide", path: "/guide", label: "Guide", title: "Guide · BUBU" },
  { page: "fulu", path: "/fulu", label: "Fulu", title: "Fulu · BUBU" },
  { page: "fulu-progress", path: "/fulu/progress", label: "Progress", title: "Fulu progress report · BUBU", parent: "fulu" },
  { page: "about", path: "/about", label: "About", title: "About · BUBU" },
  { page: "editor", path: "/editor", label: "BBK Maker", title: "BBK Maker · BUBU" },
];

/** Where a page's links go instead of its own address (BBK Maker's: the project open in it). */
const stays = new Map<Page, string>();

/** Make links to a page go to `path` (null: its own address again). */
export function linkPageTo(p: Page, path: string | null): void {
  if (path) stays.set(p, path);
  else stays.delete(p);
}

export const pathOf = (p: Page) => stays.get(p) ?? PAGES.find((x) => x.page === p)?.path ?? "/";

/** The browser tab title for a page. */
export const titleOf = (p: Page) => PAGES.find((x) => x.page === p)?.title ?? "Page not found · BUBU";

const decode = (s: string): string | null => {
  try {
    return decodeURIComponent(s);
  } catch {
    return null;
  }
};

/** The route an address shows. */
export function parsePath(pathname: string, hash = ""): Route {
  if (hash === "#editor") return { page: "editor" }; // the old address of the editor
  const path = pathname.replace(/\/+$/, "").replace(/\/index\.html$/, "") || "/";
  const page = PAGES.find((x) => x.path === path)?.page;
  if (page) return { page };
  const parts = path.split("/").slice(1).map(decode);
  if (parts.some((x) => !x)) return { page: "notfound" };
  const [first, id, more, extra] = parts as string[];
  if (first === "play" && id && extra === undefined) {
    if (more === undefined) {
      if (id === "bell" || id === "lantern") return { page: "play", play: { kind: "demo", demo: id } };
      if (id === "4988") return { page: "play", play: { kind: "device" } };
      return { page: "play", play: { kind: "game", id, engine: "react" } };
    }
    if (more === "fulu" || more === "original") return { page: "play", play: { kind: "game", id, engine: more } };
  }
  if (first === "editor" && id && extra === undefined) {
    if (more === undefined) return { page: "editor", project: id };
    if (more === "playtest") return { page: "play", play: { kind: "playtest", project: id }, project: id };
  }
  return { page: "notfound" };
}

/** BBK Maker's address: its projects, or a project open in it. */
export const editorPath = (project?: string | null) => (project ? `/editor/${encodeURIComponent(project)}` : "/editor");

/** The address of what is played (parsePath reads it back). */
export function playPath(t: PlayTarget): string {
  switch (t.kind) {
    case "demo":
      return `/play/${t.demo}`;
    case "device":
      return "/play/4988";
    case "playtest":
      return `${editorPath(t.project)}/playtest`;
    case "game":
      return `/play/${encodeURIComponent(t.id)}${t.engine === "react" ? "" : `/${t.engine}`}`;
  }
}

const here = () => location.pathname + (location.hash === "#editor" ? location.hash : "");

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((f) => f());
if (typeof window !== "undefined") {
  window.addEventListener("popstate", notify);
  // move the old #editor address to /editor
  if (location.hash === "#editor") history.replaceState(null, "", "/editor");
}

/**
 * Go to an address: a new history entry (or, with `replace`, this one
 * changed), nothing when it is already there. A new entry remembers the
 * address it was opened from (cameFrom).
 */
export function go(path: string, { replace = false }: { replace?: boolean } = {}): void {
  if (location.pathname === path && !location.hash) return;
  if (replace) history.replaceState(history.state, "", path);
  else history.pushState({ from: location.pathname }, "", path);
  notify();
}

/** Go to a page of the site (adds a history entry, starts at the top). */
export function navigate(p: Page): void {
  go(pathOf(p));
  window.scrollTo({ top: 0 });
}

/** The address of this site this history entry was opened from, if it was (kept through a reload). */
export function cameFrom(): string | null {
  const s = history.state as { from?: unknown } | null;
  return typeof s?.from === "string" ? s.from : null;
}

/**
 * The page leaving the player goes back to (as App's onExit does): the page
 * it was opened from; opened from a link, the Games page (a playtest: BBK Maker).
 */
export function exitTo(from: string | null, here: string): Page {
  if (from !== null) return parsePath(from).page;
  return parsePath(here).play?.kind === "playtest" ? "editor" : "games";
}

/** The page leaving the player now goes back to. */
export const exitPage = (): Page => exitTo(cameFrom(), location.pathname);

/** The route the address shows, kept up to date. */
export function useRoute(): Route {
  const at = useSyncExternalStore((f) => {
    listeners.add(f);
    return () => listeners.delete(f);
  }, here);
  return useMemo(() => (at.endsWith("#editor") ? parsePath("/editor") : parsePath(at)), [at]);
}

/** The page the address shows, kept up to date. */
export function usePage(): Page {
  return useRoute().page;
}

/** The page a tab belongs to (itself for a page that is not a tab). */
export const parentOf = (p: Page) => PAGES.find((x) => x.page === p)?.parent ?? p;

/**
 * A link to a page of the site: a real link (it can open in a new tab),
 * followed in place. It is marked current on its page and, unless exact, on
 * that page's tabs (the site menu's Fulu on Fulu's progress tab).
 */
export function Link({ to, className, children, onClick, exact }: { to: Page; className?: string; children: ReactNode; onClick?: () => void; exact?: boolean }) {
  const page = usePage();
  return (
    <a
      href={pathOf(to)}
      className={className}
      aria-current={page === to || (!exact && parentOf(page) === to) ? "page" : undefined}
      onClick={(e: MouseEvent) => {
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        onClick?.();
        navigate(to);
      }}
    >
      {children}
    </a>
  );
}
