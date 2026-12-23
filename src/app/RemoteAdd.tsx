import { useEffect, useMemo, useState } from "react";
import type { Added } from "./App";
import type { StoredGame } from "../storage/db";
import { downloadFile, fileLink, listFolder, type RemoteFolder } from "./remote";
import { describeAll, filterItems, gitSha, inLibrary, storedAs, viewCounts, type CollectionItem, type View } from "./collection";
import { GAMES_TEXT, type GamesText } from "./gamesText";
import { useSiteLang } from "./siteLang";

interface Props {
  busy: boolean;
  /** Adds the files; resolves to what it stored (the Games page's importer), so each row can say how it went. */
  onImport: (files: File[]) => Promise<unknown> | void;
  /** Shown in the Games page's panel, under that row's own heading. */
  inPanel?: boolean;
  /** Your library: a file already in it shows as added, with Play. */
  games?: StoredGame[];
  onPlay?: (g: StoredGame) => void;
  /** The importer's messages that say something went wrong (a row that was not added shows its own). */
  failed?: string[];
}

/** A row while it is being added, or after it failed (why: the download's error; none: the importer's message). */
type RowState = { s: "waiting" | "downloading" | "adding" } | { s: "failed"; why?: string };

const VIEWS: View[] = ["all", "rpg", "plays", "new"];

const LAST = "fmj-react:remoteLink";
/** The visitor's acknowledgement of the disclaimer, for this browser session only (asked again next time). */
const AGREED = "fmj-react:remoteAgreed";

/** Public collections on other people's sites, offered as starting points (FMJ React hosts none of their files). */
export const SOURCES = [
  {
    id: "bbk-games",
    url: "https://github.com/iuxt/bbk-games/tree/main/eebbk/roms",
    title: "bbk-games · eebbk/roms",
    owner: "iuxt",
  },
] as const;

function size(n?: number): string {
  if (!n) return "";
  return n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
}

function read(store: () => Storage, key: string): string {
  try {
    return store().getItem(key) ?? "";
  } catch {
    return "";
  }
}

function write(store: () => Storage, key: string, value: string | null): void {
  try {
    if (value === null) store().removeItem(key);
    else store().setItem(key, value);
  } catch {
    /* (private windows and blocked storage: nothing is kept) */
  }
}

const session = () => sessionStorage;
const local = () => localStorage;

/**
 * Add games from a link: a public collection to browse, or a GitHub folder or
 * file, a direct .lib or .gam link or a web folder listing; folders can be
 * filtered and games picked one by one. The files come from third parties:
 * nothing loads until the visitor has ticked that they understand this.
 */
