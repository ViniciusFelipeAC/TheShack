import { ATTACHMENT_LIMITS, attachmentKind } from '@shack/shared';
import { useState } from 'react';
import { checkFile, type PendingFile, prepareImage, uploadAttachment } from './attach.ts';

/**
 * Os arquivos escolhidos para a próxima mensagem do chat ou tarefa da Oficina.
 * Cada um sobe assim que é escolhido: na hora de enviar, só faltam os ids.
 */
export function useAttachments(limit: number = ATTACHMENT_LIMITS.perMessage) {
  const [files, setFiles] = useState<PendingFile[]>([]);

  const patch = (key: string, p: Partial<PendingFile>) => setFiles((fs) => fs.map((f) => (f.key === key ? { ...f, ...p } : f)));
  const drop = (key: string) => setFiles((fs) => {
    const gone = fs.find((f) => f.key === key);
    if (gone?.preview) URL.revokeObjectURL(gone.preview);
    return fs.filter((f) => f.key !== key);
  });

  /** Sobe os que cabem no limite. Devolve o aviso quando algum ficou de fora. */
  const attach = (chosen: File[]): string | null => {
    const room = limit - files.length;
    for (const original of chosen.slice(0, Math.max(0, room))) {
      const key = crypto.randomUUID();
      const problem = checkFile(original.name, original.type, original.size);
      const isImage = original.type.startsWith('image/') || attachmentKind(original.name, original.type) === 'image';
      setFiles((fs) => [...fs, {
        key, name: original.name || 'arquivo', kind: isImage ? 'image' : attachmentKind(original.name, original.type), size: original.size,
        preview: null, status: problem ? 'error' : 'uploading', error: problem, attachment: null,
      }]);
      if (problem) continue;
      void (async () => {
        try {
          const file = await prepareImage(original);
          patch(key, { name: file.name, size: file.size, preview: file.type.startsWith('image/') ? URL.createObjectURL(file) : null });
          patch(key, { status: 'ready', attachment: await uploadAttachment(file) });
        } catch (err) {
          patch(key, { status: 'error', error: err instanceof Error ? err.message : 'Não consegui enviar o arquivo.' });
        }
      })();
    }
    return chosen.length > room ? `No máximo ${limit} anexos por vez.` : null;
  };

  const clear = () => {
    for (const f of files) if (f.preview) URL.revokeObjectURL(f.preview);
    setFiles([]);
  };

  const ready = files.filter((f) => f.status === 'ready');
  return {
    files, attach, drop, clear, ready,
    uploading: files.some((f) => f.status === 'uploading'),
    failed: files.find((f) => f.status === 'error') ?? null,
  };
}
