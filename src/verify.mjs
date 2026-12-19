import { globSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'

const root = new URL(process.env.SITE_URL.replace(/\/*$/, '/'))
async function get(path, type) {
  const url = new URL(path, root)
  const response = await fetch(url, { signal: AbortSignal.timeout(12000) })
  assert.equal(response.status, 200, url.href)
  assert.ok(response.headers.get('content-type')?.includes(type), url.href)
  console.log(response.status, url.href)
  return response.text()
}
async function verify() {
  const index = await get('', 'text/html')
  for (const file of ['favicon.svg', 'favicon-light.svg', 'favicon-dark.svg']) {
    assert.ok(index.includes('./' + file))
    await get(file, 'image/svg+xml')
  }
  await get('assets/site.css', 'text/css')
  await get('assets/reader.js', 'javascript')
  for (const file of globSync('posts/*/*/index.md')) {
    const [, slug, locale] = file.split('/')
    const path = locale + '/' + slug + '/'
    assert.ok(index.includes('href="./' + path + '"'), path)
    const page = await get(path, 'text/html')
    assert.ok(page.includes('id="post-body"'))
    assert.ok(page.includes('rel="canonical" href="' + new URL(path, root).href + '"'))
    const cover = page.match(/class="cover"[^>]+src="([^"]+)"/)[1]
    await get(path + cover, 'image/')
  }
}
for (let n = 0; ; n++) {
  try {
    await verify()
    break
  } catch (error) {
    if (n >= 5) throw error
    console.warn(error.message)
    await wait(5000)
  }
}
