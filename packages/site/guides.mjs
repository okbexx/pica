import { readFileSync } from "node:fs";
import { posix } from "node:path";
import { Marked } from "marked";
import hljs from "highlight.js/lib/core";
import bash from "highlight.js/lib/languages/bash";
import nginx from "highlight.js/lib/languages/nginx";
import json from "highlight.js/lib/languages/json";
import yaml from "highlight.js/lib/languages/yaml";
import typescript from "highlight.js/lib/languages/typescript";
import { icon } from "./icons.mjs";
import { repo, put } from "./assets.mjs";

hljs.registerLanguage("bash", bash);
hljs.registerLanguage("nginx", nginx);
hljs.registerLanguage("json", json);
hljs.registerLanguage("yaml", yaml);
hljs.registerLanguage("typescript", typescript);
export const esc = (text) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
export const guide = (lang, key = "quickstart") => `/docs/${lang}/${key}/`;
const groups = [
  { zh: "入门", en: "Getting Started", keys: ["quickstart", "providers"] },
  { zh: "核心工作流", en: "Core Workflows", keys: ["workbench", "workflows", "mobile"] },
  {
    zh: "进阶与运维",
    en: "Architecture & Ops",
    keys: ["architecture", "mcp", "self-hosting", "changelog"],
  },
];
const keys = groups.flatMap((group) => group.keys);
const symbols = {
  NOTE: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.5"/>',
  TIP: '<path d="M9 17c0-4-4-4-4-9a7 7 0 0 1 14 0c0 5-4 5-4 9ZM10 21h4"/>',
  IMPORTANT: '<path d="M4 3h16v14H9l-5 4zM12 7v4m0 2.5v.2"/>',
  WARNING: '<path d="M12 3 2 21h20zM12 10v4m0 3v.2"/>',
};
export function guides(lang, t, layout, photos) {
  const sources = keys.map((key) => readFileSync(`../../docs/guide/${lang}/${key}.md`, "utf8"));
  const labels = sources.map((source) => esc(source.match(/^# (.+)$/m)[1]));
  const tips = {
    NOTE: t("说明", "Note"),
    TIP: t("技巧", "Tip"),
    IMPORTANT: t("重要", "Important"),
    WARNING: t("注意", "Warning"),
  };
  const index = [];
  const quickLinks = new Map([
    [t("从源码启动桌面", "Start the desktop app from source"), "source"],
    [t("免密钥试用", "Try it without an API key"), "try"],
  ]);
  for (const [i, key] of keys.entries()) {
    const source = sources[i];
    const path = guide(lang, key);
    const sections = [];
    const groupName = groups.find((group) => group.keys.includes(key))[lang];
    const parser = new Marked({
      renderer: {
        heading({ depth, text }) {
          const id = depth === 1 ? "top" : (quickLinks.get(text) ?? `s${sections.length}`);
          sections.push({ depth, text, id });
          return `<h${depth} id="${id}"><a href="#${id}">${esc(text)}</a></h${depth}>`;
        },
        blockquote({ text }) {
          const marker = /^\[!(NOTE|TIP|IMPORTANT|WARNING)\][ \t]*(?:\n|$)/.exec(text);
          if (!marker) return false;
          const kind = marker[1];
          const body = parser.parse(text.slice(marker[0].length));
          return `<div role="note" class="callout ${kind.toLowerCase()}"><strong><svg aria-hidden="true" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${symbols[kind]}</svg>${tips[kind]}</strong>${body}</div>`;
        },
        paragraph({ tokens }) {
          if (tokens.length !== 1 || tokens[0].type !== "image") return false;
          const { href, text } = tokens[0];
          const id = /^\/gallery\/([\w-]+)\.webp$/.exec(href)?.[1];
          const photo = id && Object.hasOwn(photos, id) ? photos[id] : null;
          if (id && !photo) throw Error(`文档缺少图鉴素材 ${id}`);
          const picture = (image, theme = "") => {
            const avif = image ? `<source srcset="${image.path}.avif" type="image/avif">` : "";
            const size = image ? ` width="${image.width}" height="${image.height}"` : "";
            const src = image ? `${image.path}.webp` : href;
            return `<picture${theme ? ` data-variant="${theme}"` : ""}>${avif}<img src="${esc(src)}" alt="${esc(text)}" loading="lazy" decoding="async"${size}></picture>`;
          };
          const dark = photo && photos[`${id}-dark`];
          const images = dark ? picture(photo, "light") + picture(dark, "dark") : picture(photo);
          const portrait = photo && photo.height > photo.width;
          return `<figure${portrait ? ' class="portrait"' : ""}>${images}<figcaption>${esc(text)}</figcaption></figure>`;
        },
        link({ href, tokens }) {
          const name = this.parser.parseInline(tokens);
          if (href.startsWith("#") || href.startsWith("https://"))
            return `<a href="${esc(href)}">${name}</a>`;
          const [file, fragment] = href.split("#");
          const slug = file.replace(/\.md$/, "");
          const dest = keys.includes(slug)
            ? guide(lang, slug)
            : repo && `${repo}/blob/HEAD/${posix.join("docs/guide", lang, file)}`;
          return dest ? `<a href="${esc(dest + (fragment ? "#" + fragment : ""))}">${name}</a>` : name;
        },
        code({ text, lang: syntax }) {
          const value = hljs.getLanguage(syntax || "")
            ? hljs.highlight(text, { language: syntax }).value
            : esc(text);
          return `<div class="code"><small>${esc(syntax || "")}</small><button data-copy>${t("复制", "Copy")}</button><pre tabindex="0"><code>${value}</code></pre></div>`;
        },
        html({ text }) {
          return esc(text);
        },
      },
    });
    const tokens = parser.lexer(source);
    const html = parser
      .parser(tokens)
      .replaceAll("<table>", '<div class="table" tabindex="0"><table>')
      .replaceAll("</table>", "</table></div>");
    const title = sections[0].text;
    let n = -1;
    for (const token of tokens) {
      if (token.type === "heading") n++;
      if (token.type === "space") continue;
      const section = sections[n];
      const text =
        token.type === "heading"
          ? token.text
          : token.raw
              .replace(/!?\[([^\]]+)\]\([^)]+\)/g, "$1")
              .replace(/^> \[!\w+\]\s*/g, "")
              .replace(/^> /gm, "")
              .replace(/[*`|]/g, "")
              .replace(/\s+/g, " ")
              .trim();
      index.push({
        title,
        label: title,
        heading: section.text,
        text,
        href: `${path}#${section.id}`,
      });
    }
    const contents = groups
      .map((group) => {
        const links = group.keys
          .map((k) => {
            const j = keys.indexOf(k);
            return `<a href="${guide(lang, k)}" ${key === k ? 'aria-current="page"' : ""}>${labels[j]}</a>`;
          })
          .join("");
        return `<section><h2>${esc(group[lang])}</h2>${links}</section>`;
      })
      .join("");
    const toc = sections
      .slice(1)
      .map((s) => `<a class="level${s.depth}" href="#${s.id}">${esc(s.text)}</a>`)
      .join("");
    const next = keys[i + 1];
    const prev = keys[i - 1];
    const search = t("搜索文档", "Search docs");
    const body = `<div class="reader">
      <aside><button id="search">${icon("search", 16)}${search}<kbd>⌘ K</kbd></button>
        <details open><summary>${labels[i]}</summary><nav>${contents}</nav><nav class="compact">${toc}</nav></details></aside>
      <article><div class="breadcrumb">${t("文档", "Docs")} <span>/</span> ${esc(groupName)}</div>${html}
        <div class="turn">${prev ? `<a href="${guide(lang, prev)}">${icon("back", 16)}${labels[i - 1]}</a>` : ""}
        ${next ? `<a class="next" href="${guide(lang, next)}">${labels[i + 1]}${icon("arrow", 16)}</a>` : ""}</div></article>
      <nav class="toc"><small>${t("本页目录", "On this page")}</small>${toc}</nav>
      <dialog id="finder" aria-label="${search}"><div>${icon("search", 20)}<input autofocus type="search" placeholder="${search}" aria-label="${search}"><button data-close aria-label="${t("关闭", "Close")}">Esc</button></div><output></output></dialog>
    </div>`;
    layout(
      path,
      guide(lang === "zh" ? "en" : "zh", key),
      title,
      index
        .find((entry) => entry.href.startsWith(path) && entry.text !== entry.heading)
        ?.text.slice(0, 180) ?? title,
      body,
      "docs",
    );
  }
  put(`/docs/${lang}/search.json`, JSON.stringify(index));
}
