import { useRef, useState } from "react";
import type { StoredGame } from "../storage/db";
import { chooseEngine, engineFor, enginesFor, type EngineId } from "./engines";
import type { Imported } from "./importFiles";
import { RemoteAdd } from "./RemoteAdd";
import { LockedCard } from "./LockedCard";
import { LOCKED_GAMES } from "./lockedGame";
import { GAMES_TEXT, type GamesText } from "./gamesText";
import { useSiteLang, type SiteLang } from "./siteLang";
import { Arrow, Cart, Tile } from "./Tile";
import { SecHead } from "./Entry";
import { PixelText } from "./PixelText";
import { Link } from "./router";
import { LoadingMark } from "./Loading";
import { byRecent, lastPlayed } from "./yourGames";

interface Props {
  games: StoredGame[];
  fonts: { HZK16: boolean; ASC16: boolean };
  persistent: boolean;
  busy: boolean;
  messages: string[];
  /** The messages that say something went wrong. */
  failed: string[];
  /** The 4988 firmware: how many of its files were added; ready when it can boot. */
  firmware: { files: number; ready: boolean };
  onImport: (files: File[]) => Promise<unknown> | void;
  /** Play a game on an engine. */
  onPlay: (g: StoredGame, engine: EngineId) => void;
  /** Turn on the emulated 4988 itself. */
  onTurnOn: () => void;
  /** Play a built-in demo: The Silent Bell (default) or the short Lantern Path. */
  onPlayDemo: (which?: "bell" | "lantern") => void;
  onDelete: (g: StoredGame) => void;
}

function size(n: number): string {
  return n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
}

function added(t: number, lang: SiteLang): string {
  try {
    return new Date(t).toLocaleDateString(lang === "zh" ? "zh-CN" : undefined, { year: "numeric", month: "short", day: "numeric" });
  } catch {
    return "";
  }
}

