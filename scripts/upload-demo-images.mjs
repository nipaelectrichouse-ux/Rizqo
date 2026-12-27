/**
 * ডেমো ইমেজ আপলোড — /tmp/rizqo-images/*.png → ImgBB → urls.json
 */
import fs from 'node:fs'
import path from 'node:path'

const OUT = '/tmp/rizqo-images'
const IMGBB_KEY = '379f8e87c370941e1dd63db3e98755f9'

const KEYS = ['bulb', 'cable', 'tube', 'switch', 'extension', 'fan', 'torch', 'hammer', 'screwdriver', 'tape', 'pliers', 'tap', 'banner1', 'banner2', 'banner3']

async function uploadToImgBB(base64, name) {
  const form = new FormData()
  form.append('image', base64)
  form.append('name', name)
  const res = await fetch(`https://api.imgbb.com/1/upload?key=${IMGBB_KEY}`, { method: 'POST', body: form, signal: AbortSignal.timeout(60000) })
  const json = await res.json()
  if (!json.success || !json.data?.url) throw new Error(`imgbb fail: ${JSON.stringify(json).slice(0, 200)}`)
  return { url: json.data.url, thumb: json.data.thumb?.url ?? json.data.url, del: json.data.delete_url ?? null }
}

const urls = {}
let idx = 0
async function worker() {
  while (idx < KEYS.length) {
    const key = KEYS[idx++]
    const file = path.join(OUT, `${key}.png`)
    if (!fs.existsSync(file)) { console.error(`missing file: ${key}`); urls[key] = null; continue }
    try {
      const up = await uploadToImgBB(fs.readFileSync(file).toString('base64'), `rizqo-${key}`)
      urls[key] = [up.url, up.thumb, up.del]
      console.log(`uploaded: ${key} → ${up.url}`)
    } catch (e) {
      console.error(`FAIL ${key}: ${e.message}`)
      urls[key] = null
    }
  }
}
await Promise.all([worker(), worker(), worker(), worker(), worker()])

fs.writeFileSync(path.join(OUT, 'urls.json'), JSON.stringify(urls, null, 2))
const okCount = Object.values(urls).filter(Boolean).length
console.log(`\nDONE — ${okCount}/${KEYS.length} uploaded`)
