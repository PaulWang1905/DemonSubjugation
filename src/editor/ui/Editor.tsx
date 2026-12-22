// The editor: the projects page, and an open project's workspace (a top
// bar, the sidebar by topic, tabs with the project home first, the command
// palette). This file owns the project's state (the archive, script sources
// and unapplied drafts, author notes, saving, checking, playtest and export);
// what each resource looks like is up to its views (views.tsx).
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { inspectDatLib } from "../../engine";
import { deleteProject, getProject, listProjects, type StoredProject } from "../../storage/db";
import { AsmError, assemble, scriptSource } from "../format/gut";
import { checkProject, checkProjectSliced, describeEntry, peekProblems, problemSummary, type Problem } from "../format/validate";
import { HelpDialog, ProblemsDialog } from "./EditorDialogs";
import { commitField, typing } from "./undoKeys";
import { findEntry, putEntry, readLib, removeEntry, writeLib, type LibArchive, type LibEntry } from "../format/lib";
import { blankProject, blankSources } from "../template/blank";
import { fileTitle, logoAfterRename, logoEntry, LOGO_KEY } from "../template/titleLogo";
import { TitleScreenCard } from "./TitleScreenCard";
import { gbkBytes, sysGbkDecode } from "../../engine/java";
import { lanternPath, lanternPathSources } from "../template/demo";
import { silentBell, silentBellSources } from "../template/silentBell";
import { ResourceView } from "./ResourceView";
import { ExportDialog } from "./ExportDialog";
import { findLib, isGam } from "../../bbk/gam";
import { CREATE_OPTIONS, createResource, nextIndex, withGutIndex, withIndex } from "./create";
import { planRenumber, type RenumberPlan } from "./cardModel";
import type { RenumberPreview } from "./RenumberControl";
import { emptyNotes, normalizeNotes, type ProjectNotes } from "./notes";
import { setFlagNote } from "../format/notes";
import { Palette, type PaletteCommand } from "./Palette";
import { ProjectHome } from "./ProjectHome";
import { ProjectsPage, type StartKind } from "./ProjectsPage";
import { Sidebar } from "./Sidebar";
// (small screens: the sidebar as a drawer, a short bar)
import { COMPACT, CompactBar, SideDrawer, useMedia } from "./compact";
import { panelId, tabId, TabStrip } from "./TabStrip";
import type { EditorServices, OpenOptions } from "./views";
// (phase 3a: the guided first game, the wizards, play from here, story flag names)
import { fullTexts, playFromHere, type WizardResult } from "../format/wizards";
import { GuidePanel } from "./Guide";
import { notePlaytest, readGuide, startGuide } from "./guideModel";
import { requestWorld, wizardContext, type WorldIntent } from "./intents";
// (the last known issues: wizards start from what is in view; names for art in the lists)
import { buildWorld } from "../format/world";
import { resourceLabels } from "../format/naming";
import { LabelsContext, NotesContext } from "./names";
import { HomeQuickActions } from "./HomeStarter";
import { StoryFlags } from "./StoryFlags";
import { WIZARDS, WizardDialog, WizardToast, type WizardInit, type WizardKind } from "./Wizards";
// (opening a project behind a loading screen)
import { ProjectSaver } from "./projectSave";
import { LoadingScreen } from "../../app/Loading";
import { Cancelled, nextFrame } from "../../app/slices";
import { loadSteps, prepareProject, type LoadState } from "./prepareProject";
import {
  closeTab, cycleTab, entryOf, groupOf, HOME_TAB, initialTabs, keyOf, kindLabel, openTab, parseKey, pinTab, pushRecent, renameTab, resourceItem,
  retainTabs, setTabMode, type GroupId, type TabState,
} from "./workspace";

interface Props {
  onPlaytest: (p: { id: string; name: string; data: ArrayBuffer; names?: { flags: Record<string, string>; variables: Record<string, string> } }) => void;
  /** The project the address asks for (/editor/<id>; null: the projects), while the editor is the page shown (undefined otherwise). */
  project?: string | null;
  /** A project was opened (its id) or closed (null): the address follows. */
  onProject?: (id: string | null) => void;
  /** The open project's name (null: none open), as it is renamed too: the browser tab's title shows it. */
  onProjectName?: (name: string | null) => void;
}

interface Open {
  id: string;
  name: string;
  archive: LibArchive;
  sources: Record<string, string>;
  notes: ProjectNotes;
}

/** The workspace as an author left it (per project, in this browser only). */
interface WorkspaceMemory {
  tabs: TabState;
  recents: string[];
  groups: GroupId[];
}

const DEFAULT_GROUPS: GroupId[] = ["story", "world"];
const wsKey = (id: string) => `fmj-editor-ws:${id}`;

function loadWorkspace(id: string): WorkspaceMemory | null {
  try {
    const raw = localStorage.getItem(wsKey(id));
    if (!raw) return null;
    const m = JSON.parse(raw) as Partial<WorkspaceMemory>;
    if (!m.tabs || !Array.isArray(m.tabs.tabs)) return null;
    return { tabs: m.tabs, recents: Array.isArray(m.recents) ? m.recents.filter((x) => typeof x === "string") : [], groups: Array.isArray(m.groups) ? m.groups : DEFAULT_GROUPS };
  } catch {
    return null;
  }
}

function saveWorkspace(id: string, m: WorkspaceMemory): void {
  try {
    localStorage.setItem(wsKey(id), JSON.stringify(m));
  } catch {
    /* private mode: the workspace is not remembered */
  }
}

function forgetWorkspace(id: string): void {
  try {
    localStorage.removeItem(wsKey(id));
  } catch {
    /* nothing to forget */
  }
}

