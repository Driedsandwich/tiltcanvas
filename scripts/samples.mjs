import sharp from 'sharp'
import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const out = new URL('../public/samples/', import.meta.url)
await mkdir(out, { recursive: true })

function svg(background, drawing) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 440" width="640" height="440">
    <rect width="640" height="440" fill="${background}"/>${drawing}</svg>`
}

const clouds = [[75, 105, 31], [275, 70, 44], [535, 174, 38]]
  .map(([x, y, w]) => `<path d="M${x - w} ${y}h${w * 2}m${-w * 1.72} -11h${w * 1.44}" fill="none" stroke="#f5c7ab" stroke-width="2" opacity=".65"/>`).join('')
const mountain = svg('#142c3c', `
  <defs><linearGradient id="sky" x2="0" y2="1" gradientUnits="objectBoundingBox">
    <stop stop-color="#20364b"/><stop offset="1" stop-color="#a15d65"/>
  </linearGradient></defs>
  <rect width="640" height="390" fill="url(#sky)"/>
  <circle cx="459" cy="120" r="53" fill="#ffd399"/>
  ${clouds}
  <path d="M0 303 116 202 159 210 236 108 277 175 302 182 439 308Z" fill="#536c7d"/>
  <path d="M129 271 236 108 221 168 238 176 216 202 228 213 189 261Z" fill="#c6c9b9"/>
  <path d="M234 113 277 175 301 182 337 235 266 192 245 193 250 168Z" fill="#828c95"/>
  <path d="M210 315 365 251 424 206 485 257 575 205 640 262V399H0Z" fill="#575967"/>
  <path d="M422 207 485 257 448 243 434 248 417 232 394 237Z" fill="#b3a9a0"/>
  <path d="M0 330 109 284 253 310 342 344 466 317 640 286V440H0Z" fill="#3d6670"/>
  <path d="M0 353 108 380 217 359 301 374 375 345 517 382 640 352V440H0Z" fill="#2c4d55"/>
  <path d="M380 344Q366 360 381 374T309 407L255 440H345Q358 423 384 411 432 389 399 370T380 344Z" fill="#d3a883" opacity=".83"/>
  <path d="M0 414 87 402 156 413 197 397 237 416 367 440H0ZM640 399 561 409 493 401 401 440H640Z" fill="#163840"/>
  ${Array.from({ length: 20 }, (_, i) => {
    const x = (i * 83 + 13) % 640
    const y = 391 + (i * 17) % 53
    const h = 10 + i % 6 * 5
    return `<path d="M${x} ${y - h}l${-h * 0.34} ${h}h${h * 0.68}Z" fill="#102e36" opacity=".85"/>`
  }).join('')}
`)

const spirals = [0, 1, 2].map(track => {
  const points = []
  for (let i = 0; i <= 340; i++) {
    const t = 0.9 + i / 340 * Math.PI * 5.6 + track * 0.04
    const r = 12 + i / 340 * 178 + track * 4
    const x = 320 + r * Math.cos(t) * 1.2 + Math.sin(i * 0.61) * 0.7
    const y = 220 + r * Math.sin(t) * 0.91 + Math.cos(i * 0.38) * 0.6
    points.push(`${x.toFixed(2)},${y.toFixed(2)}`)
  }
  return `<polyline points="${points.join(' ')}" fill="none" stroke="${['#382e58', '#4e3d6f', '#8f5a77'][track]}" stroke-width="${[5, 2.4, 1.8][track]}" stroke-linecap="round" stroke-linejoin="round"/>`
}).join('')
const spiral = svg('#d7b6c0', `
  <path d="M20 34H620V406H20Z" fill="#efcfc9" stroke="#ab849c" stroke-width="1.4"/>
  <g stroke="#99728d" opacity=".22" stroke-width="1">
    ${Array.from({ length: 31 }, (_, i) => `<path d="M${20 + i * 20} 34v372"/>`).join('')}
    ${Array.from({ length: 19 }, (_, i) => `<path d="M20 ${40 + i * 20}h600"/>`).join('')}
  </g>
  ${spirals}
  <circle cx="320" cy="220" r="5" fill="#af4e6d"/>
  <path d="M59 64v20m-10-10h20M579 353v28m-14-14h28M557 99v16m-8-8h16" stroke="#af4e6d" stroke-width="2"/>
`)

const face = svg('#e9af75', `
  <rect x="18" y="18" width="604" height="404" rx="8" fill="#f6c889" stroke="#ca835b" stroke-width="2"/>
  <g fill="none" stroke="#ad643f" stroke-width="3" opacity=".32">
    <path d="M216 40l-14 34m217-29 11 27m-308 30 41 23m370 11 39-19M68 218h51m402 2h52M92 323l54-20m354 9 42 19m-392 56 31-36m263 11 18 31"/>
    <path d="M51 66l74-21m-79 33 30-10m469 316 41-14m-73 29 71-16"/>
  </g>
  <path d="M320 69C432 62 499 144 486 235c-10 89-80 134-164 131-93 2-165-41-169-135-12-85 65-160 167-162Z" fill="#eaa764" stroke="#743e37" stroke-width="7"/>
  <path d="M317 82c92-9 159 64 155 144-7 67-65 126-151 126-79-1-147-49-152-122-8-75 63-143 148-148Z" fill="#f8ce82"/>
  <ellipse cx="235" cy="239" rx="30" ry="14" fill="#e99a6e"/><ellipse cx="402" cy="239" rx="30" ry="14" fill="#e99a6e"/>
  <path d="M240 181q15-29 33 0m94 0q16-29 33 0M247 244q76 104 151-4" fill="none" stroke="#743e37" stroke-width="10" stroke-linecap="round"/>
  <path d="M287 307q34 19 62-1" fill="none" stroke="#ca835b" stroke-width="3" stroke-linecap="round"/>
  <path d="M193 163q26-55 80-65m147 22 16 16" fill="none" stroke="#fff0b9" stroke-width="5" stroke-linecap="round"/>
  <path d="M104 139v30m-15-15h30m425 100v29m-14-14h28" stroke="#fff0b9" stroke-width="4" stroke-linecap="round"/>
`)

await Promise.all(Object.entries({ mountain, spiral, face }).map(([name, drawing]) =>
  sharp(Buffer.from(drawing)).png().toFile(fileURLToPath(new URL(`${name}.png`, out)))))