/** The Games page: the demos, your games and the engine each plays on, adding more, and the engines. */
export function Library({ games, fonts, persistent, busy, messages, failed, firmware, onImport, onPlay, onTurnOn, onPlayDemo, onDelete }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [seen, setSeen] = useState<string[]>([]);
  // adding from a link: always shown, after the games (the disclaimer, the collection, your own link)
  const openLink = () => document.getElementById("add-link")?.scrollIntoView({ behavior: "smooth", block: "start" });
  // (re-render when a game's engine is chosen; the choice itself is kept in engines.ts)
  const [, setVersion] = useState(0);
  // the game whose tile says what the Original OS needs (its choice pressed before the firmware is added)
  const [whyFw, setWhyFw] = useState<string | null>(null);
  const toEngines = () => document.getElementById("engines")?.scrollIntoView({ behavior: "smooth", block: "start" });
  const choose = () => input.current?.click();
  const lang = useSiteLang();
  const t = GAMES_TEXT[lang];
  // (the other language's words: the glosses beside the headings)
  const o = GAMES_TEXT[lang === "zh" ? "en" : "zh"];
  // a locked game is shown until this version of it has been unlocked and added
  const locked = LOCKED_GAMES.filter((l) => !games.some((g) => g.id === l.id));
  const news = messages.filter((m) => !seen.includes(m));
  // your games: the last played (or added) first
  const yours = byRecent(games);
  // the game to continue: shown once a game has been played (a game only added is in the shelf below)
  const cont = lastPlayed(games);
  let no = 0;
  const yourShelf = () => (
    <section className="g-shelf" id="your-games">
      <div className="g-shelf-head">
        <h2 className="h-kicker">{t.yours}</h2>
        <PixelText className="g-shelf-gloss" text={o.yours.toUpperCase()} />
        <span className="h-meta">{t.count(games.length)}</span>
      </div>
      {games.length === 0 && (
        <p className="g-empty">
          {t.yoursEmpty[0]}
          <Link to="editor">{t.yoursEmpty[1]}</Link>
          {t.yoursEmpty[2]}
        </p>
      )}
      <ul className="g-grid">
        {yours.map((g, i) => {
          const options = enginesFor(g, firmware.ready), engine = engineFor(g, firmware.ready);
          const src = LOCKED_GAMES.find((l) => l.name === g.name)?.source;
          return (
            <Tile
              key={g.id}
              no={i + 1}
              art={g.name}
              tab={g.format === "gam" ? t.tab.gam : t.tab.lib}
              title={g.name}
              meta={[g.format === "gam" ? t.kind.gam : t.kind.lib, size(g.size), g.playedAt ? t.played(added(g.playedAt, lang)) : g.addedAt ? added(g.addedAt, lang) : ""].filter(Boolean).join(" · ")}
            >
              {options.length > 1 ? (
                <div className="g-engine seg small" role="radiogroup" aria-label={t.engines.label}>
                  {options.map((o) => (
                    <button
                      key={o.id}
                      role="radio"
                      aria-checked={o.id === engine}
                      // (not ready: a press says what it needs, in place, rather than nothing; a tooltip a finger cannot see)
                      aria-disabled={!o.ready || undefined}
                      aria-describedby={!o.ready && whyFw === g.id ? `fw-why-${g.id}` : undefined}
                      title={o.ready ? t.engines[o.id].short : t.engines.original.needs}
                      onClick={() => {
                        if (!o.ready) return setWhyFw((w) => (w === g.id ? null : g.id));
                        chooseEngine(g, o.id);
                        setVersion((v) => v + 1);
                      }}
                    >
                      {t.engines[o.id].name}
                    </button>
                  ))}
                </div>
              ) : (
                <p className="h-meta g-engine-one">{t.engines.react.name}</p>
              )}
              {whyFw === g.id && !firmware.ready && (
                <p className="g-fw-why" id={`fw-why-${g.id}`} role="status">
                  {t.engines.original.why}
                  {lang === "zh" ? "" : " "}
                  <button type="button" className="link" onClick={toEngines}>
                    {t.engines.original.how}
                  </button>
                </p>
              )}
              <p className="g-desc">{t.engines[engine].short}</p>
              {src && (
                <p className="g-source">
                  {t.originalFrom}
                  <a href={src.url} target="_blank" rel="noreferrer">
                    {src.label}
                  </a>
                </p>
              )}
              <Play t={t} onClick={() => onPlay(g, engine)} parts={engine === "react" ? "player" : "device"} />
              <button className="g-remove" onClick={() => onDelete(g)}>
                {t.remove}
              </button>
            </Tile>
          );
        })}
        <li className="g-tile g-add">
          <button onClick={choose} disabled={busy}>
            <span className="g-plus" aria-hidden="true">
              +
            </span>
            <strong>{t.addGame}</strong>
            <span className="h-meta">{t.addGameHint}</span>
          </button>
        </li>
      </ul>
      {!persistent && <p className="muted small">{t.noStorage}</p>}
    </section>
  );

  return (
    <div
      className="g-page library page"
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
        onImport([...e.dataTransfer.files]);
      }}
    >
      <input
        ref={input}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          onImport([...(e.target.files ?? [])]);
          e.target.value = "";
        }}
      />

      <header className="g-head">
        <div>
          <div className="entry entry-title">
            <h1>{t.title}</h1>
            <PixelText className="gloss" text={o.title.toUpperCase()} />
          </div>
          <p className="g-lead">{t.lead}</p>
        </div>
        <div className="g-head-add">
          <button className="h-btn h-btn-dark" onClick={choose} disabled={busy}>
            {t.addGame}
            <span aria-hidden="true">+</span>
          </button>
          <p className="h-meta g-drop-hint">{t.dropHint}</p>
          <button type="button" className="h-meta g-to-link" onClick={openLink} aria-controls="g-link-panel">
            {t.remote.orLink}
          </button>
        </div>
      </header>

      {(busy || news.length > 0) && (
        <div className={`g-status${!busy && news.some((m) => failed.includes(m)) ? (news.every((m) => failed.includes(m)) ? " all-failed" : " some-failed") : ""}`} role="status">
          {busy ? <LoadingMark small /> : <span className="g-dot" aria-hidden="true" />}
          <div>
            {busy ? (
              <p>{t.reading}</p>
            ) : (
              news.map((m, i) => (
                <p key={i} className={failed.includes(m) ? "g-failed" : undefined}>
                  {m}
                </p>
              ))
            )}
          </div>
          {!busy && (
            <button className="g-close" onClick={() => setSeen(messages)} aria-label={t.closeStatus} title={t.closeStatus}>
              ✕
            </button>
          )}
        </div>
      )}

      {cont && <LastPlayed game={cont} engine={engineFor(cont, firmware.ready)} t={t} lang={lang} onPlay={onPlay} />}

      {/* your games first once there are some; before them, the built-in ones */}
      {yours.length > 0 && yourShelf()}

      <section className="g-shelf" id="games">
        <div className="g-shelf-head">
          <h2 className="h-kicker">{t.builtIn}</h2>
          <PixelText className="g-shelf-gloss" text={o.builtIn.toUpperCase()} />
          <span className="h-meta">{t.count(2 + locked.length + (firmware.ready ? 1 : 0))}</span>
        </div>
        <ul className="g-grid">
          <Tile no={++no} art="THE SILENT BELL" tab={t.tab.demo} meta={t.bellMeta} title="The Silent Bell">
            <p className="g-desc">{t.bellDesc}</p>
            <Play t={t} onClick={() => onPlayDemo("bell")} parts="player demos" />
          </Tile>
          <Tile no={++no} art="LANTERN PATH" tab={t.tab.demo} meta={t.lanternMeta} title="Lantern Path">
            <p className="g-desc">{t.lanternDesc}</p>
            <Play t={t} onClick={() => onPlayDemo("lantern")} parts="player demos" />
          </Tile>
          {firmware.ready && (
            <Tile no={++no} art="LONGMAN 4988" tab={t.tab.device} meta={t.device.meta} title={t.device.name}>
              <p className="g-desc">{t.device.desc}</p>
              <Play t={t} label={t.device.turnOn} onClick={onTurnOn} parts="device" />
            </Tile>
          )}
          {locked.map((l) => (
            <LockedCard key={l.url} no={++no} game={l} update={games.some((g) => g.name === l.name)} busy={busy} onImport={onImport} />
          ))}
        </ul>
      </section>

      {yours.length === 0 && yourShelf()}

      <section className="g-link-row open" id="add-link" aria-labelledby="g-link-h">
        <div className="g-link-bar">
          <h2 id="g-link-h" className="g-link-title">
            {t.remote.label}
          </h2>
          <p className="g-link-text">{t.remote.lead}</p>
        </div>
        <div className="g-link-sec" id="g-link-panel">
          <RemoteAdd busy={busy} onImport={onImport} inPanel games={games} failed={failed} onPlay={(g) => onPlay(g, engineFor(g, firmware.ready))} />
        </div>
      </section>


      <section className="h-section g-engines-sec" id="engines">
        <SecHead title={t.engines.title} gloss={o.engines.title}>
          {t.engines.sub}
        </SecHead>
        <div className="g-rows">
          {(
            [
              [t.engines.react.name, t.engines.react.what, t.engines.builtIn, true],
              [t.engines.fulu.name, t.engines.fulu.what, t.engines.fulu.state, true],
              [t.engines.original.name, t.engines.original.what, firmware.ready ? t.engines.original.ready(firmware.files) : t.engines.original.missing, firmware.ready],
              [
                t.engines.fonts.name,
                t.engines.fonts.what,
                fonts.HZK16 && fonts.ASC16 ? t.engines.fonts.have : t.engines.fonts.missing((["HZK16", "ASC16"] as const).filter((f) => fonts[f])),
                fonts.HZK16 && fonts.ASC16,
              ],
            ] as [string, string, string, boolean][]
          ).map(([name, what, state, ok], i) => (
            <div key={name} className="g-row">
              <span className="h-row-no">{String(i + 1).padStart(2, "0")}</span>
              <span className="g-row-title">{name}</span>
              <span className="g-row-text">{what}</span>
              <span className={`g-state${ok ? " ok" : ""}`}>{state}</span>
            </div>
          ))}
        </div>
      </section>

      {drag && (
        <div className="drop-overlay" aria-hidden="true">
          <div>{t.dropHere}</div>
        </div>
      )}
    </div>
  );
}

