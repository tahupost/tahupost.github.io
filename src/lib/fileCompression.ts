/**
 * Automatic high-quality client-side compression utilities for learning activity
 * photos (up to 5 MB input -> compressed to hundreds of KB near-original quality)
 * and document files (up to 2 MB input -> lossless GZIP when effective + Firestore chunking).
 */

export const ACTIVITY_PHOTO_MAX_BYTES = 5 * 1024 * 1024; // 5 MB
export const ACTIVITY_DOC_MAX_BYTES = 2 * 1024 * 1024; // 2 MB
export const ACTIVITY_PHOTO_MAX_DATAURL_CHARS = 440_000; // safely below Firestore 450,000 rule limit
export const DOCUMENT_CHUNK_CHAR_SIZE = 600_000; // safely below Firestore 1 MiB doc limit
export const DOCUMENT_MAX_CHUNKS = 5;

const ALLOWED_DOCUMENT_EXTENSIONS = new Set([
  'pdf',
  'doc',
  'docx',
  'xls',
  'xlsx',
  'ppt',
  'pptx',
  'txt',
  'csv',
  'odt',
  'ods',
  'odp',
  'rtf',
]);

const SAFE_DOWNLOAD_MIME_BY_EXT: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain',
  csv: 'text/csv',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation',
  rtf: 'application/rtf',
};

export const ACCEPTED_DOCUMENT_INPUT =
  '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.odt,.ods,.odp,.rtf';

export interface CompressedPhotoResult {
  dataUrl: string;
  fileName: string;
  originalBytes: number;
  compressedBytes: number;
  savedBytes: number;
  savedPercent: number;
  width: number;
  height: number;
  outputMimeType: string;
  method: string;
}

export interface PreparedDocumentResult {
  fileName: string;
  mimeType: string;
  originalBytes: number;
  storedBytes: number;
  savedBytes: number;
  savedPercent: number;
  encoding: 'none' | 'gzip';
  chunks: string[];
  method: string;
}

