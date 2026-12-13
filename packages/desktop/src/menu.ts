import { app, BrowserWindow, Menu } from 'electron';

export function installMenu(window: BrowserWindow, show: () => void) {
  if (process.platform !== 'darwin') return;
  const zh = app.getLocale().startsWith('zh');
  const command = (action: 'settings' | 'search') => () => {
    if (window.isDestroyed() || window.getChildWindows().some((child) => child.isModal())) return;
    show();
    window.webContents.send('pica:menu', action);
  };
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: app.name,
        submenu: [
          { role: 'about' },
          { type: 'separator' },
          { label: zh ? '设置…' : 'Settings…', accelerator: 'Cmd+,', click: command('settings') },
          { type: 'separator' },
          { role: 'services' },
          { type: 'separator' },
          { role: 'hide' },
          { role: 'hideOthers' },
          { role: 'unhide' },
          { type: 'separator' },
          { role: 'quit' },
        ],
      },
      { label: zh ? '文件' : 'File', submenu: [{ role: 'close' }] },
      { role: 'editMenu' },
      {
        label: zh ? '显示' : 'View',
        submenu: [
          // 键盘由工作台按用户绑定处理，菜单点击与它共用同一入口。
          {
            label: zh ? '搜索…' : 'Search…',
            accelerator: 'Cmd+K',
            registerAccelerator: false,
            click: command('search'),
          },
          { type: 'separator' },
          { role: 'resetZoom' },
          { role: 'zoomIn' },
          { role: 'zoomOut' },
          { type: 'separator' },
          { role: 'togglefullscreen' },
        ],
      },
      { role: 'windowMenu' },
    ]),
  );
}
