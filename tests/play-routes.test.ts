// Addresses for playing (/play/…) and for a project open in BBK Maker
// (/editor/<id>): read back as written, so a reload reopens them; a game
// this browser does not have is found missing (the page then says so); and
// the device kept for each game (what a reload resumes) is one per game and OS.
import { describe, expect, it } from "vitest";
import { editorPath, exitTo, parsePath, playPath, type PlayTarget } from "../src/app/router";
import { pageName, pageTitle, SITE_TEXT } from "../src/app/siteText";
import { PLAYER_TEXT } from "../src/app/playerText";
import { byRecent, lastPlayed, topBarPlay } from "../src/app/yourGames";
import { getGame, getProject, putGame } from "../src/storage/db";
import { restoreDevice, saveDevice } from "../src/app/deviceStore";
import type { Machine } from "../src/bbk/machine";

describe("play addresses", () => {
  const targets: [PlayTarget, string][] = [
    [{ kind: "demo", demo: "bell" }, "/play/bell"],
    [{ kind: "demo", demo: "lantern" }, "/play/lantern"],
    [{ kind: "device" }, "/play/4988"],
    [{ kind: "game", id: "07c3ada8f4c19390", engine: "react" }, "/play/07c3ada8f4c19390"],
    [{ kind: "game", id: "07c3ada8f4c19390", engine: "fulu" }, "/play/07c3ada8f4c19390/fulu"],
    [{ kind: "game", id: "07c3ada8f4c19390", engine: "original" }, "/play/07c3ada8f4c19390/original"],
    [{ kind: "game", id: "a b/c", engine: "react" }, "/play/a%20b%2Fc"],
    [{ kind: "playtest", project: "pmxb16" }, "/editor/pmxb16/playtest"],
  ];

  it("writes each target as a short address and reads it back", () => {
    for (const [t, path] of targets) {
      expect(playPath(t)).toBe(path);
      const r = parsePath(path);
      expect(r.page).toBe("play");
      expect(r.play).toEqual(t);
    }
  });

  it("reads a trailing slash as the same address", () => {
    expect(parsePath("/play/bell/").play).toEqual({ kind: "demo", demo: "bell" });
  });

  it("gives BBK Maker's project its own address", () => {
    expect(editorPath("pmxb16")).toBe("/editor/pmxb16");
    expect(editorPath(null)).toBe("/editor");
    expect(parsePath("/editor/pmxb16")).toEqual({ page: "editor", project: "pmxb16" });
    expect(parsePath("/editor")).toEqual({ page: "editor" });
    expect(parsePath("/editor/pmxb16/playtest").project).toBe("pmxb16");
  });

  it("keeps the site's pages, and finds other addresses not found", () => {
    expect(parsePath("/").page).toBe("home");
    expect(parsePath("/games").page).toBe("games");
    expect(parsePath("/fulu/progress").page).toBe("fulu-progress");
    expect(parsePath("/", "#editor").page).toBe("editor");
    for (const bad of ["/play", "/play/x/y", "/play/x/fulu/z", "/play/%E0%A4%A", "/editor/x/y", "/nowhere", "/games/x"]) expect(parsePath(bad).page, bad).toBe("notfound");
  });
});

describe("leaving the player", () => {
  it("goes back to the page it was opened from, else to the Games page (a playtest: BBK Maker)", () => {
    expect(exitTo("/", "/play/bell")).toBe("home");
    expect(exitTo("/games", "/play/abc/fulu")).toBe("games");
    expect(exitTo("/fulu/progress", "/play/abc/fulu")).toBe("fulu-progress");
    expect(exitTo("/editor/pmxb16", "/editor/pmxb16/playtest")).toBe("editor");
    expect(exitTo(null, "/play/bell")).toBe("games");
    expect(exitTo(null, "/editor/pmxb16/playtest")).toBe("editor");
  });

  it("names that page on its back button, in both languages", () => {
    const en = PLAYER_TEXT.en, zh = PLAYER_TEXT.zh;
    expect(en.back(pageName("home", "en"))).toBe("← Home");
    expect(en.back(pageName("games", "en"))).toBe("← Games");
    expect(en.backTitle(pageName("editor", "en"))).toBe("Back to BBK Maker");
    expect(en.back(pageName("fulu-progress", "en"))).toBe("← Fulu");
    expect(zh.back(pageName("games", "zh"))).toBe("← 游戏");
    expect(zh.backTitle(pageName("home", "zh"))).toBe("返回首页");
    expect(zh.backTitle(pageName("editor", "zh"))).toBe("返回 BBK Maker");
    // (a page not in the menu: just "Back")
    expect(en.back(pageName("play", "en"))).toBe("← Back");
    expect(zh.backTitle(pageName("notfound", "zh"))).toBe("返回");
  });
});

