// The site's text in English and Simplified Chinese: the top bar, the front
// page, the footer, the browser tab titles and page descriptions, the
// page-not-found page and the editor's small-screen note. (The Guide and About pages have
// theirs in InfoPages.tsx, the Games page in gamesText.ts, the Fulu pages in
// FuluPage.tsx and FuluProgressPage.tsx; the editor is still English only.)
import type { SiteLang } from "./siteLang";
import { FULU_SUMMARY } from "./fuluSummary";
import { mapTiles, SPEEDS } from "./playerOptions";

const TOP_SPEED = Math.max(...SPEEDS);

// How many of the 4988 game collection's programs run on Fulu (from its progress list).
const FULU = FULU_SUMMARY;
const FULU_RUN = FULU.plays + FULU.ends;
const FULU_ALL = FULU_RUN === FULU.total;

/** The site's pages (as in router.tsx). */
type Page = "home" | "games" | "guide" | "fulu" | "fulu-progress" | "about" | "editor" | "play" | "notfound";

const en = {
  nav: { home: "Home", games: "Games", guide: "Guide", fulu: "Fulu", "fulu-progress": "Progress", about: "About", editor: "BBK Maker", play: "", notfound: "" } as Record<Page, string>,
  navPlay: "▶ Play",
  navPlayTitle: "Play the demo, The Silent Bell",
  navContinue: "▶ Continue",
  navContinueTitle: (name: string) => `Continue ${name}, the game you played last`,
  menu: "Menu",
  navLabel: "Site",
  skip: "Skip to content",
  switchTo: "中文",
  switchTitle: "切换到简体中文",
  titles: {
    home: "BUBU: BUBU's Unofficial BBK Universe",
    games: "Games · BUBU",
    guide: "Guide · BUBU",
    fulu: "Fulu: the 4988's OS, rewritten · BUBU",
    "fulu-progress": "Fulu progress report · BUBU",
    about: "About · BUBU",
    editor: "BBK Maker · BUBU",
    play: "Playing · BUBU",
    notfound: "Page not found · BUBU",
  } as Record<Page, string>,
  /** Each page's description, for search engines and link previews. */
  descriptions: {
    home: "BUBU's Unofficial BBK Universe: play BBK electronic-dictionary games in your browser. FMJ React, the RPG engine behind 伏魔记 rebuilt for the web; the Longman 4988's own games on Fulu, no firmware needed; and BBK Maker to make your own.",
    games: "Your games: the two free demos and the .lib and .gam games you add, each played on the engine you choose. Nothing leaves your browser.",
    guide: "How to play: add a game, pick an engine, play with a keyboard or a phone, type Chinese, and keep your saves.",
    fulu: `Fulu (符箓) is a new operating system for the Longman 4988 pocket dictionary, so its games play in your browser without BBK's firmware: ${FULU_ALL ? "all" : `${FULU_RUN} of the`} ${FULU.total} programs of its game collection.`,
    "fulu-progress": "Fulu's progress report: every program of the 4988 game collection, how it was checked, what is left and every known problem.",
    about: "About BUBU (BUBU's Unofficial BBK Universe), a fan project: FMJ React, an open-source web port of the BBK pocket RPG engine; Fulu, a new OS for the Longman 4988; the 4988 emulated; and BBK Maker, a game editor.",
    editor: "BBK Maker: make your own pocket RPG in the browser: maps, story scripts, sprites and spells, then export a .lib or a .gam.",
    play: "A game played in your browser on BUBU.",
    notfound: "This page does not exist.",
  } as Record<Page, string>,

  /** The headline: two lines, the second in the accent colour. */
  heroLines: ["The dictionary's games,", "back on screen."],
  /** The live demo's frame: what it shows, and what a press does. */
  monitor: { live: "Auto demo", title: "Lantern Path", play: "▶ Play it", playLabel: "Play Lantern Path", screen: "The Lantern Path demo playing itself", size: "160 × 96 px" },
  scrollHint: "Scroll",
  wordmark: "BUBU",
  heroLead: ["", "伏魔记", " and the other RPGs of BBK's pocket dictionaries, playing in your browser. No handheld, no firmware, nothing to install."],
  uploadCta: "Open a game file",
  tryBell: "Try The Silent Bell",
  upload: {
    title: "Got a game file? Drop it in.",
    text: ["A ", "伏魔记", " archive or any other BBK RPG (.lib), or a program for the Longman 4988 (.gam). It opens right here and never leaves your browser."],
    button: "Choose a game file",
    drop: "Or drop it on this box",
    hint: "*.lib or *.gam · HZK16 and ASC16 fonts too, if you have them",
    busy: "Opening…",
  },

  startTitle: "No game at hand? Try ours.",
  startSub: "Two free games, made in BBK Maker.",
  bellMeta: "20 minutes · 2 heroes · 4 bosses",
  bellText: "Bellhaven's bell fell silent. Find out why.",
  lanternMeta: "3 minutes · a first taste",
  lanternText: "The hamlet's lantern went dark. Light it again.",
  play: "▶ Play",

  betterTitle: "Better than the handheld.",
  betterSub: "Same games. Same rules. Seen anew.",
  better: [
    { img: "/home/hd.webp", title: "Sharp as print.", text: "Text redrawn at your screen's full resolution. 黑体, 宋体 or 楷体.", alt: "The Silent Bell with HD text" },
    { img: "/home/lcd.webp", title: "Every pixel, a real LCD cell.", text: "Fine gaps. A soft shadow. The screen you remember.", alt: "The Silent Bell with the LCD effect" },
    { img: "/home/wide.webp", title: "See more of the world.", text: `Up to ${mapTiles("widest")} tiles, not ${mapTiles("normal")}.`, alt: "The Silent Bell in the widest map view" },
    { img: "/home/more.webp", title: "More words. Fewer pages.", text: "Fonts drawn for 12 and 10 pixels. Four or five lines where there were two.", alt: "Four lines of dialogue in one box" },
    { img: "/home/faithful.webp", title: "True to the original.", text: "Battles, items and scripts, checked against the device's own engine.", alt: "The game menu" },
  ],

  doTitle: "Yours to play. And to make.",
  doPlay: { title: "Play", text: `Your games. Three save slots each. Up to ${TOP_SPEED}× speed.`, link: "Your games →" },
  doMake: { title: "Make", text: ["Maps, scripts, sprites, spells. Export a ", ".lib", " or a .gam."], link: "Open BBK Maker →" },
  do4988: {
    title: "4988 games",
    text: `${FULU_ALL ? "All" : `${FULU_RUN} of the`} ${FULU.total} programs of the Longman 4988's game collection, on Fulu. No firmware needed.`,
    link: "About Fulu →",
  },
  doPrivate: { title: "Private", text: "Games, saves and projects stay in your browser. Nothing is uploaded.", link: "About →" },

  notFound: {
    eyebrow: "Page not found",
    title: "No entry for this address",
    text: ["There is no page at ", ". It may have moved, or the link has a typo."],
    /** On the little screen: the dictionary's own "no such word". */
    screen: "NO ENTRY",
    home: "Go to the home page",
    games: "Your games",
    play: "Or play The Silent Bell →",
  },
  /** A /play address for a game this browser does not have. */
  gameMissing: {
    pageTitle: "Game not found · BUBU",
    eyebrow: "Game not found",
    title: "This game isn't in this browser",
    text: "A game lives in the browser it was added in. This one was removed, or the link came from another browser or device. Add the game on the Games page to play it here.",
    screen: "NO GAME",
    games: "Go to your games",
    play: "Or play The Silent Bell →",
  },
  /** A part of the site (BBK Maker, a player, a page) loading, and one that could not be loaded (parts.tsx). */
  part: {
    loading: "Loading…",
    step: "Fetching this part of the site",
    progress: "Loading",
  },
  partFailed: {
    eyebrow: "Could not load",
    title: "This part of BUBU didn't load",
    text: "The connection may have dropped, or the site was updated since this page was opened. Reload the page to try again.",
    screen: "NO SIGNAL",
    reload: "Reload",
    home: "Go to the home page",
  },
  smallScreen: {
    title: "BBK Maker works best on a computer",
    text: "It works on a phone too: ☰ opens the project's maps, scripts and characters, and two fingers move and zoom a map. On a computer or a tablet you see the map, its tools and the steps side by side.",
    note: "Your phone is great for playing: games, saves and the built-in demos all work here.",
    back: "Back to the games",
    anyway: "Open BBK Maker",
  },

  footerTagline: "A fan project, not affiliated with BBK (步步高).",
  footerLabel: "Footer",
  /** The footer's columns. */
  footerCols: { play: "Play", learn: "Learn", make: "Make", project: "Project" },
  footerPlay: "Play the demo",
  footerSource: "Source on GitHub",
  footerIssue: "Report a problem",
  guide: {
    keysHead: ["Action", "Keyboard", "Phone keypad"],
    /** action, keyboard, phone keypad */
    keys: [
      ["Move / select", "Arrow keys · WASD", "D-pad"],
      ["Confirm", "Enter · J · Z", "A (OK)"],
      ["Back / menu", "Esc · Space · Backspace · K · X", "B (Back)"],
      ["Page up / down", "[ ] · Q E · PgUp PgDn", "PgUp / PgDn"],
    ],
  },

  footerCredit: [
    "Engine ported from ",
    " (GPL-2.0) with fixes from the baye-fmj-app fork, and checked against ",
    ", a reconstruction of the original engine. Game content belongs to its respective owners.",
  ],
};

