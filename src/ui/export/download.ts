/** Browser download helpers for the export dialog. */
import { downloadBlob } from '@/persistence/fileIO';

export function downloadText(text: string, mime: string, filename: string): void {
  downloadBlob(new Blob([text], { type: `${mime};charset=utf-8` }), filename);
}

export function downloadBytes(bytes: Uint8Array, mime: string, filename: string): void {
  downloadBlob(new Blob([bytes as BlobPart], { type: mime }), filename);
}
