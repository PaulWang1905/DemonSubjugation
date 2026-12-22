// The site in parts: what a first visit does not need is loaded when it is
// asked for (BBK Maker, the players, the pages besides Home), so the home
// page starts with only the site's frame and its own code. A part is also
// fetched ahead, so going to it is quick:
//
// - on intent: a pointer over, a focus on or a touch of a link to its page,
//   or of a button marked data-prefetch="<part> <part>…" (the Play buttons);
// - when the page is idle after it has been shown, the parts a visitor
//   most likely opens next, one at a time (not on a slow connection, or one
//   that asks to save data).
//
// A part that cannot be loaded (offline, or the site was updated and the
// file is gone) shows a page that says so, with a Reload button.
import { Component, createElement, lazy, useState, type ComponentType, type ReactNode } from "react";
import { roomToFetch, whenIdle } from "./idle";
import { LoadingScreen } from "./Loading";
import { PartFailedPage } from "./pages";
import { parsePath, type Page, type PlayTarget } from "./router";
import { useSiteLang } from "./siteLang";
import { SITE_TEXT } from "./siteText";

/** A part of the site that could not be loaded. */
export class PartLoadError extends Error {
  constructor(cause: unknown) {
    super(`Could not load a part of the site: ${(cause as Error)?.message ?? cause}`, { cause });
    this.name = "PartLoadError";
  }
}

interface Part<M> {
  /** The part's module, loading it the first time (again after a failure). */
  get: () => Promise<M>;
  /** The module, once it has loaded. */
  loaded: () => M | undefined;
}

function part<M>(load: () => Promise<M>): Part<M> {
  let mod: M | undefined;
  let pending: Promise<M> | null = null;
  return {
    get: () =>
      (pending ??= load().then(
        (m) => (mod = m),
        (e) => {
          pending = null;
          throw new PartLoadError(e);
        },
      )),
    loaded: () => mod,
  };
}

export const PARTS = {
  editor: part(() => import("../editor/ui/Editor")),
  player: part(() => import("./Player")),
  device: part(() => import("./DevicePlayer")),
  games: part(() => import("./Library")),
  info: part(() => import("./InfoPages")),
  fulu: part(() => import("./FuluPage")),
  progress: part(() => import("./FuluProgressPage")),
  /** The built-in demos' archives (made from BBK Maker's templates). */
  demos: part(() => import("./demoGame")),
};
export type PartName = keyof typeof PARTS;

/** Makes the components whose part could not be loaded ask for it again (React keeps a lazy component's failure). */
const askAgain = new Set<() => void>();

/**
 * A component from a part: it loads with the part (a Suspense boundary
 * shows the wait); one already loaded (fetched ahead) shows at once.
 */
export function lazyPart<M, P extends object>(p: Part<M>, pick: (m: M) => ComponentType<P>): ComponentType<P> {
  const fresh = () =>
    lazy(() =>
      p.get().then(
        (m) => ({ default: pick(m) }),
        (e) => {
          askAgain.add(() => (Lazy = fresh()));
          throw e;
        },
      ),
    );
  let Lazy = fresh();
  function PartView(props: P) {
    // (decided once: a component that switched from one to the other would start again)
    const [ready] = useState(p.loaded);
    const [Wait] = useState(() => Lazy);
    return ready ? createElement(pick(ready), props) : createElement(Wait, props);
  }
  return PartView;
}

/** The parts a page of the site needs. */
const PAGE_PARTS: Partial<Record<Page, PartName[]>> = {
  games: ["games"],
  guide: ["info"],
  about: ["info"],
  fulu: ["fulu", "progress"],
  "fulu-progress": ["fulu", "progress"],
  editor: ["editor"],
};

/** The parts playing `t` needs. */
export function playParts(t: PlayTarget): PartName[] {
  if (t.kind === "demo") return ["player", "demos"];
  if (t.kind === "device" || (t.kind === "game" && t.engine !== "react")) return ["device"];
  return ["player"];
}

/** The parts the page at `href` (a link of this site) needs. */
function hrefParts(href: string | null): PartName[] {
  if (!href) return [];
  let url: URL;
  try {
    url = new URL(href, location.href);
  } catch {
    return [];
  }
  if (url.origin !== location.origin) return [];
  const r = parsePath(url.pathname);
  return r.play ? playParts(r.play) : (PAGE_PARTS[r.page] ?? []);
}

/** Load parts now (a failure is left for when the part is shown). */
export function prefetch(names: readonly PartName[]): void {
  for (const n of names) PARTS[n]?.get().catch(() => {});
}

/**
 * Fetch a part ahead when a link to it, or a button marked for it, is
 * pointed at, focused or touched. Returns the function that stops it.
 */
export function prefetchOnIntent(): () => void {
  const done = new WeakSet<Element>();
  const on = (e: Event) => {
    const el = (e.target as Element | null)?.closest?.("[data-prefetch], a[href]");
    if (!el || done.has(el)) return;
    done.add(el);
    const marked = el.getAttribute("data-prefetch");
    prefetch(marked !== null ? (marked.split(/\s+/).filter((n) => n in PARTS) as PartName[]) : hrefParts(el.getAttribute("href")));
  };
  const types = ["pointerover", "focusin", "touchstart"] as const;
  for (const t of types) document.addEventListener(t, on, { capture: true, passive: true });
  return () => {
    for (const t of types) document.removeEventListener(t, on, { capture: true });
  };
}

/**
 * Fetch `names` one at a time while the page is idle, once it has loaded
 * (nothing on a slow connection or one saving data); `then` runs after a
 * part has loaded. Returns the function that stops it.
 */
export function prefetchWhenIdle(names: readonly PartName[], then?: Partial<Record<PartName, () => void>>): () => void {
  if (!roomToFetch()) return () => {};
  let stopped = false;
  let cancel = () => {};
  const next = (i: number) => {
    if (stopped || i >= names.length) return;
    cancel = whenIdle(() => {
      PARTS[names[i]].get().then(
        () => {
          if (stopped) return;
          then?.[names[i]]?.();
          next(i + 1);
        },
        () => {}, // (offline: try again when it is asked for)
      );
    });
  };
  const start = () => next(0);
  if (document.readyState === "complete") start();
  else addEventListener("load", start, { once: true });
  return () => {
    stopped = true;
    cancel();
    removeEventListener("load", start);
  };
}

/** While a part loads: the site's loading card (it appears only if the wait is not over at once). */
export function PartLoading() {
  const t = SITE_TEXT[useSiteLang()].part;
  return (
    <div className="ld-later">
      <LoadingScreen kicker="BUBU" title={t.loading} steps={[{ label: t.step }]} current={0} progressLabel={t.progress} />
    </div>
  );
}

/**
 * Around a part: the page that says it could not be loaded, with a Reload
 * button; the part is asked for again when the visitor comes back to it (the
 * boundary is new then, or its `at`, the page shown, has changed). Anything
 * else that goes wrong in the part is not its business.
 */
export class PartBoundary extends Component<{ at?: string; children: ReactNode }, { failed: unknown }> {
  state = { failed: null as unknown };
  static getDerivedStateFromError(failed: unknown) {
    return { failed };
  }
  componentDidCatch() {
    for (const again of askAgain) again();
    askAgain.clear();
  }
  componentDidUpdate(before: { at?: string }) {
    if (this.state.failed !== null && before.at !== this.props.at) this.setState({ failed: null });
  }
  render() {
    const { failed } = this.state;
    if (failed === null) return this.props.children;
    if (!(failed instanceof PartLoadError)) throw failed;
    return <PartFailedPage />;
  }
}
