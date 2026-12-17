// Accept a single landscape image. Bound file size before parsing its header.
export function validatePost(folder, body, meta, bytes) {
  const fail = (msg) => {
    throw Error(folder + ' · ' + msg)
  }
  if (!body.trim() || typeof meta.description !== 'string' || !meta.description.trim() || meta.description.length > 240)
    fail('Нужны текст и описание до 240 символов')
  const tags = meta.tags
  if (
    !Array.isArray(tags) ||
    tags.length < 3 ||
    tags.length > 5 ||
    tags.some((t) => typeof t !== 'string' || !t.trim()) ||
    new Set(tags.map((t) => t.trim().toLowerCase())).size !== tags.length
  )
    fail('Нужно от 3 до 5 разных ключевых слов')
  if (bytes.length > 2 * 1024 * 1024 || bytes.length < 32) fail('Проверьте файл обложки, максимум 2 МиБ')
  let w, h
  if (
    meta.cover.endsWith('.jpg') &&
    bytes.readUInt16BE() === 0xffd8 &&
    bytes.readUInt16BE(bytes.length - 2) === 0xffd9
  ) {
    for (let i = 2; i + 9 < bytes.length && bytes[i] === 255; ) {
      if (bytes[i + 1] === 255) {
        i++
        continue
      }
      const n = bytes.readUInt16BE(i + 2)
      if (n < 2 || i + 2 + n > bytes.length) break
      if ([192, 193, 194].includes(bytes[i + 1])) {
        h = bytes.readUInt16BE(i + 5)
        w = bytes.readUInt16BE(i + 7)
        break
      }
      i += 2 + n
    }
  } else if (
    meta.cover.endsWith('.png') &&
    bytes.toString('hex', 0, 8) === '89504e470d0a1a0a' &&
    bytes.toString('ascii', 12, 16) === 'IHDR'
  ) {
    w = bytes.readUInt32BE(16)
    h = bytes.readUInt32BE(20)
  } else if (
    meta.cover.endsWith('.webp') &&
    bytes.toString('ascii', 0, 4) === 'RIFF' &&
    bytes.toString('ascii', 8, 12) === 'WEBP'
  ) {
    switch (bytes.toString('ascii', 12, 16)) {
      case 'VP8 ':
        w = bytes.readUInt16LE(26) & 16383
        h = bytes.readUInt16LE(28) & 16383
        break
      case 'VP8X':
        w = bytes.readUIntLE(24, 3) + 1
        h = bytes.readUIntLE(27, 3) + 1
        break
      case 'VP8L': {
        const size = bytes.readUInt32LE(21)
        w = (size & 16383) + 1
        h = ((size >>> 14) & 16383) + 1
      }
    }
  }
  if (!w || !h || w < 1600 || h < 600 || w / h < 1.6 || w / h > 3.5 || w * h > 24000000)
    fail('Обложка JPG, PNG или WebP от 1600×600, до 24 Мп, пропорции от 1,6 до 3,5')
}
