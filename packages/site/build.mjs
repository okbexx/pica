import { copyFileSync, readFileSync, rmSync } from "node:fs";
import { prepare, version, origin, repo, put } from "./assets.mjs";
import { esc, guide, guides } from "./guides.mjs";
import { home, download } from "./pages.mjs";

rmSync("dist", { recursive: true, force: true });
const media = await prepare(process.argv.includes("--release"));
const mark = readFileSync("../../docs/design/concepts-v3/assets/pica.svg", "utf8");
put(
  "/pica.svg",
  mark.replace("<path", "<style>@media(prefers-color-scheme:dark){svg{fill:white}}</style><path"),
);
for (const file of ["site.css", "site.js", "search.js"]) copyFileSync(file, `dist/${file}`);
copyFileSync("node_modules/fuse.js/dist/fuse.basic.min.mjs", "dist/fuse.js");
copyFileSync("node_modules/fuse.js/LICENSE", "dist/fuse-license.txt");
for (const lang of ["zh", "en"]) {
  const t = (zh, en) => (lang === "zh" ? zh : en);
  const base = t("/", "/en/"),
    alt = t("/en/", "/");
  const docs = t("文档", "Docs"),
    get = t("下载", "Download");
  const theme = t("切换明暗主题", "Switch theme");
  function layout(path, other, title, description, body, page) {
    const name = esc(`${title} · Pica`);
    put(
      `${path}index.html`,
      `<!doctype html>
<html lang="${t("zh-CN", "en")}"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${name}</title><meta name="description" content="${esc(description)}">
<meta property="og:title" content="${name}"><meta property="og:description" content="${esc(description)}">
${origin ? `<link rel="canonical" href="${origin}${path}">${media.files.poster ? `<meta property="og:image" content="${origin}${media.files.poster.path}">` : ""}` : ""}
<link rel="alternate" hreflang="zh-CN" href="${t(path, other)}"><link rel="alternate" hreflang="en" href="${t(other, path)}">
<link rel="icon" href="/pica.svg"><script>try{document.documentElement.dataset.theme=localStorage.getItem('theme')||''}catch{}</script>
<link rel="stylesheet" href="/site.css"><script type="module" src="/site.js"></script></head>
<body class="${page}"><a class="skip" href="#main">${t("跳至正文", "Skip to content")}</a>
<header><a class="brand" href="${base}">${mark.replace("#111315", "currentColor")}Pica</a>
<nav><a href="${guide(lang)}" ${page === "docs" ? 'aria-current="true"' : ""}>${docs}</a>
${page === "home" ? "" : `<a href="${base}download/" ${page === "download" ? 'aria-current="page"' : ""}>${get}</a>`}
${repo ? `<a class="source" href="${repo}">GitHub ↗</a>` : ""}
<a id="language" lang="${t("en", "zh-CN")}" href="${other}">${t("EN", "简中")}</a>
<button id="theme" title="${theme}" aria-label="${theme}"><svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor"><circle cx="10" cy="10" r="8"/><path d="M10 2a8 8 0 0 1 0 16Z" fill="currentColor"/></svg></button></nav></header>
<main id="main">${body}</main>
<footer><span>Pica${page === "docs" ? `　/　${version}` : ""}</span><a href="${guide(lang, "changelog")}">${t("更新记录", "Changelog")}</a>${repo ? `<a class="compact" href="${repo}">GitHub ↗</a>` : ""}<a href="#main">↑ ${t("返回顶部", "Top")}</a></footer></body></html>`,
    );
  }
  const title = t("让改动看得见。", "See what changed.");
  const intro = t(
    "Pica 是开源桌面开发工作台。与模型一起改代码，在运行中的页面核对，离开电脑也能审阅。",
    "Pica is an open-source desktop workspace. Code with your models, try changes in a live preview, and review them from your phone.",
  );
  const options = { ...media, t, lang, base };
  layout(base, alt, title, intro, home(options, title, intro), "home");
  layout(
    `${base}download/`,
    `${alt}download/`,
    get,
    t(
      "获取 Pica 桌面工作台和移动伴侣，核对安装要求与文件摘要。",
      "Get the desktop workspace and mobile companion. Check system requirements and file hashes.",
    ),
    download(options),
    "download",
  );
  guides(lang, t, layout);
}
console.log(
  `Pica ${version} · 16 页 · ${Object.keys(media.photos).length} 张实景 · ${Object.keys(media.files).length} 件分发文件`,
);
