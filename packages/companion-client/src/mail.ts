import { RelayClient, RelayError } from "@pica/companion-protocol";

// 通知、定时补拉和恢复前台共用一个消费者。扫描时的新唤醒合并到下一轮。
export function mailbox(relay: RelayClient, inbox: string, hooks: {
  accept(data: Uint8Array): Promise<void>;
  after(): Promise<void>;
  connected(value: boolean): void;
}) {
  let stopped = false, again = false, active = false;
  async function drain() {
    let after = 0;
    let complete = true;
    while (!stopped) {
      const items = await relay.list(inbox, after);
      if (stopped) return;
      hooks.connected(true);
      for (const { seq, id } of items) {
        if (stopped) return;
        after = seq;
        try {
          const data = await relay.read(inbox, id);
          if (stopped) return;
          await hooks.accept(data);
          if (!stopped) await relay.remove(inbox, id);
        } catch (error) {
          // 缺失的大图或单个暂时不可用的收件人不能挡住其余设备和已经到达的回执。
          if (!(error instanceof RelayError && error.status === 404)) complete = false;
        }
      }
      if (items.length < 64) break;
    }
    if (!stopped) await hooks.after();
    if (!stopped && !complete) hooks.connected(false);
  }
  async function wake() {
    if (active) { again = true; return; }
    active = true;
    while (!stopped) {
      again = false;
      try { await drain(); } catch { if (!stopped) hooks.connected(false); }
      if (!again) break;
    }
    active = false;
  }
  const unwatch = relay.watch(inbox, () => void wake());
  const timer = setInterval(() => void wake(), 10_000);
  return {
    wake,
    stop() { stopped = true; clearInterval(timer); unwatch(); },
  };
}
