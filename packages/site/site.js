const find = (selector) => document.querySelector(selector);
const all = (selector) => document.querySelectorAll(selector);
const html = document.documentElement;
const zh = html.lang === "zh-CN";
const scheme = matchMedia("(prefers-color-scheme: dark)");
function systemTheme() {
  html.dataset.theme = scheme.matches ? "dark" : "light";
}
let savedTheme;
try {
  savedTheme = localStorage.getItem("theme");
} catch {}
if (!savedTheme) {
  systemTheme();
  scheme.onchange = systemTheme;
}
find("#theme").onclick = () => {
  scheme.onchange = null;
  html.dataset.theme = html.dataset.theme === "dark" ? "light" : "dark";
  try {
    localStorage.setItem("theme", html.dataset.theme);
  } catch {}
};
const menu = find("#menu");
function toggleMenu(open) {
  menu.setAttribute("aria-expanded", String(open));
  find(".mast").classList.toggle("expanded", open);
}
menu.onclick = () => toggleMenu(menu.getAttribute("aria-expanded") !== "true");
document.addEventListener("click", (event) => {
  if (!menu.contains(event.target)) toggleMenu(false);
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && menu.getAttribute("aria-expanded") === "true") {
    toggleMenu(false);
    menu.focus();
  }
});
for (const dialog of all("dialog")) {
  dialog.querySelector("[data-close]").onclick = () => dialog.close();
  dialog.onclick = (event) => {
    if (event.target === dialog) dialog.close();
  };
}
for (const button of all("[data-copy]")) {
  const code = button.parentElement.querySelector("code");
  const label = button.textContent;
  let timeout;
  button.setAttribute("aria-live", "polite");
  button.onclick = async () => {
    try {
      await navigator.clipboard.writeText(code.textContent);
      button.textContent = zh ? "已复制" : "Copied";
    } catch {
      const range = document.createRange();
      range.selectNodeContents(code);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      button.textContent = zh ? "请手动复制" : "Copy manually";
    }
    clearTimeout(timeout);
    timeout = setTimeout(() => (button.textContent = label), 1800);
  };
}
if (find(".reader")) {
  const sections = find("aside details");
  const narrow = matchMedia("(max-width: 800px)");
  const resize = () => (sections.open = !narrow.matches);
  resize();
  narrow.onchange = resize;
  sections.onclick = (event) => {
    if (narrow.matches && event.target.closest("a")) sections.open = false;
  };
  const headings = [...all("article h2, article h3")];
  const track = () => {
    const bottom = Math.ceil(scrollY + innerHeight) >= html.scrollHeight;
    const current = bottom
      ? headings.at(-1)
      : headings.findLast((h) => h.getBoundingClientRect().top <= 116) || headings[0];
    for (const a of all(".toc a")) a.toggleAttribute("data-active", a.hash === `#${current?.id}`);
    find("#language").hash = /^#(s\d+|try|source)$/.test(location.hash) ? location.hash : "";
  };
  track();
  window.addEventListener("scroll", track, { passive: true });
  window.addEventListener("hashchange", track);
}
