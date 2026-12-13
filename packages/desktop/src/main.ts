import { readHostKey } from '../../engine-adapter/src/host-key.ts';
import { app, dialog } from 'electron';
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
  const reason = ['EACCES', 'EPERM', 'EROFS'].includes(error?.code) ? '无法写入数据目录，请检查文件夹权限。'
    : error?.code === 'ENOSPC' ? '磁盘空间不足，请清理空间后重新打开。'
    : error?.code === 'ENOENT' ? '工作台资源不完整，请重新安装 Pica。'
    : '请检查数据目录是否已被占用、系统钥匙串是否已解锁。可在数据目录的 logs/daemon.log 查看启动记录。';
  if (values.headless) console.error(reason);
  else dialog.showErrorBox('Pica 启动失败', reason);
  app.exit(1);
});