export type SiteText = typeof en;

const zh: SiteText = {
  nav: { home: "首页", games: "游戏", guide: "指南", fulu: "符箓", "fulu-progress": "进展", about: "关于", editor: "BBK Maker", play: "", notfound: "" },
  navPlay: "▶ 开始玩",
  navPlayTitle: "玩演示游戏 The Silent Bell",
  navContinue: "▶ 继续玩",
  navContinueTitle: (name: string) => `继续玩上次玩的 ${name}`,
  menu: "菜单",
  navLabel: "网站",
  skip: "跳到正文",
  switchTo: "EN",
  switchTitle: "Switch to English",
  titles: {
    home: "步步 BUBU：步步的步步高游戏世界",
    games: "游戏 · BUBU",
    guide: "指南 · BUBU",
    fulu: "符箓：重写的 4988 系统 · BUBU",
    "fulu-progress": "符箓进展报告 · BUBU",
    about: "关于 · BUBU",
    editor: "BBK Maker · BUBU",
    play: "游戏中 · BUBU",
    notfound: "找不到页面 · BUBU",
  },
  descriptions: {
    home: "步步的步步高游戏世界：在浏览器里玩步步高电子词典游戏。FMJ React 是《伏魔记》RPG 引擎的网页重制；朗文 4988 自己的游戏在符箓上运行，不需要固件；还能用 BBK Maker 制作你自己的游戏。",
    games: "你的游戏：两款免费演示，以及你添加的 .lib 和 .gam 游戏，每款都用你选择的引擎来玩。文件不会离开你的浏览器。",
    guide: "怎么玩：添加游戏、选择引擎、用键盘或手机游玩、输入中文、保存进度。",
    fulu: `符箓是为朗文 4988 电子词典重新编写的操作系统，让它的游戏不需要步步高的固件就能在浏览器里运行：游戏合集的 ${FULU.total} 个程序${FULU_ALL ? "全部" : `中有 ${FULU_RUN} 个`}能玩。`,
    "fulu-progress": "符箓进展报告：4988 游戏合集的每个程序、它们是怎么检查的、还剩什么，以及所有已知问题。",
    about: "关于步步 BUBU（步步的步步高游戏世界），一个爱好者项目：FMJ React 是步步高掌上 RPG 引擎的开源网页版；符箓是为朗文 4988 编写的新操作系统；还有模拟的 4988 和游戏编辑器 BBK Maker。",
    editor: "BBK Maker：在浏览器里制作你自己的掌上 RPG：地图、剧情脚本、角色和法术，然后导出 .lib 或 .gam。",
    play: "在 BUBU 上用浏览器玩的游戏。",
    notfound: "这个页面不存在。",
  },

  heroLines: ["电子词典里的游戏，", "又亮起来了。"],
  monitor: { live: "自动演示", title: "Lantern Path", play: "▶ 试玩", playLabel: "试玩 Lantern Path", screen: "Lantern Path 正在自动演示", size: "160 × 96 像素" },
  scrollHint: "向下滚动",
  wordmark: "BUBU",
  heroLead: ["", "《伏魔记》", "和步步高电子词典上的其他 RPG，打开浏览器就能玩。不用掌机，不用固件，什么都不用装。"],
  uploadCta: "打开游戏文件",
  tryBell: "试玩 The Silent Bell",
  upload: {
    title: "有游戏文件？放进来。",
    text: ["", "《伏魔记》", "或其他步步高 RPG 的 .lib 文件，或者朗文 4988 的 .gam 程序，都可以。直接在这里打开，文件不会离开你的浏览器。"],
    button: "选择游戏文件",
    drop: "或者拖到这个框里",
    hint: "*.lib 或 *.gam · 有 HZK16 和 ASC16 字库的话，也可以一起放进来",
    busy: "正在打开…",
  },

  startTitle: "手边没有游戏？先玩我们的。",
  startSub: "两款免费游戏，都是用 BBK Maker 做的。",
  bellMeta: "20 分钟 · 2 位主角 · 4 个首领",
  bellText: "钟港镇的大钟沉默了。去找出原因。",
  lanternMeta: "3 分钟 · 浅尝一下",
  lanternText: "小村的灯笼熄灭了。把它重新点亮。",
  play: "▶ 开始玩",

  betterTitle: "比掌机更好。",
  betterSub: "同样的游戏，同样的规则，全新的样子。",
  better: [
    { img: "/home/hd.webp", title: "清晰如印刷。", text: "文字按屏幕的实际分辨率重新绘制。黑体、宋体、楷体任选。", alt: "使用高清文字的 The Silent Bell" },
    { img: "/home/lcd.webp", title: "每个像素，都是液晶的一格。", text: "细腻的格线，柔和的阴影。就是记忆里的那块屏幕。", alt: "使用液晶屏效果的 The Silent Bell" },
    { img: "/home/wide.webp", title: "看见更大的世界。", text: `最多 ${mapTiles("widest")} 格，而不是 ${mapTiles("normal")}。`, alt: "最宽地图视野下的 The Silent Bell" },
    { img: "/home/more.webp", title: "字更多，页更少。", text: "专为 12 和 10 像素绘制的字体。原来两行，现在四到五行。", alt: "一个对话框里放下四行对话" },
    { img: "/home/faithful.webp", title: "忠于原版。", text: "战斗、道具和脚本，都对照原版引擎校验。", alt: "游戏菜单" },
  ],

  doTitle: "能玩，也能做。",
  doPlay: { title: "游玩", text: `你的游戏。每款三个存档位。最高 ${TOP_SPEED} 倍速。`, link: "你的游戏 →" },
  doMake: { title: "制作", text: ["地图、脚本、精灵图、法术。导出 ", ".lib", " 或 .gam 文件。"], link: "打开 BBK Maker →" },
  do4988: {
    title: "4988 游戏",
    text: `朗文 4988 游戏合集的 ${FULU.total} 个程序${FULU_ALL ? "全部" : `中有 ${FULU_RUN} 个`}能在符箓上玩。不需要固件。`,
    link: "了解符箓 →",
  },
  doPrivate: { title: "隐私", text: "游戏、存档和项目都留在你的浏览器里，不上传任何东西。", link: "关于 →" },

  notFound: {
    eyebrow: "找不到页面",
    title: "查无此页",
    text: ["本站没有 ", " 这个页面。可能已经搬走了，也可能是链接打错了。"],
    screen: "查无此词",
    home: "回到首页",
    games: "你的游戏",
    play: "或者玩 The Silent Bell →",
  },
  gameMissing: {
    pageTitle: "找不到游戏 · BUBU",
    eyebrow: "找不到游戏",
    title: "这个浏览器里没有这款游戏",
    text: "游戏只存在添加它的那个浏览器里。这款游戏可能已被移除，或者链接来自另一个浏览器或设备。在游戏页添加它，就能在这里玩。",
    screen: "查无此游戏",
    games: "前往你的游戏",
    play: "或者玩 The Silent Bell →",
  },
  part: {
    loading: "正在加载…",
    step: "正在获取网站的这一部分",
    progress: "加载进度",
  },
  partFailed: {
    eyebrow: "加载失败",
    title: "BUBU 的这一部分没能加载",
    text: "可能是网络断了，也可能是打开这个页面之后网站更新了。重新加载页面再试一次。",
    screen: "无信号",
    reload: "重新加载",
    home: "回到首页",
  },
  smallScreen: {
    title: "BBK Maker 在电脑上最好用",
    text: "手机上也能用：☰ 打开项目的地图、脚本和角色，两根手指移动和缩放地图。在电脑或平板上，地图、工具和步骤能并排看到。",
    note: "手机很适合玩：游戏、存档和内置演示在这里都能用。",
    back: "返回游戏",
    anyway: "打开 BBK Maker",
  },

  footerTagline: "爱好者项目，与步步高公司无关。",
  footerLabel: "页脚",
  footerCols: { play: "玩", learn: "了解", make: "制作", project: "项目" },
  footerPlay: "玩演示",
  footerSource: "GitHub 源代码",
  footerIssue: "反馈问题",
  guide: {
    keysHead: ["动作", "键盘", "手机按键"],
    /** action, keyboard, phone keypad */
    keys: [
      ["移动 / 选择", "方向键 · WASD", "方向键"],
      ["确认", "Enter · J · Z", "A（确定）"],
      ["返回 / 菜单", "Esc · 空格 · Backspace · K · X", "B（返回）"],
      ["上一页 / 下一页", "[ ] · Q E · PgUp PgDn", "PgUp / PgDn"],
    ],
  },

  footerCredit: ["引擎移植自 ", "（GPL-2.0），吸收了 baye-fmj-app 分支的修复，并对照原版引擎的还原项目 ", " 校验。游戏内容版权归各自所有者。"],
};

export const SITE_TEXT: Record<SiteLang, SiteText> = { en, zh };

/** A page's name in the site's menu (a tab's: its page's, as Fulu for its progress report); "" for a page not in it. */
export function pageName(p: Page, lang: SiteLang): string {
  return SITE_TEXT[lang].nav[p === "fulu-progress" ? "fulu" : p];
}

/** The browser tab's title on a page; BBK Maker's with a project open names it first. */
export function pageTitle(p: Page, lang: SiteLang, project?: string | null): string {
  const title = SITE_TEXT[lang].titles[p];
  return p === "editor" && project?.trim() ? `${project.trim()} · ${title}` : title;
}
