import { autoMerge } from './auto-merge.mjs'
import { existsSync, globSync } from 'node:fs'

// Keep public Actions logs free of arbitrary message text, URLs and unrelated channel IDs.
export function inspectUpdate(update, channel, articles) {
  const post = update.edited_channel_post ?? update.channel_post
  if (
    post?.chat?.type !== 'channel' ||
    post.chat.username?.toLowerCase() !== channel.toLowerCase() ||
    !Number.isSafeInteger(post.message_id) ||
    post.message_id < 1
  )
    return null
  const links = new Set()
  // Telegram offsets and JS string indices both count UTF-16 code units.
  for (const [text, entities] of [
    [post.text, post.entities],
    [post.caption, post.caption_entities],
  ]) {
    if (!text) continue
    for (const entity of entities ?? []) {
      if (entity.type === 'url') links.add(text.slice(entity.offset, entity.offset + entity.length))
      if (entity.type === 'text_link' && entity.url) links.add(entity.url)
    }
  }
  const preview = post.link_preview_options
  if (preview?.url && !preview.is_disabled) links.add(preview.url)
  const found = new Set()
  for (const link of links) if (articles.has(link)) found.add(articles.get(link))
  const items = [...found].map((article) => ({
    ...article,
    discussion: 'https://t.me/' + channel + '/' + post.message_id,
  }))
  return { id: post.message_id, edited: Boolean(update.edited_channel_post), links: links.size, items }
}

export function match(update, channel, articles) {
  return inspectUpdate(update, channel, articles)?.items ?? []
}

function latestReports(batch, channel, articles) {
  const reports = batch.map((update) => inspectUpdate(update, channel, articles)).filter(Boolean)
  const latest = new Map(reports.map((report) => [report.id, report]))
  return { reports, latest }
}

export async function previewBatch(batch, channel, articles, handle, log = console.log) {
  const { reports, latest } = latestReports(batch, channel, articles)
  log('Eligible articles:', new Set(articles.values()).size)
  log('Pending updates in batch:', batch.length)
  log('Posts from configured channel:', reports.length)
  if (batch.length === 100) log('Only the first 100 pending updates are visible in dry run.')
  const unique = new Map()
  for (const { id, edited, links, items } of reports) {
    log('Post', id, edited ? 'edited' : 'new', 'URLs:', links, 'matched:', items.length)
  }
  for (const { items } of latest.values()) {
    for (const item of items) unique.set(item.discussion + ' ' + item.url, item)
  }
  for (const item of unique.values()) await handle(item)
  log('Matches:', unique.size)
}

export function catalog(base, hash, files, legacyHash) {
  const map = new Map()
  for (const file of files) {
    const [, slug, locale] = file.split('/')
    if (!/^[a-z0-9-]+$/.test(slug) || !/^([a-z]{2})(-[A-Z]{2})?$/.test(locale)) throw Error('Invalid article path')
    const url = new URL(locale + '/' + slug + '/', base).href
    const item = { url, slug, locale, path: file.replace(/index\.md$/, 'manifest.yaml') }
    function register(address, rhash) {
      map.set(address, item)
      if (rhash) map.set('https://t.me/iv?' + new URLSearchParams({ url: address, rhash }), item)
    }
    register(url, hash)
    if (new URL(base).href === 'https://devonland.blog/') {
      register('https://rebelwolfson.github.io/blog/' + locale + '/' + slug + '/', legacyHash)
    }
  }
  return map
}

export async function poll(updates, channel, articles, propose) {
  const handled = new Set()
  let offset
  for (let page = 0; page < 20; page++) {
    const batch = await updates(offset)
    if (!batch.length) return
    for (const { items } of latestReports(batch, channel, articles).latest.values()) {
      for (const item of items) {
        if (handled.has(item.path)) continue
        await propose(item, items.length === 1 && batch.length < 100)
        handled.add(item.path)
      }
    }
    // Acknowledge only after all matching PRs in this batch succeeded.
    offset = batch.at(-1).update_id + 1
  }
  throw Error('Queue still busy. Retry on next run.')
}

