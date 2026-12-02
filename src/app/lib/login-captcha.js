import { randomInt } from 'node:crypto'
import pngjs from 'pngjs'

const { PNG } = pngjs
const glyphs = {
  A: [14, 17, 17, 31, 17, 17, 17],
  B: [30, 17, 17, 30, 17, 17, 30],
  C: [14, 17, 16, 16, 16, 17, 14],
  E: [31, 16, 16, 30, 16, 16, 31],
  F: [31, 16, 16, 30, 16, 16, 16],
  H: [17, 17, 17, 31, 17, 17, 17],
  K: [17, 18, 20, 24, 20, 18, 17],
  M: [17, 27, 21, 21, 17, 17, 17],
  N: [17, 25, 21, 19, 17, 17, 17],
  P: [30, 17, 17, 30, 16, 16, 16],
  R: [30, 17, 17, 30, 20, 18, 17],
  T: [31, 4, 4, 4, 4, 4, 4],
  X: [17, 17, 10, 4, 10, 17, 17],
  2: [14, 17, 1, 2, 4, 8, 31],
  3: [30, 1, 1, 14, 1, 1, 30],
  4: [2, 6, 10, 18, 31, 2, 2],
  5: [31, 16, 16, 30, 1, 1, 30],
  7: [31, 1, 2, 4, 8, 8, 8],
  8: [14, 17, 17, 14, 17, 17, 14]
}
function pixel (png, x, y, color) {
  if (x < 0 || y < 0 || x >= png.width || y >= png.height) return
  png.data.set(color, (y * png.width + x) * 4)
}
function image (png) {
  return 'data:image/png;base64,' + PNG.sync.write(png).toString('base64')
}
function characterCaptcha () {
  const png = new PNG({ width: 200, height: 64 })
  png.data.fill(255)
  const keys = Object.keys(glyphs)
  const answer = Array.from({ length: 5 }, () => keys[randomInt(keys.length)]).join('')
  for (let i = 0; i < 1600; i++) {
    const shade = randomInt(155, 240)
    pixel(png, randomInt(200), randomInt(64), [shade, shade, shade, 255])
  }
  for (let i = 0; i < answer.length; i++) {
    const rows = glyphs[answer[i]]
    const x0 = 10 + i * 38 + randomInt(0, 7)
    const y0 = randomInt(7, 19)
    const color = [randomInt(10, 95), randomInt(10, 95), randomInt(10, 95), 255]
    const skew = randomInt(-2, 3)
    for (let y = 0; y < 35; y++) {
      for (let x = 0; x < 25; x++) {
        if (rows[Math.floor(y / 5)] & (1 << (4 - Math.floor(x / 5)))) {
          pixel(png, x0 + x + Math.round(skew * y / 8), y0 + y, color)
        }
      }
    }
  }
  for (let i = 0; i < 5; i++) {
    const start = randomInt(64)
    const end = randomInt(64)
    for (let x = 0; x < 200; x++) pixel(png, x, Math.round(start + (end - start) * x / 199), [130, 140, 155, 255])
  }
  return { answer, publicData: { type: 'image', image: image(png) } }
}
function shape (x, y) {
  return (x >= 0 && x < 36 && y >= 8 && y < 44) ||
    (x - 18) ** 2 + (y - 8) ** 2 < 64 ||
    (x - 36) ** 2 + (y - 26) ** 2 < 64
}
function sliderCaptcha () {
  const width = 280
  const height = 128
  const pieceWidth = 44
  const pieceHeight = 44
  const target = randomInt(70, width - pieceWidth - 8)
  const top = randomInt(12, height - pieceHeight - 12)
  const png = new PNG({ width, height })
  const piece = new PNG({ width: pieceWidth, height: pieceHeight })
  const circles = Array.from({ length: 24 }, () => ({
    x: randomInt(width),
    y: randomInt(height),
    radius: randomInt(14, 66),
    color: [randomInt(55, 230), randomInt(55, 230), randomInt(55, 230), 255]
  }))
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let color = [80 + Math.floor(x / 3), 125 + Math.floor(y / 2), 175, 255]
      for (const c of circles) {
        if ((x - c.x) ** 2 + (y - c.y) ** 2 < c.radius ** 2) color = c.color
      }
      if (shape(x - target, y - top)) {
        pixel(piece, x - target, y - top, color)
        color = color.map((v, i) => i === 3 ? v : Math.round(v * 0.30))
      }
      pixel(png, x, y, color)
    }
  }
  return {
    answer: target,
    publicData: { type: 'slider', image: image(png), piece: image(piece), width, height, pieceWidth, pieceHeight, top }
  }
}
export function makeCaptcha (type) {
  return type === 'image' ? characterCaptcha() : sliderCaptcha()
}
