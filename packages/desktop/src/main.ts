import { readHostKey } from '../../engine-adapter/src/host-key.ts';
import { app } from 'electron';
import { parseArgs } from 'node:util';
import { startDesktop } from './runtime.ts';

const { values } = parseArgs({ args: process.argv.slice(app.isPackaged ? 1 : 2), strict: false, options: {
  headless: { type: 'boolean' }, 'key-stdin': { type: 'boolean' }, 'data-dir': { type: 'string' },
} });
const devUrl = app.isPackaged ? undefined : process.env.PICA_WORKBENCH_URL;
void startDesktop({
  ...(values['key-stdin'] ? { key: readHostKey() } : {}),
  ...(typeof values['data-dir'] === 'string' ? { directory: values['data-dir'] } : {}),
  ...(devUrl ? { devUrl } : {}), headless: values.headless === true,
}).then(result => {
  if (result) console.log(result.window ? 'Pica 工作台已启动。' : 'Pica 无窗口服务已启动。');
}).catch(error => {
  console.error(error?.code === 'ENOENT' ? '请先构建工作台或指定 PICA_WORKBENCH_URL。' : '桌面启动失败，请检查数据目录、钥匙串和工作台入口。');
  app.exit(1);
});
