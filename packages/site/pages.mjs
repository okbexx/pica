import { version, relay } from "./assets.mjs";
import { guide } from "./guides.mjs";

const size = (file) => `${(file.bytes / 1e6).toFixed(1)} MB`;
function movie({ files, t }) {
  const { poster, web, film } = files;
  if (!poster || !web) return "";
  const title = t("从一行改动到掌上验收", "From one line to a phone review");
  return `<figure class="premiere"><div class="screen">
    <video controls muted playsinline preload="none" aria-label="${title}" poster="${poster.path}" src="${web.path}"></video>
    <button hidden id="play"><svg viewBox="0 0 16 16" width="14" height="14"><path fill="currentColor" d="M3 1v14l12-7z"/></svg>${t("播放首发片", "Play film")}</button></div>
    <figcaption><span>${title}</span>${film ? `<a download href="${film.path}">${t("下载高清片", "Download HD")} · ${size(film)} ↓</a>` : ""}</figcaption></figure>`;
}

export function home(options, title, intro) {
  const { files, photos, t, lang, base } = options;
  const available = [files.mac && "Mac", files.android && "Android"].filter(Boolean);
  const cta = available.length
    ? `<a class="action" href="${base}download/">${t("下载", "Download")} ${available.join(" / ")} <span>↓</span></a>`
    : `<a class="action" href="${guide(lang)}#source">${t("从源码开始", "Build from source")} ↗</a>`;
  const close = t("关闭", "Close"),
    zoom = t("放大", "Enlarge");
  function picture(id, label) {
    const { path, width, height } = photos[id];
    return `<picture><source type="image/avif" media="(max-width: 760px)" srcset="${path}.avif"><img loading="lazy" src="${path}.webp" width="${width}" height="${height}" alt="${label}"></picture>`;
  }
  function gallery(entries, phone = false) {
    const images = entries.filter(([id]) => photos[id]);
    if (!images.length) return "";
    return `<figure class="gallery ${phone ? "phone" : ""}"><div>${images.map(([id, label], i) => `<button class="photo" data-zoom="${photos[id].path}.webp" aria-label="${zoom} · ${label}" ${i ? "hidden" : ""}>${picture(id, label)}</button>`).join("")}</div>
      <figcaption>${images.map(([, label], i) => (images.length > 1 ? `<button aria-pressed="${!i}">${label}</button>` : `<span>${label}</span>`)).join("")}</figcaption></figure>`;
  }
  const compare = photos["rewind-before"] && photos["rewind-after"];
  const before = t("改前 · 完成", "Before · Done"),
    after = t("改后 · 提交选片", "After · Submit selection");
  const hold = t("按住回看", "Hold to rewind");
  const rewind = compare
    ? `<figure class="rewind"><button class="pair" aria-label="${hold}" aria-pressed="false">${picture("rewind-after", after)}${picture("rewind-before", before)}</button>
    <figcaption><button class="hold" aria-pressed="false"><kbd>Space</kbd> ${hold}</button><button data-zoom="${photos["rewind-after"].path}.webp" aria-label="${zoom} · ${after}">${zoom} ⤢</button></figcaption></figure>`
    : "";
  const chapters = [
    [
      t("在页面上提问", "Live preview"),
      t("「完成」以后，\u200b会发生什么？", "What happens after “Done”?"),
      t(
        "访客选好了三张照片。打开隔离预览，圈出「完成」，把截图和问题一起发给模型。让它写清楚，点下去会提交选片并打开回执。",
        "A visitor has picked three photos. In the live preview, point to “完成” (Done). Send the screenshot with a request to make the next step clear. The button submits the selection and opens a receipt.",
      ),
      gallery([
        ["workspace", t("实时预览", "Live preview")],
        ["workspace-dark", t("石墨工作台", "Graphite workspace")],
        ["settings-flow", t("流程预设", "Workflow presets")],
        ["settings-system", t("系统设置", "System settings")],
      ]),
    ],
    [
      t("逐行审阅", "Diff review"),
      t("把意见留在那一行。", "Leave a note on the line that matters."),
      t(
        "改按钮文案，别动照片顺序。在 Diff 里选中提交逻辑，把这句要求带回对话。先核对命令和运行理由，再决定是否放行。",
        "Change the label, keep the selection order. Pick the line that submits the photos and send that note back to the thread. Review the command and why it needs to run before approving it.",
      ),
      gallery([["diff-closeup", t("逐行差异", "Line diff")], ["approval-closeup", t("命令审批", "Command approval")]]),
    ],
    [
      t("对照验收", "Review"),
      t("三张照片。<wbr>只改一处。", "Same three photos. One change."),
      compare
        ? t(
            "按住看原来的「完成」，松开看「提交选片」。核对选片顺序和回执，再决定接受还是打回。",
            "Hold to see “完成” (Done). Release for “提交选片” (Submit selection). Check the order and the receipt before accepting the change or sending it back.",
          )
        : t(
            "在工作台里按住空格看原来的「完成」，松开看「提交选片」。核对选片顺序和回执，再决定接受还是打回。",
            "In Pica, hold Space for “完成” (Done) and release for “提交选片” (Submit selection). Check the order and the receipt before accepting the change or sending it back.",
          ),
      rewind,
    ],
    [
      t("画布与产品书", "Canvas and book"),
      t("从选片走到回执。", "Follow the path to the receipt."),
      t(
        "点开画布上的场景，亲手走一遍。选片上限变了？对照产品书里的修订建议，确认后再改正文。",
        "Open a scene on the canvas and try it. If the selection limit changes, review the proposed edit before it goes into the product book.",
      ),
      gallery([
        ["canvas-live", t("实景", "Live")],
        ["canvas-xray", t("透视", "X-ray")],
        ["canvas-timeline", t("演进", "Timeline")],
        ["canvas-cli", "CLI"],
        ["product-book", t("产品书", "Book")],
        ["book-revision", t("修订", "Revision")],
      ]),
    ],
    [
      t("移动伴侣", "Companion"),
      t("离开电脑，接着审阅。", "Take the review with you."),
      t(
        "在手机上长按，核对同一处改动。写下意见，等回执显示「已送达」，电脑就已经保存。截图和意见全程端到端加密。",
        "Press and hold on your phone to review the same change. When the receipt says “Delivered”, your computer has saved the comment. Screenshots and comments are end-to-end encrypted.",
      ),
      gallery(
        [
          ["mobile-review", t("审阅", "Review")],
          ["mobile-before", t("改前", "Before")],
          ["mobile-receipt", t("回执", "Receipt")],
          ["mobile-projects", t("项目", "Projects")],
        ],
        true,
      ),
    ],
  ];
  return `<section class="hero"><div><small> Pica　/　v${version}</small><h1>${title}</h1></div><div><p>${intro}</p>${cta}</div></section>
    ${movie(options)}<div class="story">${chapters.map(([label, heading, text, image], i) => `<section class="chapter ${image ? "illustrated" : ""} ${i === 2 ? "wide" : ""}"><div class="caption"><small>0${i + 1}　/　${label}</small><h2>${heading}</h2><p>${text}</p></div>${image}</section>`).join("")}</div>
    <div class="end"><h2>${t("自己改一次。", "Try the change yourself.")}</h2><a href="${guide(lang)}#try">${t("免密钥试用指南", "Try it without a key")} ↗</a></div>
    <dialog id="viewer">${compare ? `<button class="hold" aria-pressed="false" hidden>${hold}</button>` : ""}<button data-close aria-label="${close}">×</button><div tabindex="0"><div class="enlarged"><img alt=""><img hidden alt="${before}"></div></div></dialog>`;
}