/** A Play button; `parts`: the parts of the site it opens, fetched ahead when it is pointed at (parts.tsx). */
function Play({ t, label, onClick, parts }: { t: GamesText; label?: string; onClick: () => void; parts: string }) {
  return (
    <button className="h-btn h-btn-dark g-play" onClick={onClick} data-prefetch={parts}>
      {label ?? t.play}
      <Arrow />
    </button>
  );
}

/** The game played last (or added last), big, at the top of the page: one press plays it again. */
function LastPlayed({ game: g, engine, t, lang, onPlay }: { game: StoredGame; engine: EngineId; t: GamesText; lang: SiteLang; onPlay: (g: StoredGame, engine: EngineId) => void }) {
  // (the 4988 is kept as it was left: on it, a game played before goes on where it stopped)
  const resumes = engine !== "react" && !!g.playedAt;
  return (
    <section className="g-continue" aria-labelledby="g-continue-h">
      <Cart tab={g.format === "gam" ? t.tab.gam : t.tab.lib} label={g.name} wrap={14} className="g-continue-art" />
      <div className="g-continue-body">
        <p className="h-kicker">{t.last.kicker}</p>
        <h2 id="g-continue-h" title={g.name}>
          {g.name}
        </h2>
        <p className="h-meta">{[t.last.on(t.engines[engine].name), g.playedAt ? t.played(added(g.playedAt, lang)) : added(g.addedAt, lang)].filter(Boolean).join(" · ")}</p>
        <p className="g-desc">{resumes ? t.last.resumeNote : t.last.saveNote}</p>
        <button className="h-btn h-btn-dark g-play g-continue-play" onClick={() => onPlay(g, engine)} data-prefetch={engine === "react" ? "player" : "device"}>
          {resumes ? t.last.resume : t.play}
          <Arrow />
        </button>
      </div>
    </section>
  );
}

export type { Imported };
