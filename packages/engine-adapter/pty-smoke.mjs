import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import {
  Failure, buildInfo, check, createProject, engine, environment, read, temporary, write,
} from '../../scripts/live-engine/harness.mjs';

// 离线验收不向终端传递模型凭据、代理或个人配置目录。
for (const key of Object.keys(environment)) {
  if (!/^(PATH|SYSTEMROOT|WINDIR|COMSPEC|PATHEXT|LANG|LC_ALL|TMPDIR|TEMP|TMP|GIT_.*)$/i.test(key)) {
    delete environment[key];
  }
}
if (process.platform !== 'win32') environment.SHELL = '/bin/sh';

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (error.code === 'ESRCH') return false;
    throw error;
  }
}

async function verifyPty({ close, waitForExit }) {
  await temporary('pty', async sample => {
    let daemonPid, shellPid;
    // PTY 需要系统 Git，保留 PATH 的同时禁止引擎探测本机模型和在线更新。
    mkdirSync(sample.data);
    write(sample.data, 'settings.json', JSON.stringify({
      enableProviderUpdateChecks: false,
      providerInstances: {
        codex: { driver: 'codex', enabled: false },
        claudeAgent: { driver: 'claudeAgent', enabled: false },
      },
    }));
    await engine({ ...sample, timeout: 30000 }, async ctx => {
      await createProject(ctx);
      daemonPid = JSON.parse(read(ctx.data, 'server-runtime.json')).pid;
      const { c } = ctx;
      const term = { threadId: randomUUID(), terminalId: 'term-1' };
      let output = '', closed = false, failed = false;
      ctx.subscriptions.push(c.subscribeTerminalEvents({}, event => {
        if (event.threadId !== term.threadId || event.terminalId !== term.terminalId) return;
        if (event.type === 'output') output += event.data;
        if (event.type === 'closed') closed = true;
        if (event.type === 'error') failed = true;
      }, () => { failed = true; }));
      const until = async matches => {
        while (!matches()) {
          check(!failed, '终端或事件订阅出错');
          await delay(10, undefined, { signal: ctx.signal });
        }
      };

      const session = await c.openTerminal({ ...term, cwd: ctx.repo, cols: 98, rows: 27 });
      shellPid = session.pid;
      check(session.status === 'running' && shellPid > 0 && alive(shellPid), '终端未启动');
      // 显式忽略 SIGTERM，稳定覆盖交互式 shell 需要二次信号的路径。
      const data = process.platform === 'win32'
        ? 'type shared.txt\rgit branch --show-current\r'
        : "trap '' TERM && cat shared.txt && git branch --show-current\r";
      await c.writeTerminal({ ...term, data });
      await until(() => output.includes(ctx.phrase) && output.includes(ctx.branch));
      if (close) {
        await c.closeTerminal({ ...term, deleteHistory: true });
        await until(() => closed);
        // 立即停机用例不能等 PID 消失，否则会错过后台回收被中断的窗口。
        if (waitForExit) await until(() => !alive(shellPid));
      }
      const { refs } = await c.listRefs({ cwd: ctx.repo });
      check(refs.some(ref => ref.current && ref.name === ctx.branch), '引擎返回的当前分支与终端不符');
    });
    check(!alive(daemonPid) && !existsSync(join(sample.data, 'server-runtime.json')), '守护进程未正常退出');
    check(!alive(shellPid), '守护进程退出后仍有终端进程残留');
  });
}

try {
  buildInfo();
  console.log('检查终端随守护进程退出');
  await verifyPty({ close: false });
  console.log('检查主动关闭终端后守护进程仍可使用');
  await verifyPty({ close: true, waitForExit: true });
  console.log('检查主动关闭终端后立即停机');
  await verifyPty({ close: true, waitForExit: false });
  console.log('PTY 读写与 Git 分支一致，三种关闭路径均无残留进程。');
} catch (error) {
  console.error(error instanceof Failure ? error.message : 'PTY 进程回收验收失败');
  process.exitCode = 1;
}
