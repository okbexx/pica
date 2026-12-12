import { buildInfo, check, engine, Failure, temporary } from './harness.mjs';
import { delegate, interrupt, recovery, rollback } from './cases.mjs';

const tests = {
  recovery,
  delegate: ctx => engine(ctx, delegate),
  interrupt: ctx => engine(ctx, interrupt),
  rollback: ctx => engine(ctx, rollback),
  'acp-negative': async ctx => (await import('./acp.mjs')).negative(ctx),
  acp: async ctx => engine(ctx, (await import('./acp.mjs')).acp),
};

function failure(error) {
  if (error instanceof Failure) return error.message;
  if (['OrchestrationV2DispatchCommandError', 'OrchestrationV2ThreadLaunchError', 'ServerSettingsError',
    'ProjectMutationError', 'ProviderSetupError', 'OrchestrationV2GetThreadProjectionError'].includes(error?._tag)) return error._tag;
  return '启动、RPC 或本地操作发生异常，已省略原始日志';
}

async function main(args) {
  if (args.includes('--help')) {
    console.log(`用法  node scripts/live-engine/run.mjs [${Object.keys(tests).join(' | ')}] ...
无参数时依次执行所有项目。除 acp-negative 外，实跑会消耗本机已登录账号的模型额度。
模型通过 PICA_CODEX_MODEL、PICA_CLAUDE_MODEL、PICA_ACP_MODEL 选择。详情见同目录说明。`);
    return;
  }
  const names = [...new Set(args.length ? args : Object.keys(tests))];
  check(names.every(name => Object.hasOwn(tests, name)), '未知分项，请用 --help 查看');
  const timeout = Number(process.env.PICA_LIVE_TIMEOUT ?? 240) * 1000;
  check(Number.isSafeInteger(timeout) && timeout >= 10000 && timeout <= 1800000, '每项超时须为 10 至 1800 秒');
  buildInfo();
  for (const name of names) {
    console.log(`[开始] ${name}`);
    try {
      await temporary(name, ctx => tests[name]({ ...ctx, timeout }));
      console.log(`[通过] ${name}`);
    } catch (error) {
      console.error(`[未通过] ${name}  ${failure(error)}`);
      process.exitCode = 1;
      if (error instanceof Failure && error.message === '用户中止') break;
    }
  }
}

try { await main(process.argv.slice(2)); }
catch (error) {
  console.error(`[未启动] ${failure(error)}`);
  process.exitCode = 2;
}
