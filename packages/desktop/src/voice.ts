import { app, type BrowserWindow } from 'electron';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { join } from 'node:path';
import type { DesktopDaemon } from './daemon.ts';
import type { DesktopHost, VoiceInfo } from './contract.ts';

const messages: Record<string, string> = {
  microphone: '请在系统设置 → 隐私与安全性 → 麦克风允许 Pica，然后重新开始。',
  speech: '请在系统设置 → 隐私与安全性 → 语音识别允许 Pica，然后重新开始。',
  offline: '本机尚不能离线识别此语言。请在系统设置 → 键盘 → 听写中添加并下载所选语言。',
  device: '请在系统设置 → 声音 → 输入中检查麦克风，或改选可用设备。',
  silence: '未听清语音，请重试。',
  timeout: '语音转写超时，请重试。',
};
function clean(text: string) {
  return text.replace(/(^|[，。！？、,!?\s])(?:嗯+|呃+|唔+|u+h+|u+m+|e+rm+)(?=$|[，。！？、,!?\s])[，、,\s]*/giu, '$1').trim();
}
function helper(mode: 'info' | 'start', options: object) {
  const binary = app.isPackaged ? join(process.resourcesPath, 'pica-voice') : join(import.meta.dirname, 'pica-voice');
  const child = spawn(binary, [mode], { stdio: ['pipe', 'pipe', 'ignore'], env: { LANG: 'en_US.UTF-8' } });
  const closed = once(child, 'close');
  let output = '';
  child.stdout.setEncoding('utf8').on('data', chunk => { output += chunk; });
  child.stdin.on('error', () => {});
  child.stdin.write(JSON.stringify(options) + '\n');
  const result = closed.then(([code]) => {
    if (code !== 0 || !output) throw new Error('本机语音输入已中止。');
    const value = JSON.parse(output);
    if (value.error) throw new Error(messages[value.error] ?? '无法开启本机语音输入。');
    return value;
  }, () => { throw new Error('未找到本机语音组件。'); });
  return { child, result };
}

export function voiceServices(window: BrowserWindow, daemon: DesktopDaemon) {
  type Job = { threadId: string; process?: ReturnType<typeof helper>; stop?: boolean };
  let active: Job | undefined;
  async function preferences(projectId?: string) {
    const { values: { voice, locale } } = await daemon.product.preferences(projectId ? { projectId } : {});
    const language = voice.language === 'auto' ? locale : voice.language;
    return { ...voice, language: language === 'en' ? 'en-US' : language };
  }
  function cancel() {
    const job = active;
    active = undefined;
    if (job?.process) job.process.child.kill('SIGTERM');
  }
  window.on('blur', cancel);
  window.on('hide', cancel);
  window.webContents.on('blur', cancel);
  const api = {
    async voiceInfo({ projectId }) {
      const options = await preferences(projectId);
      if (process.platform !== 'darwin') return { microphone: 'unavailable', speech: 'unavailable',
        devices: [], supported: false, language: options.language };
      return await helper('info', options).result as VoiceInfo;
    },
    async startVoice({ projectId, threadId }) {
      if (!window.isFocused() || !window.webContents.isFocused() || !threadId) throw new Error('请先聚焦当前草稿。');
      if (process.platform !== 'darwin') throw new Error('当前系统没有本机语音识别组件。');
      if (active) throw new Error('请先结束当前听写。');
      const job: Job = active = { threadId };
      try {
        const options = await preferences(projectId);
        if (active !== job || job.stop) return null;
        job.process = helper('start', options);
        const value = await job.process.result;
        if (active !== job || value.cancelled) return null;
        const text = options.cleanFiller ? clean(value.text) : value.text.trim();
        return text ? { threadId, text } : null;
      } catch (error) {
        if (active !== job) return null;
        throw error;
      } finally { if (active === job) active = undefined; }
    },
    async stopVoice({ threadId }) {
      if (!active || active.threadId !== threadId || active.stop) return;
      active.stop = true;
      active.process?.child.stdin.write('stop\n');
    },
    async cancelVoice({ threadId }) { if (active?.threadId === threadId) cancel(); },
  } satisfies Pick<DesktopHost, 'voiceInfo' | 'startVoice' | 'stopVoice' | 'cancelVoice'>;
  return { api, cancel, visit(threadId: string) { if (active && active.threadId !== threadId) cancel(); } };
}
