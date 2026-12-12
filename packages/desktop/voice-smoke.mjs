import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

// 只在本次 Node 进程内提供临时语音子进程。模拟授权后的管道行为，不打开物理麦克风。
if (process.platform === 'darwin') {
  const root = mkdtempSync(join(tmpdir(), 'pica-dictation-'));
  const hook = registerHooks({
    resolve(specifier, context, next) {
      if (specifier === 'electron') return { shortCircuit: true, url: 'data:text/javascript,export const app={isPackaged:true}' };
      return next(specifier, context);
    },
  });
  try {
    process.resourcesPath = root;
    const { voiceServices } = await import('./src/voice.ts');
    writeFileSync(join(root, 'pica-voice'), `#!/bin/sh
IFS= read -r options
printf '%s' "$options" > "${'${0%/*}'}/options"
IFS= read -r action
if [ "$action" = stop ]; then printf '%s' '{"text":"嗯，选片"}'; fi
`, { mode: 0o700 });
    const focused = () => Object.assign(new EventEmitter(), { isFocused: () => true });
    const window = Object.assign(focused(), { webContents: focused() });
    const options = { language: 'zh-CN', device: 'input-1', hotwords: ['选片'], cleanFiller: true };
    const service = voiceServices(window, { product: { async preferences({projectId}) {
      assert.equal(projectId, 'album');
      return {values:{locale:'en',voice:options}};
    } } });
    const { api } = service;
    const target = { projectId:'album', threadId:'active' };
    const text = api.startVoice(target);
    for (let i = 0; i < 50 && !existsSync(join(root,'options')); i++) await delay(25);
    assert.deepEqual(JSON.parse(readFileSync(join(root,'options'))), options);
    await api.stopVoice({ threadId:'other' });
    await api.stopVoice(target);
    assert.deepEqual(await text, {threadId:'active',text:'选片'});
    for (const stop of [() => api.cancelVoice(target), () => window.emit('blur'), () => window.emit('hide'),
      () => window.webContents.emit('blur'), () => service.visit('other')]) {
      const result = api.startVoice(target);
      await delay(35);
      await stop();
      assert.equal(await result, null);
    }
    const pending = api.startVoice(target);
    await api.cancelVoice(target);
    assert.equal(await pending,null);
    console.log('模拟语音管道的设备、语言、热词、去口癖、停止、取消、失焦、隐藏与线程切换通过。');
  } finally {
    hook.deregister();
    rmSync(root, { recursive: true, force: true });
  }
}
