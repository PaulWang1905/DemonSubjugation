// The site's pages besides Games and the editor: Home, Guide and About,
// and the footer they share.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { GitHubMark, REPO_URL } from "./links";
import { Link } from "./router";
import { useSiteLang } from "./siteLang";
import { SITE_TEXT } from "./siteText";
import { GAMES_TEXT } from "./gamesText";
import { SecHead } from "./Entry";
import { PixelText } from "./PixelText";
import { Cart } from "./Tile";
import { whenIdle } from "./idle";

type PlayDemo = (which?: "bell" | "lantern") => void;

/** A "→" that slides on hover (decorative). */
const Arrow = () => (
  <span className="h-arrow" aria-hidden="true">
    →
  </span>
);

/**
 * How far the page has scrolled through `el`, whose sticky content sits `top`
 * pixels from the top of the window: 0 when it starts, 1 when its end is in view.
 */
function scrollProgress(el: HTMLElement, top: number): number {
  const r = el.getBoundingClientRect();
  const span = el.offsetHeight - (window.innerHeight - top);
  return span > 0 ? Math.min(1, Math.max(0, (top - r.top) / span)) : 1;
}

/** The scroll-driven hero runs on big enough screens, unless motion is reduced. */
const SCROLL_HERO = "(min-width: 1000px) and (min-height: 620px) and (prefers-reduced-motion: no-preference)";

/**
 * The engine's first frame (its boot screen, "FMJ REACT / BBK RPG ENGINE",
 * in the LCD palette): the monitor shows it while the demo's engine loads,
 * and the demo's own first frame draws the same over it. (160 x 96, from the
 * running demo's canvas.)
 */
const DEMO_STILL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAKAAAABgAQMAAACg6evaAAAABlBMVEWnuoIeLCCovjOAAAAAl0lEQVR42mNgGAWjgDjAeACLIJMCgglnMRtgEfzvgJBHsNhuYAoyfP+A13YkM7E5ifnBoA5FKC2XZX37aKgHqqTADaeAKQJo3uS5wOiTgO73L4/+f1mAESD/Hc79bxggjz1XsTzO73lXH0VwygpVDY4szhWoKg0sT/NFncxDCZApIo0P/jv9v38D1UxVdgwzR8EoGAXEAQCTMSmh2awlJAAAAABJRU5ErkJggg==";

/**
 * The live demo on the home page's monitor. Its engine is a part of the site
 * of its own: the page is shown first, with the engine's first frame on the
 * screen, and the engine is loaded once the page is idle and the monitor is
 * in view, then plays on the same canvas (nothing moves).
 */
function HomeDemo({ label, onError }: { label: string; onError: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    let alive = true;
    let stop = () => {};
    let cancelIdle = () => {};
    let seen = false;
    let idle = false;
    const start = () => {
      if (!seen || !idle) return;
      io.disconnect();
      import("./AttractScreen").then(
        (m) => {
          if (alive) stop = m.runAttract(c, onError);
        },
        () => {}, // (not loaded: the still frame stays)
      );
    };
    const io = new IntersectionObserver(([e]) => {
      seen ||= e.isIntersecting;
      start();
    });
    io.observe(c);
    // (after the page's first paint)
    const raf = requestAnimationFrame(() => {
      cancelIdle = whenIdle(() => {
        idle = true;
        start();
      }, 1500);
    });
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      cancelIdle();
      io.disconnect();
      stop();
    };
  }, [onError]);
  return <canvas ref={canvas} aria-label={label} style={{ background: `url(${DEMO_STILL}) center / 100% 100%` }} />;
}


