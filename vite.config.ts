import { copyFileSync } from "node:fs";
import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin, type Rolldown } from "vite";

/**
 * Writes dist/404.html, a copy of the app's page: Vercel serves it with a 404
 * status for any address that is not one of the site's pages (vercel.json),
 * and the app then shows its "page not found" page.
 */
function notFoundPage(): Plugin {
  let outDir = "dist";
  return {
    name: "not-found-page",
    apply: "build",
    configResolved(c) {
      outDir = resolve(c.root, c.build.outDir);
    },
    closeBundle() {
      copyFileSync(resolve(outDir, "index.html"), resolve(outDir, "404.html"));
    },
  };
}

/**
 * The parts of the site (src/app/parts.tsx) an address shows when it is
 * opened directly (a link, a reload), by the module that starts each: the
 * page fetches their files at once, alongside its own, rather than after
 * its own have run. (A hint only: the app loads what it needs either way.)
 */
const ADDRESS_PARTS: [RegExp, string[]][] = [
  [/^\/editor(\/[^/]+(\/playtest)?)?$/, ["src/editor/ui/Editor.tsx"]],
  [/^\/play\/(bell|lantern)$/, ["src/app/Player.tsx", "src/app/demoGame.ts"]],
  [/^\/play\/(4988|[^/]+\/(fulu|original))$/, ["src/app/DevicePlayer.tsx"]],
  [/^\/play\/[^/]+$/, ["src/app/Player.tsx"]],
  [/^\/games$/, ["src/app/Library.tsx"]],
  [/^\/(guide|about)$/, ["src/app/InfoPages.tsx"]],
  [/^\/fulu(\/progress)?$/, ["src/app/FuluPage.tsx", "src/app/FuluProgressPage.tsx"]],
];

/** Adds to the page a small script that preloads the files of the parts its address shows (ADDRESS_PARTS). */
function addressPreload(): Plugin {
  return {
    name: "address-preload",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(html, { bundle }) {
        if (!bundle) return html;
        const chunks = Object.values(bundle).filter((c): c is Rolldown.OutputChunk => c.type === "chunk");
        const withImports = (file: string, into = new Set<string>()): Set<string> => {
          if (into.has(file)) return into;
          into.add(file);
          for (const f of (bundle[file] as Rolldown.OutputChunk).imports) withImports(f, into);
          return into;
        };
        // (what the page loads anyway)
        const initial = withImports(chunks.find((c) => c.isEntry)!.fileName);
        const filesOf = (module: string) => {
          const chunk = chunks.find((c) => c.moduleIds.some((id) => id.replaceAll("\\", "/").endsWith(module)));
          if (!chunk) {
            this.warn(`address-preload: no chunk holds ${module} (vite.config.ts ADDRESS_PARTS)`);
            return [];
          }
          return [...withImports(chunk.fileName)].filter((f) => !initial.has(f));
        };
        const table = ADDRESS_PARTS.map(([address, modules]) => [address.source, [...new Set(modules.flatMap(filesOf))]]);
        const script = `(function(){var t=${JSON.stringify(table)},p=location.pathname.replace(/\\/+$/,"")||"/";for(var i=0;i<t.length;i++)if(new RegExp(t[i][0]).test(p)){t[i][1].forEach(function(f){var l=document.createElement("link");l.rel="modulepreload";l.crossOrigin="";l.href="/"+f;document.head.appendChild(l)});break}})()`;
        // (before the page's own script and style sheet: an inline script after a style sheet waits for it)
        return html.replace(/(\s*)<script type="module"/, (_, space: string) => `${space}<script>${script}</script>${space}<script type="module"`);
      },
    },
  };
}

export default defineConfig({
  plugins: [react(), notFoundPage(), addressPreload()],
  build: {
    rolldownOptions: {
      output: {
        // The site is loaded in parts (src/app/parts.tsx): the entry has the
        // site's frame and the home page, and each part (BBK Maker, the
        // players, the other pages) is a chunk of its own, with what parts
        // share in chunks of their own. Named here: React (with the
        // bundler's own helpers), apart so that a new version of the site
        // does not make returning visitors fetch it again; and what several
        // parts share, in a few chunks rather than many small ones.
        codeSplitting: {
          groups: [
            { name: "vendor", test: /node_modules[\\/](react|react-dom|scheduler)[\\/]|vite[\\/]preload-helper|rolldown[\\/]runtime/, priority: 4 },
            // FMJ React, the engine (the home page's demo, the players, BBK Maker)
            { name: "engine", test: /src[\\/]engine[\\/]/, priority: 3 },
            // what draws a game's screen on the page: hi-res text, the picture effects, the fonts
            { name: "screen", test: /src[\\/]app[\\/](hiresText|smoothScale|palettes|sharpFonts|deviceFont|textChoice|slices)\.ts$/, priority: 2 },
            // the built-in demos: Lantern Path (the home page's demo too), then The Silent Bell
            { name: "lantern", test: /src[\\/](app[\\/]lanternDemo|editor[\\/]template[\\/]demo)\.ts$/, priority: 2 },
            { name: "bell", test: /src[\\/](app[\\/]demoGame|editor[\\/]template[\\/](silentBell|bellArt))\.ts$/, priority: 1 },
          ],
        },
      },
    },
    // (BBK Maker is one part, about 560 kB, loaded only when it is opened)
    chunkSizeWarningLimit: 600,
  },
  test: {
    environment: "node",
    // (helper agents' worktrees hold copies of the tests)
    exclude: ["**/node_modules/**", "**/.claude/**"],
  },
} as Parameters<typeof defineConfig>[0]);
