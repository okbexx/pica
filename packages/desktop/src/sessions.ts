import { app, session, type Session } from 'electron';
import { createHash } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { INCOGNITO_BROWSER_PROFILE_ID } from '@t3tools/contracts';

const secured = new WeakSet<Session>();
export function denyPermissions(partition: Session) {
  if (secured.has(partition)) return partition;
  secured.add(partition);
  partition.setPermissionCheckHandler(() => false);
  partition.setPermissionRequestHandler((_sender, _permission, decide) => decide(false));
  partition.setDevicePermissionHandler(() => false);
  partition.setDisplayMediaRequestHandler((_request, decide) => decide(null));
  partition.on('will-download', event => event.preventDefault());
  return partition;
}

export function previewSession(profileId: string) {
  if (profileId === INCOGNITO_BROWSER_PROFILE_ID) {
    return denyPermissions(session.fromPartition('pica-private', { cache: false }));
  }
  const digest = createHash('sha256').update(profileId).digest('hex');
  return denyPermissions(session.fromPartition(`persist:pica-preview-${digest}`));
}

// 只统计 Chromium 可重新获取的 HTTP 缓存。包含上次打开过的身份，绝不遍历或清理业务文件。
export async function cacheSessions() {
  const entries = await readdir(join(app.getPath('sessionData'), 'Partitions'), { withFileTypes: true })
    .catch(error => { if (error.code !== 'ENOENT') throw error; return []; });
  const guests = entries.filter(item => item.isDirectory() && /^pica-preview-[a-f0-9]{64}$/.test(item.name))
    .map(item => denyPermissions(session.fromPartition(`persist:${item.name}`)));
  return [session.defaultSession, ...guests];
}
