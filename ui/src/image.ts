// Fotoğraf küçültme: küçük resimler burada üretilir ki listeler hızlı açılsın.

import { ApiError } from './api.ts'
import { T } from './dil.ts'

async function load(blob: Blob): Promise<{ src: CanvasImageSource; w: number; h: number; close(): void }> {
  try {
    const b = await createImageBitmap(blob, { imageOrientation: 'from-image' })
    return { src: b, w: b.width, h: b.height, close: () => b.close() }
  } catch {
    const url = URL.createObjectURL(blob) // SVG gibi createImageBitmap'in okumadığı türler
    try {
      const img = new Image()
      img.src = url
      await img.decode()
      return { src: img, w: img.naturalWidth || 320, h: img.naturalHeight || 320, close: () => URL.revokeObjectURL(url) }
    } catch (e) {
      URL.revokeObjectURL(url)
      throw e
    }
  }
}

async function scale(blob: Blob, max: number, type: string, quality: number, background?: string): Promise<Blob> {
  const i = await load(blob)
  try {
    const k = Math.min(1, max / Math.max(i.w, i.h))
    const c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(i.w * k))
    c.height = Math.max(1, Math.round(i.h * k))
    const g = c.getContext('2d')!
    if (background) { g.fillStyle = background; g.fillRect(0, 0, c.width, c.height) }
    g.imageSmoothingQuality = 'high'
    g.drawImage(i.src, 0, 0, c.width, c.height)
    return await new Promise((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('resim'))), type, quality))
  } finally {
    i.close()
  }
}

/** Dosya listesi için küçük resim; okunamayan görsellerde null. */
export const makeThumb = (f: Blob) => scale(f, 360, 'image/webp', 0.8).catch(() => null)

/** Malzeme fotoğrafı: telefon fotoğrafını makul boyuta indirir. */
export async function shrinkPhoto(blob: Blob) {
  const full = await scale(blob, 1400, 'image/webp', 0.86).catch(() => { throw new ApiError(T('Bu görsel açılamadı. JPG ya da PNG dene.')) })
  return { full, thumb: await makeThumb(full), name: 'foto.webp' }
}
