import Fuse from "./fuse.js";

const dialog = document.querySelector("#finder");
const input = dialog.querySelector("input");
const results = dialog.querySelector("output");
const trigger = document.querySelector("#search");
const zh = document.documentElement.lang === "zh-CN";
if (!navigator.platform.includes("Mac")) trigger.querySelector("kbd").textContent = "Ctrl K";
let search, active;
function select(index) {
  const links = [...results.querySelectorAll("a")];
  if (!links.length) return;
  active = (index + links.length) % links.length;
  links.forEach((link, i) => link.toggleAttribute("data-active", i === active));
  links[active].scrollIntoView({ block: "nearest" });
  input.setAttribute("aria-activedescendant", links[active].id);
}
function render() {
  if (!search) return;
  const query = input.value.trim();
  results.replaceChildren();
  input.removeAttribute("aria-activedescendant");
  const seen = new Set();
  const matches = query ? search.search(query) : [];
  for (const { item, matches: fields } of matches) {
    if (seen.has(item.href)) continue;
    seen.add(item.href);
    const link = document.createElement("a");
    link.id = `hit-${seen.size}`;
    link.href = item.href;
    link.onclick = () => dialog.close();
    const title = document.createElement("strong");
    title.textContent = `${item.label}　/　${item.heading}`;
    link.append(title);
    if (item.text !== item.heading) {
      const at = fields.find((f) => f.key === "text")?.indices[0]?.[0] || 0;
      const start = Math.max(0, at - 32);
      const snippet = document.createElement("span");
      snippet.textContent =
        (start ? "…" : "") +
        item.text.slice(start, start + 140) +
        (item.text.length > start + 140 ? "…" : "");
      link.append(snippet);
    }
    results.append(link);
    if (seen.size === 12) break;
  }
  if (query && !seen.size) results.textContent = zh ? "没有找到相关段落" : "No matching passages";
  select(0);
}
trigger.onclick = async () => {
  dialog.showModal();
  input.select();
  if (search) return;
  try {
    const data = await fetch(`/docs/${zh ? "zh" : "en"}/search.json`).then((r) => r.json());
    search = new Fuse(data, {
      keys: ["title", "label", "heading", "text"],
      includeMatches: true,
      ignoreLocation: true,
      threshold: 0.32,
      ignoreFieldNorm: true,
    });
    render();
  } catch {
    results.textContent = zh ? "搜索索引加载失败，请重新打开。" : "Reopen search to retry loading the index.";
  }
};
input.oninput = render;
input.onkeydown = (event) => {
  if (event.isComposing) return;
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    select(active + (event.key === "ArrowDown" ? 1 : -1));
  }
  if (event.key === "Enter") results.querySelector("[data-active]")?.click();
};
document.addEventListener("keydown", (event) => {
  if (
    ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") ||
    (event.key === "/" && !dialog.open)
  ) {
    event.preventDefault();
    if (!dialog.open) trigger.click();
  }
});
