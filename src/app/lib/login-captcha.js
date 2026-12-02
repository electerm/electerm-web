import { randomInt } from 'node:crypto'

const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const dataUrl = buffer => 'data:image/png;base64,' + buffer.toString('base64')

async function characterCaptcha () {
  const { createCaptcha } = await import('captcha-canvas')
  const answer = Array.from({ length: 5 }, () => alphabet[randomInt(alphabet.length)]).join('')
  const { image } = createCaptcha(200, 64, {
    captcha: { text: answer, characters: 5, size: 34 }
  })
  return { answer, publicData: { type: 'image', image: dataUrl(await image) } }
}

async function sliderCaptcha () {
  const { createCanvas } = await import('@napi-rs/canvas')
  const { default: createPuzzle } = await import('node-puzzle')
  const width = 280
  const height = 128
  const pieceWidth = 44
  const pieceHeight = 44
  // Only the decorative background is generated here. Puzzle geometry,
  // clipping and image encoding are handled by node-puzzle.
  const canvas = createCanvas(width, height)
  const ctx = canvas.getContext('2d')
  const gradient = ctx.createLinearGradient(0, 0, width, height)
  const color = () => 'hsl(' + randomInt(360) + ', 55%, 55%)'
  gradient.addColorStop(0, color())
  gradient.addColorStop(1, color())
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, width, height)
  for (let i = 0; i < 24; i++) {
    ctx.fillStyle = color()
    ctx.beginPath()
    ctx.arc(randomInt(width), randomInt(height), randomInt(14, 66), 0, Math.PI * 2)
    ctx.fill()
  }
  const { bg, puzzle, x, y } = await createPuzzle(canvas.toBuffer('image/png'), {
    width: pieceWidth,
    height: pieceHeight,
    x: randomInt(70, width - pieceWidth - 8),
    y: randomInt(12, height - pieceHeight - 12),
    equalHeight: false,
    bgFormat: 'png',
    format: 'png',
    fillColor: 'rgba(0,0,0,0.65)'
  })
  return {
    answer: x,
    publicData: { type: 'slider', image: dataUrl(bg), piece: dataUrl(puzzle), width, height, pieceWidth, pieceHeight, top: y }
  }
}

export function makeCaptcha (type) {
  return type === 'image' ? characterCaptcha() : sliderCaptcha()
}
