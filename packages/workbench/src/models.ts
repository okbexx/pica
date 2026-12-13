import { resolveProjectSettings } from '@t3tools/shared/projectSettings';
import {
  resolveProjectProviderInstanceEnabled,
  type ServerSettings,
  type ProjectId,
  type ProviderInstanceId,
} from '@t3tools/contracts';
import type { Config, Project, Thread, Translate } from './shared.ts';

type Provider = Config['providers'][number];
export type Entry = { slug: string; name: string; channel: string };

export function channelOf(model: Provider['models'][number]): Entry {
  const suffix = /^(.+?)\s*·\s*([^·]+)$/u.exec(model.name);
  return {
    slug: model.slug,
    name: suffix?.[1]?.trim() || model.name,
    channel: suffix?.[2]?.trim() || model.subProvider?.trim() || '',
  };
}

type Selection = Thread['modelSelection'];
export const modelKey = (s: Pick<Selection, 'model' | 'instanceId'>) =>
  JSON.stringify([s.instanceId, s.model]);
export const diagnostic = (text: string) =>
  text
    .replaceAll('T3 Code', 'Pica')
    .replace(/\b(?:Bearer|Basic)\s+[^\s,;]+/gi, '[…]')
    .replace(
      /\b(?:[\w-]*(?:token|secret|password|api[_-]?key|authorization))['"]?\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi,
      '[…]',
    )
    .replace(/\bsk-[\w-]{12,}/g, '[…]');

export function effective(config: Config, project: Project) {
  return resolveProjectSettings(
    config.settings as unknown as ServerSettings,
    project.id as ProjectId,
    project as Parameters<typeof resolveProjectSettings>[2],
  ).settings;
}
export function providerProblem(p: Provider, t: Translate) {
  if (p.availability === 'unavailable') return t('驱动不可用', 'Driver unavailable');
  if (!p.enabled || p.status === 'disabled') return t('未启用', 'Disabled');
  if (!p.installed && p.status === 'warning' && /checking|not been checked/i.test(p.message ?? ''))
    return t('正在检查', 'Checking');
  if (!p.installed) return t('未检测到安装', 'Installation not found');
  if (p.auth.status === 'unauthenticated') return t('需要登录或设置密钥', 'Sign in or set a key');
  if (p.status === 'error') return t('连接失败', 'Connection failed');
  if (p.setup?.canAuthenticate && p.status === 'warning' && p.auth.status === 'unknown' && !p.models.length)
    return t('请登录以获取模型', 'Sign in to load models');
  if (!p.models.length) return t('暂无可用模型', 'No models available');
  return '';
}
const usable = (p: Provider) =>
  p.enabled &&
  p.installed &&
  p.availability !== 'unavailable' &&
  p.status !== 'disabled' &&
  p.status !== 'error' &&
  p.auth.status !== 'unauthenticated';
// 运行时可能因其他项目启用而加载实例，实际选择范围由当前项目决定。
export function providerEnabled(config: Config, provider: Provider, project?: Project | null) {
  return resolveProjectProviderInstanceEnabled(
    config.settings as unknown as ServerSettings,
    project ? (project.id as ProjectId) : null,
    provider.instanceId as ProviderInstanceId,
  );
}
export function enabledProviders(config: Config, project?: Project) {
  return config.providers.filter((provider) => providerEnabled(config, provider, project));
}
export function models(config: Config, project?: Project) {
  return enabledProviders(config, project)
    .flatMap((provider) =>
      provider.models.map((model) => {
        const selection = { instanceId: provider.instanceId, model: model.slug };
        const rank = !usable(provider) ? 0 : provider.status === 'ready' ? 2 : 1;
        const favorite = config.settings.favorites?.some(
          (f) => f.provider === provider.instanceId && f.model === model.slug,
        );
        return { provider, model, selection, key: modelKey(selection), rank, favorite: Number(!!favorite) };
      }),
    )
    .sort((a, b) => b.rank - a.rank || b.favorite - a.favorite);
}
export type ModelList = ReturnType<typeof models>;
export function modelItems(list: ModelList, t: Translate) {
  return list.map(({ provider, model, key, rank }) => {
    const issue = providerProblem(provider, t) || (rank === 1 ? t('需检查', 'Warning') : '');
    return {
      value: key,
      disabled: !rank,
      label: [issue, provider.displayName ?? provider.instanceId, model.name].filter(Boolean).join(' · '),
      title: issue && provider.message ? diagnostic(provider.message) : undefined,
    };
  });
}
export function defaultModel(
  list: ModelList,
  ...preferences: (Selection | undefined | null)[]
): Selection | undefined {
  const best = list.filter((x) => x.rank && x.rank === list[0]?.rank);
  return (
    preferences.find((p) => p && best.some((x) => x.key === modelKey(p))) ??
    best.find((x) => x.model.isDefault)?.selection ??
    best[0]?.selection
  );
}
