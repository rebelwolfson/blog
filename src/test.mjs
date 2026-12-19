import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { parseHTML } from 'linkedom'
import { parse } from 'yaml'
import MarkdownIt from 'markdown-it'
import { life } from './life.mjs'

const read = (f) => fs.readFileSync(f, 'utf8')
const doc = (f) => parseHTML(read(f)).document
const sourceFiles = Array.from(fs.globSync('posts/*/*/index.md'))
const md = new MarkdownIt().use(life)
const index = doc('dist/index.html')
const template = read('instant-view.txt')

test('Домик на вкладке поддерживает системный режим и обе темы блога', () => {
  for (const [file, prefix] of [
    ['dist/index.html', './'],
    ...sourceFiles.map((file) => {
      const [, slug, locale] = file.split(path.sep)
      return ['dist/' + locale + '/' + slug + '/index.html', '../../']
    }),
    ['out/devlog.html', ''],
  ]) {
    const link = doc(file).querySelector('link[rel=icon]')
    for (const [attr, name, color] of [
      ['href', 'favicon.svg', 'prefers-color-scheme'],
      ['data-light', 'favicon-light.svg', '#334e44'],
      ['data-dark', 'favicon-dark.svg', '#ffbf00'],
    ]) {
      const svg = read('dist/' + name)
      assert.ok(svg.includes(color))
      assert.equal(
        link.getAttribute(attr),
        prefix ? prefix + name : 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64'),
      )
    }
  }
})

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
    const date = parse(read(path.join(path.dirname(filename), 'meta.yaml'))).date
    assert.equal(article.querySelector('time.published')?.getAttribute('datetime'), date)
    assert.equal(website.querySelector('meta[property="article:published_time"]')?.getAttribute('content'), date)
    assert.equal(website.documentElement.lang, locale)
    assert.equal(website.querySelector('h1#post-title').textContent, source.trim().split(/\r?\n/)[0].slice(2).trim())
    assert.ok(website.querySelector('meta[name=author]').getAttribute('content'))
    assert.equal(article.querySelector('nav,script,style,button,svg,aside,h1'), null)
    assert.equal(article.querySelectorAll('table').length, count('table_open'))
    assert.equal(article.querySelectorAll('tr').length, count('tr_open'))
    assert.equal(
      article.querySelectorAll('p').length,
      tokens.filter((t) => t.type === 'paragraph_open' && t.tag === 'p' && !t.hidden).length,
    )
    assert.equal(website.querySelector('nav,aside,details:not(.life),.proof-life'), null)
    const notes = [...article.querySelectorAll('details.life')]
    assert.equal(notes.length, count('life_heading'))
    for (const note of notes) {
      assert.equal(note.hasAttribute('open'), false)
      assert.equal(note.firstElementChild.tagName, 'SUMMARY')
      assert.equal(note.querySelector('summary strong').textContent, 'На минуточку,')
      assert.ok(note.querySelector('p'))
    }
    for (const img of article.querySelectorAll('details.life img')) {
      assert.ok(fs.existsSync('dist/' + locale + '/' + slug + '/' + img.getAttribute('src')))
    }
    for (const img of offline.querySelectorAll('details.life img')) {
      assert.match(img.getAttribute('src'), /^data:image\//)
    }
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
  fs.writeFileSync(
    file('posts/example/en/meta.yaml'),
    'cover: test.jpg\ntags: [React, CSS, JS]\ndescription: Hello world',
  )
  fs.copyFileSync('posts/happy-leaving/ru/cover.jpg', file('posts/example/en/test.jpg'))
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
  assert.equal(doc(file('dist/en/example/index.html')).querySelector('.talk,.end'), null)
  fs.writeFileSync(file('posts/example/en/manifest.yaml'), '\ndiscussion: https://t.me/testblog/12')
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
  assert.equal(page.querySelector('.headline .host').href, result.discussion)
  assert.equal(page.querySelectorAll('.host').length, 2)
  assert.equal(page.querySelector('link[rel=canonical]').getAttribute('href'), url)
  assert.equal(page.querySelector('h1').textContent, 'A & B')
  const href = doc(file('dist/index.html')).querySelector('a.entry').getAttribute('href')
  assert.equal(new URL(href, base + '/').href, url)
})

