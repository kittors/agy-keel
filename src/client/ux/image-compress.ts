const IMG_ONE_MIB = 1024 * 1024;
const COMPRESSIBLE_IMG_EXTS = new Set(['jpg', 'jpeg', 'png', 'webp', 'bmp', 'avif', 'jfif']);
const SKIP_COMPRESS_EXTS = new Set(['gif', 'svg', 'ico']);

export interface ImageCompressPlan {
  qualityPct: number;
  quality: number;
  maxEdge: number;
  minBytes: number;
}

export interface CompressedImageOutcome {
  file: File;
  compressed: boolean;
  beforeBytes: number;
  afterBytes: number;
  width: number;
  height: number;
}

export function resolveImageCompressPlan(qualityPct = 85, minBytes = IMG_ONE_MIB): ImageCompressPlan {
  const qPct = Math.round(Math.max(55, Math.min(95, Number(qualityPct) || 85)));
  const maxEdge = qPct >= 90 ? 2560 : (qPct >= 82 ? 2048 : (qPct >= 72 ? 1600 : 1280));
  return {
    qualityPct: qPct,
    quality: Number((qPct / 100).toFixed(2)),
    maxEdge,
    minBytes: Math.max(128 * 1024, Number(minBytes) || IMG_ONE_MIB)
  };
}

export function computeTargetDimensions(width: number, height: number, maxEdge: number): { width: number; height: number; scaled: boolean } {
  const w = Math.max(1, Math.round(Number(width) || 1));
  const h = Math.max(1, Math.round(Number(height) || 1));
  const limit = Math.max(256, Math.round(Number(maxEdge) || 2048));
  const longest = Math.max(w, h);
  if (longest <= limit) return { width: w, height: h, scaled: false };
  const ratio = limit / longest;
  return {
    width: Math.max(1, Math.round(w * ratio)),
    height: Math.max(1, Math.round(h * ratio)),
    scaled: true
  };
}

export function shouldCompressImageFile(
  file: { name?: string; type?: string; size?: number },
  opts: { enabled: boolean; minBytes?: number }
): boolean {
  if (!opts?.enabled) return false;
  const size = Math.max(0, Number(file?.size) || 0);
  const minBytes = Math.max(128 * 1024, Number(opts.minBytes) || IMG_ONE_MIB);
  if (size <= minBytes) return false;

  const mime = String(file?.type || '').toLowerCase();
  if (mime === 'image/gif' || mime === 'image/svg+xml' || mime === 'image/x-icon') return false;
  const name = String(file?.name || '').trim();
  const dot = name.lastIndexOf('.');
  const ext = dot >= 0 ? name.slice(dot + 1).toLowerCase() : '';
  if (SKIP_COMPRESS_EXTS.has(ext)) return false;
  if (mime.startsWith('image/')) return true;
  return COMPRESSIBLE_IMG_EXTS.has(ext);
}

function replaceImageExt(name: string, nextExt: string): string {
  const clean = String(name || 'image').trim() || 'image';
  const dot = clean.lastIndexOf('.');
  const stem = dot > 0 ? clean.slice(0, dot) : clean;
  return `${stem}.${nextExt}`;
}

function sourceHasTransparency(src: CanvasImageSource, w: number, h: number): boolean {
  try {
    const probe = document.createElement('canvas');
    probe.width = Math.min(64, w);
    probe.height = Math.min(64, h);
    const pctx = probe.getContext('2d', { alpha: true, willReadFrequently: true });
    if (!pctx) return false;
    pctx.drawImage(src, 0, 0, probe.width, probe.height);
    const data = pctx.getImageData(0, 0, probe.width, probe.height).data;
    probe.width = 0;
    probe.height = 0;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] < 250) return true;
    }
  } catch {}
  return false;
}

function encodeCanvasBlob(canvas: HTMLCanvasElement, mime: string, quality: number): Promise<Blob | null> {
  return new Promise(resolve => {
    try {
      canvas.toBlob(blob => resolve(blob), mime, quality);
    } catch {
      resolve(null);
    }
  });
}

async function decodeImageSource(file: File): Promise<{ src: CanvasImageSource; width: number; height: number; release: () => void } | null> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file);
      return { src: bmp, width: bmp.width, height: bmp.height, release: () => { try { bmp.close(); } catch {} } };
    } catch {}
  }
  if (typeof Image === 'function' && typeof URL?.createObjectURL === 'function') {
    const objUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('decode failed'));
        el.src = objUrl;
      });
      return {
        src: img,
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        release: () => { try { URL.revokeObjectURL(objUrl); } catch {} }
      };
    } catch {
      try { URL.revokeObjectURL(objUrl); } catch {}
    }
  }
  return null;
}

