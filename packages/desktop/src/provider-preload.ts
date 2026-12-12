import { ipcRenderer } from 'electron';
import { Terminal } from '@xterm/xterm';
import type { ProviderAuthInteraction } from '@t3tools/contracts';
import type { Prompt, Reply } from './provider-dialog.ts';

// 空白本地文档只有这个隔离世界的脚本。任何驱动文字都只写入文本节点或终端。
ipcRenderer.once('provider:prompt', (_event, prompt: Prompt) => {
  const send = (reply: Reply) => ipcRenderer.send('provider:reply', reply);
  const t = (zh: string, en: string) => prompt.locale === 'en' ? en : zh;
  const dark = prompt.theme === 'dark' || (prompt.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.lang = prompt.locale!;
  document.documentElement.className = dark ? 'dark' : '';
  const element = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '') => {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
  };
  const button = (text: string, run: () => void) => {
    const control = element('button', text);
    control.type = 'button';
    control.onclick = run;
    return control;
  };
  const body = element('main'), actions = element('footer');
  const cancel = button(t('取消', 'Cancel'), () => send({ type: 'cancel' }));
  const form = element('form');
  form.autocomplete = 'off';
  form.append(body, actions);
  const heading = element('h1', prompt.name);
  heading.dir = 'auto';
  document.body.append(heading, form);
  function primary(label: string, submit: () => void) {
    const go = element('button', label);
    go.type = 'submit';
    form.onsubmit = event => { event.preventDefault(); submit(); };
    actions.replaceChildren(cancel, go);
  }
  function field(label: string, secret = true) {
    const wrap = element('label', label);
    const input = element('input');
    input.type = secret ? 'password' : 'text';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.required = true;
    input.maxLength = 16384;
    wrap.append(input);
    body.append(wrap);
    return input;
  }
  const waiting = () => {
    body.replaceChildren(element('p', t('正在验证…', 'Verifying…')));
    form.onsubmit = event => event.preventDefault();
    actions.replaceChildren(...(prompt.action === 'login' ? [cancel] : []));
  };
  const labels = {
    login: t('登录', 'Sign in'), logout: t('退出登录', 'Sign out'),
    setSecret: t('保存', 'Save'), clearSecret: t('清除密钥', 'Clear key'),
  };
  if (prompt.target !== prompt.name) body.append(element('code', prompt.target));
  if (prompt.method) body.append(element('p', prompt.method));
  const secret = prompt.action === 'setSecret' ? field(t('密钥或服务密码', 'API key or service password')) : null;
  if (secret) { secret.maxLength = 8192; secret.focus(); }
  primary(labels[prompt.action], () => {
    send(secret ? { type: 'confirm', value: secret.value } : { type: 'confirm' });
    if (secret) secret.value = '';
    waiting();
  });
  addEventListener('keydown', event => {
    if (event.key === 'Escape' && !terminal && cancel.isConnected) cancel.click();
  });
  let terminal: Terminal | undefined, terminalId = '', offset = 0;
  ipcRenderer.on('provider:interaction', (_event, interaction: ProviderAuthInteraction | null) => {
    if (interaction?.type === 'terminal') {
      if (!terminal || interaction.id !== terminalId) {
        terminal?.dispose();
        terminalId = interaction.id;
        offset = 0;
        terminal = new Terminal({ cols: 80, rows: 24, fontSize: 13, lineHeight: 1.08, scrollback: 600,
          theme: { background: dark ? '#1a1c20' : '#ffffff', foreground: dark ? '#f6f7fa' : '#111316', cursor: '#7e8793' },
          linkHandler: { activate() {} }, logLevel: 'off',
        });
        const host = element('div');
        body.replaceChildren(host);
        terminal.open(host);
        terminal.onData(data => {
          for (let i = 0; i < data.length; i += 4096)
            send({ type: 'terminal', id: interaction.id, data: data.slice(i, i + 4096) });
        });
        terminal.focus();
      }
      const end = interaction.outputOffset ?? interaction.output.length;
      const delta = end - offset;
      if (delta < 0 || delta > interaction.output.length) terminal.reset();
      if (delta) terminal.write(delta > 0 ? interaction.output.slice(-delta) : interaction.output);
      offset = end;
      return;
    }
    terminal?.dispose();
    terminal = undefined;
    waiting();
    if (!interaction) return;
    const { id } = interaction;
    body.replaceChildren();
    if (interaction.type === 'credentials') {
      const fields = interaction.fields.map(item => ({ name: item.name, input: field(item.label, item.secret) }));
      fields[0]?.input.focus();
      primary(t('继续', 'Continue'), () => {
        const values = Object.fromEntries(fields.map(({ name, input }) => [name, input.value]));
        send({ type: 'credentials', id, values });
        for (const { input } of fields) input.value = '';
        waiting();
      });
      return;
    }
    body.append(element('code', interaction.url));
    if (interaction.type === 'deviceCode') {
      body.append(element('p', t('在浏览器中输入设备码', 'Enter this device code in your browser')), element('strong', interaction.userCode));
    }
    if (interaction.type === 'browser' && interaction.acceptsCallback) {
      body.append(button(t('粘贴回调地址', 'Paste callback URL'), () => {
        body.replaceChildren();
        const callback = field(t('回调地址', 'Callback URL'));
        callback.focus();
        primary(t('完成登录', 'Complete sign-in'), () => {
          send({ type: 'callback', id, value: callback.value });
          callback.value = '';
          waiting();
        });
      }));
    }
    primary(t('打开浏览器', 'Open browser'), () => {
      send({ type: 'browser', id });
      if (interaction.type === 'browser' && interaction.requiresConsent && !interaction.acceptsCallback) waiting();
    });
  });
});