const newId = () => `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/**
 * A tab's panel. Every open tab stays mounted (so a view keeps its state);
 * a hidden panel is not re-rendered, and its scroll position is kept.
 */
const TabPanel = memo(
  function TabPanel({ id, labelledBy, active, children }: { id: string; labelledBy: string; active: boolean; children: () => ReactNode }) {
    const ref = useRef<HTMLDivElement>(null);
    const scroll = useRef(0);
    useLayoutEffect(() => {
      if (active && ref.current) ref.current.scrollTop = scroll.current;
    }, [active]);
    return (
      <div
        ref={ref}
        id={id}
        role="tabpanel"
        aria-labelledby={labelledBy}
        className="e-panel"
        hidden={!active}
        tabIndex={-1}
        onScroll={(e) => {
          if (active) scroll.current = e.currentTarget.scrollTop;
        }}
      >
        {children()}
      </div>
    );
  },
  (a, b) => !a.active && !b.active && a.id === b.id,
);

/** The notes' names for flags and variables, for the playtest's test tools. */
function storyNames(notes: ProjectNotes): { flags: Record<string, string>; variables: Record<string, string> } {
  const names = (r: Record<string, { name?: string }>) => Object.fromEntries(Object.entries(r).flatMap(([k, v]) => (v.name ? [[k, v.name]] : [])));
  return { flags: names(notes.flags), variables: names(notes.variables) };
}

export function Editor({ onPlaytest, project, onProject, onProjectName }: Props) {
  const [projects, setProjects] = useState<StoredProject[]>([]);
  const [cur, setCur] = useState<Open | null>(null);
  const curName = cur?.name ?? null;
  useEffect(() => {
    onProjectName?.(curName);
  }, [curName, onProjectName]);
  const [status, setStatus] = useState<{ text: string; kind: "saving" | "saved" | "error" } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [version, setVersion] = useState(0);
  const saveTimer = useRef<number | null>(null);
  const saver = useRef(new ProjectSaver(newId));
  // the project as it should be stored, until it is (null: all is saved)
  const unsaved = useRef<Open | null>(null);
  // this tab's copy got an id of its own (projectSave.ts): the address follows it, once
  const newAddress = useRef<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  // Script text typed but not applied, by resource key (kept when its tab
  // closes); `dirty` lists the keys for the sidebar and the tabs.
  const drafts = useRef<Record<string, string>>({});
  const [dirty, setDirty] = useState<ReadonlySet<string>>(new Set());
  // counts every change of that text (typing in it does not draw the editor again)
  const draftEdits = useRef(0);
  const [goto, setGoto] = useState<{ key: string; line: number; n: number } | null>(null);
  const [checking, setChecking] = useState<{ action: "playtest" | "export" | null; problems: Problem[] } | null>(null);
  const [help, setHelp] = useState(false);
  // the workspace
  const [ws, setWs] = useState<TabState>(initialTabs);
  // the last map shown in a tab (where wizards opened from a menu start)
  const lastMap = useRef<string | null>(null);
  useEffect(() => {
    if (ws.active.startsWith("2-")) lastMap.current = ws.active;
  }, [ws.active]);
  const [recents, setRecents] = useState<string[]>([]);
  const [groups, setGroups] = useState<ReadonlySet<GroupId>>(new Set(DEFAULT_GROUPS));
  const [palette, setPalette] = useState<string | null>(null);
  const [wizard, setWizard] = useState<{ kind: WizardKind; init?: WizardInit } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  // a "Playtest from here" waiting for the project check
  const pendingHere = useRef<{ map: string; x: number; y: number } | null>(null);
  // Resources changed from outside their own view: their views are re-created.
  const [revs, setRevs] = useState<Record<string, number>>({});
  // a project being opened (the loading screen shows its steps), and which opening is the latest
  const [loading, setLoading] = useState<LoadState | null>(null);
  const loadRun = useRef(0);
  // a small screen: the sidebar is a drawer (open or not), the bar is short
  const compact = useMedia(COMPACT);
  const [drawer, setDrawer] = useState(false);
  const drawerButton = useRef<HTMLButtonElement>(null);
  const compactRef = useRef(compact);
  compactRef.current = compact;
  useEffect(() => {
    if (!compact) setDrawer(false);
  }, [compact]);
  const closeDrawer = useCallback(() => {
    setDrawer(false);
    requestAnimationFrame(() => drawerButton.current?.focus());
  }, []);

  const refresh = useCallback(async () => setProjects(await listProjects()), []);
  useEffect(() => {
    void refresh();
  }, [refresh]);

  /** Store the project after a short pause, or now: resolves to whether it is stored. `last`: the page is closing. */
  const persist = useCallback(
    (o: Open, immediate = false, last = false): Promise<boolean> => {
      const run = async () => {
        saveTimer.current = null;
        try {
          const bytes = writeLib(o.archive);
          const to = await saver.current.save({ id: o.id, name: o.name, data: bytes.buffer as ArrayBuffer, sources: o.sources, notes: o.notes }, last);
          if (unsaved.current === o) unsaved.current = null;
          setStatus({ text: `Saved ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`, kind: "saved" });
          if (to.copied) {
            newAddress.current = to.id;
            setCur((c) => (c && c.id === o.id ? { ...c, id: to.id, name: to.name } : c));
            alert(`“${o.name}” was changed in another tab since it was opened here. To keep both, what this tab has is now a project of its own: “${to.name}”.`);
          }
          void refresh();
          return true;
        } catch (e) {
          setStatus({ text: `Not saved: ${(e as Error).message}`, kind: "error" });
          return false;
        }
      };
      unsaved.current = o;
      if (saveTimer.current) clearTimeout(saveTimer.current);
      setStatus({ text: "Saving…", kind: "saving" });
      if (immediate) return run();
      return new Promise((done) => (saveTimer.current = window.setTimeout(() => done(run()), 600)));
    },
    [refresh],
  );

  // remember the workspace (tabs, recent items, open groups) per project
  useEffect(() => {
    if (cur) saveWorkspace(cur.id, { tabs: ws, recents, groups: [...groups] });
  }, [cur?.id, ws, recents, groups]);

  const resetDrafts = () => {
    drafts.current = {};
    setDirty(new Set());
    setGoto(null);
  };

  /** Show a project, with its workspace as it was left (or the project home). */
  const show = (o: Open) => {
    resetDrafts();
    setRevs({});
    const m = loadWorkspace(o.id);
    setWs(m ? retainTabs(m.tabs, (k) => !!entryOf(o.archive, k)) : initialTabs());
    setRecents(m?.recents ?? []);
    setGroups(new Set(m?.groups ?? DEFAULT_GROUPS));
    setCur(o);
    onProject?.(o.id);
  };

  const newOpen = (name: string, archive: LibArchive, sources: Record<string, string> = {}, notes = emptyNotes()): Open => ({ id: newId(), name, archive, sources, notes });

  /**
   * Open a project behind the loading screen: `make` reads or makes it (the
   * steps `first` names), then the slow work the workspace needs is done a
   * slice at a time (prepareProject) before the workspace shows it. A new
   * project (`fresh`) is saved at once.
   */
  const load = async (
    title: string,
    first: string[],
    make: () => Open | Promise<Open>,
    opts: { fresh: boolean; failed: (message: string) => string; titleOf?: (o: Open) => string },
  ) => {
    const run = ++loadRun.current;
    const alive = () => loadRun.current === run;
    setLoading({ title, steps: first.map((label) => ({ label })), current: 0 });
    try {
      await nextFrame();
      const o = await make();
      if (!alive()) return;
      const named = opts.titleOf?.(o) ?? title;
      const steps = loadSteps(o.archive, first);
      setLoading({ title: named, steps, current: first.length });
      await prepareProject(
        o.archive,
        o.sources,
        (step, done) => {
          if (!alive()) return;
          if (done !== undefined) steps[step] = { ...steps[step], done };
          setLoading({ title: named, steps: [...steps], current: step });
        },
        { from: first.length, alive, notes: o.notes },
      );
      if (!alive()) return;
      setLoading(null);
      show(o);
      if (opts.fresh) void persist(o, true);
      else setStatus(null);
    } catch (e) {
      if (e instanceof Cancelled || !alive()) return;
      setLoading(null);
      alert(opts.failed((e as Error).message));
    }
  };

  const start = (kind: StartKind, name?: string) => {
    const make = (label: string, build: () => Open) =>
      void load(`Making ${label}…`, ["Building the game from its template"], build, { fresh: true, failed: (m) => `Could not make ${label}: ${m}` });
    if (kind === "demo") make("Lantern Path", () => newOpen("Lantern Path", lanternPath(), lanternPathSources()));
    else if (kind === "bell") make("The Silent Bell", () => newOpen("The Silent Bell", silentBell(), silentBellSources()));
    // (a new blank game starts the guided first game)
    // (the project keeps the full name; the game file's title is cut to 9 bytes; the title screen shows the full name)
    else if (name)
      make(name, () => newOpen(name, blankProject(fileTitle(name, (t) => gbkBytes(t).length), name), blankSources(), setFlagNote(startGuide(emptyNotes()), 1, { name: "welcomed" })));
  };

  const openFile = (f: File | undefined) => {
    if (!f) return;
    void load(
      `Opening ${f.name}…`,
      ["Reading the file"],
      async () => {
        let bytes = new Uint8Array(await f.arrayBuffer());
        // a .gam made with the RPG kit (or exported here): its game library
        if (isGam(bytes)) {
          const at = findLib(bytes);
          if (at < 0) throw new Error("this .gam was not made with the RPG kit (it has no game library)");
          bytes = bytes.slice(at);
        }
        if (!inspectDatLib(bytes).playable) throw new Error("this archive has no starting script (GUT 1-1)");
        return newOpen(f.name.replace(/\.(lib|gam)$/i, ""), readLib(bytes));
      },
      // (the game's own title, from the file: 伏魔记 rather than DAT)
      { fresh: true, failed: (m) => `Could not open ${f.name}: ${m}`, titleOf: (o) => `Opening ${sysGbkDecode(o.archive.titleBytes).trim() || o.name}…` },
    );
  };

  const openStored = (p: StoredProject) =>
    void load(
      `Opening ${p.name}…`,
      ["Reading the project from this browser"],
      async () => {
        // (as it is stored now: another tab may have changed it since the list was read)
        const s = await getProject(p.id);
        if (!s) {
          void refresh();
          throw new Error("it is no longer in this browser");
        }
        saver.current.opened(s);
        return { id: s.id, name: s.name, archive: readLib(new Uint8Array(s.data)), sources: s.sources ?? {}, notes: normalizeNotes(s.notes) };
      },
      { fresh: false, failed: (m) => `Could not open project: ${m}` },
    );

  const removeProject = async (p: StoredProject) => {
    try {
      await deleteProject(p.id);
      forgetWorkspace(p.id);
    } catch (e) {
      alert(`${p.name}: ${(e as Error).message ?? e}`);
    }
    void refresh();
  };

  // --- tabs ---------------------------------------------------------------

  const openResource = useCallback((key: string, opts: OpenOptions = {}) => {
    if (key === HOME_TAB) {
      setWs((s) => ({ ...s, active: HOME_TAB }));
      return;
    }
    setWs((s) => openTab(s, key, { pin: !opts.preview, mode: opts.mode }));
    setRecents((r) => pushRecent(r, `res:${key}`));
    if (opts.line) setGoto({ key, line: opts.line, n: Date.now() });
  }, []);

  const pin = useCallback((key: string) => setWs((s) => pinTab(s, key)), []);
  const close = useCallback((key: string) => setWs((s) => closeTab(s, key)), []);

  // --- changes --------------------------------------------------------------

  /**
   * Store a resource's bytes (and a script's source text). `own`: the change
   * comes from the resource's own view (which then keeps its state); any
   * other change re-creates the resource's views.
   */
  const write = useCallback(
    (key: string, data: Uint8Array, source: string | undefined, own: boolean) => {
      const r = parseKey(key);
      if (!r) return;
      setCur((o) => {
        if (!o) return o;
        putEntry(o.archive, { ...r, data });
        const sources = source !== undefined ? { ...o.sources, [key]: source } : o.sources;
        const next = { ...o, sources, archive: { ...o.archive, entries: [...o.archive.entries] } };
        persist(next);
        return next;
      });
      setVersion((v) => v + 1);
      if (own) pin(key);
      else {
        // (the writer started from scriptText, which includes the unapplied text)
        if (key in drafts.current) {
          delete drafts.current[key];
          draftEdits.current++;
          setDirty(new Set(Object.keys(drafts.current)));
        }
        setRevs((m) => ({ ...m, [key]: (m[key] ?? 0) + 1 }));
      }
    },
    [persist, pin],
  );

  /** Remember (or forget, with null) a script's unapplied text. */
  const setDraft = useCallback(
    (key: string, text: string | null) => {
      const had = key in drafts.current;
      draftEdits.current++;
      if (text === null) delete drafts.current[key];
      else drafts.current[key] = text;
      if (had !== (text !== null)) setDirty(new Set(Object.keys(drafts.current)));
      if (text !== null && !had) pin(key);
    },
    [pin],
  );

  // stable callbacks per resource, for its view
  const perKey = useRef(new Map<string, { change: (d: Uint8Array, s?: string) => void; draft: (t: string | null) => void }>());
  const callbacksFor = (key: string) => {
    let c = perKey.current.get(key);
    if (!c) {
      c = { change: (d, s) => write(key, d, s, true), draft: (t) => setDraft(key, t) };
      perKey.current.set(key, c);
    }
    return c;
  };

  const setNotes = useCallback(
    (update: (prev: ProjectNotes) => ProjectNotes) =>
      setCur((o) => {
        if (!o) return o;
        const next = { ...o, notes: update(o.notes) };
        if (next.notes !== o.notes) persist(next);
        return next;
      }),
    [persist],
  );

  /**
   * Apply every script's unapplied text, so a playtest or an export has it.
   * Scripts that do not assemble are left as they were and returned as problems.
   */
  const applyDrafts = (o: Open): { next: Open; failed: Problem[] } => {
    const failed: Problem[] = [];
    let sources = o.sources;
    for (const [key, text] of Object.entries(drafts.current)) {
      const [resType, type, index] = key.split("-").map(Number);
      const e = findEntry(o.archive, resType, type, index);
      if (!e) {
        setDraft(key, null);
        continue;
      }
      try {
        const bin = assemble(text);
        if (bin[0] !== type || bin[1] !== index) throw new Error(`the .gut line must stay "${type} ${index}"`);
        putEntry(o.archive, { ...e, data: bin });
        sources = { ...sources, [key]: text };
        setDraft(key, null);
      } catch (err) {
        failed.push({
          level: "error",
          key,
          where: describeEntry(e),
          line: err instanceof AsmError && err.line > 0 ? err.line : undefined,
          message: `not applied: ${(err as Error).message.replace(/^line \d+: /, "")}`,
        });
      }
    }
    if (sources === o.sources) return { next: o, failed };
    const next = { ...o, sources, archive: { ...o.archive, entries: [...o.archive.entries] } };
    setCur(next);
    persist(next);
    setVersion((v) => v + 1);
    return { next, failed };
  };

  // (re-checked after every change; `version` counts them. A big game's
  // check takes a moment: it runs a slice at a time after the change, the
  // last list shown meanwhile, so an edit never waits for it.)
  const knownProblems = useMemo(() => (cur ? peekProblems(cur.archive, cur.sources, cur.notes) : []), [cur, version]);
  const [laterProblems, setLaterProblems] = useState<Problem[]>([]);
  useEffect(() => {
    if (!cur || knownProblems) return;
    let alive = true;
    let slice = performance.now();
    const pause = async () => {
      if (performance.now() - slice < 12) return;
      await new Promise((r) => setTimeout(r, 0));
      if (!alive) throw new Cancelled();
      slice = performance.now();
    };
    checkProjectSliced(cur.archive, cur.sources, cur.notes, pause).then(
      (list) => alive && setLaterProblems(list),
      () => {},
    );
    return () => void (alive = false);
  }, [cur, version, knownProblems]);
  const problems = knownProblems ?? laterProblems;
  // the world as saved (names for art in the lists, the map a script shows)
  const world = useMemo(() => {
    if (!cur) return null;
    try {
      return buildWorld(cur.archive, cur.sources);
    } catch {
      return null;
    }
  }, [cur, version]);
  const labels = useMemo(() => (cur ? resourceLabels(cur.archive, world, cur.notes) : new Map<string, string>()), [cur, world]);
  // every script's text as the author sees it (for the guide, the wizards, the flags card)
  // (`seen` changes with the project and with the unapplied text: what is made from older text would drop what was typed since)
  const seen = version + draftEdits.current;
  const allTexts = useMemo(() => (cur ? fullTexts(cur.archive, drafts.current, cur.sources) : {}), [cur, seen, dirty]);
  const marks = useMemo(() => {
    const m = new Map<string, "error" | "warning">();
    for (const p of problems) if (p.key && m.get(p.key) !== "error") m.set(p.key, p.level);
    return m;
  }, [problems]);

  /** Make a new resource (`what` as in CREATE_OPTIONS) and open it. */
  const create = (what: string) => {
    if (!cur) return;
    if (what.startsWith("wizard:")) {
      openWizard(what.slice(7) as WizardKind);
      return;
    }
    try {
      const key = createResource(cur.archive, what);
      const next = { ...cur, archive: { ...cur.archive, entries: [...cur.archive.entries] } };
      setCur(next);
      persist(next);
      setVersion((v) => v + 1);
      setGroups((g) => new Set([...g, groupOf(parseKey(key)!)]));
      openResource(key);
    } catch (err) {
      alert((err as Error).message);
    }
  };

  /** Copy a resource to the next free number of the same kind. */
  const duplicate = (e: LibEntry) => {
    if (!cur) return;
    try {
      const index = nextIndex(cur.archive, e.resType, e.type);
      putEntry(cur.archive, { ...e, index, data: withIndex(e.data, index) });
      const from = keyOf(e);
      const to = keyOf({ ...e, index });
      const src = cur.sources[from];
      const sources = src !== undefined ? { ...cur.sources, [to]: withGutIndex(src, index) } : cur.sources;
      const next = { ...cur, sources, archive: { ...cur.archive, entries: [...cur.archive.entries] } };
      if (drafts.current[from] !== undefined) setDraft(to, withGutIndex(drafts.current[from], index));
      setCur(next);
      persist(next);
      setVersion((v) => v + 1);
      openResource(to);
    } catch (err) {
      alert((err as Error).message);
    }
  };

  /** What renumbering a resource will change (every reference follows it); throws when it cannot. */
  const previewRenumber = (e: LibEntry, index: number): RenumberPreview => {
    if (!cur) throw new Error("No project is open.");
    const p = planRenumber(cur.archive, cur.sources, drafts.current, e, index, cur.notes);
    return { summary: p.summary, details: p.details, warnings: p.warnings };
  };

  /** Give a resource another number, updating every reference to it (world.ts renumberResource). */
  const renumber = (e: LibEntry, index: number): string | null => {
    if (!cur || index === e.index) return null;
    let p: RenumberPlan;
    try {
      p = planRenumber(cur.archive, cur.sources, drafts.current, e, index, cur.notes);
    } catch (err) {
      return (err as Error).message;
    }
    // unapplied text that assembled is now stored; text that does not follows its script
    for (const k of p.merged) setDraft(k, null);
    for (const [from, to] of p.moved) {
      if (drafts.current[from] === undefined) continue;
      setDraft(to, withGutIndex(drafts.current[from], index));
      setDraft(from, null);
    }
    const next = { ...cur, archive: p.result.archive, sources: p.result.sources, notes: p.result.notes ?? cur.notes };
    setCur(next);
    for (const [from, to] of p.moved) {
      setWs((s) => renameTab(s, from, to));
      setRecents((r) => r.map((x) => (x === `res:${from}` ? `res:${to}` : x)));
    }
    // (the updated resources' open views show the new references)
    setRevs((m) => Object.fromEntries([...Object.entries(m), ...p.updated.map((k) => [k, (m[k] ?? 0) + 1] as const)]));
    persist(next);
    setVersion((v) => v + 1);
    return null;
  };

  const remove = (e: LibEntry) => {
    if (!cur) return;
    const what = `${kindLabel(e)} ${e.type}-${e.index}`;
    if (!confirm(`Delete ${what}? Anything that refers to it will find it missing.`)) return;
    removeEntry(cur.archive, e.resType, e.type, e.index);
    const key = keyOf(e);
    const { [key]: _gone, ...sources } = cur.sources;
    setDraft(key, null);
    // (a new archive object, as after every change: the pickers read their lists again)
    const next = { ...cur, sources, archive: { ...cur.archive } };
    setCur(next);
    setWs((s) => closeTab(s, key));
    setRecents((r) => r.filter((x) => x !== `res:${key}`));
    persist(next);
    setVersion((v) => v + 1);
  };

  const runPlaytest = (o: Open) => {
    try {
      const bytes = writeLib(o.archive);
      onPlaytest({ id: `playtest-${o.id}`, name: `${o.name} (playtest)`, data: bytes.buffer as ArrayBuffer, names: storyNames(o.notes) });
      setNotes(notePlaytest);
    } catch (e) {
      alert(`Cannot build the game: ${(e as Error).message}`);
    }
  };

  /** Playtest a copy of the project that starts on a map's tile (format/wizards.ts playFromHere). */
  const runHere = (o: Open, at: { map: string; x: number; y: number }): string => {
    const r = playFromHere({ archive: o.archive, texts: fullTexts(o.archive, {}, o.sources) }, at.map, at.x, at.y);
    const bytes = writeLib(r.archive);
    onPlaytest({ id: `playtest-${o.id}`, name: `${o.name} (playtest from here)`, data: bytes.buffer as ArrayBuffer, names: storyNames(o.notes) });
    setNotes(notePlaytest);
    return r.note;
  };

  /** "Playtest from here": apply the scripts' text, check, and play from the tile (the project itself is not changed). */
  const playtestAt = (map: string, x: number, y: number): string | null => {
    if (!cur) return null;
    const { next, failed } = applyDrafts(cur);
    const found = [...failed, ...checkProject(next.archive, next.sources, next.notes)];
    if (found.some((p) => p.level === "error")) {
      pendingHere.current = { map, x, y };
      setChecking({ action: "playtest", problems: found });
      return null;
    }
    return runHere(next, { map, x, y });
  };

  /** Store what a wizard made (Wizards.tsx), open it, and arm a World view tool if asked. */
  const applyWizard = (r: WizardResult, arm?: { map: string; intent: WorldIntent }) => {
    for (const c of r.changes) write(c.key, c.data, c.source, false);
    if (r.notes) setNotes(r.notes);
    const gs = r.changes.map((c) => parseKey(c.key)).filter((k): k is NonNullable<typeof k> => !!k).map(groupOf);
    if (gs.length) setGroups((g) => new Set([...g, ...gs]));
    if (r.open) openResource(r.open.key, { mode: r.open.mode, line: r.open.line });
    if (arm) requestWorld(arm.map, arm.intent);
    setToast(r.message);
  };

  /** Open a wizard where the author is: the map in view (or the last one viewed), who is selected on it. */
  const openWizard = (kind: WizardKind, init?: WizardInit) => {
    const here = cur
      ? wizardContext({
          active: ws.active === HOME_TAB ? null : ws.active,
          lastMap: lastMap.current,
          mapsOf: (k) => world?.scripts.get(k)?.maps,
          exists: (k) => !!entryOf(cur.archive, k),
        })
      : {};
    setWizard({ kind, init: { ...here, ...init } });
  };
  const resumeGuide = () => setNotes(startGuide);

  /**
   * Playtest or export: apply the scripts' unapplied text, check the project,
   * and go ahead unless something would break the game (then show it first).
   */
  const guarded = (action: "playtest" | "export") => {
    if (!cur) return;
    const { next, failed } = applyDrafts(cur);
    const found = [...failed, ...checkProject(next.archive, next.sources, next.notes)];
    if (found.some((p) => p.level === "error")) {
      setChecking({ action, problems: found });
      return;
    }
    if (action === "playtest") runPlaytest(next);
    else setExporting(true);
  };
  const playtest = () => guarded("playtest");
  // (the dialog checks now: the list in the bar may be a moment behind the last change)
  const showProblems = () => setChecking({ action: null, problems: cur ? checkProject(cur.archive, cur.sources, cur.notes) : problems });

  /** Open the resource a problem is in (a script at its line). */
  const goToProblem = (p: Problem) => {
    setChecking(null);
    if (p.key && p.tile && p.key.startsWith("2-")) {
      // a tile of a map: the World view shows it
      openResource(p.key, { mode: "map.world" });
      requestWorld(p.key, { select: p.tile });
    } else if (p.key) openResource(p.key, { line: p.line });
  };

  /** The project home's story flags card. */
  const showFlags = () => {
    openResource(HOME_TAB);
    requestAnimationFrame(() => {
      const el = root.current?.querySelector<HTMLElement>("#story-flags");
      el?.scrollIntoView({ block: "start", behavior: "smooth" });
      el?.querySelector<HTMLElement>("input")?.focus({ preventScroll: true });
    });
  };

  const showGroup = (g: GroupId) => {
    setGroups((s) => new Set([...s, g]));
    if (compact) setDrawer(true);
    requestAnimationFrame(() => {
      const el = root.current?.querySelector<HTMLElement>(`[data-group="${g}"]`);
      el?.scrollIntoView({ block: "start" });
      el?.querySelector<HTMLElement>(".group-head")?.focus();
    });
  };

  /** Close the project (its changes saved) for the projects; `follow`: the address follows (not when it already changed). */
  const backToProjects = (follow: unknown = true) => {
    if (!cur) return;
    const { next, failed } = applyDrafts(cur);
    if (failed.length && !confirm(`${failed.map((f) => `${f.where}: ${f.message}`).join("\n")}\n\nLeave anyway? These changes will be lost.`)) {
      goToProblem(failed[0]);
      // (the address stays the project's)
      onProject?.(cur.id);
      return;
    }
    const leave = () => {
      resetDrafts();
      unsaved.current = null;
      setCur(null);
      if (follow !== false) onProject?.(null);
    };
    // (nothing changed: nothing to store, and another tab's work is not written over)
    if (!unsaved.current) return leave();
    void persist(next, true).then((ok) => {
      if (ok || confirm("This project could not be saved in this browser (its storage may be full).\n\nLeave anyway? The changes since it was last saved will be lost. To keep them, stay and use Export.")) leave();
      else onProject?.(cur.id);
    });
  };

  // The address names the project to show (/editor/<id>), or the projects
  // (/editor): a reload, or the browser's Back and Forward, open or close it.
  const curId = cur?.id ?? null;
  const following = useRef<string | null>(null);
  useEffect(() => {
    if (project === undefined || loading) return;
    if (project === curId) {
      following.current = null;
      return;
    }
    if (curId && newAddress.current === curId) {
      newAddress.current = null;
      onProject?.(curId);
      return;
    }
    if (curId) {
      // (what is typed in a field counts: leave it, and close the project with it stored)
      const t = window.setTimeout(() => {
        commitField(root.current, false);
        latest.current.backToProjects(false);
      }, 0);
      return () => clearTimeout(t);
    }
    if (!project || following.current === project) return;
    following.current = project;
    void getProject(project).then(
      (p) => {
        if (following.current !== project) return;
        if (p) openStored(p);
        else onProject?.(null);
      },
      () => onProject?.(null),
    );
    // (it acts when the address or the open project change)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, curId, loading]);

  // --- the palette's commands ----------------------------------------------------

  // (the makers most asked for first: a map, a script, a person's sprite)
  const featured = ["map", "script", "gfx:8-2"];
  const makers = [...CREATE_OPTIONS].sort((a, b) => (featured.indexOf(a.what) + 1 || 99) - (featured.indexOf(b.what) + 1 || 99));
  const commands: PaletteCommand[] = cur
    ? [
        { id: "home", label: "Go to project home", detail: "the first tab", keywords: "start overview", run: () => openResource(HOME_TAB) },
        { id: "playtest", label: "Playtest", detail: "Ctrl+Enter", keywords: "run play test", run: playtest },
        { id: "check", label: "Check the project", detail: problemSummary(problems), keywords: "problems errors warnings", run: showProblems },
        { id: "export", label: "Export…", detail: ".gam or .lib", keywords: "download save file", run: () => guarded("export") },
        ...WIZARDS.map((w) => ({
          id: w.what,
          label: `New ${w.label.charAt(0).toLowerCase()}${w.label.slice(1)}`,
          detail: w.blurb,
          keywords: `new add create make wizard ${w.kind} ${w.label} ${w.keywords}`,
          run: () => openWizard(w.kind),
        })),
        { id: "flags", label: "Story flags and variables", detail: "name them", keywords: "flag variable names notes events switches", run: showFlags },
        { id: "guide", label: "Guide me: make a first game", detail: "step by step", keywords: "tour tutorial guide help start", run: resumeGuide },
        ...makers.map((o) => ({
          id: `new:${o.what}`,
          label: `New ${o.what === "gfx:8-2" ? "person sprite" : o.label.charAt(0).toLowerCase() + o.label.slice(1)}`,
          detail: o.what === "gfx:8-2" ? "a person's walk sprite" : "make",
          keywords: `new add create make ${o.label} ${o.group}`,
          run: () => create(o.what),
        })),
        { id: "save", label: "Save now", detail: "Ctrl+S", run: () => void persist(cur, true) },
        { id: "close", label: "Close tab", detail: "Ctrl+W · Alt+W", run: () => close(ws.active) },
        {
          id: "filter",
          label: "Filter the sidebar",
          detail: "Ctrl+K",
          run: () => {
            if (compactRef.current) setDrawer(true);
            requestAnimationFrame(() => document.getElementById("res-filter")?.focus());
          },
        },
        { id: "help", label: "Help and keyboard shortcuts", detail: "?", keywords: "getting started guide", run: () => setHelp(true) },
        { id: "projects", label: "Back to projects", detail: "all your projects", keywords: "close project", run: backToProjects },
      ]
    : [];
  const resourceItems = useMemo(
    () =>
      cur
        ? cur.archive.entries.map((e) => {
            const item = resourceItem(e);
            const named = labels.get(keyOf(e));
            return named ? { ...item, label: named, keywords: `${item.keywords} ${item.label}` } : item;
          })
        : [],
    [cur?.archive, labels],
  );

  // --- keyboard shortcuts for the whole editor ------------------------------------------

  const latest = useRef({ cur, persist, playtest, backToProjects });
  latest.current = { cur, persist, playtest, backToProjects };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const { cur: o } = latest.current;
      if (!o || !root.current || root.current.offsetParent === null) return;
      if (document.querySelector("dialog[open]")) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && k === "s") {
        // (a script view handles it itself: it applies the script, which saves)
        if (e.defaultPrevented) return;
        e.preventDefault();
        commitField(root.current);
        void latest.current.persist(latest.current.cur ?? o, true);
      } else if (mod && e.key === "Enter") {
        e.preventDefault();
        commitField(root.current);
        latest.current.playtest();
      } else if (mod && k === "p") {
        e.preventDefault();
        setPalette(e.shiftKey ? ">" : "");
      } else if ((mod && !e.shiftKey && k === "w") || (e.altKey && !mod && (k === "w" || e.code === "KeyW"))) {
        e.preventDefault();
        commitField(root.current, false);
        setWs((s) => closeTab(s, s.active));
      } else if ((e.ctrlKey && e.key === "Tab") || (e.altKey && !mod && (e.code === "BracketRight" || e.code === "BracketLeft"))) {
        e.preventDefault();
        const back = e.key === "Tab" ? e.shiftKey : e.code === "BracketLeft";
        commitField(root.current, false);
        setWs((s) => cycleTab(s, back ? -1 : 1));
      } else if ((mod && k === "k") || (e.key === "/" && !typing(e))) {
        e.preventDefault();
        if (compactRef.current) setDrawer(true);
        requestAnimationFrame(() => document.getElementById("res-filter")?.focus());
      } else if (e.key === "?" && !typing(e)) {
        e.preventDefault();
        setHelp(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // closing the page with work not saved yet: save it, and ask
  useEffect(() => {
    const onLeave = (e: BeforeUnloadEvent) => {
      commitField(root.current);
      const { cur: o } = latest.current;
      const pending = unsaved.current !== null;
      if (o && pending) void latest.current.persist(o, true, true);
      if (pending || Object.keys(drafts.current).length) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", onLeave);
    return () => window.removeEventListener("beforeunload", onLeave);
  }, []);

  // the workspace fills the window below the site's bar
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const fit = () => {
      if (el.offsetParent !== null) el.style.setProperty("--e-top", `${Math.round(el.getBoundingClientRect().top + window.scrollY)}px`);
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [cur?.id]);

  if (loading)
    return (
      <div className="e-loading">
        <LoadingScreen kicker="BBK Maker" title={loading.title} steps={loading.steps} current={loading.current} />
      </div>
    );
  if (!cur) return <ProjectsPage projects={projects} onStart={start} onOpenFile={openFile} onOpen={openStored} onDelete={(p) => void removeProject(p)} />;

  const errors = problems.filter((p) => p.level === "error").length;
  const activeKey = ws.active === HOME_TAB ? null : ws.active;

  /** What a resource's view gets from the editor (see views.tsx). */
  const servicesFor = (key: string): EditorServices => ({
    key,
    version: seen,
    source: cur.sources[key],
    draft: drafts.current[key],
    setDraft: callbacksFor(key).draft,
    goto: goto && goto.key === key ? goto : undefined,
    problems: problems.filter((p) => p.key === key),
    pin: () => pin(key),
    allProblems: problems,
    openResource,
    writeResource: (k, data, source) => write(k, data, source, false),
    scriptText: (k) => {
      if (drafts.current[k] !== undefined) return drafts.current[k];
      const e = entryOf(cur.archive, k);
      return e && e.resType === 1 ? scriptSource(e.data, cur.sources[k]) : undefined;
    },
    notes: cur.notes,
    setNotes,
    playtest,
    showProblems,
    playtestAt,
    wizard: (kind, init) => openWizard(kind as WizardKind, init),
  });

  return (
    // (the notes reach the pickers deep in the views: names for sprites and pictures)
    <NotesContext.Provider value={cur.notes}>
    <LabelsContext.Provider value={labels}>
    <div className={`editor${compact ? " compact" : ""}`} ref={root}>
      {compact ? (
        <CompactBar
          name={cur.name}
          onName={(name) => {
            const next = { ...cur, name };
            setCur(next);
            persist(next);
          }}
          status={status}
          problems={problems.length}
          errors={errors}
          drawer={drawer}
          drawerButton={drawerButton}
          onDrawer={() => setDrawer((d) => !d)}
          onPlaytest={playtest}
          onGoto={() => setPalette("")}
          onCheck={showProblems}
          onExport={() => guarded("export")}
          onHelp={() => setHelp(true)}
          onProjects={backToProjects}
        />
      ) : (
      <div className="editor-bar">
        <button className="ghost" onClick={backToProjects}>
          ← Projects
        </button>
        <input
          className="proj-name"
          value={cur.name}
          aria-label="Project name"
          onChange={(e) => {
            const next = { ...cur, name: e.target.value };
            setCur(next);
            persist(next);
          }}
        />
        <span className={`save-status small ${status?.kind ?? ""}`} role="status" title="Projects are saved in this browser as you work (Ctrl+S saves now)">
          {status?.text ?? ""}
        </span>
        <div className="spacer" />
        <button className="ghost goto-btn" onClick={() => setPalette("")} title="Go to a resource or run a command (Ctrl+P)" aria-haspopup="dialog">
          Go to… <kbd>Ctrl+P</kbd>
        </button>
        <button
          className={`ghost check-btn ${errors ? "has-errors" : problems.length ? "has-warnings" : "clean"}`}
          onClick={showProblems}
          title={`Check the project for problems: ${problemSummary(problems).toLowerCase()}`}
        >
          {problems.length ? "⚠" : "✓"} Check{problems.length > 0 && <span className="count">{problems.length}</span>}
        </button>
        <button className="ghost" onClick={() => guarded("export")} title="Download the game as a .gam or a .lib">
          Export…
        </button>
        <button onClick={playtest} title="Check and run this project (Ctrl+Enter)" data-prefetch="player">
          ▶ Playtest
        </button>
        <button className="ghost help-btn" onClick={() => setHelp(true)} title="Getting started and keyboard shortcuts (?)" aria-label="Help">
          ?
        </button>
      </div>
      )}
      {exporting && <ExportDialog name={cur.name} lib={() => writeLib(cur.archive)} onClose={() => setExporting(false)} />}
      {checking && (
        <ProblemsDialog
          problems={checking.problems}
          action={checking.action}
          onGo={goToProblem}
          onClose={() => {
            pendingHere.current = null;
            setChecking(null);
          }}
          onProceed={() => {
            const a = checking.action;
            setChecking(null);
            const here = pendingHere.current;
            pendingHere.current = null;
            if (a === "playtest" && here) {
              try {
                setToast(runHere(cur, here));
              } catch (err) {
                setToast(`Cannot play from there: ${(err as Error).message}`);
              }
            } else if (a === "playtest") runPlaytest(cur);
            else if (a === "export") setExporting(true);
          }}
        />
      )}
      {help && <HelpDialog onClose={() => setHelp(false)} />}
      {wizard && <WizardDialog kind={wizard.kind} init={wizard.init} archive={cur.archive} texts={allTexts} notes={cur.notes} onApply={applyWizard} onClose={() => setWizard(null)} />}
      {toast && <WizardToast text={toast} onClose={() => setToast(null)} />}
      {readGuide(cur.notes)?.closed === false && (
        <GuidePanel
          archive={cur.archive}
          texts={allTexts}
          version={version}
          notes={cur.notes}
          setNotes={setNotes}
          onOpen={openResource}
          onArm={requestWorld}
          onPlaytest={playtest}
          onWizard={openWizard}
        />
      )}
      {palette !== null && (
        <Palette
          resources={resourceItems}
          commands={commands}
          recents={recents}
          initial={palette}
          onOpenResource={(key) => openResource(key)}
          onUsed={(id) => setRecents((r) => pushRecent(r, id))}
          onClose={() => setPalette(null)}
        />
      )}
      <div className="editor-main">
        <SideDrawer compact={compact} open={drawer} onClose={closeDrawer}>
        <Sidebar
          archive={cur.archive}
          labels={labels}
          world={world}
          notes={cur.notes}
          active={activeKey}
          onOpen={(key, pinIt) => {
            openResource(key, { preview: !pinIt });
            if (compact) {
              setDrawer(false);
              requestAnimationFrame(() => document.getElementById(tabId(key))?.focus());
            }
          }}
          onCreate={(what) => {
            setDrawer(false);
            create(what);
          }}
          dirty={dirty}
          marks={marks}
          open={groups}
          onToggle={(g, on) => setGroups((s) => (on ? new Set([...s, g]) : new Set([...s].filter((x) => x !== g))))}
        />
        </SideDrawer>
        <div className="e-work">
          <TabStrip
            archive={cur.archive}
            labels={labels}
            projectName={cur.name}
            tabs={ws.tabs}
            active={ws.active}
            dirty={dirty}
            marks={marks}
            onActivate={(key) => setWs((s) => ({ ...s, active: key }))}
            onPin={pin}
            onClose={close}
          />
          <div className="e-panels">
            {ws.tabs.map((t) => (
              <TabPanel key={t.key} id={panelId(t.key)} labelledBy={tabId(t.key)} active={t.key === ws.active}>
                {() => {
                  if (t.key === HOME_TAB)
                    return (
                      <ProjectHome
                        projectId={cur.id}
                        archive={cur.archive}
                        sources={cur.sources}
                        name={cur.name}
                        onName={(name) => {
                          // (the title screen's picture follows the name it shows, while it is the editor's)
                          const title = sysGbkDecode(cur.archive.titleBytes);
                          const logo = logoAfterRename(cur.archive, { title, name: cur.name }, { title, name });
                          const next = { ...cur, name };
                          setCur(next);
                          persist(next);
                          if (logo) write(LOGO_KEY, logo.data, undefined, false);
                        }}
                        onTitle={(titleBytes) => {
                          const before = sysGbkDecode(cur.archive.titleBytes);
                          const logo = logoAfterRename(cur.archive, { title: before, name: cur.name }, { title: sysGbkDecode(titleBytes), name: cur.name });
                          const next = { ...cur, archive: { ...cur.archive, titleBytes } };
                          setCur(next);
                          persist(next);
                          if (logo) write(LOGO_KEY, logo.data, undefined, false);
                        }}
                        titleScreen={
                          <TitleScreenCard
                            archive={cur.archive}
                            name={cur.name}
                            title={sysGbkDecode(cur.archive.titleBytes)}
                            onLogo={(text) => write(LOGO_KEY, logoEntry(text).data, undefined, false)}
                            onOpen={(key) => openResource(key, {})}
                          />
                        }
                        problems={problems}
                        onOpen={(key, line) => openResource(key, { line })}
                        onGroup={showGroup}
                        onCreate={create}
                        onPlaytest={playtest}
                        onExport={() => guarded("export")}
                        onCheck={showProblems}
                        onProblem={goToProblem}
                        onHelp={() => setHelp(true)}
                        onPalette={() => setPalette("")}
                        quick={<HomeQuickActions notes={cur.notes} onWizard={openWizard} onGuide={resumeGuide} />}
                        after={<StoryFlags archive={cur.archive} texts={allTexts} notes={cur.notes} setNotes={setNotes} onOpen={(key, line) => openResource(key, { line })} />}
                        onGuide={resumeGuide}
                      />
                    );
                  const entry = entryOf(cur.archive, t.key);
                  if (!entry) return <p className="muted e-gone">This resource no longer exists.</p>;
                  const cb = callbacksFor(t.key);
                  return (
                    <ResourceView
                      key={`${t.key}:${revs[t.key] ?? 0}`}
                      archive={cur.archive}
                      entry={entry}
                      mode={t.mode}
                      onMode={(mode) => setWs((s) => setTabMode(s, t.key, mode))}
                      onChange={cb.change}
                      services={servicesFor(t.key)}
                      actions={{ duplicate: () => duplicate(entry), renumber: (n) => renumber(entry, n), previewRenumber: (n) => previewRenumber(entry, n), remove: () => remove(entry) }}
                    />
                  );
                }}
              </TabPanel>
            ))}
          </div>
        </div>
      </div>
    </div>
    </LabelsContext.Provider>
    </NotesContext.Provider>
  );
}
