// In ordinary Markdown these remain readable blockquotes.
// Keep the full lead visible to ordinary Markdown readers.
const label = 'На минуточку,'
const prefix = `**${label}** `
const legacy = '[!LIFE]'
export function life(md) {
  const priorImage = md.renderer.rules.image
  const escape = md.utils.escapeHtml
  md.core.ruler.after('inline', 'life', ({ tokens }) => {
    let count = 0
    for (let i = 0; i < tokens.length; i++) {
      const first = tokens[i],
        heading = tokens[i + 2]
      if (
        first.level !== 0 ||
        first.type !== 'blockquote_open' ||
        tokens[i + 1]?.type !== 'paragraph_open' ||
        heading?.type !== 'inline'
      )
        continue
      const marker = [prefix, legacy].find((value) => heading.content.startsWith(value))
      if (!marker) continue
      const title = heading.content.slice(marker.length).trim()
      if (!title || title.includes('\n')) throw Error('Отделите заголовок вставки пустой строкой цитаты')
      let j = i + 4
      while (j < tokens.length && !(tokens[j].type === 'blockquote_close' && tokens[j].level === 0)) {
        const part = tokens[j]
        if (!['inline', 'paragraph_open', 'paragraph_close'].includes(part.type)) {
          throw Error('Во вставке оставьте абзацы, ссылки и изображения')
        }
        for (const child of part.children ?? []) {
          if (child.type === 'image') child.meta = { life: true }
        }
        j++
      }
      if (j === i + 4 || j >= tokens.length) throw Error('Добавьте текст или картинку после заголовка вставки')
      first.tag = tokens[j].tag = 'details'
      first.attrSet('class', 'life not-prose')
      first.attrSet('data-life', String(++count))
      tokens[i + 1].tag = tokens[i + 3].tag = 'summary'
      heading.children = null
      heading.type = 'life_heading'
      heading.content = title
      i = j
    }
  })
  md.renderer.rules.life_heading = (ts, i) => '<span><strong>' + escape(label) + '</strong> ' + escape(ts[i].content) + '</span>'
  md.renderer.rules.image = (ts, i, opts, env, self) => {
    if (!ts[i].meta?.life) return priorImage(ts, i, opts, env, self)
    const file = ts[i].attrGet('src')
    if (!/^[a-zA-Z0-9_-]+\.(?:png|webp|jpg|jpeg)$/.test(file))
      throw Error('Укажите локальное изображение для вставки в каталоге статьи')
    const alt = ts[i].content.trim()
    if (!alt) throw Error('Опишите картинку для читателя во вставке')
    return `<img loading="lazy" decoding="async" src="${escape(env.lifeImage(file))}" alt="${escape(alt)}">`
  }
}

