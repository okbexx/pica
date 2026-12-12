const find = (selector) => document.querySelector(selector);
const all = (selector) => document.querySelectorAll(selector);
const html = document.documentElement;
const zh = html.lang === "zh-CN";
find("#theme").onclick = () => {
  html.dataset.theme = getComputedStyle(html).colorScheme === "dark" ? "light" : "dark";
  try {
    localStorage.setItem("theme", html.dataset.theme);
  } catch {}
};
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
const video = find("video");
if (video) {
  const play = find("#play");
  video.controls = false;
  play.hidden = false;
  play.onclick = () => {
    play.hidden = true;
    video.controls = true;
    video.focus();
    video.play().catch(() => {
      play.hidden = false;
    });
  };
  video.onplay = () => (play.hidden = true);
  video.onended = () => {
    video.controls = false;
    play.hidden = false;
  };
  new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) video.pause();
  }).observe(video);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) video.pause();
  });
}
for (const gallery of all(".gallery")) {
  const tabs = gallery.querySelectorAll("figcaption button");
  const images = gallery.querySelectorAll(".photo");
  tabs.forEach((tab, index) => {
    tab.onclick = () => {
      images.forEach((button, i) => (button.hidden = i !== index));
      tabs.forEach((button, i) => button.setAttribute("aria-pressed", String(i === index)));
    };
  });
}
const viewer = find("#viewer");
if (viewer) {
  const [image, original] = viewer.querySelectorAll("img");
  const hold = viewer.querySelector(".hold");
  image.onclick = (event) => {
    const x = event.offsetX / image.width,
      y = event.offsetY / image.height;
    if (image.classList.toggle("actual")) {
      const box = image.parentElement.parentElement;
      box.scrollTo(x * image.width - box.clientWidth / 2, y * image.height - box.clientHeight / 2);
    }
  };
  for (const button of all("[data-zoom]")) {
    button.onclick = () => {
      image.src = button.dataset.zoom;
      image.alt = button.getAttribute("aria-label");
      const compare = !!button.closest(".rewind");
      if (hold) hold.hidden = !compare;
      original.hidden = !compare;
      if (compare) original.src = find(".pair picture:last-child img").src;
      viewer.showModal();
      if (compare) hold.focus();
    };
  }
  viewer.onclose = () => {
    image.classList.remove("actual");
    image.removeAttribute("src");
  };
}
const rewind = find(".rewind");
if (rewind) {
  const buttons = all(".rewind [aria-pressed], #viewer .hold");
  const set = (pressed) => {
    rewind.classList.toggle("before", pressed && !viewer.open);
    viewer.classList.toggle("before", pressed && viewer.open);
    buttons.forEach((button) => button.setAttribute("aria-pressed", String(pressed)));
  };
  const clear = () => set(false);
  viewer.addEventListener("close", clear);
  for (const button of buttons) {
    button.onpointerdown = (event) => {
      if (event.button !== 0 || !event.isPrimary) return;
      button.setPointerCapture(event.pointerId);
      set(true);
    };
    button.oncontextmenu = (event) => event.preventDefault();
    button.onpointerup = button.onpointercancel = button.onlostpointercapture = button.onblur = clear;
  }
  document.addEventListener("keydown", (event) => {
    if (event.code !== "Space" || event.altKey || event.metaKey || event.ctrlKey) return;
    if (viewer.open && event.target !== viewer.querySelector(".hold")) return;
    const rect = rewind.getBoundingClientRect();
    if (
      !Array.from(buttons).includes(event.target) &&
      (event.target !== document.body || rect.top > innerHeight / 2 || rect.bottom < innerHeight / 2)
    )
      return;
    event.preventDefault();
    if (!event.repeat) set(true);
  });
  document.addEventListener("keyup", (event) => {
    if (event.code === "Space") clear();
  });
  window.addEventListener("blur", clear);
  document.addEventListener("visibilitychange", clear);
}
if (find(".reader")) {
  const menu = find("aside details");
  const narrow = matchMedia("(max-width: 800px)");
  const resize = () => (menu.open = !narrow.matches);
  resize();
  narrow.onchange = resize;
  menu.onclick = (event) => {
    if (narrow.matches && event.target.closest("a")) menu.open = false;
  };
  const headings = [...all("article h2, article h3")];
  const track = () => {
    const current = headings.findLast((h) => h.getBoundingClientRect().top <= 110) || headings[0];
    for (const a of all(".toc a")) a.toggleAttribute("data-active", a.hash === `#${current?.id}`);
    find("#language").hash = /^#(s\d+|try|source)$/.test(location.hash) ? location.hash : "";
  };
  track();
  window.addEventListener("scroll", track, { passive: true });
  window.addEventListener("hashchange", track);
  import("./search.js");
}
