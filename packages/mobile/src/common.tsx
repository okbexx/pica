import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react';
import { createCompanion, type CompanionState, type Permission } from '@pica/companion-client';
import { X } from 'lucide-react';
import { storage } from './native.ts';

export const client = createCompanion(storage);
export type Translate = (zh: string, en: string) => string;
export type Panel =
  | 'settings'
  | 'update'
  | 'receipts'
  | 'permissions'
  | 'disconnect'
  | 'comment'
  | 'reject'
  | 'deliver';
export const Context = createContext<{
  t: Translate;
  state: CompanionState;
  busy: boolean;
  online: boolean;
  show: (panel: Panel | null) => void;
  panel: Panel | null;
  error: string;
  run: (operation: () => Promise<unknown>) => Promise<void>;
} | null>(null);
export const useApp = () => useContext(Context)!;
export function Mark() {
  return (
    <svg viewBox="0 0 32 32" fill="currentColor" aria-hidden="true">
      <path d="M2 2h8v28H2zM12 2h7a10 10 0 0 1 0 20h-7v-7h7a3 3 0 1 0 0-6h-7zM12 10.5h6.5a1.5 1.5 0 1 1 0 3H12z" />
    </svg>
  );
}
export function Sheet({ title, children }: { title: string; children: ReactNode }) {
  const { t, show, error } = useApp();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={() => show(null)}
      onClick={(e) => {
        if (e.target === e.currentTarget) show(null);
      }}
    >
      <section>
        <header>
          <h2>{title}</h2>
          <button aria-label={t('关闭', 'Close')} onClick={() => show(null)}>
            <X />
          </button>
        </header>
        {children}
        {error && (
          <p className="issue" role="alert">
            {error}
          </p>
        )}
      </section>
    </dialog>
  );
}
export const permissionNames = (t: Translate): Record<Permission, string> => ({
  read: t('查看项目与对话', 'View projects and threads'),
  review: t('审阅与反馈', 'Review & comment'),
  dispatch: t('派活与继续对话', 'Start tasks & reply'),
  deliver: t('交付', 'Deliver changes'),
});
export const print = (value: string) => value.match(/.{4}/g)?.join(' ');
export const time = (value: string | number, t: Translate) =>
  new Date(value).toLocaleTimeString(t('zh-CN', 'en'), {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
const translations: Record<string, string> = {
  请先完成当前扫码: 'Finish the current scan first.',
  '无法打开扫码，请重试': 'Could not start scanning. Try again.',
  '请允许使用相机，或从照片选择二维码': 'Allow camera access or choose a QR code from Photos.',
  '相机不可用，请从照片选择二维码': 'Camera unavailable. Choose a QR code from Photos.',
  '未识别到二维码，请选择清晰的图片': 'No QR code found. Choose a clearer photo.',
  '配对码无效或已过期，请重新扫码。': 'Invalid or expired code. Scan a new code.',
  '配对已过期，请重新扫码。': 'Pairing expired. Scan again.',
  '电脑已撤销这台设备的授权。': 'The computer revoked access for this phone.',
  无法读取本机数据: 'Could not read local data.',
  无法保存本机数据: 'Could not save local data.',
  无法清除本机数据: 'Could not clear local data.',
  '本机图片不完整，请重新同步': 'Image incomplete. Sync again.',
  '当前操作不可用，请刷新后重新检查权限和内容。': 'Action unavailable. Refresh and check access and content.',
  '内容为空、过长或含敏感信息，请修改后再试。':
    'Check the length and remove sensitive information or commands.',
  '请求已过期，请在电脑核对执行结果。': 'Expired. Check the result on your computer.',
  '请求已过期，请刷新后重新操作。': 'Expired. Refresh before trying again.',
  '分支、方案、对话或证据已变化，请刷新后重新检查。':
    'The branch, plan, thread or evidence changed. Refresh and review again.',
  '项目或操作未获授权，请在电脑重新检查。': 'Check project and action permissions on your computer.',
  '对话已归档或不在授权范围。': 'Thread archived or outside your access.',
  '图片过大，请在电脑查看。': 'Image too large. View it on your computer.',
  '此设备未获该项目或操作的授权。': 'This device cannot access the project or action.',
  '请求内容无效或含敏感信息。': 'Request invalid or contains sensitive information.',
  '交付过程已中断，请在电脑核对实际结果。不会自动重试。':
    'Delivery interrupted. Check your computer. No automatic retry.',
  '执行中断，请在电脑核对后重新操作。': 'Interrupted. Check your computer before trying again.',
  '交付条件已变化或操作失败，请在电脑重新检查分支和权限。':
    'Delivery changed or failed. Check the branch and permissions on your computer.',
  '请先在电脑完成当前审批或核对线程状态。':
    'Complete the pending approval or check the thread on your computer.',
  '请先在电脑选择可用的项目模型和工作区。': 'Choose a project model and workspace on your computer.',
  '任务未成功发起，请在电脑检查。': 'Task could not start. Check your computer.',
  '任务已发起，请在对话中查看进度。': 'Task started. Follow progress in the thread.',
  '消息已排入当前对话。': 'Message queued in this thread.',
  '审阅已保存。': 'Review saved.',
  '意见已保存。': 'Comment saved.',
  '本地分支已合并。': 'Local branch merged.',
  '合并请求已创建。': 'Pull request created.',
  '已关联现有合并请求。': 'Existing pull request linked.',
  '已推送至核准的远端分支。': 'Pushed to the approved remote branch.',
  暂时无法检查更新: 'Could not check for updates.',
  正在准备安装: 'Preparing installation.',
  请重新检查更新: 'Check for updates again.',
  '安装包校验失败，已停止更新': 'Package verification failed. Update stopped.',
  '无法下载或校验安装包，请重试': 'Download or verification failed. Try again.',
  未获得系统安装权限: 'Allow installation in system settings.',
  请重新下载安装包: 'Download the update again.',
  无法打开系统安装器: 'Could not open the system installer.',
};
export function localize(text: string, t: Translate) {
  return t(text, translations[text] ?? text);
}