export async function compressImageFileInBrowser(file: File, qualityPct = 85): Promise<CompressedImageOutcome> {
  const beforeBytes = file.size || 0;
  const fallback: CompressedImageOutcome = { file, compressed: false, beforeBytes, afterBytes: beforeBytes, width: 0, height: 0 };
  if (typeof document === 'undefined') return fallback;

  const plan = resolveImageCompressPlan(qualityPct);
  const decoded = await decodeImageSource(file);
  if (!decoded || decoded.width < 2 || decoded.height < 2) {
    decoded?.release();
    return fallback;
  }

  const canvas = document.createElement('canvas');
  try {
    const dim = computeTargetDimensions(decoded.width, decoded.height, plan.maxEdge);
    canvas.width = dim.width;
    canvas.height = dim.height;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return fallback;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(decoded.src, 0, 0, dim.width, dim.height);

    const srcMime = String(file.type || '').toLowerCase();
    const mayHaveAlpha = srcMime === 'image/png' || srcMime === 'image/webp' || /\.(?:png|webp)$/i.test(file.name || '');
    const hasAlpha = mayHaveAlpha ? sourceHasTransparency(decoded.src, dim.width, dim.height) : false;

    // 透明 PNG/WebP 走 WebP 保透明通道；不透明照片/截图优先走硬件加速 JPEG（极速且通用），节省不足再试 WebP
    let best: { blob: Blob; ext: string; mime: string } | null = null;
    if (hasAlpha) {
      const webp = await encodeCanvasBlob(canvas, 'image/webp', plan.quality);
      if (webp && webp.type === 'image/webp' && webp.size > 0) best = { blob: webp, ext: 'webp', mime: 'image/webp' };
    } else {
      const jpeg = await encodeCanvasBlob(canvas, 'image/jpeg', plan.quality);
      if (jpeg && jpeg.size > 0) best = { blob: jpeg, ext: 'jpg', mime: 'image/jpeg' };
      if (!best || best.blob.size >= beforeBytes * 0.92) {
        const webp = await encodeCanvasBlob(canvas, 'image/webp', plan.quality);
        if (webp && webp.type === 'image/webp' && webp.size > 0 && (!best || webp.size < best.blob.size)) {
          best = { blob: webp, ext: 'webp', mime: 'image/webp' };
        }
      }
    }
    if (!best || best.blob.size >= beforeBytes * 0.92) return fallback;
    const outFile = new File([best.blob], replaceImageExt(file.name, best.ext), {
      type: best.mime,
      lastModified: file.lastModified || Date.now()
    });
    return { file: outFile, compressed: true, beforeBytes, afterBytes: outFile.size, width: dim.width, height: dim.height };
  } catch {
    return fallback;
  } finally {
    decoded.release();
    canvas.width = 0;
    canvas.height = 0;
  }
}

export function redispatchFilesEvent(target: HTMLElement, kind: 'paste' | 'drop', files: File[]): boolean {
  if (typeof DataTransfer !== 'function' || !files.length) return false;
  try {
    const dt = new DataTransfer();
    for (const f of files) dt.items.add(f);
    if (kind === 'paste') {
      const ev = typeof ClipboardEvent === 'function'
        ? new ClipboardEvent('paste', { bubbles: true, cancelable: true, composed: true, clipboardData: dt })
        : new Event('paste', { bubbles: true, cancelable: true, composed: true });
      if (!('clipboardData' in ev) || !(ev as ClipboardEvent).clipboardData?.files?.length) {
        Object.defineProperty(ev, 'clipboardData', { value: dt, configurable: true });
      }
      target.dispatchEvent(ev);
      return true;
    }
    const ev = typeof DragEvent === 'function'
      ? new DragEvent('drop', { bubbles: true, cancelable: true, composed: true, dataTransfer: dt })
      : new Event('drop', { bubbles: true, cancelable: true, composed: true });
    if (!('dataTransfer' in ev) || !(ev as DragEvent).dataTransfer?.files?.length) {
      Object.defineProperty(ev, 'dataTransfer', { value: dt, configurable: true });
    }
    target.dispatchEvent(ev);
    return true;
  } catch {
    return false;
  }
}

export async function compressImageBatch(
  files: File[],
  enabled: boolean,
  qualityPct: number
): Promise<{ outFiles: File[]; shrunkCount: number; beforeBytes: number; afterBytes: number }> {
  const results = await Promise.all(files.map(f => (
    shouldCompressImageFile(f, { enabled })
      ? compressImageFileInBrowser(f, qualityPct)
      : Promise.resolve({ file: f, compressed: false, beforeBytes: f.size || 0, afterBytes: f.size || 0, width: 0, height: 0 })
  )));
  const shrunk = results.filter(r => r.compressed);
  return {
    outFiles: results.map(r => r.file),
    shrunkCount: shrunk.length,
    beforeBytes: shrunk.reduce((s, r) => s + r.beforeBytes, 0),
    afterBytes: shrunk.reduce((s, r) => s + r.afterBytes, 0)
  };
}
