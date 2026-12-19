import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import MarkdownIt from 'markdown-it'
import { validatePost } from './validate.mjs'
import { life } from './life.mjs'
import { parse, stringify } from 'yaml'

const root = fileURLToPath(new URL('../', import.meta.url))
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8')
function write(file, data) {
  const name = path.join(root, file)
  fs.mkdirSync(path.dirname(name), { recursive: true })
  fs.writeFileSync(name, data)
}
const exists = (file) => fs.existsSync(path.join(root, file))
const optional = (file) => (exists(file) ? parse(read(file)) || {} : {})
const dirs = (dir) =>
  fs
    .readdirSync(path.join(root, dir), { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort()
const config = parse(read('config.yaml'))
const input = (process.env.SITE_URL || config.baseUrl || '').trim()
const hash = (process.env.IV_RHASH || config.ivHash || '').trim()
const base = input ? new URL(input) : null
if (base) {
  if (base.protocol !== 'https:' || base.hash || base.search || base.username || base.password)
    throw Error('SITE_URL должен быть публичным HTTPS-адресом без параметров')
  base.pathname = base.pathname.replace(/\/*$/, '/')
}
if (hash && (!base || !/^[a-zA-Z0-9_-]+$/.test(hash))) throw Error('Проверьте SITE_URL и IV_RHASH')
for (const d of ['dist', 'out']) fs.rmSync(path.join(root, d), { recursive: true, force: true })
const md = new MarkdownIt({ html: false, linkify: false, typographer: false }).use(life)
const esc = md.utils.escapeHtml
const icon = (s) =>
  `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${s}</svg>`
const actions = read('src/actions.html')
md.renderer.rules.fence = (tokens, i) => {
  const t = tokens[i],
    hint = t.info.trim().split(/\s/)[0].toLowerCase()
  const lang = /^[a-z0-9_-]+$/.test(hint) ? hint : 'text'
  return `<pre data-language="${lang}">${esc(t.content.replace(/\n$/, ''))}</pre>\n`
}
const posts = []
for (const slug of dirs('posts'))
  for (const locale of dirs('posts/' + slug)) {
    if (!/^[a-z0-9-]+$/.test(slug) || !/^[a-z]{2}(-[A-Z]{2})?$/.test(locale))
      throw Error('Неверное имя каталога: ' + slug + '/' + locale)
    const folder = 'posts/' + slug + '/' + locale
    const source = read(folder + '/index.md').trim()
    const [first, ...rest] = source.split(/\r?\n/)
    if (!/^# \S/.test(first)) throw Error('Добавьте заголовок первого уровня: ' + folder)
    const title = first.slice(2).trim(),
      meta = optional(folder + '/meta.yaml')
    const description = meta.description ?? title
    const parsed = md.parse(rest.join('\n'), {})
    let section = 0
    for (const t of parsed) {
      if (t.type === 'heading_open' && t.tag === 'h1') throw Error('Два заголовка первого уровня')
      if (t.type === 'heading_open' && /^h[2-6]$/.test(t.tag)) {
        const id = 'section-' + ++section
        t.attrSet('id', id)
      }
    }
    const relative = locale + '/' + slug + '/'
    const images = new Map()
    const lifeImage = (name) => {
      if (!images.has(name)) {
        const bytes = fs.readFileSync(path.join(root, folder, name))
        write('dist/' + relative + name, bytes)
        const mime = name.split('.').pop().replace(/^jpg$/, 'jpeg')
        images.set(name, 'data:image/' + mime + ';base64,' + bytes.toString('base64'))
      }
      return name
    }
    const body = md.renderer.render(parsed, md.options, { lifeImage })
    const offlineBody = images.size
      ? md.renderer.render(parsed, md.options, { lifeImage: (name) => images.get(name) })
      : body
    // Reading time covers the main text, even when the reader opens a digression.
    const mainLines = [...rest]
    for (const token of parsed) {
      if (token.tag === 'details' && token.nesting === 1 && token.map) mainLines.fill('', token.map[0], token.map[1])
    }
    const minutes = Math.max(
      1,
      Math.ceil(
        mainLines
          .join('\n')
          .replace(/\]\([^)]+\)/g, ']')
          .split(/\s+/).length / 210,
      ),
    )
    const url = base ? new URL(relative, base).href : null
    const instant = url && hash ? 'https://t.me/iv?' + new URLSearchParams({ url, rhash: hash }) : null
    const cover = meta.cover
    if (!/^[a-z0-9_-]+[.](jpg|png|webp)$/.test(cover || '')) throw Error('Нужна обложка в ' + folder)
    const bytes = fs.readFileSync(path.join(root, folder, cover))
    write('dist/' + relative + cover, bytes)
    const mime = cover.split('.').pop().replace('jpg', 'jpeg')
    const data = 'data:image/' + mime + ';base64,' + bytes.toString('base64')
    validatePost(folder, rest.join('\n'), meta, bytes)
    const discussion = optional(folder + '/manifest.yaml').discussion ?? meta.discussion ?? null
    if (discussion && !/^https:\/\/t[.]me\/[a-zA-Z0-9_]+\/[1-9]\d*(?:\?comment=\d+)?$/.test(discussion))
      throw Error('Нужна ссылка на пост в Telegram для ' + folder)
    const manifest = { url, instant_view: instant, discussion }
    posts.push({
      slug,
      locale,
      meta,
      title,
      description,
      minutes,
      body,
      offlineBody,
      relative,
      url,
      data,
      discussion,
      instant,
    })
    write('out/' + folder + '/manifest.yaml', stringify(manifest))
  }
posts.sort((a, b) => String(b.meta.date || '').localeCompare(String(a.meta.date || '')) || a.slug.localeCompare(b.slug))
if (!posts.length) throw Error('Нет статей')
const prism = ['core', 'markup', 'css', 'clike', 'javascript', 'typescript', 'jsx', 'tsx']
  .map((n) => read('node_modules/prismjs/components/prism-' + n + '.min.js'))
  .join(';\n')
const script =
  'window.Prism={manual:true};\n' +
  prism +
  ';\n' +
  ['reader', 'motion', 'outline'].map((file) => read('src/' + file + '.js')).join('\n')
const css =
  read('src/prose.css') +
  '\n' +
  ['theme', 'motion', 'forest', 'scroll', 'discussion', 'reader-motion']
    .map((file) => read('src/' + file + '.css'))
    .join('\n')
const activeFont = 'ubuntu'
const counter = process.env.GOATCOUNTER_CODE || ''
if (counter && !/^[a-z0-9][a-z0-9-]*$/.test(counter)) throw Error('Проверьте GOATCOUNTER_CODE')
function typography(standalone) {
  const rules = []
  let license = read('src/typography-LICENSE.txt') + '\n' + read('node_modules/prismjs/LICENSE')
  for (const [font, family] of [
    ['ubuntu', 'Ubuntu'],
    ['ubuntu-mono', 'Ubuntu Mono'],
  ]) {
    const folder = 'node_modules/@fontsource/' + font + '/'
    license += '\n' + read(folder + 'LICENSE')
    const ranges = JSON.parse(read(folder + 'unicode.json'))
    for (const set of ['latin', 'cyrillic', 'latin-ext', 'cyrillic-ext']) {
      for (const weight of font === 'ubuntu' ? [300, 400, 700] : [400, 700]) {
        const name = font + '-' + set + '-' + weight + '-normal.woff2'
        const bytes = fs.readFileSync(path.join(root, folder, 'files', name))
        if (!standalone) write('dist/assets/' + name, bytes)
        const src = standalone ? 'data:font/woff2;base64,' + bytes.toString('base64') : name
        rules.push(
          `@font-face{font-family:"${family}";font-display:swap;font-weight:${weight};unicode-range:${ranges[set]};src:url("${src}") format("woff2")}`,
        )
      }
    }
  }
  if (!standalone) write('dist/assets/licenses.txt', license)
  return { styles: rules.join('\n') + '\n' + css, license }
}
const assets = typography(false)
const embedded = typography(true)
write('dist/assets/site.css', assets.styles)
write('dist/assets/reader.js', script)

const metaTag = (name, s) =>
  s
    ? `<meta ${name.startsWith('og:') || name.startsWith('article:') ? 'property' : 'name'}="${esc(name)}" content="${esc(s)}">`
    : ''
const intro = config.intro || ''
const home = base ? '../../' : '../../index.html'
const mark = read('src/devon-land.svg')
// Keep the favicon and header on the same house geometry, including the three windows.
const icons = {}
for (const mode of ['system', 'light', 'dark']) {
  const day = '--sky:#496451;--dl-sun:#334e44'
  const night = '--sky:#1c312c;--dl-sun:#ffbf00'
  const system = mode === 'system' ? `@media(prefers-color-scheme:dark){svg{${night}}}` : ''
  const svg = mark
    .replace(
      '>',
      `>
    <style>svg{--dl-ink:#f7fbef;${mode === 'dark' ? night : day}}${system}</style>
    <rect width="64" height="64" rx="8" fill="var(--sky)"/>
    <g transform="translate(4 4) scale(.875)">`,
    )
    .replace('</svg>', '</g></svg>')
  const name = mode === 'system' ? 'favicon.svg' : 'favicon-' + mode + '.svg'
  write('dist/' + name, svg)
  icons[mode] = { name, data: 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64') }
}
const backIcon = icon('<path d="M19 12H5m6-6-6 6 6 6"/>')
const chevron = icon('<path d="m9 6 6 6-6 6"/>')
const previewId = (p) => 'read-' + p.locale + '-' + p.slug
function layout(post, inner, inlineFont) {
  const standalone = Boolean(inlineFont)
  const prefix = post ? '../../' : './'
  const favicon = (mode) => (standalone ? icons[mode].data : prefix + icons[mode].name)
  const title = post ? post.title + ' · ' + config.name : config.name + ' · ' + config.author
  const description = post?.description || intro || config.author
  const url = standalone ? null : post ? post.url : base?.href
  const link = post && !standalone ? home : '#top'
  const extra = standalone ? embedded : null
  const styles = standalone
    ? `<style>${extra.styles}</style>`
    : `<link rel="stylesheet" href="${prefix}assets/site.css">`
  const scripts = standalone
    ? '<script>' +
      script.replaceAll('</script', '<\\/script') +
      '</script><!--\n' +
      extra.license.replaceAll('--', '—') +
      '\n-->'
    : `<script src="${prefix}assets/reader.js"></script>`
  return `<!doctype html>
<html lang="${post?.locale || 'ru'}" data-font="${inlineFont || activeFont}">
<head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<link rel="icon" type="image/svg+xml" sizes="any" href="${favicon('system')}" data-light="${favicon('light')}" data-dark="${favicon('dark')}">
${
  post
    ? `<script>{
  const ready = () => document.documentElement.classList.remove('typesetting')
  document.documentElement.classList.add('typesetting')
  document.addEventListener('DOMContentLoaded', () => { void document.body.offsetWidth; document.fonts.ready.then(ready, ready) })
  setTimeout(ready, 5000)
}</script>`
    : ''
}
${metaTag('description', description)}
${metaTag('author', config.author)}
${metaTag('article:published_time', post?.meta.date)}
${metaTag('keywords', post?.meta.tags.join(', '))}
${metaTag('og:title', post?.title || title)}
${metaTag('og:site_name', config.name)}
${metaTag('og:description', description)}
${metaTag('og:type', post ? 'article' : 'website')}
${url ? '<link rel="canonical" href="' + esc(url) + '">' + metaTag('og:url', url) : ''}
${url && post ? metaTag('og:image', new URL(post.meta.cover, url).href) : ''}
${counter && !standalone ? `<script async data-goatcounter="https://${counter}.goatcounter.com/count" src="https://gc.zgo.at/count.js"></script>` : ''}
${styles}
<script>{const root=document.documentElement;let mode='system';try{const v=localStorage.getItem('devlog-theme');if(v==='light'||v==='dark')mode=v}catch{}root.dataset.mode=mode;root.dataset.theme=mode==='system'?(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):mode}</script>
</head>
<body id="top">

<header class="shell masthead">
<a class="brand" href="${link}" title="dev.on.land" aria-label="dev.on.land · ${post && standalone ? 'Наверх' : 'Статьи'}">${mark}<span>dev.on.land</span></a>

${actions}
</header>
<main class="shell">${inner}</main>
<footer><div class="shell"><span>© ${esc(config.author)}</span></div></footer>
<button class="up" type="button" aria-label="Наверх" title="Наверх" hidden>${icon('<path d="M12 20V4m-7 7 7-7 7 7"/>')}</button>
${scripts}
</body></html>`
}

function when(p) {
  if (!p.meta.date) return ''
  const date = String(p.meta.date)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || new Date(date).toISOString().slice(0, 10) !== date)
    throw Error('Проверьте дату статьи ' + p.slug)
  const formatted = new Intl.DateTimeFormat(p.locale, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(date))
  const label = p.locale.startsWith('ru') ? formatted.replace(/ г[.]$/u, ' года') : formatted
  return `<time class="published" datetime="${date}">${esc(label)}</time>`
}
const duration = (p) => p.minutes + ' мин чтения'
function picture(src) {
  return `<img class="cover" src="${src}" alt="">`
}
function list(preview = false) {
  const rows = posts.map((p) => {
    const href = preview ? '#' + previewId(p) : './' + p.relative + (base ? '' : 'index.html')
    return `<li><a class="entry" style="view-transition-name:${previewId(p)}" data-page="${previewId(p)}" href="${href}" lang="${p.locale}">
      ${picture(preview ? p.data : './' + p.relative + p.meta.cover)}
      <div class="caption" style="view-transition-name:panel-${previewId(p)}"><small>${esc((p.meta.tags || []).join('  /  '))}</small>
      <h2 style="view-transition-name:title-${previewId(p)}">${esc(p.title)}</h2><p>${esc(p.description)}</p>
      <span><b style="view-transition-name:duration-${previewId(p)}">${duration(p)}</b> ${chevron}</span></div></a></li>`
  })
  return `<div class="feed"><ol aria-label="Статьи">${rows.join('')}</ol></div>`
}
const plane = actions.match(/title="Telegram"[^>]*>(<svg.*?<\/svg>)/)[1]
const external = icon('<path d="M5 19 19 5M6 5h13v13"/>')
function discuss(p, place) {
  if (!p.discussion) return ''
  return `<span class="talk ${place}"><span class="verb">Обсудить</span>
    <a class="host" href="${esc(p.discussion)}" target="_blank" rel="noopener noreferrer" aria-label="Обсудить в Telegram">${plane}<span class="prompt">Обсудить</span><span class="service">Telegram</span>${external}</a></span>`
}
function page(p, mode = 'site') {
  const lazy = mode === 'lazy'

  const preview = mode === 'preview' || lazy
  const id = preview ? previewId(p) : 'post'
  const date = when(p)
  const back = mode === 'site' ? home : '#top'
  const content = lazy
    ? 'Загружаем статью…'
    : preview
      ? p.offlineBody.replaceAll(/<(h[2-6]) id="section-(\d+)"/g, '<$1 id="' + id + '-section-$2"')
      : mode === 'single'
        ? p.offlineBody
        : p.body
  return `<section class="story${preview ? ' preview' : ''}" id="${id}" ${lazy ? 'data-path="./' + p.relative + '"' : ''} lang="${p.locale}">
  <header class="story-head" style="view-transition-name:${previewId(p)}">
  ${picture(lazy ? './' + p.relative + p.meta.cover : mode === 'site' ? p.meta.cover : p.data)}
  <div class="headline"><h1 style="view-transition-name:title-${previewId(p)}" id="${id}-title">${esc(p.title)}</h1><small><b style="view-transition-name:duration-${previewId(p)}">${duration(p)}</b>${discuss(p, 'hero')}</small></div>
  ${mode !== 'single' ? `<a href="${back}" class="back" title="Все статьи" aria-label="Все статьи">${backIcon}</a>` : ''}
  <a class="compact-brand" aria-label="dev.on.land" href="${back}" tabindex="-1">${mark}<span>dev.on.land</span></a>
  <div class="reading-line" aria-hidden="true"></div>
  </header>

  ${lazy ? '<div class="prose" aria-busy="true">Загружаем статью…</div>' : `<article class="prose" id="${id}-body">${date}${content}</article>`}
  ${p.discussion ? `<div class="end"><span class="end-marker">${p.locale.startsWith('ru') ? 'Конец статьи' : 'End of article'}</span>${discuss(p, 'after')}</div>` : ''}
  </section>`
}
for (const p of posts) {
  write('dist/' + p.relative + 'index.html', layout(p, page(p)))
  write('out/' + p.slug + '-' + p.locale + '.html', layout(p, page(p, 'single'), activeFont))
}
write('dist/index.html', layout(null, posts.map((p) => page(p, 'lazy')).join('') + list()))
// For reading directly from disk, including on a phone. Production pages stay separate.
const portable = posts.map((p) => page(p, 'preview')).join('\n') + list(true)
write('out/devlog.html', layout(null, portable, activeFont))
write('out/instant-view.txt', read('instant-view.txt'))
console.log(
  'Статей:',
  posts.length,
  '·',
  activeFont,
  '·',
  base ? base.href : 'локальная сборка',
  '·',
  hash ? 'IV-ссылки собраны' : 'rhash не задан',
)
