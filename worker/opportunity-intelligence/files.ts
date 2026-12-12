import type { IntakeDocument } from '../../src/app/models/opportunity-intake';

export const PRIVATE_PREFIX = 'opportunity-evidence/';
export const MAX_EVIDENCE_BYTES = 25 * 1024 * 1024;
const LINK_SECONDS = 120;
export interface PrivateEvidence {
  document: IntakeDocument;
  signingKey: string;
}

export function evidenceKey(assessmentId: string, fileId: string) {
  return `${PRIVATE_PREFIX}${assessmentId}/${fileId}`;
}

export function validateEvidence(name: string, bytes: Uint8Array): boolean {
  if (!name || name.length > 255 || /[/\\\x00-\x1f]/.test(name) ||
      !bytes.length || bytes.length > MAX_EVIDENCE_BYTES) return false;
  const extension = name.split('.').pop()?.toLowerCase();
  const decoder = new TextDecoder();
  if (extension === 'pdf') return decoder.decode(bytes.subarray(0, 5)) === '%PDF-';
  if (extension === 'csv') return !bytes.includes(0);
  if (extension !== 'docx' && extension !== 'xlsx') return false;
  // Inspect the ZIP directory without inflating untrusted archive entries.
  const directoryEnd = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (directoryEnd.getUint32(i, true) !== 0x06054b50) continue;
    let offset = directoryEnd.getUint32(i + 16, true);
    const count = directoryEnd.getUint16(i + 10, true);
    const part = extension === 'docx' ? 'word/document.xml' : 'xl/workbook.xml';
    let hasPart = false;
    let hasTypes = false;
    for (let entry = 0; entry < count; entry++) {
      if (offset + 46 > i || directoryEnd.getUint32(offset, true) !== 0x02014b50) return false;
      const length = directoryEnd.getUint16(offset + 28, true);
      const nameStart = offset + 46;
      const next = nameStart + length + directoryEnd.getUint16(offset + 30, true) + directoryEnd.getUint16(offset + 32, true);
      if (next > i) return false;
      const path = decoder.decode(bytes.subarray(nameStart, nameStart + length));
      hasTypes ||= path === '[Content_Types].xml';
      hasPart ||= path === part;
      offset = next;
    }
    return hasTypes && hasPart;
  }
  return false;
}

async function signatureKey(file: PrivateEvidence) {
  return crypto.subtle.importKey('raw', new TextEncoder().encode(file.signingKey),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

function signedMessage(path: string, expires: number) {
  return new TextEncoder().encode(`${path}\n${expires}`);
}

export async function signDownload(path: string, file: PrivateEvidence) {
  const expires = Math.floor(Date.now() / 1000) + LINK_SECONDS;
  const bytes = await crypto.subtle.sign('HMAC', await signatureKey(file), signedMessage(path, expires));
  const signature = Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
  return `${path}?expires=${expires}&signature=${signature}`;
}

export async function verifyDownload(url: URL, file: PrivateEvidence) {
  const expires = Number(url.searchParams.get('expires'));
  const signature = url.searchParams.get('signature') ?? '';
  const now = Math.floor(Date.now() / 1000);
  if (!Number.isInteger(expires) || expires <= now || expires > now + LINK_SECONDS ||
      !/^[0-9a-f]{64}$/.test(signature)) return false;
  const bytes = Uint8Array.from(signature.match(/../g)!, pair => parseInt(pair, 16));
  return crypto.subtle.verify('HMAC', await signatureKey(file), bytes, signedMessage(url.pathname, expires));
}