export async function propose(item, api, env) {
  const { slug, locale, discussion, path, url } = item
  const head = 'discussion/' + locale + '/' + slug + '-' + discussion.split('/').pop()
  const owner = env.GITHUB_REPOSITORY.split('/')[0]
  const open = await api('pulls?' + new URLSearchParams({ base: 'main', state: 'open', per_page: 100 }))
  if (
    open.some(
      (pr) =>
        pr.head?.repo?.full_name === env.GITHUB_REPOSITORY &&
        pr.head.ref.startsWith('discussion/' + locale + '/' + slug + '-') &&
        /^\d+$/.test(pr.head.ref.slice(('discussion/' + locale + '/' + slug + '-').length)),
    )
  )
    return
  const params = new URLSearchParams({ head: owner + ':' + head, base: 'main', state: 'all' })
  if ((await api('pulls?' + params)).length) return
  const title = 'Обсуждение в Telegram · ' + locale + '/' + slug
  const content = 'discussion: ' + discussion + '\n'
  const existing = await api('git/ref/heads/' + head, null, true)
  let sha
  if (!existing) {
    const parent = await api('git/commits/' + env.GITHUB_SHA)
    const tree = await api('git/trees', {
      base_tree: parent.tree.sha,
      tree: [{ path, type: 'blob', mode: '100644', content }],
    })
    const commit = await api('git/commits', { message: title, parents: [env.GITHUB_SHA], tree: tree.sha })
    await api('git/refs', { ref: 'refs/heads/' + head, sha: commit.sha })
    sha = commit.sha
  } else {
    const file = await api('contents/' + path + '?ref=' + existing.object.sha)
    if (Buffer.from(file.content, 'base64').toString() !== content) throw Error('Unexpected discussion branch contents')
  }
  const pr = await api('pulls', {
    base: 'main',
    head,
    title,
    body:
      '[Статья](' + url + ') · [Пост](' + discussion + ')\n\nПроверьте пост и доступность комментариев перед слиянием.',
  })
  console.log(pr.html_url)
  await autoMerge({ item, number: pr.number, head, sha }, api, env)
}

export async function main(env, files) {
  const channel = env.TELEGRAM_CHANNEL?.replace(/^@/, '')
  if (!env.TELEGRAM_BOT_TOKEN || !channel) throw Error('Set TELEGRAM_BOT_TOKEN and TELEGRAM_CHANNEL')
  if (!/^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(channel)) throw Error('Invalid channel')
  const dry = env.DRY_RUN !== 'false'
  const base = new URL(env.SITE_URL)
  if (base.protocol !== 'https:' || !base.pathname.endsWith('/')) throw Error('Invalid site URL')
  const articles = catalog(
    base,
    env.IV_RHASH,
    files ?? globSync('posts/*/*/index.md').filter((f) => !existsSync(f.replace(/index\.md$/, 'manifest.yaml'))),
    env.LEGACY_IV_RHASH,
  )
  async function telegram(method, params = {}) {
    const response = await fetch('https://api.telegram.org/bot' + env.TELEGRAM_BOT_TOKEN + '/' + method, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
      body: JSON.stringify(params),
    }).catch(() => {
      throw Error('Telegram unavailable')
    })
    if (!response.ok) throw Error('Telegram ' + method + ' HTTP ' + response.status)
    return (await response.json()).result
  }
  const updates = (offset) =>
    telegram('getUpdates', { offset, allowed_updates: ['channel_post', 'edited_channel_post'], timeout: 0, limit: 100 })
  async function api(endpoint, data, optional = false, method = data ? 'POST' : 'GET') {
    const res = await fetch('https://api.github.com/repos/' + env.GITHUB_REPOSITORY + '/' + endpoint, {
      method,
      headers: { Authorization: 'Bearer ' + env.GH_TOKEN, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(15000),
      redirect: 'error',
      body: data ? JSON.stringify(data) : undefined,
    })
    if (optional && res.status === 404) return null
    if (!res.ok) throw Error('GitHub ' + endpoint + ' HTTP ' + res.status)
    return res.json()
  }
  async function handle(item, unambiguous) {
    const page = await fetch(item.url, { redirect: 'error', signal: AbortSignal.timeout(15000) })
    if (!page.ok || !(await page.text()).includes('rel="canonical" href="' + item.url + '"'))
      throw Error('Check published page ' + item.url)
    if (dry) {
      console.log('Preview', item.url, item.discussion)
      return
    }
    await propose(item, api, unambiguous ? env : { ...env, TELEGRAM_AUTO_MERGE: 'false' })
  }
  if (dry) {
    const bot = await telegram('getMe')
    console.log('Bot:', '@' + bot.username)
    const member = await telegram('getChatMember', { chat_id: '@' + channel, user_id: bot.id })
    console.log('Channel membership:', member.status)
    if (!['member', 'administrator', 'creator'].includes(member.status))
      throw Error('Bot is not a member of the configured channel')
    await previewBatch(await updates(), channel, articles, handle)
  } else await poll(updates, channel, articles, handle)
}
if (import.meta.main) await main(process.env)