describe("your games on the Games page", () => {
  const added = { id: "a", addedAt: 30 }, playedOld = { id: "b", addedAt: 1, playedAt: 10 }, playedNew = { id: "c", addedAt: 2, playedAt: 20 };

  it("come last played (or added) first", () => {
    expect(byRecent([playedOld, added, playedNew]).map((g) => g.id)).toEqual(["a", "c", "b"]);
  });

  it("offer to continue the game played last, and none before one has been played", () => {
    expect(lastPlayed([playedOld, added, playedNew])?.id).toBe("c");
    expect(lastPlayed([added])).toBeUndefined();
    expect(lastPlayed([])).toBeUndefined();
  });

  it("give the top bar's Play button the game the Continue card offers, else The Silent Bell", () => {
    // a first visit, or games only added: the demo
    expect(topBarPlay([])).toEqual({ kind: "bell" });
    expect(topBarPlay([added])).toEqual({ kind: "bell" });
    // a returning player: the game played last (as the Continue card), not the last added
    const both = [playedOld, added, playedNew];
    const top = topBarPlay(both);
    expect(top.kind === "continue" && top.game.id).toBe("c");
    expect(top.kind === "continue" && top.game).toBe(lastPlayed(both));
    // the game played last removed: the one the Continue card then offers; none played left: the demo
    const rest = topBarPlay([playedOld, added]);
    expect(rest.kind === "continue" && rest.game.id).toBe("b");
    expect(topBarPlay([added])).toEqual({ kind: "bell" });
  });

  it("label the top bar's button by what it plays, in both languages", () => {
    expect(SITE_TEXT.en.navPlay).toBe("▶ Play");
    expect(SITE_TEXT.en.navContinue).toBe("▶ Continue");
    expect(SITE_TEXT.en.navContinueTitle("My Game")).toContain("My Game");
    expect(SITE_TEXT.zh.navContinueTitle("我的游戏")).toContain("我的游戏");
  });
});

describe("the browser tab's title in BBK Maker", () => {
  it("names the open project first, and is plain on the projects list", () => {
    expect(pageTitle("editor", "en", "Moon Well")).toBe("Moon Well · BBK Maker · BUBU");
    expect(pageTitle("editor", "zh", "月井")).toBe("月井 · BBK Maker · BUBU");
    expect(pageTitle("editor", "en", null)).toBe("BBK Maker · BUBU");
    expect(pageTitle("editor", "en", "  ")).toBe("BBK Maker · BUBU");
    // (other pages keep their own title)
    expect(pageTitle("games", "en", "Moon Well")).toBe("Games · BUBU");
  });
});

describe("a game the address names", () => {
  it("is read from this browser, or found missing", async () => {
    expect(await getGame("not-here")).toBeNull();
    expect(await getProject("not-here")).toBeNull();
    await putGame({ id: "g1", name: "G", fileName: "g.lib", size: 1, addedAt: 1, data: new ArrayBuffer(1) });
    expect((await getGame("g1"))?.name).toBe("G");
  });
});

describe("the device kept for a game (resumed on a reload)", () => {
  /** A stand-in machine: its state is a number, its flash a few bytes. */
  const machine = (n: number) => {
    let state = n;
    return {
      machine: {
        saveState: () => ({ n: state }),
        loadState: (s: { n: number }) => (state = s.n),
        flash: { data: new Uint8Array([n, n, n, n]) },
        get state() {
          return state;
        },
      } as unknown as Machine & { state: number },
    };
  };

  it("keeps one per game and OS: the last one saved", async () => {
    await saveDevice("gam:x:fulu", "os", machine(1));
    await saveDevice("gam:x:fulu", "os", machine(2));
    await saveDevice("gam:y:fulu", "os", machine(7));
    const back = machine(0);
    expect(await restoreDevice("gam:x:fulu", "os", back)).toBe(true);
    expect((back.machine as unknown as { state: number }).state).toBe(2);
    expect([...back.machine.flash.data]).toEqual([2, 2, 2, 2]);
    const other = machine(0);
    expect(await restoreDevice("gam:y:fulu", "os", other)).toBe(true);
    expect((other.machine as unknown as { state: number }).state).toBe(7);
    // (a device kept on another OS does not resume)
    expect(await restoreDevice("gam:x:fulu", "another os", machine(0))).toBe(false);
  });
});
