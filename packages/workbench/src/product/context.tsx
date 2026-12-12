import { createContext, useContext, useState, useEffect } from 'react';
import type { ProductViewProps, ProductInput, ProductOutput, ProductSnapshot } from '../shared.ts';
export type Scene = ProductSnapshot['scenarios'][number];
export type Evidence = ProductSnapshot['evidence'][number];
export interface Space extends ProductViewProps {
  book: ProductSnapshot;
  sources: ProductOutput['inspectSources'];
  edit: (action: ProductInput['edit']['action']) => Promise<boolean>;
  launch: (skill: ProductInput['launch']['skill'], changeId?: string) => void;
  busy: boolean;
  select: (id: string) => void;
}
export const Context = createContext<Space | null>(null);
export const useSpace = () => useContext(Context)!;
export const number = (i: number) => String(i + 1).padStart(2, '0');
export const split = (s: string) =>
  s
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean);
export function address(entry: string, base?: string) {
  const url = URL.parse(entry, entry.startsWith('/') && !entry.startsWith('//') ? base : undefined);
  return url && ['http:', 'https:'].includes(url.protocol) ? url.href : undefined;
}
// 缩略图只保留缩小后的像素，解码原图串行进行，避免同时驻留多张大图。
const thumbnails = new Map<string, Promise<string>>();
let queue = Promise.resolve();
export const cacheSize = () => thumbnails.size;
export const clearCache = () => thumbnails.clear();
export function Thumbnail({ id }: { id: string }) {
  const {
    api,
    project: { id: projectId },
    report,
  } = useSpace();
  const [src, set] = useState('');
  useEffect(() => {
    let active = true;
    const key = JSON.stringify([projectId, id]);
    let item = thumbnails.get(key);
    if (!item) {
      item = queue.then(async () => {
        const img = new Image();
        img.src = await api.product.image({ projectId, id });
        await img.decode();
        const canvas = document.createElement('canvas');
        const scale = Math.min(1, 576 / img.width, 864 / img.height);
        canvas.width = Math.max(1, img.width * scale);
        canvas.height = Math.max(1, img.height * scale);
        canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL('image/webp', 0.88);
      });
      queue = item.then(
        () => {},
        () => {
          thumbnails.delete(key);
        },
      );
      if (thumbnails.size >= 64) thumbnails.delete(thumbnails.keys().next().value!);
      thumbnails.set(key, item);
    }
    item
      .then((url) => {
        if (active) set(url);
      })
      .catch(report);
    return () => {
      active = false;
    };
  }, [projectId, id]);
  return src ? <img alt="" src={src} draggable={false} /> : null;
}
