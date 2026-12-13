import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, globSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import electron from 'electron';
import desktop from '../package.json' with { type: 'json' };
import { stageResources } from './resources.mjs';

const root = resolve(import.meta.dirname, '../../..');
const release = join(root, 'release');
const { version, productName: name } = desktop;
const id = 'org.pica.ade';
const identity = process.env.PICA_MAC_IDENTITY || '-';
const profile = process.env.PICA_MAC_NOTARY_PROFILE;
const filename = `${name}-mac-arm64.dmg`;
const run = (command, ...args) => execFileSync(command, args, { encoding: 'utf8' });
const plist = file => JSON.parse(run('plutil', '-convert', 'json', '-o', '-', file));

if (process.platform !== 'darwin' || process.arch !== 'arm64' || process.versions.node !== readFileSync(join(root, '.node-version'), 'utf8').trim()) {
  throw new Error('请在 Apple silicon 上使用 .node-version 指定的 Node 构建。');
}
if (profile && identity === '-') throw new Error('公证需要 Developer ID Application 签名身份。');

function icon(stage, output) {
  const mark = readFileSync(join(root, 'docs/design/concepts-v3/assets/pica.svg'), 'utf8');
  const svg = join(stage, `${name}.svg`);
  const set = join(stage, `${name}.iconset`);
  mkdirSync(set);
  writeFileSync(svg, `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
    <rect x="100" y="100" width="824" height="824" rx="188" fill="white" stroke="#e2e3e5" stroke-width="2"/>
    ${mark.replace('<svg ', '<svg x="220" y="208" width="608" height="608" ')}
  </svg>`);
  const master = join(set, 'icon_512x512@2x.png');
  run('sips', '-s', 'format', 'png', svg, '--out', master);
  for (const size of [16, 32, 128, 256, 512]) {
    for (const scale of [1, 2]) {
      const file = join(set, `icon_${size}x${size}${scale === 2 ? '@2x' : ''}.png`);
      if (file !== master) run('sips', '-Z', String(size * scale), master, '--out', file);
    }
  }
  run('iconutil', '-c', 'icns', set, '-o', output);
}

function brand(bundle, title, identifier, extra = {}) {
  const contents = join(bundle, 'Contents');
  const file = join(contents, 'Info.plist');
  const info = plist(file);
  renameSync(join(contents, 'MacOS', info.CFBundleExecutable ?? info.CFBundleName), join(contents, 'MacOS', title));
  for (const key of ['ElectronAsarIntegrity', 'NSCameraUsageDescription', 'NSBluetoothAlwaysUsageDescription',
    'NSBluetoothPeripheralUsageDescription', 'NSAudioCaptureUsageDescription']) delete info[key];
  Object.assign(info, {
    CFBundleName: title, CFBundleDisplayName: title, CFBundleExecutable: title, CFBundleIdentifier: identifier,
    CFBundleVersion: version, CFBundleShortVersionString: version, ...extra,
  });
  writeFileSync(file, JSON.stringify(info));
  run('plutil', '-convert', 'xml1', file);
}

function sign(path, entitlements) {
  const options = identity === '-' ? ['--timestamp=none'] : ['--timestamp', '--options', 'runtime'];
  if (entitlements) options.push('--entitlements', entitlements);
  run('codesign', '--force', '--sign', identity, ...options, path);
}

function entitlements(stage, target, keys) {
  const file = join(stage, `${target}.plist`);
  writeFileSync(file, JSON.stringify(Object.fromEntries(keys.map(key => [`com.apple.security.${key}`, true]))));
  run('plutil', '-convert', 'xml1', file);
  return file;
}

function notarize(archive, target) {
  const result = JSON.parse(run('xcrun', 'notarytool', 'submit', archive, '--keychain-profile', profile, '--wait', '--output-format', 'json'));
  if (result.status !== 'Accepted') throw new Error(`公证未通过，请核对请求 ${result.id}。`);
  run('xcrun', 'stapler', 'staple', target);
  run('xcrun', 'stapler', 'validate', target);
}

