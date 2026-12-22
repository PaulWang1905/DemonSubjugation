import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import type { StoryNames } from "./DebugMenu";
import { deleteGame, getFont, getGame, isPersistent, listFirmware, listGames, putFirmwareFile, putFont, putGame, type FontName, type StoredGame } from "../storage/db";
import { REQUIRED_REGIONS, type RegionId } from "../bbk/firmware";
import { deleteSavesFor } from "../storage/saves";
import { engineFor, type EngineId } from "./engines";
import { GitHubMark, REPO_URL } from "./links";
import { GameMissingPage, HomePage, NotFoundPage, PartFailedPage, SiteFooter } from "./pages";
import { lazyPart, PartBoundary, PartLoading, PARTS, prefetch, prefetchOnIntent, prefetchWhenIdle, playParts } from "./parts";
import "../editor/ui/editorStyles"; // (BBK Maker's style sheets stay with the site's: see that file)
import { cameFrom, editorPath, go, Link, linkPageTo, PAGES, navigate, parsePath, playPath, useRoute, type PlayTarget } from "./router";
import { setSiteLang, useSiteLang } from "./siteLang";
import { pageTitle, SITE_TEXT } from "./siteText";
import { gamesText } from "./gamesText";
import { topBarPlay } from "./yourGames";
import { keepFonts, type UploadedFonts } from "./uploadedFonts";
import { PixelText } from "./PixelText";
import { Analytics } from "@vercel/analytics/react";

// The parts of the site a first visit does not need, loaded when they are shown (parts.tsx).
const Editor = lazyPart(PARTS.editor, (m) => m.Editor);
const Player = lazyPart(PARTS.player, (m) => m.Player);
const DevicePlayer = lazyPart(PARTS.device, (m) => m.DevicePlayer);
const Library = lazyPart(PARTS.games, (m) => m.Library);
const GuidePage = lazyPart(PARTS.info, (m) => m.GuidePage);
const AboutPage = lazyPart(PARTS.info, (m) => m.AboutPage);
const FuluPage = lazyPart(PARTS.fulu, (m) => m.FuluPage);
const FuluProgressPage = lazyPart(PARTS.progress, (m) => m.FuluProgressPage);

function copyBuffer(u: Uint8Array): ArrayBuffer {
  return u.slice().buffer as ArrayBuffer;
}

/** Screens too narrow for the editor (phones). */
const SMALL_SCREEN = "(max-width: 760px)";

function useMedia(query: string): boolean {
  const [on, setOn] = useState(() => typeof matchMedia === "function" && matchMedia(query).matches);
  useEffect(() => {
    const m = matchMedia(query);
    const ch = () => setOn(m.matches);
    ch();
    m.addEventListener("change", ch);
    return () => m.removeEventListener("change", ch);
  }, [query]);
  return on;
}

/** What a /play address opened: a game on FMJ React, a program on the emulated 4988, or a game this browser does not have. */
type Opened = { path: string } & (
  | { kind: "react"; game: StoredGame; playtest?: boolean }
  | { kind: "device"; game: StoredGame | null; os: "original" | "fulu" }
  | { kind: "missing" }
  | { kind: "unloaded" }
);

/** What an import stored. */
export type Added = { games: StoredGame[]; fonts: FontName[] };

/** A playtest from BBK Maker (not stored: kept while the page is). */
type Playtest = { project: string; game: StoredGame; names?: StoryNames };

/** A game for FMJ React: an archive, or a device program's library (with its own saves). */
const forReact = (g: StoredGame): StoredGame => (g.format === "gam" ? { ...g, id: `${g.id}-lib`, format: undefined, data: g.data.slice(g.libOffset) } : g);

