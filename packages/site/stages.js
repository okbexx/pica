const find = (selector, root = document) => root.querySelector(selector);
const all = (selector, root = document) => root.querySelectorAll(selector);
const zh = document.documentElement.lang === "zh-CN";
const cinema = find("#cinema");
if (cinema) {
  const video = find("video");
  find("#play").onclick = () => {
    cinema.showModal();
    video.play().catch(() => video.focus());
  };
  cinema.onclose = () => video.pause();
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) video.pause();
  });
}
const showpiece = find(".showpiece");
if (matchMedia("(hover:hover) and (prefers-reduced-motion:no-preference)").matches) {
  showpiece.onpointermove = (event) => {
    const rect = showpiece.getBoundingClientRect();
    showpiece.style.setProperty(
      "--rx",
      `${(0.5 - (event.clientY - rect.y) / rect.height) * 12}deg`,
    );
    showpiece.style.setProperty("--ry", `${((event.clientX - rect.x) / rect.width - 0.5) * 14}deg`);
  };
  showpiece.onpointerleave = () => {
    showpiece.style.removeProperty("--rx");
    showpiece.style.removeProperty("--ry");
  };
}
function select(button, siblings) {
  for (const item of siblings) item.setAttribute("aria-pressed", String(item === button));
}
for (const stage of all("[data-mode]")) {
  const buttons = all("[data-tab]", stage);
  for (const button of buttons) {
    button.onclick = () => {
      stage.dataset.mode = button.dataset.tab;
      select(button, buttons);
      for (const panel of all("[data-panel]", stage))
        panel.hidden = panel.dataset.panel !== button.dataset.tab;
    };
  }
}

// 批注和命令审批只在本页演示，不调用宿主或外部接口。
for (const panel of all(".workspace [data-panel]:has(.note)")) {
  const target = find("[data-target]", panel);
  const input = find("input", panel);
  const buttons = all("[data-line],[data-file]", panel);
  for (const button of buttons) {
    button.onclick = () => {
      select(button, buttons);
      target.textContent = button.dataset.file || `L${button.dataset.line}`;
      if (button.dataset.hint) input.placeholder = button.dataset.hint;
      input.focus({ preventScroll: true });
    };
  }
  find("form", panel).onsubmit = (event) => {
    event.preventDefault();
    const text = `${target.textContent} · ${input.value.trim()}`;
    const output = find(".conversation output");
    output.textContent = text;
    output.hidden = false;
    input.value = "";
    input.placeholder = zh ? "已发到对话，可继续批注" : "Sent to thread. Add another note";
  };
}
const approval = find(".approval");
const actions = find(".approval-actions");
const result = find(".result", approval);
for (const button of all("[data-decision]")) {
  button.onclick = () => {
    actions.hidden = true;
    result.hidden = false;
    find("span", result).textContent = button.dataset.decision;
  };
}
find("[data-reset]", approval).onclick = () => {
  result.hidden = true;
  actions.hidden = false;
};

// 键盘仅接管视口中的对照区，其他控件保留空格键原有语义。
const compares = [...all("[data-compare]")];
function hold(stage, before) {
  stage.classList.toggle("before", before);
  for (const button of all("[data-hold]", stage))
    button.setAttribute("aria-pressed", String(before));
}
function release() {
  for (const stage of compares) hold(stage, false);
}
for (const button of all("[data-hold]")) {
  button.onpointerdown = (event) => {
    if (event.button || !event.isPrimary) return;
    button.setPointerCapture(event.pointerId);
    hold(button.closest("[data-compare]"), true);
  };
  button.oncontextmenu = (event) => event.preventDefault();
  button.onpointerup =
    button.onpointercancel =
    button.onlostpointercapture =
    button.onblur =
      release;
}
document.addEventListener("keydown", (event) => {
  if (event.code !== "Space" || event.altKey || event.metaKey || event.ctrlKey || cinema?.open)
    return;
  const focused = event.target.getBoundingClientRect();
  const outOfView = focused.bottom < 0 || focused.top > innerHeight;
  let stage = !outOfView && event.target.closest("[data-hold]")?.closest("[data-compare]");
  if (
    !stage &&
    (event.target === document.body ||
      (outOfView && !event.target.matches("input,textarea,[contenteditable]")))
  ) {
    stage = compares.find((item) => {
      const rect = item.getBoundingClientRect();
      return rect.top <= innerHeight * 0.55 && rect.bottom >= innerHeight * 0.45;
    });
  }
  if (stage) {
    event.preventDefault();
    if (!event.repeat) hold(stage, true);
  }
});
document.addEventListener("keyup", (event) => {
  if (event.code === "Space") release();
});
window.addEventListener("blur", release);
document.addEventListener("visibilitychange", release);

const timeline = find(".map input");
timeline.oninput = () => {
  for (const [i, node] of all(".node").entries())
    node.classList.toggle("future", i >= timeline.valueAsNumber);
};
const book = find(".book");
const proposal = find(".new", book);
const original = proposal.textContent;
const edit = find("[data-edit]", book);
const confirm = find("[data-confirm]", book);
function finishEdit() {
  proposal.removeAttribute("contenteditable");
  edit.hidden = false;
}
edit.onclick = () => {
  proposal.contentEditable = "plaintext-only";
  edit.hidden = true;
  proposal.focus();
};
proposal.onkeydown = (event) => {
  if (event.isComposing) return;
  if (event.key === "Enter") {
    event.preventDefault();
    confirm.focus();
  }
  if (event.key === "Escape") {
    proposal.textContent = original;
    finishEdit();
    edit.focus();
  }
};
function accept(done) {
  finishEdit();
  book.classList.toggle("accepted", done);
  find(".confirm").hidden = done;
  find(".confirmed").hidden = !done;
}
confirm.onclick = () => {
  if (!proposal.textContent.trim()) return proposal.focus();
  accept(true);
};
find("[data-reset]", book).onclick = () => {
  proposal.textContent = original;
  accept(false);
};

const pocket = find(".pocket");
const feedback = find(".feedback");
const receipt = find(".receipt");
const steps = all(".pocket li");
const review = find(".review");
function comment(open) {
  feedback.hidden = !open;
  review.hidden = open;
  if (open) find("input", feedback).focus();
}
find("[data-comment]").onclick = () => comment(true);
find("[data-cancel]").onclick = () => comment(false);
let timer;
function deliver(action) {
  feedback.hidden = review.hidden = true;
  receipt.hidden = false;
  let index = 0;
  function advance() {
    pocket.dataset.step = String(index);
    const step = steps[index++];
    step.classList.add("done");
    find("span", receipt).textContent = `${action} · ${step.textContent}`;
    if (index < steps.length) timer = setTimeout(advance, 850);
  }
  advance();
}
find("[data-approve]").onclick = () => deliver(zh ? "通过" : "Approved");
find("form", feedback).onsubmit = (event) => {
  event.preventDefault();
  const sent = find(".sent-note");
  sent.textContent = find("input", feedback).value.trim();
  sent.hidden = false;
  deliver(zh ? "批注" : "Comment");
};
find("[data-reset]", pocket).onclick = () => {
  clearTimeout(timer);
  delete pocket.dataset.step;
  for (const step of steps) step.classList.remove("done");
  receipt.hidden = true;
  find("input", feedback).value = "";
  find(".sent-note").hidden = true;
  comment(false);
};