export function RemoteAdd({ busy, onImport, inPanel, games, onPlay, failed }: Props) {
  const [link, setLink] = useState(() => read(local, LAST));
  const [agreed, setAgreed] = useState(() => read(session, AGREED) === "1");
  const [rereading, setRereading] = useState(false);
  const [folder, setFolder] = useState<RemoteFolder | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  // the games added from this folder (by file link), until the library has them
  const [done, setDone] = useState<Map<string, StoredGame | true>>(new Map());
  const [rows, setRows] = useState<Map<string, RowState>>(new Map());
  const [adding, setAdding] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [view, setView] = useState<View>("all");
  const t = GAMES_TEXT[useSiteLang()].remote;
  const locked = !agreed || busy || !!loading || !!adding;

  // (a game removed from the library is no longer shown added)
  useEffect(() => {
    if (!games) return;
    setDone((d) => {
      const kept = new Map([...d].filter(([, g]) => g === true || games.some((x) => x.id === g.id)));
      return kept.size === d.size ? d : kept;
    });
  }, [games]);

  // Whether a file is in the library already goes by its contents: two games
  // can have one name (DAT.LIB) or one size. Worked out for the games that
  // are as big as a file of the folder (an id stands for its contents too).
  const [shas, setShas] = useState<ReadonlyMap<string, string>>(new Map());
  useEffect(() => {
    const sizes = new Set(folder?.entries.filter((e) => e.sha).map((e) => e.size));
    const todo = (games ?? []).filter((g) => sizes.has(g.size) && !shas.has(g.id));
    if (!todo.length) return;
    let on = true;
    Promise.all(todo.map(async (g) => [g.id, await gitSha(g.data)] as const)).then(
      (l) => on && setShas((m) => new Map([...m, ...l])),
      () => {}, // (no crypto on this page: by name and size, then)
    );
    return () => {
      on = false;
    };
  }, [folder, games, shas]);

  const agree = (on: boolean) => {
    setAgreed(on);
    setRereading(false);
    write(session, AGREED, on ? "1" : null);
  };

  const open = async (l: string) => {
    const url = l.trim();
    if (!url || !agreed) return;
    setError(null);
    setLink(url);
    write(local, LAST, url);
    const direct = fileLink(url);
    try {
      if (direct) {
        setLoading(t.downloading);
        await onImport([await downloadFile(direct)]);
      } else {
        setLoading(t.opening);
        setFolder(await listFolder(url));
        setPicked(new Set());
        setRows(new Map());
        setFilter("");
        setView("all");
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(null);
    }
  };

  const setRow = (u: string, r: RowState | null) =>
    setRows((m) => {
      const n = new Map(m);
      if (r) n.set(u, r);
      else n.delete(u);
      return n;
    });

  /** Download the files one by one (each row says where it is), then add them together. */
  const add = async (urls: string[]) => {
    if (!folder || urls.length === 0 || !agreed) return;
    setError(null);
    setRows((m) => new Map([...m, ...urls.map((u) => [u, { s: "waiting" }] as [string, RowState])]));
    setPicked(new Set());
    const files: [string, File][] = [];
    for (const [i, u] of urls.entries()) {
      const entry = folder.entries.find((e) => e.url === u);
      if (!entry) continue;
      setAdding(t.downloadingOne(entry.name.replace(/\.(lib|gam)$/i, ""), i + 1, urls.length));
      setRow(u, { s: "downloading" });
      try {
        files.push([u, await downloadFile(u, entry.name)]);
        setRow(u, { s: "adding" });
      } catch (e) {
        setRow(u, { s: "failed", why: (e as Error).message });
      }
    }
    if (files.length) {
      setAdding(t.adding);
      let stored: unknown;
      try {
        stored = await onImport(files.map(([, f]) => f));
      } catch (e) {
        for (const [u] of files) setRow(u, { s: "failed", why: (e as Error).message });
        setAdding(null);
        return;
      }
      const ok = new Map<string, StoredGame | true>();
      for (const [u, f] of files) {
        const g = storedAs(stored as Added | undefined, f.name);
        if (g) ok.set(u, g);
        setRow(u, g ? null : { s: "failed" });
      }
      setDone((d) => new Map([...d, ...ok]));
    }
    setAdding(null);
  };

  const toggle = (u: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(u)) n.delete(u);
      else n.add(u);
      return n;
    });

  const items = useMemo(() => describeAll(folder?.entries ?? []), [folder]);
  const dirs = folder?.entries.filter((e) => e.type === "dir") ?? [];
  const addedAs = (i: CollectionItem): StoredGame | true | undefined => (games && inLibrary(games, i.entry, shas)) || done.get(i.entry.url);
  const isAdded = (i: CollectionItem) => !!addedAs(i);
  const shown = filterItems(items, view, filter, isAdded);
  const counts = viewCounts(items, filter, isAdded);
  // a quick filter is offered when it picks out some of the folder, not none or all
  const whole = viewCounts(items, "", () => false);
  const views = VIEWS.filter((v) => v === "all" || v === "new" || (whole[v] > 0 && whole[v] < items.length));
  const known = items.some((i) => i.info);
  const pickable = shown.filter((i) => !isAdded(i) && (rows.get(i.entry.url)?.s ?? "failed") === "failed").map((i) => i.entry.url);
  const startShown = shown.filter((i) => i.start);
  const groups: { key: string; title?: string; sub?: string; items: CollectionItem[] }[] = startShown.length
    ? [
        { key: "start", title: t.startHere, sub: t.startHereSub, items: startShown },
        { key: "more", title: t.more, items: shown.filter((i) => !i.start) },
      ]
    : [{ key: "all", items: shown }];
  // why a row was not added: its download's error, or the importer's message about that file
  const why = (i: CollectionItem, r: RowState) =>
    (r.s === "failed" && r.why) || failed?.find((m) => /^[:：]/.test(m.slice(i.entry.name.length)) && m.startsWith(i.entry.name))?.slice(i.entry.name.length + 1).trim() || t.notAdded;

  return (
    <section className="remote" id={inPanel ? undefined : "add-link"} aria-labelledby={inPanel ? "g-link-h" : "remote-h"}>
      {/* (in the Games page's panel, its heading and lead are the panel's) */}
      {!inPanel && (
        <header className="remote-top">
          <h2 id="remote-h" className="remote-h">
            {t.label}
          </h2>
          <p className="remote-lead">{t.lead}</p>
        </header>
      )}

      {agreed && !rereading ? (
        <p className="remote-accepted">
          <span aria-hidden="true">✓</span> {t.accepted}{" "}
          <button type="button" className="remote-linkbtn" onClick={() => setRereading(true)}>
            {t.readAgain}
          </button>
        </p>
      ) : (
        <div className={`remote-notice${agreed ? " agreed" : ""}`}>
          <p className="remote-notice-title">{t.disclaimerTitle}</p>
          <p>{t.disclaimer}</p>
          <label className="remote-agree">
            <input type="checkbox" checked={agreed} onChange={(e) => agree(e.target.checked)} />
            <span>{t.agree}</span>
          </label>
        </div>
      )}

      <div className={`remote-ways${agreed ? "" : " locked"}`}>
        {SOURCES.map((s) => (
          <div key={s.id} className="remote-way">
            <p className="remote-sub">{t.sourcesLabel}</p>
            <strong className="remote-way-title">{s.title}</strong>
            <span className="muted small">{t.sourceBy(s.owner)}</span>
            <p className="remote-way-text">{t.sourceWhat[s.id]}</p>
            <div className="remote-way-actions">
              <button type="button" className="remote-go" onClick={() => void open(s.url)} disabled={locked}>
                {t.browse}
              </button>
              <a className="remote-ext" href={s.url} target="_blank" rel="noopener noreferrer">
                {t.viewSource} ↗
              </a>
            </div>
          </div>
        ))}
        <form
          className="remote-way remote-form"
          onSubmit={(e) => {
            e.preventDefault();
            void open(link);
          }}
        >
          <label htmlFor="remote-link" className="remote-sub">
            {t.ownLink}
          </label>
          <div className="row">
            <input
              id="remote-link"
              type="url"
              inputMode="url"
              autoComplete="url"
              placeholder="https://github.com/owner/repo/tree/main/folder"
              value={link}
              onChange={(e) => setLink(e.target.value)}
              disabled={!agreed}
            />
            <button type="submit" className="remote-go" disabled={locked || !link.trim()}>
              {t.open}
            </button>
          </div>
          <p className="muted small">{t.hint}</p>
        </form>
        {!agreed && <p className="remote-need">{t.needAgree}</p>}
      </div>

      {loading && (
        <p className="remote-status" role="status">
          <span className="remote-spin" aria-hidden="true" />
          {loading}
        </p>
      )}
      {error && (
        <p className="remote-error" role="alert">
          {error}
        </p>
      )}

      {folder && (
        <div className="remote-folder">
          <div className="remote-head">
            {folder.parent && (
              <button className="ghost small" onClick={() => void open(folder.parent!)} disabled={locked} aria-label={t.up}>
                ↑
              </button>
            )}
            <strong className="remote-title" title={folder.title}>
              {folder.title}
            </strong>
            <span className="muted small">{t.files(items.length)}</span>
            <button className="ghost small" onClick={() => setFolder(null)} aria-label={t.close}>
              ✕
            </button>
          </div>
          {items.length > 8 && (
            <div className="rc-tools">
              <input type="search" className="remote-filter" placeholder={t.filter} aria-label={t.filter} value={filter} onChange={(e) => setFilter(e.target.value)} />
              <div className="rc-views" role="group" aria-label={t.viewsLabel}>
                {views.map((v) => (
                  <button key={v} type="button" className="chip" aria-pressed={view === v} onClick={() => setView(v)}>
                    {t.views[v]}
                    <span className="rc-count">{counts[v]}</span>
                  </button>
                ))}
              </div>
              <button type="button" className="link rc-all" onClick={() => setPicked((p) => new Set([...p, ...pickable]))} disabled={locked || pickable.length === 0}>
                {t.selectAll(pickable.length)}
              </button>
            </div>
          )}
          {known && <p className="rc-legend">{t.legend}</p>}
          {folder.entries.length === 0 && <p className="muted">{t.empty}</p>}
          {/* (a long folder scrolls in its own box, so the page stays short and the filters stay in view) */}
          <div className={items.length > 12 ? "rc-scroll" : undefined} tabIndex={items.length > 12 ? 0 : undefined} aria-label={items.length > 12 ? folder.title : undefined}>
          {dirs.length > 0 && (
            <ul className="remote-list">
              {dirs.map((e) => (
                <li key={e.url}>
                  <button className="remote-dir" onClick={() => void open(e.url)} disabled={locked}>
                    📁 {e.name}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {items.length > 0 && shown.length === 0 && <p className="muted rc-none">{t.noMatch}</p>}
          {groups.map(
            (g) =>
              g.items.length > 0 && (
                <section key={g.key} className="rc-group" aria-label={g.title}>
                  {g.title && (
                    <h3 className="rc-group-h">
                      {g.title}
                      {g.sub && <span>{g.sub}</span>}
                    </h3>
                  )}
                  <ul className="rc-grid">
                    {g.items.map((i) => (
                      <Row
                        key={i.entry.url}
                        item={i}
                        t={t}
                        picked={picked.has(i.entry.url)}
                        added={addedAs(i)}
                        state={rows.get(i.entry.url)}
                        why={why}
                        locked={locked}
                        onToggle={() => toggle(i.entry.url)}
                        onAdd={() => void add([i.entry.url])}
                        onPlay={onPlay}
                      />
                    ))}
                  </ul>
                </section>
              ),
          )}
          </div>
          {(picked.size > 0 || adding) && (
            <div className="rc-bar">
              {adding ? (
                <p className="rc-bar-status">
                  <span className="remote-spin" aria-hidden="true" />
                  {adding}
                </p>
              ) : (
                <>
                  <span className="rc-bar-count">{t.selected(picked.size)}</span>
                  <button type="button" className="link" onClick={() => setPicked(new Set())}>
                    {t.clear}
                  </button>
                  <button className="rc-bar-go" onClick={() => void add([...picked])} disabled={locked}>
                    {t.addSelected(picked.size)}
                  </button>
                </>
              )}
            </div>
          )}
          <p className="rc-live" role="status">
            {adding ?? ""}
          </p>
        </div>
      )}
    </section>
  );
}

/** One file: the row selects it (its checkbox); its one action adds it alone, or plays it once added. */
function Row({
  item: i,
  t,
  picked,
  added,
  state,
  why,
  locked,
  onToggle,
  onAdd,
  onPlay,
}: {
  item: CollectionItem;
  t: GamesText["remote"];
  picked: boolean;
  added: StoredGame | true | undefined;
  state: RowState | undefined;
  why: (i: CollectionItem, r: RowState) => string;
  locked: boolean;
  onToggle: () => void;
  onAdd: () => void;
  onPlay?: (g: StoredGame) => void;
}) {
  const working = !!state && state.s !== "failed";
  const meta = (
    <span className="rc-meta">
      {added && <span className="rc-added">{t.added}</span>}
      <span className="rc-kind">{t.kinds[i.kind]}</span>
      {i.fulu && <span className={`rc-fulu is-${i.fulu}`}>{t.fulu[i.fulu]}</span>}
      {!added && i.entry.size ? <span className="rc-size">{size(i.entry.size)}</span> : null}
    </span>
  );
  const text = (
    <span className="rc-text">
      <span className="rc-name">{i.name}</span>
      {meta}
      {state?.s === "failed" && (
        <span className="rc-why">
          {t.failed(why(i, state))}
        </span>
      )}
    </span>
  );
  const cls = ["rc-item", picked && "is-picked", added && "is-added", state?.s === "failed" && "is-failed"].filter(Boolean).join(" ");
  return (
    <li className={cls}>
      {added ? (
        <div className="rc-pick">
          <span className="rc-done" aria-hidden="true">
            ✓
          </span>
          {text}
        </div>
      ) : (
        <label className="rc-pick">
          <input type="checkbox" className="rc-check" checked={picked} onChange={onToggle} disabled={locked || working} />
          <span className="rc-box" aria-hidden="true" />
          {text}
        </label>
      )}
      <span className="rc-act">
        {added ? (
          onPlay && added !== true ? (
            <button className="small rc-play" onClick={() => onPlay(added)} aria-label={`${t.play}: ${i.name}`} data-prefetch={added.format === "gam" && !added.reactOnly ? "device" : "player"}>
              {t.play}
            </button>
          ) : null
        ) : working ? (
          <span className="rc-state">
            <span className="remote-spin" aria-hidden="true" />
            {state.s === "waiting" ? t.waiting : state.s === "downloading" ? t.downloadingRow : t.adding}
          </span>
        ) : (
          <button className="quiet small rc-add" onClick={onAdd} disabled={locked} aria-label={`${state ? t.retry : t.add}: ${i.name}`}>
            {state ? t.retry : `+ ${t.add}`}
          </button>
        )}
      </span>
    </li>
  );
}
