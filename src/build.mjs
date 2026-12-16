import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import MarkdownIt from 'markdown-it'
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
const md = new MarkdownIt({ html: false, linkify: false, typographer: false })
const esc = md.utils.escapeHtml
const icon = (s) =>
  `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${s}</svg>`
const sun = icon(
  '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/>',
)
const moon = icon('<path d="M20.5 14A9 9 0 0 1 10 3.5a9 9 0 1 0 10.5 10.5Z"/>')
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
      if (t.type === 'heading_open' && t.tag === 'h2') {
        const id = 'section-' + ++section
        t.attrSet('id', id)
      }
    }
    const body = md.renderer.render(parsed, md.options, {})
    const minutes = Math.max(
      1,
      Math.ceil(
        rest
          .join('\n')
          .replace(/\]\([^)]+\)/g, ']')
          .split(/\s+/).length / 210,
      ),
    )
    const relative = locale + '/' + slug + '/'
    const url = base ? new URL(relative, base).href : null
    const instant = url && hash ? 'https://t.me/iv?' + new URLSearchParams({ url, rhash: hash }) : null
    const cover = meta.cover
    if (!/^[a-z0-9_-]+[.](jpg|png|webp)$/.test(cover || '')) throw Error('Нужна обложка в ' + folder)
    const bytes = fs.readFileSync(path.join(root, folder, cover))
    write('dist/' + relative + cover, bytes)
    const mime = cover.split('.').pop().replace('jpg', 'jpeg')
    const data = 'data:image/' + mime + ';base64,' + bytes.toString('base64')
    const discussion = meta.discussion || null
    if (discussion && !/^https:\/\/t[.]me\/[a-zA-Z0-9_]+\/[1-9]\d*(?:\?comment=\d+)?$/.test(discussion))
      throw Error('Нужна ссылка на пост в Telegram для ' + folder)
    const manifest = { url, instant_view: instant, discussion }
    posts.push({ slug, locale, meta, title, description, minutes, body, relative, url, data, discussion, instant })
    write('out/' + folder + '/manifest.yaml', stringify(manifest))
  }
posts.sort((a, b) => String(b.meta.date || '').localeCompare(String(a.meta.date || '')) || a.slug.localeCompare(b.slug))
if (!posts.length) throw Error('Нет статей')
const prism = ['core', 'markup', 'css', 'clike', 'javascript', 'typescript', 'jsx', 'tsx']
  .map((n) => read('node_modules/prismjs/components/prism-' + n + '.min.js'))
  .join(';\n')
