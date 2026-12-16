import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { parseHTML } from 'linkedom'
import { parse } from 'yaml'
import MarkdownIt from 'markdown-it'

const read = (f) => fs.readFileSync(f, 'utf8')
const doc = (f) => parseHTML(read(f)).document
const sourceFiles = Array.from(fs.globSync('posts/*/*/index.md'))
const md = new MarkdownIt()
const index = doc('dist/index.html')
const template = read('instant-view.txt')

test('Содержание и навигация разделены', () => {
  assert.ok(sourceFiles.length > 0)
  assert.equal(index.querySelectorAll('a.entry').length, sourceFiles.length)
  assert.equal(index.querySelector('article#post-body'), null)
  assert.ok(template.includes('?exists: //article[@id="post-body"]'))
  assert.ok(template.includes('body: //article[@id="post-body"]'))
  assert.equal(template, read('out/instant-view.txt'))
})

for (const filename of sourceFiles) {
  const [, slug, locale] = filename.split(path.sep)
  const source = read(filename)
  const tokens = md.parse(source, {})
  const expected = tokens.filter((t) => t.type === 'fence').map((t) => t.content.replace(/\n$/, ''))
  const count = (t) => tokens.filter((token) => token.type === t).length
  const website = doc('dist/' + locale + '/' + slug + '/index.html')
  const offline = doc('out/' + slug + '-' + locale + '.html')
  const article = website.querySelector('article#post-body')

  test(filename + ' · весь текст доступен без JavaScript', () => {
    assert.equal(website.documentElement.lang, locale)
    assert.equal(website.querySelector('h1#post-title').textContent, source.trim().split(/\r?\n/)[0].slice(2).trim())
    assert.ok(website.querySelector('meta[name=author]').getAttribute('content'))
    assert.equal(article.querySelector('nav,script,style,button,svg,aside,h1'), null)
    assert.equal(article.querySelectorAll('table').length, count('table_open'))
    assert.equal(article.querySelectorAll('tr').length, count('tr_open'))
    assert.equal(
      article.querySelectorAll('p').length,
      tokens.filter((t) => t.type === 'paragraph_open' && !t.hidden).length,
    )
    assert.equal(website.querySelector('nav,aside,details'), null)
    assert.ok(website.querySelector('a.back').getAttribute('href').startsWith('../../'))
    assert.equal(article.querySelectorAll('h2[id]').length, article.querySelectorAll('h2').length)
    assert.equal(offline.querySelector('script[src],link[rel=stylesheet]'), null)
    assert.equal(offline.querySelector('article').textContent, article.textContent)
  })
  test(filename + ' · у примеров остались исходные отступы и разметка', () => {
    const pre = Array.from(article.querySelectorAll('pre[data-language]'))
    assert.deepEqual(
      pre.map((x) => x.textContent),
      expected,
    )
    for (const x of pre) assert.equal(x.childElementCount, 0)
  })
}

test('Сборка поддерживает подкаталог и создаёт IV-ссылки только при наличии rhash', (t) => {
  const temp = fs.mkdtempSync(path.join(tmpdir(), 'devlog-test-'))
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }))
  const file = (s) => path.join(temp, s)
  fs.cpSync('src', file('src'), { recursive: true })
  fs.copyFileSync('instant-view.txt', file('instant-view.txt'))
  fs.writeFileSync(file('config.yaml'), 'name: test\nauthor: Test\n')
  fs.mkdirSync(file('posts/example/en'), { recursive: true })
  fs.writeFileSync(file('posts/example/en/index.md'), '# A & B\n\nHello!\n')
  fs.writeFileSync(file('posts/example/en/meta.yaml'), 'cover: test.jpg')
  fs.writeFileSync(file('posts/example/en/test.jpg'), 'fixture')
  fs.symlinkSync(path.resolve('node_modules'), file('node_modules'), 'junction')
  function run(SITE_URL, IV_RHASH, GOATCOUNTER_CODE = '') {
    execFileSync(process.execPath, ['src/build.mjs'], {
      cwd: temp,
      env: { ...process.env, SITE_URL, IV_RHASH, GOATCOUNTER_CODE },
    })
    return parse(read(file('out/posts/example/en/manifest.yaml')))
  }
  assert.deepEqual(run('', ''), { url: null, instant_view: null, discussion: null })
  const base = 'https://example.org/devlog'
  const url = base + '/en/example/'
  assert.deepEqual(run(base, ''), { url, instant_view: null, discussion: null })
  assert.equal(doc(file('dist/en/example/index.html')).querySelector('[data-goatcounter]'), null)
  fs.appendFileSync(file('posts/example/en/meta.yaml'), '\ndiscussion: https://t.me/testblog/12')
  const result = run(base, 'demo123', 'demo')
  assert.ok(fs.existsSync(file('dist/assets/ubuntu-latin-400-normal.woff2')))
  assert.equal(result.url, url)
  const iv = new URL(result.instant_view)
  assert.equal(iv.origin + iv.pathname, 'https://t.me/iv')
  assert.deepEqual(Object.fromEntries(iv.searchParams), { url, rhash: 'demo123' })
  const page = doc(file('dist/en/example/index.html'))
  assert.equal(
    page.querySelector('[data-goatcounter]').getAttribute('data-goatcounter'),
    'https://demo.goatcounter.com/count',
  )
  assert.equal(page.querySelector('.end a').href, 'https://t.me/testblog/12')
  assert.equal(page.querySelectorAll('.end a')[1].getAttribute('href'), result.instant_view)
  assert.equal(page.querySelector('link[rel=canonical]').getAttribute('href'), url)
  assert.equal(page.querySelector('h1').textContent, 'A & B')
  const href = doc(file('dist/index.html')).querySelector('a.entry').getAttribute('href')
  assert.equal(new URL(href, base + '/').href, url)
})

for (const font of ['ubuntu']) {
  test('Автономный блог · ' + font + ' · открывается каждая статья', () => {
    const preview = doc('out/devlog.html')
    assert.equal(preview.querySelector('nav, aside, details, script[src], link[rel=stylesheet]'), null)
    assert.equal(preview.documentElement.getAttribute('data-font'), font)
    assert.match(preview.querySelector('style').textContent, /data:font\/woff2;base64,/)
    const entries = Array.from(preview.querySelectorAll('a.entry'))
    assert.equal(entries.length, sourceFiles.length)
    for (const link of entries) {
      const article = preview.querySelector(link.getAttribute('href'))
      assert.equal(article.querySelector('h1').textContent, link.querySelector('h2').textContent)
      assert.equal(article.querySelector('a.back').getAttribute('href'), '#top')
      assert.ok(article.querySelector('.prose').textContent.length)
    }
    const ids = [...preview.querySelectorAll('[id]')].map((e) => e.id)
    assert.equal(ids.length, new Set(ids).size)
  })
}
