// The site in parts (src/app/parts.tsx): what each address loads, what is
// fetched ahead and when, and BBK Maker's style sheets kept in their order.
import { readdirSync, readFileSync } from "node:fs";
import { createElement } from "react";
import { prerender } from "react-dom/static";
import { describe, expect, it } from "vitest";
import { roomToFetch } from "../src/app/idle";
import { lazyPart, PartBoundary, PartLoadError, PARTS, playParts } from "../src/app/parts";
import { parsePath } from "../src/app/router";

describe("the site's parts", () => {
  it("each /play address loads the player it plays on", () => {
    const at = (path: string) => playParts(parsePath(path).play!);
    expect(at("/play/bell")).toEqual(["player", "demos"]);
    expect(at("/play/lantern")).toEqual(["player", "demos"]);
    expect(at("/play/some-game")).toEqual(["player"]);
    expect(at("/editor/p1/playtest")).toEqual(["player"]);
    expect(at("/play/some-game/fulu")).toEqual(["device"]);
    expect(at("/play/some-game/original")).toEqual(["device"]);
    expect(at("/play/4988")).toEqual(["device"]);
    for (const p of Object.values(PARTS)) expect(p.loaded()).toBeUndefined();
  });

  it("fetches ahead only when the connection has room", () => {
    expect(roomToFetch(undefined)).toBe(true); // (a browser that cannot tell)
    expect(roomToFetch({ effectiveType: "4g" })).toBe(true);
    expect(roomToFetch({ effectiveType: "4g", saveData: true })).toBe(false);
    for (const slow of ["slow-2g", "2g", "3g"]) expect(roomToFetch({ effectiveType: slow })).toBe(false);
  });

  it("asks again for a part that could not be loaded, once its failure was shown", async () => {
    let offline = true, asked = 0;
    const part = {
      get: async () => {
        asked++;
        if (offline) throw new PartLoadError("offline");
        return { Page: () => "the page" };
      },
      loaded: () => undefined,
    };
    const Page = lazyPart(part, (m) => m.Page);
    const show = async () => new Response((await prerender(createElement(Page), { onError: () => {} })).prelude).text();
    await expect(show()).rejects.toThrow(/offline/);
    // (the boundary that shows it: Reload, or going elsewhere and back)
    const boundary = new PartBoundary({ children: null });
    boundary.componentDidCatch();
    offline = false;
    expect(await show()).toContain("the page");
    expect(asked).toBe(2);
  });

  it("loads every one of BBK Maker's style sheets with the site's, in editorStyles.ts", () => {
    const dir = new URL("../src/editor/ui/", import.meta.url);
    const listed = [...readFileSync(new URL("editorStyles.ts", dir), "utf8").matchAll(/^import "\.\/([\w-]+\.css)";$/gm)].map((m) => m[1]);
    const sheets = readdirSync(dir).filter((f) => f.endsWith(".css"));
    expect([...listed].sort()).toEqual([...sheets].sort());
    expect(new Set(listed).size).toBe(listed.length);
  });
});