function bundle(stage, app) {
  const original = resolve(dirname(electron), '../..');
  run('lipo', '-verify_arch', 'arm64', electron);
  run('ditto', '--norsrc', '--noextattr', original, app);
  const resources = join(app, 'Contents/Resources');
  const frameworks = join(app, 'Contents/Frameworks');
  rmSync(join(resources, 'default_app.asar'));
  rmSync(join(resources, 'electron.icns'));
  const usage = plist(join(import.meta.dirname, '../native/Info.plist'));
  brand(app, name, id, {
    CFBundleIconFile: `${name}.icns`,
    NSMicrophoneUsageDescription: usage.NSMicrophoneUsageDescription,
    NSSpeechRecognitionUsageDescription: usage.NSSpeechRecognitionUsageDescription,
  });
  icon(stage, join(resources, `${name}.icns`));
  stageResources(resources);

  // 从叶子到容器签名。只给实际运行 V8 或采集音频的进程授予相应能力。
  const jit = 'cs.allow-jit';
  const audio = 'device.audio-input';
  const helper = entitlements(stage, 'helper', [jit]);
  sign(join(resources, 'pica-voice'), entitlements(stage, 'voice', [audio]));
  for (const file of globSync(['**/*.node', '**/*.dylib', '**/spawn-helper', '**/@cursor/sdk-darwin-arm64/bin/{rg,cursorsandbox}'], { cwd: resources })) {
    sign(join(resources, file));
  }
  for (const file of globSync(['*.framework/Versions/A/Libraries/*.dylib', '*.framework/Versions/A/Helpers/*',
    'Squirrel.framework/Versions/A/Resources/ShipIt'], { cwd: frameworks })) {
    sign(join(frameworks, file));
  }
  for (const file of globSync('*.framework', { cwd: frameworks })) sign(join(frameworks, file));
  for (const file of globSync('Electron Helper*.app', { cwd: frameworks })) {
    const title = basename(file, '.app').replace('Electron', name);
    const target = join(frameworks, `${title}.app`);
    renameSync(join(frameworks, file), target);
    const kind = file.match(/\((\w+)\)/)?.[1]?.toLowerCase();
    brand(target, title, `${id}.helper${kind ? `.${kind}` : ''}`);
    sign(target, helper);
  }
  sign(app, entitlements(stage, 'app', [jit, audio]));
  run('codesign', '--verify', '--deep', '--strict', app);
  if (profile) {
    const archive = join(stage, `${name}.zip`);
    run('ditto', '-c', '-k', '--keepParent', app, archive);
    notarize(archive, app);
    run('spctl', '--assess', '--type', 'execute', app);
  }
}

mkdirSync(release, { recursive: true });
const stage = mkdtempSync(join(release, '.mac-'));
try {
  const volume = join(stage, 'volume');
  const app = join(volume, `${name}.app`);
  const image = join(stage, filename);
  mkdirSync(volume);
  bundle(stage, app);
  symlinkSync('/Applications', join(volume, 'Applications'));
  copyFileSync(join(app, `Contents/Resources/${name}.icns`), join(volume, '.VolumeIcon.icns'));
  run('SetFile', '-a', 'C', volume);
  run('hdiutil', 'create', '-quiet', '-volname', name, '-fs', 'HFS+', '-format', 'UDZO', '-srcfolder', volume, image);
  run('codesign', '--sign', identity, identity === '-' ? '--timestamp=none' : '--timestamp', image);
  if (profile) {
    notarize(image, image);
    run('spctl', '--assess', '--type', 'open', '--context', 'context:primary-signature', image);
  }
  run('codesign', '--verify', '--strict', image);
  run('hdiutil', 'verify', '-quiet', image);
  const digest = createHash('sha256').update(readFileSync(image)).digest('hex');
  writeFileSync(`${image}.sha256`, `${digest}  ${filename}\n`);
  // 实机启动与安装盘使用同一份已签名程序，避免验收上次的旧包。
  const target = join(release, `${name}.app`);
  const previous = join(stage, 'previous.app');
  if (existsSync(target)) renameSync(target, previous);
  try { renameSync(app, target); }
  catch (error) {
    if (existsSync(previous)) renameSync(previous, target);
    throw error;
  }
  renameSync(image, join(release, filename));
  renameSync(`${image}.sha256`, join(release, `${filename}.sha256`));
  console.log(`${name} ${version} · ${identity === '-' ? '临时签名' : '分发签名'} · ${profile ? '已公证' : '未公证'}`);
  console.log(`${digest}  release/${filename}`);
} finally {
  rmSync(stage, { recursive: true, force: true });
}
