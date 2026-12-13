import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  createReadStream,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";
import sharp from "sharp";

const env = process.env;
const json = (path) => JSON.parse(readFileSync(path, "utf8"));
export const version = json("../desktop/package.json").version;
const root = (env.PICA_DOWNLOAD_ROOT || "/downloads").replace(/\/$/, "");
if (!/^\/[\w-]+(\/[\w-]+)*$/.test(root)) throw Error("下载根须为站点根相对路径");
if (version !== json("../mobile/package.json").version) throw Error("桌面和手机版本不一致");

function publicUrl(value) {
  if (!value) return "";
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash)
    throw Error("公开地址须为无凭据和查询参数的 HTTPS 地址");
  return url.href.replace(/\/$/, "");
}
export const origin = publicUrl(env.PICA_PUBLIC_URL);
export const relay = publicUrl(env.PICA_RELAY_URL);
const update = publicUrl(env.PICA_UPDATE_URL);
export const repo = publicUrl(env.PICA_REPOSITORY_URL).replace(/\.git$/, "");
export function put(path, content) {
  mkdirSync(dirname(`dist${path}`), { recursive: true });
  writeFileSync(`dist${path}`, content);
}
const names = {
  mac: "Pica-mac-arm64.dmg",
  android: "Pica-android.apk",
  latest: "latest.json",
  film: "Pica-launch.mp4",
  web: "Pica-web.mp4",
  poster: "Pica-poster.webp",
};
const gallery = [
  "workspace",
  "workspace-dark",
  "diff-closeup", "approval-closeup",
  "rewind-before",
  "rewind-after",
  "canvas-live",
  "canvas-xray",
  "canvas-timeline",
  "canvas-cli",
  "product-book",
  "book-revision",
  "settings-flow",
  "settings-providers",
  "settings-providers-dark",
  "settings-system",
  "composer-model-picker",
  "command-palette",
  "mobile-projects",
  "mobile-review",
  "mobile-before",
  "mobile-receipt",
];
const release = (name) => `../../release/${name}`;
const photo = (id) => `../../docs/design/gallery/${id}.png`;
const available = (path) => existsSync(path) && statSync(path).size > 0;

function verifyMovie(path, hd) {
  const probe = JSON.parse(
    execFileSync("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", path]),
  );
  const video = probe.streams.find((s) => s.codec_type === "video");
  const seconds = Number(probe.format.duration);
  if (!video || !(seconds >= 45 && seconds <= 60)) throw Error(`首发片画面或时长不符合约定 ${path}`);
  const [frames, time] = video.avg_frame_rate.split("/").map(Number);
  if (hd && (video.width !== 1920 || video.height !== 1080 || Math.abs(frames / time - 60) > 0.1))
    throw Error("高清片须为 1080p 60 fps");
}

export async function prepare(strict) {
  const files = {},
    photos = {};
  if (strict) {
    const missing = [...Object.values(names).map(release), ...gallery.map(photo)].filter(
      (path) => !available(path),
    );
    if (missing.length) throw Error(`发布缺少素材\n${missing.join("\n")}`);
    if (!origin && !update) throw Error("需要 PICA_PUBLIC_URL 或 PICA_UPDATE_URL 核对更新清单");
    verifyMovie(release(names.web), false);
    verifyMovie(release(names.film), true);
  }
  for (const [id, name] of Object.entries(names)) {
    const source = release(name);
    if (!available(source)) continue;
    const path =
      id === "latest"
        ? `${root}/android/${name}`
        : ["web", "poster"].includes(id)
          ? `/media/${name}`
          : `${root}/${version}/${name}`;
    mkdirSync(dirname(`dist${path}`), { recursive: true });
    copyFileSync(source, `dist${path}`);
    const hash = createHash("sha256");
    for await (const data of createReadStream(`dist${path}`)) hash.update(data);
    const sha256 = hash.digest("hex");
    if (
      existsSync(`${source}.sha256`) &&
      readFileSync(`${source}.sha256`, "utf8").trim().split(/\s/)[0] !== sha256
    )
      throw Error(`${name} 摘要不一致`);
    files[id] = { path, name, bytes: statSync(source).size, sha256 };
  }
  if (files.poster && (await sharp(release(names.poster)).metadata()).format !== "webp")
    throw Error("海报须为 WebP");
  if (files.latest) {
    const data = json(release(names.latest));
    const base = origin || (update && new URL(update).origin);
    const apk = publicUrl(data.apkUrl);
    if (
      !files.android ||
      data.versionName !== version ||
      !Number.isInteger(data.versionCode) ||
      data.versionCode !== Number(env.PICA_VERSION_CODE || 300) ||
      typeof data.changelog !== "string" ||
      data.sha256 !== files.android.sha256 ||
      !apk ||
      new URL(apk).pathname !== files.android.path ||
      (base && apk !== base + files.android.path) ||
      (update && update !== base + files.latest.path)
    )
      throw Error("Android 清单与分发文件、版本或地址不符");
  }
  mkdirSync("dist/gallery", { recursive: true });
  for (const id of gallery) {
    if (!available(photo(id))) continue;
    const image = sharp(photo(id));
    const { width, height, format } = await image.metadata();
    if (format !== "png") throw Error(`图鉴须为 PNG ${id}`);
    const path = `/gallery/${id}`;
    await image.clone().webp({ lossless: true }).toFile(`dist${path}.webp`);
    const preview = Math.min(1440, width);
    await image
      .resize(preview)
      .avif({ quality: 84, effort: 3, chromaSubsampling: "4:4:4" })
      .toFile(`dist${path}.avif`);
    photos[id] = { width, height, path };
  }
  const before = photos["rewind-before"],
    after = photos["rewind-after"];
  if (
    before &&
    after &&
    (before.width !== after.width ||
      before.height !== after.height ||
      readFileSync(photo("rewind-before")).equals(readFileSync(photo("rewind-after"))))
  )
    throw Error("回看需要相同尺寸、不同内容的两张图");
  put("/assets.json", JSON.stringify({ version, files, photos }, null, 2));
  return { files, photos };
}