export function App() {
  const [games, setGames] = useState<StoredGame[]>([]);
  /** The visitor's own font files (null: not read yet). */
  const [fonts, setFonts] = useState<UploadedFonts | null>(null);
  // Phones get a note instead of the editor, unless they ask to continue.
  const smallScreen = useMedia(SMALL_SCREEN);
  const [editorAnyway, setEditorAnyway] = useState(false);
  const [firmware, setFirmware] = useState<RegionId[]>([]);
  const firmwareReady = REQUIRED_REGIONS.every((r) => firmware.includes(r));
  const route = useRoute();
  const page = route.page;
  const lang = useSiteLang();
  const t = SITE_TEXT[lang];
  const [playtest, setPlaytest] = useState<Playtest | null>(null);
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState<string[]>([]);
  /** The messages that say something went wrong (shown as problems). */
  const [failed, setFailed] = useState<string[]>([]);
  const [persistent, setPersistent] = useState(true);
  // the project open in BBK Maker, for the browser tab's title
  const [projectName, setProjectName] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    // (the fonts by themselves: a game waits for them, not for the whole library)
    const fontsRead = Promise.all([getFont("HZK16"), getFont("ASC16")]).then(
      ([hzk16, asc16]) => setFonts((was) => keepFonts(was, { hzk16, asc16 })),
      () => setFonts((was) => was ?? { hzk16: null, asc16: null }),
    );
    const [g, fw] = await Promise.all([listGames(), listFirmware(), fontsRead]);
    setGames(g);
    setFirmware(fw);
    setPersistent(isPersistent());
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Fetch a part of the site ahead when a link or a Play button that opens
  // it is pointed at, focused or touched; and, once the page is idle, the
  // parts most often opened next, one at a time (not on a slow connection).
  // The Silent Bell's archive is built from its template the first time it
  // is played (a moment on a slow phone): it is built then too, so Play
  // starts at once.
  useEffect(() => prefetchOnIntent(), []);
  useEffect(() => prefetchWhenIdle(["games", "player", "demos", "info", "fulu", "progress"], { demos: () => void PARTS.demos.loaded()?.bellGame() }), []);

  const onImport = useCallback(
    async (files: File[]): Promise<Added> => {
      // (the games added, so the front page can start the one dropped there)
      const added: Added = { games: [], fonts: [] };
      if (files.length === 0) return added;
      setBusy(true);
      try {
        const parts = await Promise.all([import("./importFiles"), import("../bbk/gamBuild"), import("../bbk/gam")]).catch((e) => console.warn("Could not load the importer", e));
        if (!parts) {
          // (offline, or the site was updated since this page was opened)
          const msg = gamesText().imported.notAdded(gamesText().imported.notLoaded);
          setMessages([msg]);
          setFailed([msg]);
          return added;
        }
        const [{ archiveId, importFiles }, { isReactOnly, preferredEngine }, { findLib }] = parts;
        const { items, errors } = await importFiles(files);
        const notes = [...errors];
        const bad = [...errors];
        for (const it of items) {
          try {
            if (it.kind === "font") {
              await putFont(it.font, copyBuffer(it.data));
              added.fonts.push(it.font);
              notes.push(gamesText().imported.font(it.font));
            } else if (it.kind === "firmware") {
              await putFirmwareFile(it.region, copyBuffer(it.data));
              notes.push(gamesText().imported.firmware(it.fileName));
            } else {
              const id = await archiveId(it.data);
              // (added before: still the game you played last, if it is)
              const playedAt = (await getGame(id).catch(() => null))?.playedAt;
              const g: StoredGame = {
                id,
                name: it.name,
                fileName: it.fileName,
                size: it.data.length,
                addedAt: Date.now(),
                data: copyBuffer(it.data),
                ...(playedAt && { playedAt }),
                ...(it.kind === "program" && {
                  format: "gam" as const,
                  libOffset: findLib(it.data) >= 0 ? findLib(it.data) : undefined,
                  engine: preferredEngine(new Uint8Array(it.data)) ?? undefined,
                  reactOnly: isReactOnly(new Uint8Array(it.data)) || undefined,
                }),
              };
              await putGame(g);
              added.games.push(g);
              notes.push(it.kind === "program" ? gamesText().imported.program(it.name) : gamesText().imported.game(it.name, it.info.maps, it.info.scripts));
            }
          } catch (e) {
            // (the browser's storage refused it: say so, rather than show it added)
            const msg = gamesText().imported.notStored(it.kind === "font" ? it.font : it.kind === "firmware" ? it.fileName : it.name, String((e as Error).message ?? e));
            notes.push(msg);
            bad.push(msg);
          }
        }
        setMessages(notes);
        setFailed(bad);
        await refresh();
      } finally {
        setBusy(false);
      }
      return added;
    },
    [refresh],
  );

  const onDelete = useCallback(
    async (g: StoredGame) => {
      if (!confirm(gamesText().removeConfirm(g.name))) return;
      const failed = (why: string) => {
        const msg = gamesText().imported.notRemoved(g.name, why);
        setMessages([msg]);
        setFailed([msg]);
      };
      // (what forgets its device first: without it, offline, nothing is removed)
      const store = g.format === "gam" ? await import("./deviceStore").catch(() => null) : undefined;
      if (store === null) return failed(gamesText().imported.notLoaded);
      try {
        await deleteGame(g.id);
      } catch (e) {
        return failed(String((e as Error).message ?? e));
      }
      deleteSavesFor(g.id);
      deleteSavesFor(`${g.id}-lib`);
      if (store) {
        for (const id of [`gam:${g.id}`, `gam:${g.id}:fulu`]) {
          await store.forgetDevice(id);
          await store.forgetSlots(id);
        }
      }
      await refresh();
    },
    [refresh],
  );

  // What is played follows the address (/play/…): a reload, a link or the
  // browser's Back and Forward open it again, the stored game read from this
  // browser. A playtest is not stored: a reload goes back to its project.
  const playAt = route.play ? playPath(route.play) : null;
  const [opened, setOpened] = useState<Opened | null>(null);
  useEffect(() => {
    const want = route.play;
    if (!want || !playAt) return setOpened(null);
    // (the player's part loads while the game is read)
    prefetch(playParts(want));
    let alive = true;
    const open = (o: Opened) => alive && setOpened(o);
    const redirect = (to: string) => alive && go(to, { replace: true });
    (async () => {
      if (want.kind === "demo") {
        const demos = await PARTS.demos.get().catch(() => null);
        if (!alive) return;
        // (not loaded: the player's part shows that it could not be)
        if (!demos) return open({ path: playAt, kind: "unloaded" });
        return open({ path: playAt, kind: "react", game: want.demo === "lantern" ? demos.demoGame() : demos.bellGame() });
      }
      if (want.kind === "device") return open({ path: playAt, kind: "device", game: null, os: "original" });
      if (want.kind === "playtest") {
        if (playtest?.project === want.project) return open({ path: playAt, kind: "react", game: playtest.game, playtest: true });
        return redirect(editorPath(want.project));
      }
      const g = await getGame(want.id).catch(() => null);
      if (!alive) return;
      if (!g) return open({ path: playAt, kind: "missing" });
      // (an engine the game cannot play on: the one it plays on)
      if (want.engine === "react" ? g.format === "gam" && g.libOffset === undefined : g.format !== "gam" || !!g.reactOnly) {
        const fw = await listFirmware().catch(() => [] as RegionId[]);
        const engine = engineFor(g, REQUIRED_REGIONS.every((r) => fw.includes(r)));
        return redirect(playPath({ kind: "game", id: g.id, engine } satisfies PlayTarget));
      }
      // (remembered for the library's order)
      void putGame({ ...g, playedAt: Date.now() }).then(refresh, (e) => console.warn("Could not note when the game was played", e));
      open(want.engine === "react" ? { path: playAt, kind: "react", game: forReact(g) } : { path: playAt, kind: "device", game: g, os: want.engine });
    })();
    return () => {
      alive = false;
    };
    // (the playtest matters only on its own address; refresh does not change)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playAt, playtest]);
  const now = opened?.path === playAt ? opened : null;

  // each page has its own title in the browser tab, and its own description; a game's is its name
  useEffect(() => {
    const name = now?.kind === "react" ? now.game.name : now?.kind === "device" ? (now.game?.name ?? gamesText().device.name) : null;
    document.title = name ? `${name} · BUBU` : now?.kind === "missing" ? SITE_TEXT[lang].gameMissing.pageTitle : pageTitle(page, lang, projectName);
    document.querySelector('meta[name="description"]')?.setAttribute("content", SITE_TEXT[lang].descriptions[page]);
  }, [page, lang, now, projectName]);

  // Leaving the player: back to the page it was opened from (Games, Home,
  // the Guide, BBK Maker…); opened from a link, to the Games page (a playtest: its project).
  // (once: going back takes a moment, and a double click would go back two pages)
  const leaving = useRef(false);
  useEffect(() => {
    leaving.current = false;
  }, [playAt]);
  const onExit = useCallback(() => {
    if (cameFrom() !== null) {
      if (!leaving.current) history.back();
      leaving.current = true;
      return;
    }
    const r = parsePath(location.pathname);
    go(r.play?.kind === "playtest" ? editorPath(r.play.project) : "/games", { replace: true });
  }, []);
  /**
   * Play a game on an engine (by default the one chosen for it, or its
   * default): an archive, or a device program's library, in this site's
   * engine (the library with its own saves); a device program on the
   * emulated 4988, on its firmware or on Fulu.
   */
  const play = useCallback((g: StoredGame, engine: EngineId = engineFor(g, firmwareReady)) => go(playPath({ kind: "game", id: g.id, engine })), [firmwareReady]);

  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = () => setMenuOpen(false);
  // The open menu (a phone's or a tablet's): Escape closes it (focus back on
  // its button), Tab goes round the bar and the menu's links rather than to
  // the dimmed page under it, and it closes when the window grows past the
  // width it folds at.
  useEffect(() => {
    if (!menuOpen) return;
    const toggle = () => document.querySelector<HTMLElement>(".nav-toggle");
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuOpen(false);
        toggle()?.focus();
        return;
      }
      if (e.key !== "Tab") return;
      const bar = document.querySelector(".topbar");
      if (!bar) return;
      // (in the order they are seen: the bar's row, then the menu below it)
      const stops = [...bar.querySelectorAll<HTMLElement>(".brand, .topbar-actions button, .site-nav a")].filter((el) => el.offsetParent !== null);
      if (!stops.length) return;
      const at = stops.indexOf(document.activeElement as HTMLElement);
      const next = at < 0 ? (e.shiftKey ? stops.length - 1 : 0) : (at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length;
      e.preventDefault();
      stops[next].focus();
    };
    // (a tap on the dimmed page closes the menu, and only that: it does not
    // also press what is under it)
    const onOutside = (e: MouseEvent) => {
      if ((e.target as Element | null)?.closest?.(".topbar")) return;
      e.preventDefault();
      e.stopPropagation();
      setMenuOpen(false);
    };
    const wide = matchMedia("(min-width: 941px)");
    const onWide = () => wide.matches && setMenuOpen(false);
    document.addEventListener("keydown", onKey);
    document.addEventListener("click", onOutside, true);
    wide.addEventListener("change", onWide);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("click", onOutside, true);
      wide.removeEventListener("change", onWide);
    };
  }, [menuOpen]);
  const playDemo = (which?: "bell" | "lantern") => go(playPath({ kind: "demo", demo: which ?? "bell" }));
  // the top bar's Play: the game played last (as the Games page's Continue card), else The Silent Bell
  const topPlay = topBarPlay(games);

  const onPlaytest = useCallback((p: { id: string; name: string; data: ArrayBuffer; names?: StoryNames }) => {
    const project = p.id.replace(/^playtest-/, "");
    setPlaytest({ project, names: p.names, game: { id: p.id, name: p.name, fileName: "playtest", size: p.data.byteLength, addedAt: Date.now(), data: p.data } });
    go(playPath({ kind: "playtest", project }));
  }, []);
  // A project open in BBK Maker has its address (/editor/<id>), and the site menu's link goes back to it.
  const onProject = useCallback((id: string | null) => {
    linkPageTo("editor", id ? editorPath(id) : null);
    const r = parsePath(location.pathname);
    if (r.page === "editor" && (r.project ?? null) !== id) go(editorPath(id));
  }, []);

  // (the player's page while the game is read too: the site's bar does not flash up)
  const showPlayer = page === "play" && now?.kind !== "missing" && now?.kind !== "unloaded";
  // BBK Maker is loaded and mounted the first time it is shown, then stays mounted.
  const [editorOn, setEditorOn] = useState(page === "editor");
  if (page === "editor" && !editorOn) setEditorOn(true);
  return (
    <>
      {!showPlayer && (
        // (for the keyboard: past the bar's links, straight to the page)
        <a
          className="skip-link"
          href="#main"
          onClick={(e) => {
            e.preventDefault();
            const main = document.getElementById("main");
            main?.focus({ preventScroll: true });
            main?.scrollIntoView();
          }}
        >
          {t.skip}
        </a>
      )}
      {!showPlayer && (
        <header className="topbar">
          <Link to="home" className="brand" onClick={closeMenu}>
            <img src="/favicon.svg" alt="" width={28} height={28} />
            <span>BUBU</span>
            {/* (its Chinese name beside it, in the device's pixel type) */}
            <PixelText className="brand-gloss" text="步步" />
          </Link>
          <nav className={menuOpen ? "site-nav open" : "site-nav"} id="site-nav" aria-label={t.navLabel}>
            {PAGES.filter((p) => p.page !== "home" && !p.parent).map((p) => (
              <Link key={p.page} to={p.page} onClick={closeMenu}>
                {t.nav[p.page]}
              </Link>
            ))}
            <a className="nav-ext" href={REPO_URL} target="_blank" rel="noreferrer" onClick={closeMenu}>
              <GitHubMark /> GitHub <span aria-hidden="true">↗</span>
            </a>
          </nav>
          <div className="topbar-actions">
            <button className="ghost nav-lang" onClick={() => setSiteLang(lang === "zh" ? "en" : "zh")} title={t.switchTitle} lang={lang === "zh" ? "en" : "zh-CN"}>
              {t.switchTo}
            </button>
            {topPlay.kind === "continue" ? (
              <button className="nav-play" onClick={() => play(topPlay.game)} title={t.navContinueTitle(topPlay.game.name)} data-prefetch={engineFor(topPlay.game, firmwareReady) === "react" ? "player" : "device"}>
                {t.navContinue}
              </button>
            ) : (
              <button className="nav-play" onClick={() => playDemo("bell")} title={t.navPlayTitle} data-prefetch="player demos">
                {t.navPlay}
              </button>
            )}
            <button
              className="ghost nav-toggle"
              aria-label={t.menu}
              aria-expanded={menuOpen}
              aria-controls="site-nav"
              onClick={() => setMenuOpen((o) => !o)}
            >
              {menuOpen ? "✕" : "☰"}
            </button>
          </div>
        </header>
      )}
      <main id="main" tabIndex={-1}>
        {/* The editor works best with room: on a phone, say so first (it works there too). */}
        {!showPlayer && page === "editor" && smallScreen && !editorAnyway && (
          <section className="small-screen" role="note">
            <svg className="small-screen-icon" viewBox="0 0 48 40" width="56" height="46" aria-hidden="true">
              <rect x="3" y="3" width="42" height="26" rx="3" fill="none" stroke="currentColor" strokeWidth="3" />
              <rect x="9" y="9" width="30" height="14" fill="#a7ba82" />
              <path d="M18 37h12M24 30v7" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
            </svg>
            <h1>{t.smallScreen.title}</h1>
            <p>{t.smallScreen.text}</p>
            <p className="muted small">{t.smallScreen.note}</p>
            <div className="row">
              <button onClick={() => setEditorAnyway(true)}>{t.smallScreen.anyway}</button>
              <button className="ghost" onClick={() => navigate("games")}>
                {t.smallScreen.back}
              </button>
            </div>
          </section>
        )}
        {/* The editor stays mounted so an open project survives tab switches and playtests. */}
        <div hidden={showPlayer || page !== "editor" || (smallScreen && !editorAnyway)}>
          {editorOn && (
            <PartBoundary at={page}>
              <Suspense fallback={<PartLoading />}>
                <Editor onPlaytest={onPlaytest} project={page === "editor" ? (route.project ?? null) : undefined} onProject={onProject} onProjectName={setProjectName} />
              </Suspense>
            </PartBoundary>
          )}
        </div>
        {page === "play" ? (
          <PartBoundary key={playAt}>
            <Suspense fallback={<PartLoading />}>
              {now?.kind === "device" ? (
                <DevicePlayer key={`${now.game?.id ?? "4988"}:${now.os}`} game={now.game} os={now.game ? now.os : "original"} onExit={onExit} />
              ) : now?.kind === "react" ? (
                // (once the uploaded fonts are read: a game that started without them would start again)
                fonts && <Player key={now.game.id + (now.playtest ? now.game.addedAt : "")} game={now.game} fonts={fonts} onExit={onExit} backTo={now.playtest ? "editor" : "library"} names={now.playtest ? playtest?.names : undefined} />
              ) : now?.kind === "missing" ? (
                <GameMissingPage onPlayDemo={playDemo} />
              ) : now?.kind === "unloaded" ? (
                <PartFailedPage />
              ) : null}
            </Suspense>
          </PartBoundary>
        ) : (
          <PartBoundary key={page}>
            <Suspense fallback={<PartLoading />}>
              {page === "home" && (
                <HomePage
                  onPlayDemo={playDemo}
                  busy={busy}
                  onOpenGames={async (files) => {
                    // one game: play it; otherwise (several, fonts, errors) show them in the library
                    const { games: added } = await onImport(files);
                    if (added.length === 1) play(added[0]);
                    else navigate("games");
                  }}
                />
              )}
              {page === "games" && (
                <Library
                  games={games}
                  fonts={{ HZK16: !!fonts?.hzk16, ASC16: !!fonts?.asc16 }}
                  persistent={persistent}
                  busy={busy}
                  messages={messages}
                  onCloseMessages={() => setMessages([])}
                failed={failed}
                  onImport={onImport}
                  firmware={{ files: firmware.length, ready: firmwareReady }}
                  onPlay={play}
                  onTurnOn={() => go(playPath({ kind: "device" }))}
                  onPlayDemo={playDemo}
                  onDelete={onDelete}
                />
              )}
              {page === "guide" && <GuidePage onPlayDemo={() => playDemo("bell")} />}
              {page === "fulu" && <FuluPage />}
              {page === "fulu-progress" && <FuluProgressPage />}
              {page === "about" && <AboutPage />}
              {page === "notfound" && <NotFoundPage onPlayDemo={playDemo} />}
            </Suspense>
          </PartBoundary>
        )}
      </main>
      {!showPlayer && page !== "editor" && <SiteFooter onPlayDemo={playDemo} />}
      {/* page views, one per page of the site */}
      <Analytics route={page === "notfound" ? "/404" : page === "play" ? "/play" : PAGES.find((p) => p.page === page)!.path} path={location.pathname} />
    </>
  );
}
