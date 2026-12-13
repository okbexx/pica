import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Fingerprint, ScanLine, SlidersHorizontal, Smartphone } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import type { ProductOutput } from '../shared.ts';
import { Button, Input } from '../ui/Controls.tsx';
import { fuzzy, Toggle, useSettings } from './common.tsx';

type Settings = ProductOutput['companionSettings'];
type Code = ProductOutput['companionStart'];
const fingerprint = (value: string) => value.match(/.{4}/g)?.join(' ');

export function Companion() {
  const { query } = useSettings();
  return fuzzy(
    '远程与手机 扫码配对 设备 撤销 指纹 权限 高级 自托管 服务地址 Remote mobile phone pair QR device revoke fingerprint permissions self-hosted service URL',
    query,
  ) ? (
    <Devices />
  ) : null;
}

function Devices() {
  const {
    api: { product },
    shell: { projects },
    t,
    report,
    notify,
    locale,
  } = useSettings();
  const [data, set] = useState<Settings>();
  const [selecting, select] = useState(false);
  const [ids, choose] = useState<string[]>([]);
  const [code, display] = useState<Code>();
  const [seconds, count] = useState(0);
  const [busy, wait] = useState(false);
  const [revoke, confirm] = useState<string>();
  const [advanced, expand] = useState(false);
  const address = useRef<HTMLInputElement>(null);
  const active = useRef<string | null>(null);
  const mounted = useRef(false);
  const pair = code && data?.pairing?.id === code.id ? data.pairing : null;
  const labels = {
    read: t('查看', 'View'),
    review: t('审阅', 'Review'),
    dispatch: t('派活与对话', 'Tasks & replies'),
    deliver: t('交付', 'Delivery'),
  };
  const names = (list: string[]) =>
    list
      .map((id) => projects.find((p) => p.id === id)?.title ?? t('不可用项目', 'Unavailable project'))
      .join(' · ');
  const refresh = async () => set(await product.companionSettings({}));
  const cancel = () => {
    const id = active.current;
    active.current = null;
    display(undefined);
    if (id) void product.companionCancel({ id }).catch(report);
  };
  useEffect(() => {
    mounted.current = true;
    void refresh().catch(report);
    return () => {
      mounted.current = false;
      cancel();
    };
  }, []);
  useEffect(() => {
    if (!code) return;
    let pending = false;
    const tick = async () => {
      if (active.current !== code.id) return;
      const left = Math.ceil((code.expiresAt - Date.now()) / 1000);
      count(left);
      if (left <= 0) {
        cancel();
        notify(t('配对码已过期', 'Pairing code expired'));
        return;
      }
      if (pending) return;
      pending = true;
      try {
        const next = await product.companionSettings({});
        if (active.current !== code.id) return;
        set(next);
        if (next.pairing?.id !== code.id) cancel();
      } catch (error) {
        cancel();
        report(error);
      } finally {
        pending = false;
      }
    };
    void tick();
    const timer = setInterval(tick, 1000);
    const expiry = setTimeout(tick, Math.max(0, code.expiresAt - Date.now()));
    return () => {
      clearInterval(timer);
      clearTimeout(expiry);
    };
  }, [code]);
  async function run(action: () => Promise<void>) {
    wait(true);
    try {
      await action();
    } catch (error) {
      report(error);
    } finally {
      wait(false);
    }
  }
  if (!data) return null;
  const selected = ids.filter((id) => projects.some((p) => p.id === id));
  return (
    <div className="ps-block ps-phones">
      <div className="ps-inline ps-card-head">
        <h2>
          <Smartphone />
          {t('远程与手机', 'Remote & mobile')}
        </h2>
        {!selecting && (
          <Button
            className="ps-end"
            onClick={() => {
              if (!data.relayUrl) {
                expand(true);
                requestAnimationFrame(() => address.current?.focus());
                return;
              }
              choose([]);
              select(true);
              expand(false);
            }}
          >
            <ScanLine />
            {t('配对手机', 'Pair phone')}
          </Button>
        )}
      </div>
      {data.devices.map((device) => (
        <div className="ps-row ps-item" key={device.id}>
          <span>
            <span className="ps-inline">
              <Smartphone size={15} />
              <code>{fingerprint(device.fingerprint)}</code>
            </span>
            <span className="ps-inline ps-permissions">
              {names(device.projectIds)}{' '}
              {device.permissions.map((p) => (
                <span key={p}>{labels[p]}</span>
              ))}
            </span>
            <small>
              {device.lastSeenAt ? t('最近连接', 'Last connected') : t('已授权', 'Paired')} ·{' '}
              {new Date(device.lastSeenAt ?? device.createdAt).toLocaleString(locale)}
            </small>
          </span>
          {revoke === device.id ? (
            <>
              <Button onClick={() => confirm(undefined)}>{t('取消', 'Cancel')}</Button>
              <Button
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await product.companionRevoke({ id: device.id });
                    confirm(undefined);
                    await refresh();
                  })
                }
              >
                {t('确认撤销', 'Confirm revoke')}
              </Button>
            </>
          ) : (
            <Button onClick={() => confirm(device.id)}>{t('撤销', 'Revoke')}</Button>
          )}
        </div>
      ))}
      {selecting && (
        <div className="ps-pair">
          {!code ? (
            <>
              <strong>{t('允许访问的项目', 'Allow access to')}</strong>
              {!projects.length && <small>{t('请先打开一个项目', 'Open a project first')}</small>}
              <div className="ps-allow">
                {projects.map((p) => (
                  <div className="ps-row" key={p.id}>
                    <span>{p.title}</span>
                    <Toggle
                      label={p.title}
                      value={selected.includes(p.id)}
                      onChange={(checked) =>
                        choose(checked ? [...selected, p.id] : selected.filter((id) => id !== p.id))
                      }
                    />
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="ps-code">
              <div>
                <strong>
                  {pair?.fingerprint
                    ? t('核对手机上的指纹', 'Check the fingerprint on your phone')
                    : t('用 Pica 扫码', 'Scan with Pica')}{' '}
                  · {seconds}s
                </strong>
                <p>{names(pair?.projectIds ?? selected)}</p>
                {pair?.fingerprint && (
                  <>
                    <p>{pair.permissions.map((p) => labels[p]).join(' · ')}</p>
                    <code className="ps-inline">
                      <Fingerprint size={18} />
                      {fingerprint(pair.fingerprint)}
                    </code>
                  </>
                )}
                {pair && !pair.connected && <small>{t('正在连接…', 'Connecting…')}</small>}
              </div>
              {!pair?.fingerprint && (
                <QRCodeSVG
                  value={code.qr}
                  size={316}
                  marginSize={5}
                  level="M"
                  title={t('一次性配对码', 'One-time pairing code')}
                />
              )}
            </div>
          )}
          <div className="ps-inline">
            <Button
              disabled={busy}
              onClick={() => {
                cancel();
                select(false);
              }}
            >
              {t('取消', 'Cancel')}
            </Button>
            {!code ? (
              <Button
                disabled={busy || !selected.length}
                className="primary"
                onClick={() =>
                  run(async () => {
                    const result = await product.companionStart({ projectIds: selected });
                    if (!mounted.current) {
                      await product.companionCancel({ id: result.id });
                      return;
                    }
                    active.current = result.id;
                    count(Math.ceil((result.expiresAt - Date.now()) / 1000));
                    display(result);
                  })
                }
              >
                {t('生成配对码', 'Create pairing code')}
              </Button>
            ) : (
              pair?.fingerprint && (
                <Button
                  className="primary"
                  disabled={busy || !pair.connected || seconds <= 0}
                  onClick={() =>
                    run(async () => {
                      if (!pair.fingerprint || Date.now() >= pair.expiresAt) return;
                      await product.companionApprove({ id: pair.id, fingerprint: pair.fingerprint });
                      active.current = null;
                      display(undefined);
                      select(false);
                      await refresh();
                    })
                  }
                >
                  {t('指纹一致，允许访问', 'Fingerprints match · Allow access')}
                </Button>
              )
            )}
          </div>
        </div>
      )}
      {!selecting && (
        <details className="ps-advanced" open={advanced} onToggle={(e) => expand(e.currentTarget.open)}>
          <summary>
            <SlidersHorizontal />
            {t('自托管服务地址', 'Self-hosted service URL')}
            <ChevronDown />
          </summary>
          <form
            key={data.relayUrl}
            onSubmit={(e) => {
              e.preventDefault();
              const relayUrl = String(new FormData(e.currentTarget).get('url')).trim();
              void run(async () => {
                set(await product.companionConfigure({ relayUrl }));
                expand(false);
                notify(t('已保存', 'Saved'));
              });
            }}
          >
            <label className="ps-control ps-grow">
              {t('服务地址', 'Service URL')}
              <Input
                ref={address}
                name="url"
                type="url"
                aria-label={t('服务地址', 'Service URL')}
                placeholder="https://"
                autoComplete="off"
                defaultValue={data.relayUrl}
                disabled={!!data.devices.length}
              />
            </label>
            {!data.devices.length && (
              <Button type="submit" disabled={busy} className="primary">
                {t('保存', 'Save')}
              </Button>
            )}
          </form>
          <small>
            {data.devices.length
              ? t('更换地址前，请先撤销已配对的设备。', 'Revoke paired devices before changing the address.')
              : t('留空使用默认地址。', 'Leave blank to use the default address.')}
          </small>
        </details>
      )}
    </div>
  );
}