export function formatBytesId(bytes: number): string {
  const safe = Math.max(0, Number(bytes) || 0);
  if (safe < 1024) return `${Math.round(safe)} B`;
  const kb = safe / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1).replace('.', ',')} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(2).replace('.', ',')} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2).replace('.', ',')} GB`;
}

function estimateDataUrlBinaryBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return dataUrl.length;
  const b64 = dataUrl.slice(commaIdx + 1);
  const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.max(1, Math.floor((b64.length * 3) / 4) - padding);
}

let webpSupportedCache: boolean | null = null;
function supportsCanvasWebp(): boolean {
  if (webpSupportedCache !== null) return webpSupportedCache;
  try {
    const testCanvas = document.createElement('canvas');
    testCanvas.width = 2;
    testCanvas.height = 2;
    const out = testCanvas.toDataURL('image/webp', 0.8);
    webpSupportedCache = out.startsWith('data:image/webp');
  } catch {
    webpSupportedCache = false;
  }
  return webpSupportedCache;
}

function loadImageElement(file: File): Promise<{ img: HTMLImageElement; revoke: () => void }> {
  return new Promise((resolve, reject) => {
    const objUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ img, revoke: () => URL.revokeObjectURL(objUrl) });
    img.onerror = () => {
      URL.revokeObjectURL(objUrl);
      reject(new Error('Format gambar tidak valid atau file rusak.'));
    };
    img.src = objUrl;
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.readAsDataURL(file);
  });
}

/**
 * Automatically compresses an uploaded image (up to 5 MB) to near-original visual quality
 * targeting hundreds of KB (~180 KB - 290 KB binary) before storing in Firebase.
 */
export async function compressActivityPhoto(file: File): Promise<CompressedPhotoResult> {
  if (!file.type || !file.type.startsWith('image/') || file.type === 'image/svg+xml') {
    throw new Error('File foto harus berupa gambar (JPG, PNG, WebP, atau HEIC yang didukung browser).');
  }
  if (file.size <= 0) {
    throw new Error('File foto kosong.');
  }
  if (file.size > ACTIVITY_PHOTO_MAX_BYTES) {
    throw new Error(
      `Ukuran foto terlalu besar (${formatBytesId(file.size)}). Maksimal ukuran foto adalah 5 MB.`,
    );
  }

  const originalBytes = file.size;
  const { img, revoke } = await loadImageElement(file);

  try {
    const origW = img.naturalWidth || img.width;
    const origH = img.naturalHeight || img.height;
    if (!origW || !origH) {
      throw new Error('Dimensi gambar tidak dapat dibaca.');
    }

    const useWebp = supportsCanvasWebp();
    const targetMime = useWebp ? 'image/webp' : 'image/jpeg';
    const formatShort = useWebp ? 'WebP' : 'JPEG';

    // Target binary size: ~260 KB (keeps photos crisp in the hundreds-of-KB range, ~350 KB base64)
    const targetBinaryBytes = 260 * 1024;
    const hardMaxDataUrlChars = ACTIVITY_PHOTO_MAX_DATAURL_CHARS;

    const dimensionLadder = [1600, 1360, 1120, 920, 760];
    let bestDataUrl = '';
    let bestBytes = Number.MAX_SAFE_INTEGER;
    let bestW = origW;
    let bestH = origH;
    let bestQuality = 0.85;

    for (const maxDim of dimensionLadder) {
      let w = origW;
      let h = origH;
      if (w > maxDim || h > maxDim) {
        if (w >= h) {
          h = Math.max(1, Math.round((h * maxDim) / w));
          w = maxDim;
        } else {
          w = Math.max(1, Math.round((w * maxDim) / h));
          h = maxDim;
        }
      }

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Browser tidak mendukung pemrosesan Canvas untuk kompresi foto.');
      }

      // Fill white background for JPEG if PNG had transparency
      if (!useWebp) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, w, h);

      // Binary search highest visual quality in [0.62, 0.88] that meets targetBinaryBytes
      let low = 0.62;
      let high = 0.88;
      let stepBestUrl = '';
      let stepBestBytes = Number.MAX_SAFE_INTEGER;
      let stepBestQ = 0.82;

      for (let iter = 0; iter < 5; iter += 1) {
        const mid = Number(((low + high) / 2).toFixed(3));
        const candidateUrl = canvas.toDataURL(targetMime, mid);
        const candidateBytes = estimateDataUrlBinaryBytes(candidateUrl);

        if (candidateBytes <= targetBinaryBytes && candidateUrl.length <= hardMaxDataUrlChars) {
          stepBestUrl = candidateUrl;
          stepBestBytes = candidateBytes;
          stepBestQ = mid;
          low = mid + 0.01; // try even higher quality!
        } else {
          high = mid - 0.01;
        }
      }

      if (stepBestUrl) {
        bestDataUrl = stepBestUrl;
        bestBytes = stepBestBytes;
        bestW = w;
        bestH = h;
        bestQuality = stepBestQ;
        break;
      }

      // Track lowest-quality result at this dimension as fallback
      const fallbackUrl = canvas.toDataURL(targetMime, 0.56);
      const fallbackBytes = estimateDataUrlBinaryBytes(fallbackUrl);
      if (fallbackUrl.length <= hardMaxDataUrlChars) {
        bestDataUrl = fallbackUrl;
        bestBytes = fallbackBytes;
        bestW = w;
        bestH = h;
        bestQuality = 0.56;
        break;
      }

      if (fallbackBytes < bestBytes) {
        bestDataUrl = fallbackUrl;
        bestBytes = fallbackBytes;
        bestW = w;
        bestH = h;
        bestQuality = 0.56;
      }
    }

    // Final safety guarantee for ultra-complex photos
    if (bestDataUrl.length > hardMaxDataUrlChars) {
      const safeW = Math.min(origW, 680);
      const safeH = Math.max(1, Math.round((origH * safeW) / origW));
      const canvas = document.createElement('canvas');
      canvas.width = safeW;
      canvas.height = safeH;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, safeW, safeH);
        const tightUrl = canvas.toDataURL(targetMime, 0.52);
        bestDataUrl = tightUrl;
        bestBytes = estimateDataUrlBinaryBytes(tightUrl);
        bestW = safeW;
        bestH = safeH;
        bestQuality = 0.52;
      }
    }

    // If original image was already smaller than compressed output AND fits safely, keep original
    if (originalBytes < bestBytes && originalBytes <= 290 * 1024) {
      const origDataUrl = await readFileAsDataUrl(file);
      if (origDataUrl.length <= hardMaxDataUrlChars) {
        return {
          dataUrl: origDataUrl,
          fileName: file.name || 'foto-dokumentasi',
          originalBytes,
          compressedBytes: originalBytes,
          savedBytes: 0,
          savedPercent: 0,
          width: origW,
          height: origH,
          outputMimeType: file.type,
          method: 'Sudah Optimal (Asli)',
        };
      }
    }

    const compressedBytes = Math.max(1, bestBytes);
    const savedBytes = Math.max(0, originalBytes - compressedBytes);
    const savedPercent = Number(((savedBytes / originalBytes) * 100).toFixed(1));

    return {
      dataUrl: bestDataUrl,
      fileName: file.name || `foto.${useWebp ? 'webp' : 'jpg'}`,
      originalBytes,
      compressedBytes,
      savedBytes,
      savedPercent,
      width: bestW,
      height: bestH,
      outputMimeType: targetMime,
      method: `${formatShort} Adaptif (Q${Math.round(bestQuality * 100)})`,
    };
  } finally {
    revoke();
  }
}

function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x2000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize);
    parts.push(String.fromCharCode(...sub));
  }
  return btoa(parts.join(''));
}

function base64ToUint8(base64: string): Uint8Array {
  const bin = atob(base64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function tryGzipCompress(rawBytes: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined') return null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    const copy = new Uint8Array(rawBytes.byteLength);
    copy.set(rawBytes);

    const compressPromise = (async (): Promise<Uint8Array> => {
      const cs = new CompressionStream('gzip');
      if (typeof Blob !== 'undefined' && typeof Blob.prototype.stream === 'function') {
        const compressedStream = new Blob([copy]).stream().pipeThrough(cs);
        const buf = await new Response(compressedStream).arrayBuffer();
        return new Uint8Array(buf);
      }
      // Drain readable concurrently with writable to prevent TransformStream backpressure deadlock
      const readPromise = new Response(cs.readable).arrayBuffer();
      const writer = cs.writable.getWriter();
      const writePromise = (async () => {
        await writer.write(copy);
        await writer.close();
      })();
      const [, buf] = await Promise.all([writePromise, readPromise]);
      return new Uint8Array(buf);
    })();

    const timeoutPromise = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), 6000);
    });

    return await Promise.race([compressPromise, timeoutPromise]);
  } catch {
    return null;
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

async function tryGzipDecompress(gzipBytes: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Browser ini tidak mendukung dekompresi GZIP untuk membuka dokumen.');
  }
  const copy = new Uint8Array(gzipBytes.byteLength);
  copy.set(gzipBytes);
  const ds = new DecompressionStream('gzip');
  if (typeof Blob !== 'undefined' && typeof Blob.prototype.stream === 'function') {
    const decompressedStream = new Blob([copy]).stream().pipeThrough(ds);
    const buf = await new Response(decompressedStream).arrayBuffer();
    return new Uint8Array(buf);
  }
  // Drain readable concurrently with writable to prevent TransformStream backpressure deadlock
  const readPromise = new Response(ds.readable).arrayBuffer();
  const writer = ds.writable.getWriter();
  const writePromise = (async () => {
    await writer.write(copy);
    await writer.close();
  })();
  const [, buf] = await Promise.all([writePromise, readPromise]);
  return new Uint8Array(buf);
}

/**
 * Validates a document file (max 2 MB), applies lossless GZIP compression if it reduces
 * byte size, and chunks the base64 payload safely for Firestore storage.
 */
export async function prepareActivityDocument(file: File): Promise<PreparedDocumentResult> {
  if (!file || file.size <= 0) {
    throw new Error('File dokumen kosong.');
  }
  if (file.size > ACTIVITY_DOC_MAX_BYTES) {
    throw new Error(
      `Ukuran file dokumen terlalu besar (${formatBytesId(file.size)}). Maksimal ukuran dokumen adalah 2 MB.`,
    );
  }

  const rawName = (file.name || 'dokumen').trim();
  const extMatch = /\.([a-zA-Z0-9]+)$/.exec(rawName);
  const ext = extMatch ? extMatch[1].toLowerCase() : '';
  if (!ext || !ALLOWED_DOCUMENT_EXTENSIONS.has(ext)) {
    throw new Error(
      'Format dokumen tidak didukung. Gunakan PDF, Word (.doc/.docx), Excel (.xls/.xlsx), PowerPoint (.ppt/.pptx), TXT, CSV, RTF, atau ODF.',
    );
  }

  const safeMime = SAFE_DOWNLOAD_MIME_BY_EXT[ext] || 'application/octet-stream';
  const safeFileName = rawName.replace(/[\u0000-\u001F\u007F]/g, '').slice(0, 160);
  const rawBuffer = await file.arrayBuffer();
  const rawBytes = new Uint8Array(rawBuffer);
  const originalBytes = rawBytes.byteLength;

  let chosenBytes: Uint8Array = rawBytes;
  let encoding: 'none' | 'gzip' = 'none';
  let method = 'Dokumen Asli (Sudah Terkompresi)';

  const gzipped = await tryGzipCompress(rawBytes);
  if (gzipped && gzipped.byteLength > 0 && gzipped.byteLength < originalBytes - 512) {
    chosenBytes = gzipped;
    encoding = 'gzip';
    method = 'Kompresi GZIP Lossless';
  }

  const storedBytes = chosenBytes.byteLength;
  const savedBytes = Math.max(0, originalBytes - storedBytes);
  const savedPercent = Number(((savedBytes / originalBytes) * 100).toFixed(1));

  const base64 = uint8ToBase64(chosenBytes);
  const chunks: string[] = [];
  for (let offset = 0; offset < base64.length; offset += DOCUMENT_CHUNK_CHAR_SIZE) {
    chunks.push(base64.slice(offset, offset + DOCUMENT_CHUNK_CHAR_SIZE));
  }

  if (chunks.length > DOCUMENT_MAX_CHUNKS) {
    throw new Error('Ukuran dokumen melebihi batas penyimpanan aman (maks. 2 MB).');
  }

  return {
    fileName: safeFileName,
    mimeType: safeMime,
    originalBytes,
    storedBytes,
    savedBytes,
    savedPercent,
    encoding,
    chunks,
    method,
  };
}

/**
 * Reassembles and optionally decompresses Firestore document chunks into a safe downloadable Blob.
 */
export async function decodeActivityDocumentChunks(
  chunks: string[],
  encoding: 'none' | 'gzip' = 'none',
  mimeType = 'application/octet-stream',
): Promise<Blob> {
  const joined = chunks.join('');
  const rawBytes = base64ToUint8(joined);
  const finalBytes = encoding === 'gzip' ? await tryGzipDecompress(rawBytes) : rawBytes;
  const safeMime =
    mimeType && !/html|javascript|svg|xml/i.test(mimeType)
      ? mimeType
      : 'application/octet-stream';
  const copy = new Uint8Array(finalBytes.byteLength);
  copy.set(finalBytes);
  return new Blob([copy], { type: safeMime });
}