export function download({ files, t, lang }) {
  const items = [
    [
      files.mac,
      "Mac",
      "Apple silicon　/　macOS 13+",
      t(
        "打开磁盘映像，将 Pica 拖入「应用程序」。此版本仅有临时签名（ad-hoc），未经 Apple 公证，macOS 可能阻止打开。请保留系统安全设置。",
        "Open the disk image and drag Pica into Applications. This build is ad-hoc signed and has no Apple notarization. macOS may block it. Keep system security protections enabled.",
      ),
    ],
    [
      files.android,
      "Android",
      "Android 9+　/　WebView",
      t(
        "打开 APK，按系统提示安装。在电脑的「引擎、远程与存储」生成配对码，扫码后核对两端指纹。",
        "Open the APK and follow the installer. Under Engine, remote & storage on your computer, generate a pairing code. Scan it and compare both fingerprints.",
      ),
    ],
  ].filter(([file]) => file);
  return `<div class="shelf"><small>Pica　/　v${version}</small><h1>${t("下载 Pica", "Download Pica")}</h1>
    ${items
      .map(
        (
          [file, name, platform, note],
          i,
        ) => `<section class="edition"><div><h2>${name}</h2><small>${platform}</small></div>
    <div><p>${note}</p><details><summary>SHA-256</summary><div class="hash"><code>${file.sha256}</code><button data-copy>${t("复制", "Copy")}</button></div></details></div>
    <a class="${i ? "secondary" : "action"}" download href="${file.path}" aria-label="${t("下载", "Download")} ${file.name}">${file.name.split(".").pop().toUpperCase()} · ${size(file)} ↓</a></section>`,
      )
      .join("")}
    <div class="more"><a href="${guide(lang)}#source">${t("从源码构建", "Build from source")} ↗</a><a href="${guide(lang, "self-hosting")}">${t("自托管指南", "Self-hosting")} ↗</a></div>
    ${relay && files.android ? `<details><summary>${t("配对服务地址", "Pairing service URL")}</summary><div class="hash"><code>${relay}</code><button data-copy>${t("复制", "Copy")}</button></div></details>` : ""}</div>`;
}