const script = 'window.Prism={manual:true};\n' + prism + ';\n' + read('src/reader.js')
const css = read('src/theme.css')
const activeFont = 'ubuntu'
const counter = process.env.GOATCOUNTER_CODE || ''
if (counter && !/^[a-z0-9][a-z0-9-]*$/.test(counter)) throw Error('Проверьте GOATCOUNTER_CODE')
function typography(standalone) {
  const rules = []
  let license = read('node_modules/prismjs/LICENSE')
  for (const [font, family] of [
    ['ubuntu', 'Ubuntu'],
    ['ubuntu-mono', 'Ubuntu Mono'],
  ]) {
    const folder = 'node_modules/@fontsource/' + font + '/'
    license += '\n' + read(folder + 'LICENSE')
    const ranges = JSON.parse(read(folder + 'unicode.json'))
    for (const set of ['latin', 'cyrillic', 'latin-ext', 'cyrillic-ext']) {
      for (const weight of [400, 700]) {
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
  s ? `<meta ${name.startsWith('og:') ? 'property' : 'name'}="${esc(name)}" content="${esc(s)}">` : ''
const intro = config.intro || ''
const home = base ? '../../' : '../../index.html'
const mark = `<svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true"><path fill="currentColor" d="M0 0h14v14H0zm18 0h14v14H18zM0 18h14v14H0z"/><path fill="#ffbf00" d="M18 18h14v14H18z"/></svg>devlog`
const backIcon = icon('<path d="M19 12H5m6-6-6 6 6 6"/>')
const chevron = icon('<path d="m9 6 6 6-6 6"/>')
const previewId = (p) => 'read-' + p.locale + '-' + p.slug
function layout(post, inner, inlineFont) {
  const standalone = Boolean(inlineFont)
  const prefix = post ? '../../' : './'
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
${metaTag('description', description)}
${metaTag('author', config.author)}
${metaTag('og:title', post?.title || title)}
${metaTag('og:site_name', config.name)}
${metaTag('og:description', description)}
${metaTag('og:type', post ? 'article' : 'website')}
${url ? '<link rel="canonical" href="' + esc(url) + '">' + metaTag('og:url', url) : ''}
${url && post ? metaTag('og:image', new URL(post.meta.cover, url).href) : ''}
${counter && !standalone ? `<script async data-goatcounter="https://${counter}.goatcounter.com/count" src="https://gc.zgo.at/count.js"></script>` : ''}
${styles}
<script>try{const theme=localStorage.getItem('devlog-theme');if(theme)document.documentElement.dataset.theme=theme}catch{}</script>
</head>
<body id="top">
<div id="progress" aria-hidden="true"></div>
<header class="shell masthead">
<a class="brand" href="${link}" title="${esc(config.author)}" aria-label="${esc(config.author)} · ${post && standalone ? 'Наверх' : 'Статьи'}">${mark}</a>
<a class="by" href="https://github.com/rebelwolfson">${esc(config.author)}</a>
<button class="theme" type="button" hidden aria-label="Сменить тему">${sun}${moon}</button>
</header>
<main class="shell">${inner}</main>
<footer><div class="shell"><span>© ${esc(config.author)}</span></div></footer>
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
  return `<time datetime="${date}">${esc(formatted)}</time>`
}
const duration = (p) => p.minutes + ' мин чтения'
function picture(p, src) {
  return `<img class="cover" style="view-transition-name:${previewId(p)}" src="${src}" alt="">`
}
function list(preview = false) {
  const rows = posts.map((p) => {
    const href = preview ? '#' + previewId(p) : './' + p.relative + (base ? '' : 'index.html')
    return `<li><a class="entry" href="${href}" lang="${p.locale}">
      ${picture(p, preview ? p.data : './' + p.relative + p.meta.cover)}
      <div class="caption"><small>${esc((p.meta.tags || []).join('  /  '))}</small>
      <h2>${esc(p.title)}</h2><p>${esc(p.description)}</p>
      <span>${duration(p)} ${chevron}</span></div></a></li>`
  })
  return `<div class="feed"><h1>Статьи</h1><ol aria-label="Статьи">${rows.join('')}</ol>
    ${intro ? `<blockquote>${esc(intro)}<cite>${esc(config.author)}</cite></blockquote>` : ''}</div>`
}
function page(p, mode = 'site') {
  const preview = mode === 'preview'
  const id = preview ? previewId(p) : 'post'
  const date = when(p)
  const back = mode === 'site' ? home : '#top'
  const content = preview ? p.body.replaceAll(/<h2 id="section-(\d+)"/g, '<h2 id="' + id + '-section-$1"') : p.body
  return `<section class="story${preview ? ' preview' : ''}" id="${id}" lang="${p.locale}">
  <header class="story-head">
  ${picture(p, mode === 'site' ? p.meta.cover : p.data)}
  <div class="headline"><small>${date ? date + ' · ' : ''}${duration(p)}</small>
  <h1 id="${id}-title">${esc(p.title)}</h1></div>
  ${mode !== 'single' ? `<a href="${back}" class="back" title="Все статьи" aria-label="Все статьи">${backIcon}</a>` : ''}
  </header>
  <article class="prose" id="${id}-body">${content}</article>
  <div class="end">
  ${p.discussion ? `<a href="${esc(p.discussion)}">Discuss on Telegram ↗</a>` : ''}
  ${p.instant ? `<a href="${esc(p.instant)}">Instant View ↗</a>` : ''}
  ${mode !== 'single' ? '<a href="' + back + '">Все статьи</a>' : ''}<a href="${preview ? '#' + id : '#top'}">Наверх</a></div>
  </section>`
}
for (const p of posts) {
  write('dist/' + p.relative + 'index.html', layout(p, page(p)))
  write('out/' + p.slug + '-' + p.locale + '.html', layout(p, page(p, 'single'), activeFont))
}
write('dist/index.html', layout(null, list()))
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
