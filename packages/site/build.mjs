import { copyFileSync, readFileSync, rmSync } from "node:fs";
import { prepare, version, origin, repo, put } from "./assets.mjs";
import { esc, guide, guides } from "./guides.mjs";
import { home, download } from "./pages.mjs";
import { icon } from "./icons.mjs";

rmSync("dist", { recursive: true, force: true });
const media = await prepare(process.argv.includes("--release"));
const mark = readFileSync("../../docs/design/concepts-v3/assets/pica.svg", "utf8");
put(
  "/pica.svg",
  mark.replace("<path", "<style>@media(prefers-color-scheme:dark){svg{fill:white}}</style><path"),
);
for (const file of ["site.css", "stages.css", "site.js", "stages.js", "search.js", "mark.webp"]) {
  copyFileSync(file, `dist/${file}`);
}
copyFileSync("node_modules/fuse.js/dist/fuse.basic.min.mjs", "dist/fuse.js");
copyFileSync("node_modules/fuse.js/LICENSE", "dist/fuse-license.txt");
const logo = mark.replace("#111315", "currentColor").replace("<svg ", '<svg aria-hidden="true" ');
let pages = 0;
for (const lang of ["zh", "en"]) {
  const t = (zh, en) => (lang === "zh" ? zh : en);
  const root = t("/", "/en/"),
    alt = t("/en/", "/");
  const get = t("下载", "Download");
  const theme = t("切换明暗主题", "Switch theme");
  const brand = `<a class="brand" href="${root}">${logo}Pica</a>`;
  const links = [
    [`${root}#workbench`, t("产品体验", "Explore")],
    [guide(lang), t("文档", "Docs")],
    [guide(lang, "changelog"), t("更新日志", "Changelog")],
  ];
  function layout(path, other, title, description, body, page) {
    pages++;
    const name = esc(`${title} · Pica`);
    const navigation = links
      .map(
        ([href, text]) =>
          `<a href="${href}" ${path === href ? 'aria-current="page"' : ""}>${text}</a>`,
      )
      .join("");
    put(
      `${path}index.html`,
      `<!doctype html>
<html lang="${t("zh-CN", "en")}"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${name}</title><meta name="description" content="${esc(description)}">
<meta property="og:title" content="${name}"><meta property="og:description" content="${esc(description)}">
${origin ? `<link rel="canonical" href="${origin}${path}"><meta property="og:image" content="${origin}/mark.webp">` : ""}
<link rel="alternate" hreflang="zh-CN" href="${t(path, other)}"><link rel="alternate" hreflang="en" href="${t(other, path)}">
<link rel="icon" href="/pica.svg"><script>try{document.documentElement.dataset.theme=localStorage.getItem('theme')||(matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light')}catch{}</script>
<link rel="stylesheet" href="/site.css">${page === "home" ? '<link rel="stylesheet" href="/stages.css"><script type="module" src="/stages.js"></script>' : ""}<script type="module" src="/site.js"></script>${page === "docs" ? '<script type="module" src="/search.js"></script>' : ""}</head>
<body class="${page}"><a class="skip" href="#main">${t("跳至正文", "Skip to content")}</a>
<header class="mast"><div class="wrap">${brand}
<nav id="primary">${navigation}</nav>
<div class="tools"><a id="language" lang="${t("en", "zh-CN")}" href="${other}">${icon("globe", 16)}${t("EN", "简中")}</a>
<button id="theme" title="${theme}" aria-label="${theme}">${icon("moon")}${icon("sun")}</button>
${page === "download" ? "" : `<a class="pill small" href="${root}download/">${get}${icon("down", 15)}</a>`}
<button id="menu" aria-label="${t("导航", "Navigation")}" aria-controls="primary" aria-expanded="false">${icon("menu")}${icon("close")}</button></div></div></header>
<main id="main">${body}</main>
<footer><div class="wrap">${brand}<span>v${version} &nbsp; · &nbsp; MIT</span><nav><a href="${guide(lang)}">${t("文档", "Docs")}</a>${repo ? `<a href="${repo}">GitHub ${icon("outside", 13)}</a>` : ""}<a href="#main" aria-label="${t("回到顶部", "Back to top")}">${icon("up")}</a></nav></div></footer></body></html>`,
    );
  }
  const title = t("开源 AI 研发工作台", "The open-source AI development workspace");
  const intro = t(
    "在 Mac 上并行开发，直接在运行中的页面对照改动。离开电脑，用 Android 手机接着审阅。",
    "Run coding agents side by side on your Mac. Check changes in a live preview and keep reviewing on Android.",
  );
  const options = { ...media, t, lang, base: root, logo };
  layout(root, alt, title, intro, home(options, intro), "home");
  layout(
    `${root}download/`,
    `${alt}download/`,
    get,
    t(
      "获取 Pica 桌面工作台和移动伴侣，核对安装要求与文件摘要。",
      "Get the desktop workspace and mobile companion. Check system requirements and file hashes.",
    ),
    download(options),
    "download",
  );
  guides(lang, t, layout, media.photos);
}
console.log(
  `Pica ${version} · ${pages} 页 · ${Object.keys(media.photos).length} 张实景 · ${Object.keys(media.files).length} 件分发文件`,
);