export function HomePage({ onPlayDemo, onOpenGames, busy }: { onPlayDemo: PlayDemo; onOpenGames: (files: File[]) => void; busy: boolean }) {
  const [preview, setPreview] = useState(true);
  // the visitor's own game: a file picker, and the upload section takes a drop
  const input = useRef<HTMLInputElement>(null);
  const choose = () => input.current?.click();
  const [drag, setDrag] = useState(false);
  const hidePreview = useCallback(() => setPreview(false), []);
  const lang = useSiteLang();
  const t = SITE_TEXT[lang];
  // (the other language's words: the glosses beside the headings)
  const o = SITE_TEXT[lang === "zh" ? "en" : "zh"];
  const hero = useRef<HTMLElement>(null);
  const monitor = useRef<HTMLElement>(null);

  // The hero: the live game first fills the window; scrolling shrinks it to
  // its place while the title comes in below it. (A layout effect: the first
  // state is set before the page is painted, so the end state never flashes.)
  useLayoutEffect(() => {
    const el = hero.current;
    const mon = monitor.current;
    if (!el || !mon) return;
    const mq = matchMedia(SCROLL_HERO);
    const still = matchMedia("(prefers-reduced-motion: reduce)");
    // smaller screens: the title waits below the game and rises when scrolled to
    const copy = el.querySelector(".h-hero-copy");
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) el.classList.add("h-in");
      },
      { threshold: 0.2 },
    );
    if (copy) io.observe(copy);
    // Keyboard focus reaching the title's buttons before they have come in
    // (they are see-through until then): bring them in, by scrolling to the
    // hero's end state, so that what has focus can be seen.
    const onFocus = () => {
      el.classList.add("h-in");
      if (!mq.matches) return;
      const bar = (document.querySelector(".topbar") as HTMLElement | null)?.offsetHeight ?? 0;
      if (scrollProgress(el, bar) >= 1) return;
      window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY + el.offsetHeight - window.innerHeight, behavior: "smooth" });
    };
    copy?.addEventListener("focusin", onFocus);
    let raf = 0;
    const update = () => {
      raf = 0;
      if (!mq.matches) {
        el.style.removeProperty("--p");
        mon.style.transform = "";
        mon.style.width = "";
        el.classList.toggle("h-reveal", !still.matches);
        return;
      }
      el.classList.remove("h-reveal");
      // (the stage sticks under the top bar)
      const bar = (document.querySelector(".topbar") as HTMLElement | null)?.offsetHeight ?? 0;
      el.style.setProperty("--bar", `${bar}px`);
      const p = scrollProgress(el, bar);
      el.style.setProperty("--p", p.toFixed(4));
      // from the window-filling size (q = 1) to the monitor's place in the grid (q = 0)
      const stage = mon.offsetParent as HTMLElement | null;
      if (!stage) return;
      // The monitor's end size: as wide as the height left over once the title, the
      // lead and the buttons have their room (they differ by language and window),
      // so the end state always fits the stage and nothing spills past the hero.
      const screen = mon.querySelector(".h-monitor-screen") as HTMLElement | null;
      if (copy instanceof HTMLElement && screen && screen.offsetWidth > 0) {
        const gap = parseFloat(getComputedStyle(stage).rowGap) || 0;
        const margin = 28; // (above the monitor and below the buttons)
        const ratio = screen.offsetHeight / screen.offsetWidth;
        const chromeH = mon.offsetHeight - screen.offsetHeight;
        const chromeW = mon.offsetWidth - screen.offsetWidth;
        const room = stage.clientHeight - copy.offsetHeight - gap - 2 * margin - chromeH;
        const want = Math.max(240, Math.min(1040, stage.clientWidth, room / ratio + chromeW));
        if (Math.abs(mon.offsetWidth - want) > 1) mon.style.width = `${Math.round(want)}px`;
      }
      const w = mon.offsetWidth;
      const h = mon.offsetHeight;
      // (room above, and below for the scroll hint)
      const top = 20;
      const bottom = 84;
      const s0 = Math.min((stage.clientWidth - 2 * top) / w, (stage.clientHeight - top - bottom) / h);
      const x0 = (stage.clientWidth - w * s0) / 2 - mon.offsetLeft;
      const y0 = top + (stage.clientHeight - top - bottom - h * s0) / 2 - mon.offsetTop;
      const k = Math.min(1, p / 0.45);
      const q = 1 - k * k * (3 - 2 * k); // smoothstep
      mon.style.transform = `translate(${(x0 * q).toFixed(1)}px, ${(y0 * q).toFixed(1)}px) scale(${(1 + (s0 - 1) * q).toFixed(4)})`;
    };
    const queue = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    // (again once the game's canvas has its size, and whenever it changes)
    const ro = new ResizeObserver(queue);
    ro.observe(mon);
    ro.observe(el);
    if (copy) ro.observe(copy); // (its height changes with the language, which moves the game's place)
    addEventListener("scroll", queue, { passive: true });
    addEventListener("resize", queue);
    mq.addEventListener("change", queue);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      copy?.removeEventListener("focusin", onFocus);
      removeEventListener("scroll", queue);
      removeEventListener("resize", queue);
      mq.removeEventListener("change", queue);
    };
  }, [preview]);

  // The showcase: the picture follows the line being read.
  const [shown, setShown] = useState(0);
  const lines = useRef<(HTMLElement | null)[]>([]);
  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setShown(Number((e.target as HTMLElement).dataset.i));
      },
      { rootMargin: "-45% 0px -45% 0px" },
    );
    for (const l of lines.current) if (l) io.observe(l);
    return () => io.disconnect();
    // (again after a language change, in case the lines were replaced)
  }, [lang]);

  const games = [
    { key: "bell" as const, art: "THE SILENT BELL", name: "The Silent Bell", meta: t.bellMeta, text: t.bellText },
    { key: "lantern" as const, art: "LANTERN PATH", name: "Lantern Path", meta: t.lanternMeta, text: t.lanternText },
  ];
  const does = [
    { to: "games" as const, title: t.doPlay.title, gloss: o.doPlay.title, text: <>{t.doPlay.text}</>, link: t.doPlay.link },
    {
      to: "editor" as const,
      title: t.doMake.title,
      gloss: o.doMake.title,
      text: (
        <>
          {t.doMake.text[0]}
          <code>{t.doMake.text[1]}</code>
          {t.doMake.text[2]}
        </>
      ),
      link: t.doMake.link,
    },
    { to: "fulu" as const, title: t.do4988.title, gloss: o.do4988.title, text: <>{t.do4988.text}</>, link: t.do4988.link },
    { to: "about" as const, title: t.doPrivate.title, gloss: o.doPrivate.title, text: <>{t.doPrivate.text}</>, link: t.doPrivate.link },
  ];
  const noArrow = (s: string) => s.replace(/^▶\s*/, "").replace(/\s*→$/, "");
  return (
    <div className="h-home">
      <section className="h-hero" id="top" ref={hero}>
        <div className="h-stage">
          <div className="h-hero-copy">
            <h1 className="h-title">
              {t.heroLines.map((l, i) => (
                <span key={i} className={i === 1 ? "accent" : undefined} style={{ "--i": i } as React.CSSProperties}>
                  {l}
                </span>
              ))}
            </h1>
            <p className="h-lead">
              {t.heroLead[0]}
              <em>{t.heroLead[1]}</em>
              {t.heroLead[2]}
            </p>
            <div className="h-cta">
              <button className="h-btn h-btn-primary" onClick={choose} disabled={busy}>
                {t.uploadCta}
                <span className="h-arrow" aria-hidden="true">
                  ↑
                </span>
              </button>
              <button className="h-link" onClick={() => onPlayDemo("bell")} data-prefetch="player demos">
                {t.tryBell}
                <span className="h-arrow" aria-hidden="true">
                  ›
                </span>
              </button>
            </div>
          </div>
          {preview && (
            <figure className="h-monitor" ref={monitor}>
              <div className="h-monitor-bar" aria-hidden="true">
                <span className="h-rec">{t.monitor.live}</span>
                <span>{t.monitor.title}</span>
                <span className="h-monitor-go">{t.monitor.play}</span>
              </div>
              <div className="h-monitor-screen">
                <HomeDemo label={t.monitor.screen} onError={hidePreview} />
              </div>
              <div className="h-monitor-foot" aria-hidden="true">
                <span>{t.monitor.size}</span>
                <span className="h-grille" />
              </div>
              {/* the game playing itself: a click plays it */}
              <button type="button" className="h-monitor-play" onClick={() => onPlayDemo("lantern")} aria-label={t.monitor.playLabel} title={t.monitor.playLabel} data-prefetch="player demos" />
            </figure>
          )}
          <span className="h-scroll-hint" aria-hidden="true">
            {t.scrollHint}
          </span>
        </div>
      </section>

      <input
        ref={input}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          if (files.length) onOpenGames(files);
        }}
      />
      <section
        className={drag ? "h-upload drag" : "h-upload"}
        onDragOver={(e) => {
          if (![...e.dataTransfer.types].includes("Files")) return;
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrag(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          const files = [...e.dataTransfer.files];
          if (files.length) onOpenGames(files);
        }}
      >
        <div className="h-upload-copy">
          <h2>{t.upload.title}</h2>
          <p>
            {t.upload.text[0]}
            <strong>{t.upload.text[1]}</strong>
            {t.upload.text[2]}
          </p>
        </div>
        <div className="h-upload-zone">
          <div className="h-slot" aria-hidden="true">
            <span className="h-slot-mouth" />
            <span className="h-slot-label">.LIB · .GAM</span>
          </div>
          <button className="h-btn h-btn-dark" onClick={choose} disabled={busy}>
            {busy ? t.upload.busy : t.upload.button}
            <span className="h-arrow" aria-hidden="true">
              ↑
            </span>
          </button>
          <span className="h-upload-drop">{t.upload.drop}</span>
          <span className="h-upload-hint">{t.upload.hint}</span>
        </div>
      </section>

      <section className="h-show">
        <header className="h-show-head">
          <h2>{t.betterTitle}</h2>
          <PixelText className="gloss px-print" text={o.betterTitle.replace(/[.。]$/u, "").toUpperCase()} />
          <p>{t.betterSub}</p>
        </header>
        <div className="h-show-body">
          <div className="h-show-lines">
            {t.better.map((b, i) => (
              <article key={b.img} className={i === shown ? "on" : undefined} data-i={i} ref={(el) => {
                  lines.current[i] = el;
                }}
              >
                <img className="h-show-inline" src={b.img} alt={b.alt} width={800} height={480} loading="lazy" />
                <h3>{b.title}</h3>
                <p>{b.text}</p>
              </article>
            ))}
          </div>
          <div className="h-show-media" aria-hidden="true">
            {/* (data-shown lets the LCD and wide-map pictures zoom into each other) */}
            <div className="h-show-frame" data-shown={t.better[shown]?.img.replace(/^.*\/|\.webp$/g, "")}>
              <div className="h-show-win">
                {t.better.map((b, i) => (
                  <img
                    key={b.img}
                    src={b.img}
                    alt=""
                    className={`${b.img.replace(/^.*\/|\.webp$/g, "")}${i === shown ? " on" : ""}`}
                    width={800}
                    height={480}
                  />
                ))}
              </div>
              <span className="h-show-count">
                {String(shown + 1).padStart(2, "0")} / {String(t.better.length).padStart(2, "0")}
              </span>
            </div>
          </div>
        </div>
      </section>

      <section className="h-section">
        <SecHead title={t.doTitle} gloss={o.doTitle} />
        <div className="h-index">
          {does.map((d, i) => (
            <Link key={d.to} to={d.to} className="h-entry">
              <span className="h-row-no">{String(i + 1).padStart(2, "0")}</span>
              <span className="h-entry-word">
                <span className="h-entry-title">{d.title}</span>
                <PixelText className="h-entry-gloss" text={d.gloss.toUpperCase()} />
              </span>
              <span className="h-entry-text">{d.text}</span>
              <span className="h-row-link">
                {noArrow(d.link)}
                <Arrow />
              </span>
            </Link>
          ))}
        </div>
      </section>

      <section className="h-section">
        <SecHead title={t.startTitle} gloss={o.startTitle}>
          {t.startSub}
        </SecHead>
        <div className="h-games">
          {games.map((g, i) => (
            <article key={g.key} className="h-game">
              <button className="h-game-art" onClick={() => onPlayDemo(g.key)} aria-label={`${noArrow(t.play)} ${g.name}`} data-prefetch="player demos">
                <Cart no={i + 1} tab={GAMES_TEXT[lang].tab.demo} label={g.art} wrap={16} />
              </button>
              <div className="h-game-body">
                <p className="h-meta">{g.meta}</p>
                <h3>{g.name}</h3>
                <p>{g.text}</p>
                <button className="h-btn h-btn-dark" onClick={() => onPlayDemo(g.key)} data-prefetch="player demos">
                  {noArrow(t.play)}
                  <Arrow />
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>

    </div>
  );
}

/** A part of the site that could not be loaded (offline, or the site was updated): say so, and offer a reload. */
export function PartFailedPage() {
  const t = SITE_TEXT[useSiteLang()].partFailed;
  return (
    <div className="library page">
      <section className="not-found" role="alert">
        <NoEntryScreen code="!" line={t.screen} />
        <div className="nf-body">
          <p className="h-kicker">{t.eyebrow}</p>
          <h1>{t.title}</h1>
          <p className="lead">{t.text}</p>
          <div className="cta">
            <button className="h-btn h-btn-dark" onClick={() => location.reload()}>
              {t.reload}
              <Arrow />
            </button>
            <Link to="home" className="h-btn f-btn-line">
              {t.home}
              <Arrow />
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}

/** The dictionary's empty result, on its little screen: the code, and "no such word". */
function NoEntryScreen({ code, line }: { code: string; line: string }) {
  return (
    <div className="nf-device" aria-hidden="true">
      <div className="nf-screen lcd">
        <PixelText className="nf-code" text={code} />
        <PixelText className="nf-line" text={line} />
        <span className="nf-cursor" />
      </div>
    </div>
  );
}

/** Shown for an address the site does not have. */
export function NotFoundPage({ onPlayDemo }: { onPlayDemo: PlayDemo }) {
  const t = SITE_TEXT[useSiteLang()].notFound;
  return (
    <div className="library page">
      <section className="not-found">
        <NoEntryScreen code="404" line={t.screen} />
        <div className="nf-body">
          <p className="h-kicker">{t.eyebrow}</p>
          <h1>{t.title}</h1>
          <p className="lead">
            {t.text[0]}
            <code>{location.pathname}</code>
            {t.text[1]}
          </p>
          <div className="cta">
            <Link to="home" className="h-btn h-btn-dark">
              {t.home}
              <Arrow />
            </Link>
            <Link to="games" className="h-btn f-btn-line">
              {t.games}
              <Arrow />
            </Link>
          </div>
          <p className="fine">
            <button className="link" onClick={() => onPlayDemo("bell")} data-prefetch="player demos">
              {t.play}
            </button>
          </p>
        </div>
      </section>
    </div>
  );
}

/** A /play address for a game this browser does not have (removed, or added in another browser). */
export function GameMissingPage({ onPlayDemo }: { onPlayDemo: PlayDemo }) {
  const t = SITE_TEXT[useSiteLang()].gameMissing;
  return (
    <div className="library page">
      <section className="not-found">
        <NoEntryScreen code="?" line={t.screen} />
        <div className="nf-body">
          <p className="h-kicker">{t.eyebrow}</p>
          <h1>{t.title}</h1>
          <p className="lead">{t.text}</p>
          <div className="cta">
            <Link to="games" className="h-btn h-btn-dark">
              {t.games}
              <Arrow />
            </Link>
          </div>
          <p className="fine">
            <button className="link" onClick={() => onPlayDemo("bell")} data-prefetch="player demos">
              {t.play}
            </button>
          </p>
        </div>
      </section>
    </div>
  );
}

export function SiteFooter({ onPlayDemo }: { onPlayDemo: PlayDemo }) {
  const lang = useSiteLang();
  const t = SITE_TEXT[lang];
  const nav = (p: "games" | "guide" | "fulu" | "about" | "editor") => (
    <Link to={p} className="link">
      {t.nav[p]}
    </Link>
  );
  return (
    <footer className="site-footer">
      <div className="footer-top">
        <div className="footer-brand">
          <p className="footer-name">
            <img src="/favicon.svg" alt="" width={24} height={24} />
            <strong>BUBU</strong>
          </p>
          {/* the name in both languages, side by side, as a dictionary gives it */}
          <p className="footer-names">
            <span lang="en">BUBU's Unofficial BBK Universe</span>
            <span lang="zh-CN">步步的步步高游戏世界</span>
          </p>
          <p className="muted">{t.footerTagline}</p>
        </div>
        <nav className="footer-links" aria-label={t.footerLabel}>
          <div>
            <h2>{t.footerCols.play}</h2>
            <button className="link" onClick={() => onPlayDemo("bell")} data-prefetch="player demos">
              {t.footerPlay}
            </button>
            {nav("games")}
          </div>
          <div>
            <h2>{t.footerCols.learn}</h2>
            {nav("guide")}
            {nav("fulu")}
            {nav("about")}
          </div>
          <div>
            <h2>{t.footerCols.make}</h2>
            {nav("editor")}
          </div>
          <div>
            <h2>{t.footerCols.project}</h2>
            <a className="link" href={REPO_URL} target="_blank" rel="noreferrer">
              <GitHubMark /> {t.footerSource}
            </a>
            <a className="link" href={`${REPO_URL}/issues`} target="_blank" rel="noreferrer">
              {t.footerIssue}
            </a>
          </div>
        </nav>
      </div>
      <p className="muted small footer-credit">
        {t.footerCredit[0]}
        <a href="https://gitee.com/bgwp/fmj.kt" target="_blank" rel="noreferrer">
          fmj.kt
        </a>
        {t.footerCredit[1]}
        <a href="https://gitee.com/BA4988/fmj-engine" target="_blank" rel="noreferrer">
          fmj-engine
        </a>
        {t.footerCredit[2]}
      </p>
      <p className="footer-wordmark" aria-hidden="true">
        {t.wordmark}
      </p>
    </footer>
  );
}
