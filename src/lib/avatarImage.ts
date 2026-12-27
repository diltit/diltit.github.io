import { AppError } from './errors'

const ACCEPTED = new Set(['image/jpeg', 'image/png', 'image/webp'])
const MAX_EDGE = 256
const MAX_BYTES = 200 * 1024
const MAX_SOURCE_BYTES = 8 * 1024 * 1024

export function assertAvatarFile(file: File): void {
  if (!ACCEPTED.has(file.type)) {
    throw new AppError('Use a JPEG, PNG, or WebP photo.')
  }
  if (file.size > MAX_SOURCE_BYTES) {
    throw new AppError('Use a photo smaller than 8 MB.')
  }
}

export async function prepareAvatarImage(file: File): Promise<Blob> {
  assertAvatarFile(file)
  const bitmap = await loadBitmap(file)
  try {
    const canvas = document.createElement('canvas')
    canvas.width = MAX_EDGE
    canvas.height = MAX_EDGE
    const context = canvas.getContext('2d')
    if (!context) throw new AppError('This browser could not prepare that photo.')

    const side = Math.min(bitmap.width, bitmap.height)
    const sx = (bitmap.width - side) / 2
    const sy = (bitmap.height - side) / 2
    context.drawImage(bitmap, sx, sy, side, side, 0, 0, MAX_EDGE, MAX_EDGE)

    const webp = await canvasToBlob(canvas, 'image/webp', 0.86)
    if (webp && webp.size <= MAX_BYTES) return webp

    for (const quality of [0.86, 0.74, 0.62, 0.5]) {
      const jpeg = await canvasToBlob(canvas, 'image/jpeg', quality)
      if (jpeg && jpeg.size <= MAX_BYTES) return jpeg
    }
    throw new AppError('That photo is still too large after resizing. Try a simpler image.')
  } finally {
    bitmap.close()
  }
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result)
      else reject(new AppError('Could not read that photo.'))
    }
    reader.onerror = () => reject(new AppError('Could not read that photo.'))
    reader.readAsDataURL(blob)
  })
}

async function loadBitmap(file: File): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file)
  } catch {
    throw new AppError('That photo could not be opened. Try another JPEG, PNG, or WebP.')
  }
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), type, quality)
  })
}
