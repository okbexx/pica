import { randomUUID } from 'node:crypto';
import {
  ChatAttachmentId, KnownComposerContextRecord, MessageId, getProviderAttachmentLimitError,
  type ChatAttachment, type PreviewAnnotationPayload, type UploadChatAttachment,
} from '@t3tools/contracts';
import type { StartThreadTurnInput } from '@t3tools/client-runtime/operations/commands';
import { formatComposerContextReference, toKindScopedComposerContextId } from '@t3tools/shared/composerContextReferences';
import * as Schema from 'effect/Schema';

export interface MessageDraft {
  text: string;
  messageId?: MessageId;
  mentions?: readonly string[];
  attachments?: readonly (ChatAttachment | UploadChatAttachment)[];
  annotations?: readonly PreviewAnnotationPayload[];
  reviews?: readonly {
    filePath: string; side: 'old' | 'new'; startLine: number; endLine: number;
    code: string; comment: string; sectionId?: string; sectionTitle?: string;
  }[];
}
const contextId = (kind: string) => toKindScopedComposerContextId(kind, randomUUID());
const decode = Schema.decodeUnknownSync(KnownComposerContextRecord);

// 上游按引用在正文中的位置装配上下文。图片只随附件传递，正文保留引用和用户批注。
export async function composeMessage(draft: MessageDraft): Promise<StartThreadTurnInput['message']> {
  const records: KnownComposerContextRecord[] = [];
  const attachments: (ChatAttachment | UploadChatAttachment)[] = [];
  function add(record: KnownComposerContextRecord) {
    records.push(decode(record));
    return record.contextId;
  }
  function attach(file: ChatAttachment | UploadChatAttachment) {
    const id = file.id ?? ChatAttachmentId.make(randomUUID());
    attachments.push({ ...file, id });
    const kind = file.type === 'image' ? 'image' : 'file';
    return add({ version: 1, kind, contextId: contextId(kind), attachmentId: id, label: file.name.slice(0, 200),
      name: file.name, mimeType: file.mimeType, sizeBytes: file.sizeBytes });
  }
  for (const path of draft.mentions ?? []) {
    add({ version: 1, kind: 'mention', contextId: contextId('mention'), label: `@${path}`.slice(0, 200), path });
  }
  for (const file of draft.attachments ?? []) attach(file);
  for (const review of draft.reviews ?? []) {
    const { filePath, side, startLine, endLine } = review;
    const rangeLabel = `${side === 'old' ? '旧侧' : '新侧'} L${startLine}–L${endLine}`;
    add({ version: 1, kind: 'review-comment', contextId: contextId('review-comment'),
      sectionId: review.sectionId ?? 'working-tree', sectionTitle: review.sectionTitle ?? '工作区',
      filePath, rangeLabel, startIndex: startLine, endIndex: endLine, text: review.comment, diff: review.code,
      label: `${filePath} ${rangeLabel}`.slice(0, 200) });
  }
  for (const note of draft.annotations ?? []) {
    const dataUrl = note.screenshot?.dataUrl;
    const screenshotContextId = dataUrl ? attach({ type: 'image', name: 'preview.png', mimeType: 'image/png',
      sizeBytes: Buffer.byteLength(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64'), dataUrl }) : undefined;
    const { elements, regions, strokes, pageUrl, pageTitle, comment, styleChanges } = note;
    const targetSummary = `${elements.length} 个元素、${regions.length} 个区域、${strokes.length} 条标记`;
    add({ version: 1, kind: 'preview-annotation', contextId: contextId('preview-annotation'),
      label: (comment || targetSummary).slice(0, 200), annotationId: note.id, pageUrl, pageTitle, comment, targetSummary,
      ...(screenshotContextId ? { screenshotContextId } : {}),
      elements: elements.map(({ element }) => ({ ...element,
        htmlPreview: element.htmlPreview.slice(0, 8000), styles: element.styles.slice(0, 8000),
      })),
      elementIds: elements.map(item => item.id), regionCount: regions.length, strokeCount: strokes.length,
      styleChanges: styleChanges.map(edit => `${edit.selector ?? edit.targetId} ${edit.property} ${edit.previousValue} → ${edit.value}`),
      styleChangeDetails: styleChanges,
    });
  }
  const violation = getProviderAttachmentLimitError(attachments);
  if (violation) throw new Error(violation);
  const suffix = records.map(formatComposerContextReference).join(' ');
  return { messageId: draft.messageId ?? MessageId.make(randomUUID()), role: 'user', attachments,
    text: [draft.text, suffix].filter(Boolean).join('\n\n'), ...(records.length ? { context: { version: 1, records } } : {}) };
}
