import { app } from 'electron';
import { createServer } from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { startDesktop } from './dist/runtime.mjs';

const directory = join(process.cwd(), 'data');
const repo = join(process.cwd(), 'sample');
const sample = createServer((request, response) => {
  response.setHeader('content-type', 'text/html; charset=utf-8');
  response.end(request.url === '/host' ? '<!doctype html><title>宿主</title>' :
    `<!doctype html><title>验收</title><button id="target" style="position:absolute;left:24px;top:24px;width:160px;height:56px" onclick="this.textContent='已点击'">圈点样例</button>`);
});
// 注册协议和应用目录必须在 Electron 就绪之前完成，端口由系统同步分配后再启动宿主。
sample.listen(0, '127.0.0.1');
await once(sample, 'listening');
const url = `http://127.0.0.1:${sample.address().port}`;
let host;
let stage = '启动';
const runtime = () => JSON.parse(readFileSync(join(directory, 'server-runtime.json'), 'utf8'));
async function until(predicate, timeout = 10000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { if (await predicate()) return; await delay(30); }
  throw new Error('等待条件超时');
}
async function test() {
  host = await startDesktop({ directory, key: randomBytes(32), devUrl: `${url}/host`, hidden: true });
  const { window, daemon } = host;
  const run = code => window.webContents.executeJavaScript(`(async () => {const api = window.pica; ${code}})()`);
  const threadId = randomUUID(), projectId = randomUUID();
  const modelSelection = { instanceId: 'codex', model: 'offline' };
  const options = { projectId, modelSelection, workspaceStrategy: { type: 'root' }, runtimeMode: 'approval-required', interactionMode: 'default' };
  const daemonPid = runtime().pid;
  assert.equal(runtime().host, '127.0.0.1');
  assert(runtime().port > 0);
  stage = '主窗口与项目';
  assert(await run(`return !!api && !api.token && !api.dispatchCommand && typeof require === 'undefined' && typeof process === 'undefined'`));
  await run(`window.env = ${JSON.stringify({ repo, threadId, projectId, options, url })};
    window.evt = { errors: [], tree: 0, detail: 0, out: '', previews: [] };
    window.fail = err => evt.errors.push(err);
    window.off = [api.desktop.onConnection(state => evt.state = state),
      api.watchConfig({}, config => evt.config = config, fail),
      api.watchShell({}, shell => {evt.shell = shell; evt.tree++}, fail),
      api.subscribePreviewEvents({}, e => evt.previews.push(e.type), fail)];
    await api.createProject({projectId: env.projectId, title:'窗口验收', workspaceRoot:env.repo, defaultModelSelection:env.options.modelSelection});
    await api.launchThread({...env.options, title:'样例线程', threadId: env.threadId, commandId:crypto.randomUUID()});
    off.push(api.watchThread({threadId:env.threadId}, detail => {evt.focused=detail; evt.detail++}, fail));`);
  await until(() => run(`return evt.config?.providers && evt.shell?.threads.some(t => t.id === env.threadId) && evt.focused?.projection.thread.id === env.threadId`));
  assert(await run(`return evt.focused.messages.length===0 && evt.focused.requests.approvals.length===0 && typeof evt.focused.projection.thread.createdAt==='string'`));
  await run(`await api.updateThreadMetadata({threadId: env.threadId, title: '已更新'});`);
  await until(() => run(`return evt.focused.projection.thread.title === '已更新' && evt.shell.threads.some(t=>t.title==='已更新')`));
  stage = '文件和差异';
  assert(await run(`const cwd = env.repo;
    const files=await api.listEntries({cwd,directoryPath:''});
    const search=await api.searchEntries({cwd,query:'sample',limit:10});
    const file=await api.readFile({cwd,relativePath:'sample.txt'});
    const diff=await api.getDiffPreview({cwd});
    return files.entries.some(f=>f.path==='sample.txt') && search.entries.some(f=>f.path==='sample.txt') &&
      file.contents.trim()==='changed' && diff.sources.some(s=>s.diff.includes('+changed'));`));
  stage = '产品与附件';
  assert(await run(`return (await api.product.snapshot({projectId:env.projectId})).project.id===env.projectId && !api.product.inject && !api.product.importHistory`));
  const fileBody = new Blob(['临时文本']);
  const file = await daemon.client.uploadAttachment({ type:'file', name:'sample.txt', mimeType:'text/plain', sizeBytes:fileBody.size },fileBody);
  assert(file.id.startsWith('pending-'));
  await run(`await api.deleteAttachment({attachmentId:${JSON.stringify(file.id)}})`);
  stage = '工作树';
  assert(await run(`const {worktree} = await api.createWorktree({cwd:env.repo, refName:'desk-sample',newRefName:'desk-review',path:null});
    const branch=(await api.listRefs({cwd:worktree.path})).refs.find(ref=>ref.current)?.name;
    await api.removeWorktree({cwd:env.repo,path:worktree.path});
    return branch==='desk-review'`));
  stage = '计划任务';
  assert(await run(`const task = {...env.options, title:'临时巡检', enabled:false, schedule:{type:'interval',everyMs:3600000},prompt:'仅读取目录'};
    const {task:{id}}=await api.upsertScheduledTask(task);
    await api.upsertScheduledTask({...task, id, requireExisting:true, title:'已编辑'});
    await api.setScheduledTaskEnabled({id,enabled:true});
    const active=(await api.listScheduledTasks()).tasks.some(t=>t.id===id && t.enabled && t.title==='已编辑');
    const { task: started } = await api.runScheduledTaskNow({id});
    await api.deleteScheduledTask({id});
    return started.runCount===1 && started.lastRunStatus==='succeeded' && active && !(await api.listScheduledTasks()).tasks.some(t=>t.id===id);`));
  console.log('主窗口装载、配置、项目线程快照与增量、产品、附件、文件、工作树、Diff、计划任务通过。');
  stage = '终端';
  const pid = await run(`window.term = { threadId: env.threadId, terminalId:'sample' };
    const opened = await api.openTerminal({...term, cwd: env.repo, cols:90, rows:24});
    window.detach=api.attachTerminal(term, e=>{if(e.update.type==='reset')evt.out=e.update.data; if(e.update.type==='append')evt.out+=e.update.data;evt.attached=true},fail);
    return opened.pid`);
  assert(pid>0);
  await until(() => run('return evt.attached'));
  await run(`await api.resizeTerminal({...term,cols:102, rows:31});await api.writeTerminal({...term, data:'git branch --show-current\\r'});`);
  await until(() => run(`return evt.out.includes('desk-sample')`));
  await run('detach();await api.closeTerminal({...term,deleteHistory:true})');
  console.log('真实 PTY 打开、挂接、调整尺寸、读取 Git 分支与关闭通过。');
  stage = '预览';
  const bounds = { x: 20, y: 20, width: 700, height: 480 };
  await run(`window.bounds=${JSON.stringify(bounds)};window.tab=await api.preview.focus({threadId:env.threadId,url:env.url,bounds,theme:'light'});`);
  const guest = window.contentView.children.at(-1).webContents;
  assert(await guest.executeJavaScript(`typeof window.pica==='undefined' && typeof require==='undefined' && typeof process==='undefined'`));
  assert(await run(`await api.preview.resize({...tab,bounds:{...bounds,width:640}});await api.preview.navigate({...tab,url:env.url+'/second'});
    const shot = await api.preview.capture(tab);window.shot=shot;
    return shot.width===640 && shot.height===480 && shot.url.endsWith('/second') && shot.theme==='light' && shot.dataUrl.startsWith('data:image/png;base64,');`));
  const cdp = (method, params) => guest.debugger.sendCommand(method, params);
  async function click() {
    for (const type of ['mousePressed','mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x:65,y:48,button:'left',clickCount:1 });
  }
  await click();
  assert.equal(await guest.executeJavaScript('document.querySelector("button").textContent'), '已点击');
  stage = '圈点';
  await run('window.picked = api.preview.pick(tab);');
  await until(() => guest.executeJavaScript(`!!document.querySelector('[data-t3code-annotation-ui]')`));
  await click();
  await cdp('Emulation.setFocusEmulationEnabled', { enabled:true });
  await until(() => guest.executeJavaScript(`document.activeElement.matches('[data-t3code-annotation-ui]')`));
  await cdp('Input.insertText', { text:'调整此处' });
  for (const type of ['keyDown','keyUp']) await cdp('Input.dispatchKeyEvent', {type, key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
  const result = await Promise.race([run('return await picked'), delay(9000).then(()=>{throw new Error('未收到圈点结果')})]);
  assert.equal(result?.submission,'attach');
  assert.equal(result.annotation.comment,'调整此处');
  assert.equal(result.annotation.elements[0].element.tagName,'button');
  assert(result.annotation.elements[0].element.selector);
  assert(result.annotation.screenshot?.dataUrl.startsWith('data:image/png;base64,'));
  assert(result.annotation.screenshot.cropRect.width < 640);
  stage = '草稿上下文';
  assert(await run(`const draft = await api.composeMessage({text:'核对代码',mentions:['sample.txt'],annotations:[(await picked).annotation],
    reviews:[{filePath:'sample.txt',side:'new',startLine:1,endLine:1,code:'changed',comment:'核对'}]});
    const records = draft.context.records;
    await api.startThreadTurn({threadId:env.threadId, message:draft, runtimeMode:'approval-required', interactionMode:'default'});
    window.messageId = draft.messageId;
    return draft.attachments.length===1 && records.length===4 && records.every(item=>draft.text.includes(item.contextId)) &&
      records.find(item=>item.kind==='preview-annotation').screenshotContextId===records.find(item=>item.kind==='image').contextId`));
  await run('await api.preview.hide(tab);await api.preview.show(tab);await api.preview.release(tab);');
  await until(() => run(`return evt.previews.includes('opened') && evt.previews.includes('closed')`));
  assert.equal(window.contentView.children.length,0);
  console.log('隔离访客、实时交互、调整视口、导航、同态截图、DOM 圈点与局部图通过。');
  stage = '离线回合';
  await until(() => run(`return evt.focused.projection.runs.some(r=>r.userMessageId===messageId && r.status==='failed')`), 30000);
  assert(await run(`const sent=evt.focused.messages.find(m=>m.id===messageId);
    return !sent.streaming && sent.attachments.length===1 && sent.context.records.length===4 &&
      evt.focused.projection.turnItems.some(i=>i.type==='error' && i.failure.class==='provider_error')`));
  stage = '断线恢复';
  await run(`evt.tree=0;evt.detail=0;`);
  process.kill(daemonPid, 'SIGTERM');
  await until(() => run(`return evt.state==='online' && evt.detail>0 && evt.tree>0 && evt.focused?.projection.thread.title==='已更新'`), 25000);
  assert.notEqual(runtime().pid, daemonPid);
  assert(await run(`const sent=evt.focused.messages.find(m=>m.id===messageId);
    const image=await api.getAttachmentImage({attachmentId:sent.attachments[0].id});
    return image===(await picked).annotation.screenshot.dataUrl`));
  console.log('离线发送、文件与行评引用、驱动失败终态、重启后按标识读取原图通过。');
  assert.equal(await run(`off.forEach(stop=>stop());return evt.errors.length`),0);
  writeFileSync(join(process.cwd(),'pids.json'),JSON.stringify([pid,daemonPid,runtime().pid]));
  console.log('Daemon 重启、重连、恢复订阅与取消通过。');
  sample.close();
  app.quit();
}
void test().catch(async error => {
  console.error('冒烟失败', stage, error.name, error.message.replaceAll(process.cwd(),'<临时目录>').slice(0,200));
  if (host) await host.daemon.stop();
  app.exit(1);
});
