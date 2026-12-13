import { PROVIDER_DISPLAY_NAMES } from '@t3tools/contracts';
import { Aperture, Box, CodeXml, Globe, Hexagon, Orbit, Pi, Unplug, type LucideIcon } from 'lucide-react';
import type { Translate } from '../shared.ts';

export const gateway = 'openai-compatible';
const icons: Record<string, LucideIcon> = {
  codex: Aperture,
  cursor: Box,
  opencode: CodeXml,
  grok: Orbit,
  muse: Hexagon,
  pi: Pi,
  [gateway]: Globe,
};
export function ProviderIcon({ driver }: { driver: string }) {
  if (driver === 'claudeAgent' || driver === 'antigravity') {
    return (
      <svg className="ps-glyph" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
        {driver === 'claudeAgent' ? (
          <path d="m11 9 1-8 2 .3-1.4 8 5.5-6 1.5 1.4-5.4 5.8L22 8.4l.6 2.3-7.8 1.2 8 3.1-.9 2-7.6-3.4 4.4 7-1.9 1.2-4-7.2-.2 8.4-2.5-.2.9-8.2-5.5 6.5-1.6-1.4 5.8-6.5-8 3.4-.8-2.1L9 12l-8-.5V9.3l8.1 1.4-6.4-5 1.5-1.8L10.4 9 7 1.8l2-.9Z" />
        ) : (
          <path d="M1 18.7C6.8 17 6.6 3.4 12 3.4s5.2 13.6 11 15.3l-.7 2C15.9 20 15.2 11.5 12 11.5S8.1 20 1.7 20.7Z" />
        )}
      </svg>
    );
  }
  const Mark = icons[driver] ?? Unplug;
  return <Mark aria-hidden />;
}
export function driverName(driver: string, t: Translate) {
  return driver === gateway
    ? t('OpenAI 兼容网关', 'OpenAI-compatible')
    : (PROVIDER_DISPLAY_NAMES[driver as keyof typeof PROVIDER_DISPLAY_NAMES] ?? driver);
}
