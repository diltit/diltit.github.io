import QRCode from 'qrcode'

const LOGO_SRC = '/logo.webp'

export async function renderInviteQr(canvas: HTMLCanvasElement, url: string): Promise<void> {
  await QRCode.toCanvas(canvas, url, {
    errorCorrectionLevel: 'H',
    margin: 2,
    width: 280,
    color: { dark: '#2B2118', light: '#FFFCF8' },
  })
  await drawLogo(canvas)
}

export async function inviteQrPngBlob(url: string): Promise<Blob> {
  const canvas = document.createElement('canvas')
  await renderInviteQr(canvas, url)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('Could not make a QR image.')
  return blob
}

async function drawLogo(canvas: HTMLCanvasElement): Promise<void> {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  try {
    const logo = await loadImage(LOGO_SRC)
    const size = Math.round(canvas.width * 0.18)
    const x = (canvas.width - size) / 2
    const y = (canvas.height - size) / 2
    const pad = 7
    ctx.fillStyle = '#FFFCF8'
    roundRect(ctx, x - pad, y - pad, size + pad * 2, size + pad * 2, 14)
    ctx.fill()
    ctx.save()
    ctx.beginPath()
    ctx.arc(canvas.width / 2, canvas.height / 2, size / 2, 0, Math.PI * 2)
    ctx.closePath()
    ctx.clip()
    ctx.drawImage(logo, x, y, size, size)
    ctx.restore()
  } catch {
    /* The QR still scans if the logo cannot load. */
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('Could not load the logo.'))
    image.src = src
  })
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + width, y, x + width, y + height, radius)
  ctx.arcTo(x + width, y + height, x, y + height, radius)
  ctx.arcTo(x, y + height, x, y, radius)
  ctx.arcTo(x, y, x + width, y, radius)
  ctx.closePath()
}
