import { readFileSync } from "node:fs";
import { posix } from "node:path";
import { Marked } from "marked";
import hljs from "highlight.js/lib/core";
import bash from "highlight.js/lib/languages/bash";
import nginx from "highlight.js/lib/languages/nginx";
import { icon } from "./icons.mjs";
import { repo, put } from "./assets.mjs";

hljs.registerLanguage("bash", bash);
hljs.registerLanguage("nginx", nginx);
export const esc = (text) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
export const guide = (lang, key = "quickstart") => `/docs/${lang}/${key}/`;
const keys = ["quickstart", "architecture", "workflows", "mcp", "self-hosting", "changelog"];
const labels = {
  zh: ["快速开始", "架构与数据", "改动与验收", "MCP 集成", "自托管", "更新记录"],
  en: ["Quickstart", "Architecture", "Workflows", "MCP integration", "Self-hosting", "Changelog"],
};
export function guides(lang, t, layout) {
  const index = [];
  const quickLinks = new Map([
    [t("从源码启动桌面", "Start the desktop app from source"), "source"],
    [t("免密钥试用", "Try it without an API key"), "try"],
  ]);
  for (const [i, key] of keys.entries()) {
    const source = readFileSync(`../../docs/guide/${lang}/${key}.md`, "utf8");
    const path = guide(lang, key);
    const sections = [];
    const parser = new Marked({
      renderer: {
        heading({ depth, text }) {
          const id = depth === 1 ? "top" : (quickLinks.get(text) ?? `s${sections.length}`);
          sections.push({ depth, text, id });
          return `<h${depth} id="${id}"><a href="#${id}">${esc(text)}</a></h${depth}>`;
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
          return dest
            ? `<a href="${esc(dest + (fragment ? "#" + fragment : ""))}">${name}</a>`
            : name;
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
              .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
              .replace(/[*`|]/g, "")
              .replace(/\s+/g, " ")
              .trim();
      index.push({
        title,
        label: labels[lang][i],
        heading: section.text,
        text,
        href: `${path}#${section.id}`,
      });
    }
    const contents = keys
      .map(
        (k, j) =>
          `<a href="${guide(lang, k)}" ${key === k ? 'aria-current="page"' : ""}><small>0${j + 1}</small>${labels[lang][j]}</a>`,
      )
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
        <details open><summary>${labels[lang][i]}</summary><nav>${contents}</nav><nav class="compact">${toc}</nav></details></aside>
      <article><div class="breadcrumb">${t("文档", "Docs")} <span>/</span> ${labels[lang][i]}</div>${html}
        <div class="turn">${prev ? `<a href="${guide(lang, prev)}">${icon("back", 16)}${labels[lang][i - 1]}</a>` : ""}
        ${next ? `<a class="next" href="${guide(lang, next)}">${labels[lang][i + 1]}${icon("arrow", 16)}</a>` : ""}</div></article>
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
