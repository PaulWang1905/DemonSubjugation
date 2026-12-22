// Links the "Add from a link" panel understands.
import { afterEach, describe, expect, it, vi } from "vitest";
import { downloadFile, fileLink, isGameFile, listFolder } from "../src/app/remote";
import { GAMES_TEXT } from "../src/app/gamesText";
import { setSiteLang } from "../src/app/siteLang";

describe("game links", () => {
  it("turns a GitHub file page into its raw download", () => {
    expect(fileLink("https://github.com/o/r/blob/main/libs/%E4%B8%83%E5%89%91.lib")).toBe(
      "https://raw.githubusercontent.com/o/r/main/libs/%E4%B8%83%E5%89%91.lib",
    );
  });

  it("treats GitHub folders and repositories as folders", () => {
    expect(fileLink("https://github.com/o/r/tree/main/games/%E6%B8%B8%E6%88%8F")).toBeNull();
    expect(fileLink("https://github.com/o/r")).toBeNull();
  });

  it("downloads direct links to game files as they are", () => {
    expect(fileLink("https://example.com/games/fmj.lib")).toBe("https://example.com/games/fmj.lib");
    expect(fileLink("https://example.com/games/fmj.gam")).toBe("https://example.com/games/fmj.gam");
    expect(fileLink("https://example.com/games/")).toBeNull();
    expect(fileLink("not a link")).toBeNull();
  });

  it("reads a link with a lone % in it (not proper encoding) as it is written, rather than failing", () => {
    expect(fileLink("https://github.com/o/r/tree/main/100%")).toBeNull();
    expect(fileLink("https://github.com/o/r/blob/main/100%.gam")).toBe("https://raw.githubusercontent.com/o/r/main/100%25.gam");
    expect(fileLink("https://example.com/100%.gam")).toBe("https://example.com/100%.gam");
  });

  it("knows game files and fonts by name", () => {
    expect(["a.lib", "B.LIB", "x.gam", "Y.GAM", "HZK16", "asc16.bin"].every(isGameFile)).toBe(true);
    expect(["readme.md", "传奇", "x.gam.txt"].some(isGameFile)).toBe(false);
  });
});

describe("a link that cannot be read", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    setSiteLang("en");
  });

  it("is said in the site's language, a repository not found too", async () => {
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 404 }));
    for (const lang of ["en", "zh"] as const) {
      setSiteLang(lang);
      const t = GAMES_TEXT[lang].remote;
      await expect(listFolder("https://github.com/no/such")).rejects.toThrow(t.notFound(t.theRepo));
    }
    vi.stubGlobal("fetch", async () => Promise.reject(new TypeError("Failed to fetch")));
    for (const lang of ["en", "zh"] as const) {
      setSiteLang(lang);
      const t = GAMES_TEXT[lang].remote;
      // (the connection dropped: not the browser's own words, nor GitHub said to refuse other websites)
      await expect(listFolder("https://github.com/o/r/tree/main/games")).rejects.toThrow(t.offline);
      await expect(downloadFile("https://raw.githubusercontent.com/o/r/main/a.gam")).rejects.toThrow(t.offline);
      await expect(downloadFile("https://example.com/a.gam")).rejects.toThrow(t.corsDownload);
    }
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 404 }));
    await expect(listFolder("https://github.com/no/such")).rejects.not.toThrow(/repository/);
  });
});
