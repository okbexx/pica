import { useState } from 'react';
import { gatewayBase } from '@t3tools/contracts';
import { Plus, SlidersHorizontal, ChevronDown, RotateCcw, Trash2, Check } from 'lucide-react';
import { driverName, gateway, ProviderIcon } from '../ui/ProviderIcon.tsx';
import { Dialog, uid } from '../ui.tsx';
import type { Translate } from '../shared.ts';
import { formValues, useSettings } from './common.tsx';

const invalidEndpoint = (t: Translate) =>
  t(
    '请填写不含凭据、参数或片段的 HTTPS 或本机回环 HTTP 地址',
    'Use HTTPS or loopback HTTP without credentials, query or fragment',
  );
const pathKey = (driver: string) => (driver === 'acpRegistry' ? 'commandPath' : 'binaryPath');
function Fields({
  driver,
  name,
  settings = {},
}: {
  driver: string;
  name?: string;
  settings?: Record<string, unknown>;
}) {
  const { t } = useSettings();
  const isGateway = driver === gateway;
  const path = settings[isGateway ? 'baseUrl' : pathKey(driver)];
  const acp = driver === 'acpRegistry';
  return (
    <div className="ps-provider-fields">
      <label>
        {t('实例名称', 'Instance name')}
        <input
          required
          pattern=".*\S.*"
          name="name"
          autoComplete="off"
          defaultValue={name}
          placeholder={t('工作账号', 'Work account')}
        />
      </label>
      {driver !== 'cursor' && (
        <label key={driver}>
          {isGateway
            ? t('网关 API 根地址', 'Gateway API base URL')
            : t('CLI 可执行路径', 'CLI executable path')}
          <input
            type={isGateway ? 'url' : 'text'}
            name="path"
            required={isGateway || (acp && !settings.agentId)}
            autoComplete="off"
            spellCheck={false}
            defaultValue={typeof path === 'string' ? path : ''}
            placeholder={
              isGateway
                ? 'https://example.com/v1'
                : acp && !settings.agentId
                  ? t('本地 ACP 可执行文件', 'Local ACP executable')
                  : t('留空自动查找', 'Detect automatically')
            }
          />
        </label>
      )}
    </div>
  );
}

export function AddInstance({ created }: { created: (id: string) => void }) {
  const { api, config, t, run } = useSettings();
  const [open, show] = useState(false);
  const [driver, choose] = useState(gateway);
  const [saving, wait] = useState(false);
  const [error, warn] = useState('');
  const drivers = [...new Set([gateway, ...config.providers.map((p) => p.driver)])];
  const close = () => {
    if (!saving) show(false);
  };
  return (
    <>
      <button
        className="primary ps-add-instance"
        onClick={() => {
          choose(gateway);
          warn('');
          show(true);
        }}
      >
        <Plus />
        {t('添加实例', 'Add instance')}
      </button>
      {open && (
        <Dialog title={t('添加实例', 'Add instance')} close={close}>
          <form
            className="ps-provider-dialog"
            onSubmit={async (e) => {
              const f = formValues(e);
              if (saving) return;
              const path = f('path');
              const baseUrl = driver === gateway ? gatewayBase(path) : null;
              if (driver === gateway && !baseUrl) return warn(invalidEndpoint(t));
              const instanceId = 'p-' + uid();
              const settings = baseUrl
                ? { baseUrl }
                : driver === 'acpRegistry'
                  ? { source: 'local', commandPath: path }
                  : path
                    ? { binaryPath: path }
                    : undefined;
              wait(true);
              const ok = await run(() =>
                api.updateSettings({
                  patch: {},
                  providerInstanceMutation: {
                    operation: 'create',
                    instanceId,
                    instance: {
                      driver,
                      displayName: f('name'),
                      enabled: true,
                      ...(settings ? { config: settings } : {}),
                    },
                  },
                }),
              );
              wait(false);
              if (ok) {
                show(false);
                created(instanceId);
              } else
                warn(t('创建失败，请检查实例配置', 'Could not create the instance. Check its settings.'));
            }}
            onChange={() => warn('')}
          >
            <fieldset disabled={saving}>
              <legend>{t('驱动类型', 'Provider type')}</legend>
              <div className="ps-driver-grid">
                {drivers.map((value) => (
                  <label key={value}>
                    <input
                      type="radio"
                      name="driver"
                      value={value}
                      checked={driver === value}
                      onChange={() => choose(value)}
                    />
                    <ProviderIcon driver={value} />
                    {driverName(value, t)}
                    {driver === value && <Check />}
                  </label>
                ))}
              </div>
            </fieldset>
            <Fields driver={driver} />
            {error && <span role="alert">{error}</span>}
            <footer>
              <button type="button" onClick={close} disabled={saving}>
                {t('取消', 'Cancel')}
              </button>
              <button className="primary" disabled={saving}>
                {saving ? t('正在创建…', 'Creating…') : t('创建实例', 'Create instance')}
              </button>
            </footer>
          </form>
        </Dialog>
      )}
    </>
  );
}
export function Connection({
  driver,
  name,
  settings,
  canChangeUrl,
  save,
  remove,
  builtin,
}: {
  driver: string;
  name: string;
  settings: Record<string, unknown>;
  canChangeUrl: (url: string) => boolean;
  save: (displayName: string, config: Record<string, unknown>) => Promise<boolean>;
  remove?: (() => void) | undefined;
  builtin: boolean;
}) {
  const { t, report } = useSettings();
  const [confirm, ask] = useState(false);
  const [saving, wait] = useState(false);
  const isGateway = driver === gateway;
  return (
    <details
      className="ps-advanced"
      open={isGateway && !settings.baseUrl}
      onToggle={(e) => {
        if (!e.currentTarget.open) ask(false);
      }}
    >
      <summary>
        <SlidersHorizontal />
        {t('连接与高级配置', 'Connection & advanced settings')}
        <ChevronDown />
      </summary>
      <form
        key={JSON.stringify([name, settings.baseUrl, settings[pathKey(driver)]])}
        onSubmit={async (e) => {
          const f = formValues(e);
          if (saving) return;
          const next = { ...settings };
          if (isGateway) {
            const baseUrl = gatewayBase(f('path'));
            if (!baseUrl) return report(invalidEndpoint(t));
            if (!canChangeUrl(baseUrl))
              return report(t('换址前请先清除原密钥', 'Clear the existing key before changing the address'));
            next.baseUrl = baseUrl;
          } else if (driver !== 'cursor') {
            if (f('path')) next[pathKey(driver)] = f('path');
            else delete next[pathKey(driver)];
          }
          wait(true);
          await save(f('name'), next);
          wait(false);
        }}
      >
        <Fields driver={driver} name={name} settings={settings} />
        <footer>
          <button className="primary" disabled={saving}>
            {t('保存配置', 'Save settings')}
          </button>
          {remove &&
            (confirm ? (
              <>
                <button
                  type="button"
                  className="ps-red"
                  disabled={saving}
                  onClick={() => {
                    ask(false);
                    remove();
                  }}
                >
                  {builtin ? t('确认重置', 'Confirm reset') : t('确认移除', 'Confirm removal')}
                </button>
                <button type="button" onClick={() => ask(false)}>
                  {t('取消', 'Cancel')}
                </button>
              </>
            ) : (
              <button type="button" disabled={saving} className="ps-red" onClick={() => ask(true)}>
                {builtin ? <RotateCcw /> : <Trash2 />}
                {builtin ? t('重置实例', 'Reset instance') : t('移除实例', 'Remove instance')}
              </button>
            ))}
        </footer>
      </form>
    </details>
  );
}