for (const font of ['ubuntu']) {
  test('Автономный блог · ' + font + ' · открывается каждая статья', () => {
    const preview = doc('out/devlog.html')
    assert.equal(preview.querySelector('nav, aside, details:not(.life), script[src], link[rel=stylesheet]'), null)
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

test('dev.on.land · векторный знак, оглавление и непрерывность перехода', () => {
  const page = doc('out/devlog.html')
  assert.equal(page.querySelector('.brand svg').getAttribute('aria-label'), 'dev.on.land')
  assert.equal(page.querySelector('.feed blockquote,.feed h1,.proof-life'), null)
  for (const story of page.querySelectorAll('.story')) {
    for (const heading of story.querySelectorAll('h1,h2,h3,h4,h5,h6')) assert.ok(heading.id)
    assert.ok(story.querySelector('.story-head .reading-line'))
  }
  for (const tile of page.querySelectorAll('.entry')) {
    const story = page.querySelector(tile.getAttribute('href'))
    for (const [from, to] of [
      ['.entry', '.story-head'],
      ['h2', 'h1'],
      ['b', 'b'],
    ]) {
      const style = (tile.matches(from) ? tile : tile.querySelector(from)).getAttribute('style')
      assert.match(style, /view-transition-name:/)
      assert.equal(story.querySelector(to).getAttribute('style'), style)
    }
  }
})

test('Обычная цитата и пример кода не становятся вставками', () => {
  const ordinary = '> Полка у меня есть.\n\n```md\n> [!LIFE] Тест\n```'
  assert.equal(md.render(ordinary), new MarkdownIt().render(ordinary))
  const example = '> [!LIFE] Полка\n>\n> Угол.\n\n'
  assert.equal(md.render(example + ordinary).replace(/<details[\s\S]*?<\/details>\n/, ''), md.render(ordinary))
  assert.throws(() => md.render('> [!LIFE] Одна фраза'))
  assert.throws(() => md.render('> [!LIFE] Подпись\n>\n> ![a](../file.jpg)'), /каталоге статьи/)
})

test('Заголовок и текст «На минуточку,» видны и без расширения Markdown', () => {
  const example = '> **На минуточку,** у нас шесть котят.\n>\n> Убираться пошёл я.'
  const plain = new MarkdownIt().render(example)
  const rendered = md.render(example)
  assert.match(plain, /<blockquote>/)
  assert.match(rendered, /<details class="life not-prose"/)
  for (const html of [plain, rendered]) {
    assert.ok(html.includes('<strong>На минуточку,</strong> у нас шесть котят.'))
    assert.ok(html.includes('<p>Убираться пошёл я.</p>'))
  }
})

test('Ссылки и три состояния темы доступны на главной и в статье', () => {
  for (const page of [index, doc('out/devlog.html'), doc('out/happy-leaving-ru.html')]) {
    const buttons = [...page.querySelectorAll('.masthead .actions .square')]
    assert.equal(buttons.length, 3)
    assert.equal(buttons[0].getAttribute('href'), 'https://github.com/rebelwolfson')
    assert.equal(buttons[1].getAttribute('href'), 'https://t.me/devonmyland')
    assert.ok(buttons[2].matches('button.theme'))
    for (const action of buttons) assert.ok(action.getAttribute('aria-label'))
    assert.equal(buttons[2].querySelectorAll('svg path').length, 3)
  }
})

import { catalog, match, poll, propose } from './telegram.mjs'
import { validatePost } from './validate.mjs'
test('Старые и новые ссылки Telegram проверяются по каноническому адресу', () => {
  const base = 'https://devonland.blog/'
  const url = base + 'ru/hello/'
  const old = 'https://rebelwolfson.github.io/blog/ru/hello/'
  const files = ['posts/hello/ru/index.md']
  const links = catalog(base, 'fresh', files, 'legacy')
  const iv = (url, rhash) => 'https://t.me/iv?' + new URLSearchParams({ url, rhash })
  for (const address of [url, old, iv(old, 'legacy'), iv(url, 'fresh')]) {
    assert.equal(match(event(address), channel, links)[0].url, url)
  }
  for (const address of [iv(old, 'fresh'), iv(url, 'legacy'), old + '?extra']) assert.ok(!links.has(address))
  assert.equal(catalog(base, '', files, 'legacy').size, 3)
})
const channel = 'devonmyland'
const articles = catalog('https://example.org/blog/', 'testHash', ['posts/hello/ru/index.md'])
const [direct, instant] = [...articles.keys()]
const event = (url, id = 45) => ({
  update_id: id,
  channel_post: {
    message_id: id,
    chat: { type: 'channel', username: channel },
    text: '🚂 ' + url,
    entities: [{ type: 'url', offset: 3, length: url.length }],
  },
})
test('Совпадают только точные адреса Pages и Instant View из нужного канала', () => {
  const [hit] = match(event(direct), channel, articles)
  assert.equal(hit.discussion, 'https://t.me/devonmyland/45')
  assert.equal(hit.path, 'posts/hello/ru/manifest.yaml')
  const edited = {
    edited_channel_post: {
      ...event('').channel_post,
      caption: 'Читать',
      caption_entities: [{ type: 'text_link', url: instant }],
    },
  }
  assert.deepEqual(match(edited, channel, articles), [hit])
  for (const url of [
    direct + '?tracking=1',
    direct + 'other',
    direct.slice(0, -1),
    instant + 'bad',
    'https://example.org/',
  ])
    assert.deepEqual(match(event(url), channel, articles), [])
  assert.deepEqual(match(event(direct), 'someoneelse', articles), [])
  assert.deepEqual(match({ message: event(direct).channel_post }, channel, articles), [])
})
test('Повторная доставка и сбой до подтверждения очереди', async () => {
  const offsets = [],
    result = []
  const updates = async (offset) => {
    offsets.push(offset)
    return offset ? [] : [event(direct), event(instant, 46)]
  }
  await assert.rejects(
    poll(updates, channel, articles, async () => {
      throw Error('offline')
    }),
  )
  assert.deepEqual(offsets, [undefined])
  await poll(updates, channel, articles, (item) => result.push(item))
  assert.deepEqual(offsets, [undefined, undefined, 47])
  assert.equal(result.length, 1)
})
test('Бот предлагает ровно один файл через PR и не меняет main', async () => {
  const calls = []
  let exists = false
  async function api(endpoint, data) {
    calls.push({ endpoint, data })
    if (endpoint.startsWith('pulls?')) return exists ? [{}] : []
    if (endpoint.startsWith('git/ref/')) return null
    if (endpoint === 'pulls') exists = true
    return { tree: { sha: 'base' }, sha: 'generated', html_url: 'mock PR' }
  }
  const [item] = match(event(direct), channel, articles)
  for (let n = 0; n < 2; n++) await propose(item, api, { GITHUB_REPOSITORY: 'owner/blog', GITHUB_SHA: 'main-commit' })
  assert.deepEqual(
    calls.filter((c) => c.data).map((c) => c.endpoint),
    ['git/trees', 'git/commits', 'git/refs', 'pulls'],
  )
  assert.deepEqual(calls.find((c) => c.endpoint === 'git/trees').data.tree, [
    { path: item.path, type: 'blob', mode: '100644', content: 'discussion: ' + item.discussion + '\n' },
  ])
  assert.match(calls.find((c) => c.endpoint === 'git/refs').data.ref, /^refs\/heads\/discussion\//)
  assert.equal(calls.find((c) => c.endpoint === 'pulls').data.base, 'main')
})
test('Нет встроенного текста на главной, проверяются ключевые слова и заголовок изображения', () => {
  assert.equal(index.querySelector('article,.prose pre,.lab'), null)
  const meta = { cover: 'test.jpg', description: 'test', tags: ['React', 'JS', 'CSS'] }
  assert.throws(() => validatePost('demo', 'text', meta, Buffer.alloc(100)), /Обложка/)
  assert.throws(() => validatePost('demo', 'text', { ...meta, tags: ['A', 'a', 'B'] }, Buffer.alloc(100)), /ключевых/)
})

import { previewBatch } from './telegram.mjs'
test('Dry run distinguishes empty queue, wrong channel, missing URL and unrecognized URL without logging content', async () => {
  const logs = [],
    calls = []
  const run = (batch) =>
    previewBatch(
      batch,
      channel,
      articles,
      (item) => calls.push(item),
      (...values) => logs.push(values.join(' ')),
    )
  await run([])
  const other = event(instant, 3)
  other.channel_post.chat.username = 'otherchannel'
  const noLink = event('private text', 4)
  noLink.channel_post.entities = []
  const preview = event('preview only', 5)
  preview.channel_post.entities = []
  preview.channel_post.link_preview_options = { url: instant }
  await run([
    other,
    noLink,
    preview,
    event('https://private.example/', 6),
    { edited_channel_post: event(direct, 5).channel_post },
  ])
  assert.equal(calls.length, 1)
  assert.equal(calls[0].discussion, 'https://t.me/devonmyland/5')
  assert.ok(logs.includes('Pending updates in batch: 0'))
  assert.ok(logs.includes('Posts from configured channel: 4'))
  assert.ok(logs.includes('Post 4 new URLs: 0 matched: 0'))
  assert.ok(logs.includes('Post 6 new URLs: 1 matched: 0'))
  assert.ok(logs.includes('Post 5 edited URLs: 1 matched: 1'))
  assert.equal(logs.at(-1), 'Matches: 1')
  assert.doesNotMatch(logs.join(' '), /otherchannel|private|testHash|https:/)
  preview.channel_post.link_preview_options.is_disabled = true
  assert.deepEqual(match(preview, channel, articles), [])
})

test('Dry run checks membership, reads without acknowledgement and verifies the published canonical', async (t) => {
  const { main } = await import('./telegram.mjs')
  const base = 'https://example.org/blog/'
  const url = base + 'ru/happy-leaving/'
  const calls = []
  t.mock.method(globalThis, 'fetch', async (endpoint, options) => {
    if (endpoint === url) {
      calls.push('canonical')
      return new Response('<link rel="canonical" href="' + url + '">')
    }
    const method = endpoint.split('/').pop()
    calls.push(method)
    assert.equal('offset' in JSON.parse(options.body), false)
    return Response.json({
      result: {
        getMe: { id: 1234, username: 'testbot' },
        getChatMember: { status: 'administrator' },
        getUpdates: [event(url, 5)],
      }[method],
    })
  })
  await main(
    {
      TELEGRAM_CHANNEL: channel,
      TELEGRAM_BOT_TOKEN: 'test',
      SITE_URL: base,
      DRY_RUN: 'true',
      TELEGRAM_AUTO_MERGE: 'true',
    },
    ['posts/happy-leaving/ru/index.md'],
  )
  assert.deepEqual(calls, ['getMe', 'getChatMember', 'getUpdates', 'canonical'])
})

import { autoMerge } from './auto-merge.mjs'
import { createHash } from 'node:crypto'

test('An edit removing the URL supersedes an earlier match in preview and live mode', async () => {
  const batch = [event(instant), { update_id: 46, edited_channel_post: event('removed').channel_post }]
  const fail = () => assert.fail('obsolete match')
  await previewBatch(batch, channel, articles, fail)
  await poll(async (offset) => (offset ? [] : batch), channel, articles, fail)
})

test('Only a fresh verified bot PR can be merged, with the exact tested SHA', async (t) => {
  const dir = fs.mkdtempSync(path.join(tmpdir(), 'discussion-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const repo = { full_name: 'owner/blog' }
  const env = {
    TELEGRAM_AUTO_MERGE: 'true',
    DRY_RUN: 'false',
    GITHUB_REPOSITORY: repo.full_name,
    GITHUB_SHA: 'base',
    GITHUB_REF: 'refs/heads/main',
    GITHUB_OUTPUT: path.join(dir, 'output'),
    SITE_URL: 'https://example.org/blog/',
    TELEGRAM_CHANNEL: channel,
  }
  const [item] = match(event(instant), channel, articles)
  const candidate = { item, number: 8, head: 'discussion/ru/hello-45', sha: 'fresh' }
  const pr = {
    state: 'open',
    draft: false,
    user: { login: 'github-actions[bot]', type: 'Bot' },
    base: { ref: 'main', repo, sha: 'base' },
    head: { ref: candidate.head, repo, sha: 'fresh' },
    changed_files: 1,
    commits: 1,
  }
  const content = 'discussion: https://t.me/devonmyland/45\n'
  const file = {
    status: 'added',
    filename: item.path,
    sha: createHash('sha1')
      .update('blob ' + content.length + '\0' + content)
      .digest('hex'),
  }
  let current = pr,
    files = [file],
    base = 'base',
    merged = false
  const api = async (endpoint, data, optional, method) => {
    if (endpoint === 'pulls/8') return current
    if (endpoint === 'pulls/8/files?per_page=2') return files
    if (endpoint === 'git/ref/heads/main') return { object: { sha: base } }
    assert.equal(endpoint, 'pulls/8/merge')
    assert.equal(method, 'PUT')
    assert.deepEqual(data, { merge_method: 'squash', sha: 'fresh' })
    merged = true
    return { merged }
  }
  const check = (name, value) => {
    assert.equal(name, item.path)
    assert.equal(value, content)
  }
  const run = (verify = check) => autoMerge(candidate, api, env, verify)
  for (const flags of [{ DRY_RUN: 'true' }, { TELEGRAM_AUTO_MERGE: 'false' }, { GITHUB_REF: 'refs/heads/other' }])
    await autoMerge(candidate, assert.fail, { ...env, ...flags }, check)
  await autoMerge({ ...candidate, sha: undefined }, assert.fail, env, check)
  await assert.rejects(
    autoMerge({ ...candidate, item: { ...item, discussion: 'https://t.me/other/45' } }, api, env, check),
    /target/,
  )
  for (const diff of [
    [file, file],
    [{ ...file, status: 'modified' }],
    [{ ...file, filename: 'another' }],
    [{ ...file, sha: 'extra-content' }],
  ]) {
    files = diff
    await assert.rejects(run(), /diff/)
  }
  files = [file]
  for (const patch of [
    { user: { login: 'other', type: 'Bot' } },
    { changed_files: 2 },
    { draft: true },
    { head: { ...pr.head, repo: { full_name: 'fork/blog' } } },
  ]) {
    current = { ...pr, ...patch }
    await assert.rejects(run(), /manual/)
  }
  current = pr
  await assert.rejects(
    run(() => {
      throw Error('build failed')
    }),
    /build failed/,
  )
  await assert.rejects(
    run(() => {
      current = { ...pr, head: { ...pr.head, sha: 'changed' } }
    }),
    /manual/,
  )
  current = pr
  base = 'changed'
  await assert.rejects(run(), /main changed/)
  assert.equal(merged, false)
  assert.equal(fs.existsSync(env.GITHUB_OUTPUT), false)
  base = 'base'
  await run()
  assert.equal(merged, true)
  assert.equal(read(env.GITHUB_OUTPUT), 'merged=true\n')
})
