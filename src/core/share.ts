import { deflateSync, Inflate, strToU8, strFromU8 } from 'fflate'
import { parseLevel } from './level.js'
import type { Level } from './level.js'

const PREFIX = '#level='
const MAX_JSON = 500_000

export function encodeLevelHash(level: Level): string {
  const bytes = deflateSync(strToU8(JSON.stringify(parseLevel(level))), { level: 9 })
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return PREFIX + btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

export function decodeLevelHash(hash: string): Level | null {
  if (!hash.startsWith(PREFIX)) return null
  const encoded = hash.slice(PREFIX.length)
  if (encoded.length > MAX_JSON || !/^[a-zA-Z0-9_-]+$/.test(encoded)) throw new Error('Invalid level link.')
  const binary = atob(encoded.replaceAll('-', '+').replaceAll('_', '/'))
  const chunks: Uint8Array[] = []
  let length = 0
  const inflate = new Inflate(chunk => {
    length += chunk.length
    if (length > MAX_JSON) throw new Error('Level link is too large.')
    chunks.push(chunk)
  })
  for (let i = 0; i < binary.length; i += 256) {
    const part = binary.slice(i, i + 256)
    inflate.push(Uint8Array.from(part, char => char.charCodeAt(0)), i + 256 >= binary.length)
  }
  const bytes = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.length
  }
  return parseLevel(JSON.parse(strFromU8(bytes)))
}
