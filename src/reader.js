;(() => {
  const root = document.documentElement
  const favicon = document.querySelector('link[rel="icon"]')
  const theme = document.querySelector('.theme')
  const media = matchMedia('(prefers-color-scheme: dark)')
  const modes = ['dark', 'light', 'system']
  const names = { dark: 'Тёмная', light: 'Светлая', system: 'Системная' }
  const next = () => modes[(modes.indexOf(root.dataset.mode) + 1) % 3]
  const path = theme.querySelector('.orb')
  const fallbackPaths = CSS.supports('d', 'path("M0 0L1 1")')
    ? null
    : {
        light: path.getAttribute('d'),
        dark: 'M10 3 C7.5 9.8 13.8 16.8 21 14 C19.95 18.9 15.7 21.85 10.96 21.2 C6.1 20.6 2.45 16.1 2.9 11.15 C3.25 7.24 6 3.9 10 3Z',
        system: 'M4 4 C21 4 22 3.7 22 5.7 C22 16.3 22 16.5 20 16.5 C3 16.5 2 16.8 2 14.8 C2 4.3 2 4 4 4Z',
      }
  const iconUrls = {}
  if (favicon?.dataset.light) {
    for (const mode of ['light', 'dark']) iconUrls[mode] = new URL(favicon.dataset[mode], document.baseURI).href
  }
  function syncTheme() {
    if (fallbackPaths) path.setAttribute('d', fallbackPaths[root.dataset.mode])
    const mode = root.dataset.mode
    root.dataset.theme = mode === 'system' ? (media.matches ? 'dark' : 'light') : mode
    // Resolve against the entry document, even after pushState changes the route.
    if (iconUrls[root.dataset.theme]) favicon.href = iconUrls[root.dataset.theme]
    theme.title = names[mode] + ' тема. Переключить на «' + names[next()] + '»'
    theme.setAttribute('aria-label', theme.title)
  }
  theme.hidden = false
  syncTheme()
  media.addEventListener('change', () => {
    if (root.dataset.mode === 'system') syncTheme()
  })
  theme.addEventListener('click', () => {
    root.dataset.mode = next()
    try {
      localStorage.setItem('devlog-theme', root.dataset.mode)
    } catch {}
    syncTheme()
  })
  const up = document.querySelector('.up')
  up.hidden = false
  function reflect() {
    const visible = root.classList.contains('running') && scrollY > innerHeight
    up.classList.toggle('visible', visible)
    up.inert = !visible
  }
  for (const event of ['scroll', 'resize']) addEventListener(event, reflect, { passive: true })
  document.addEventListener('storychange', () => requestAnimationFrame(reflect))
  up.onclick = () => {
    const title = document.querySelector('.story.active h1,.story:not(.preview) h1')
    if (!title) return
    title.tabIndex = -1
    title.focus({ preventScroll: true })
    if (location.hash)
      history.replaceState(
        history.state,
        '',
        location.href.split('#')[0] +
          (title.closest('.preview:not([data-path])') ? '#' + title.closest('.story').id : ''),
      )
    scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
  }
  requestAnimationFrame(reflect)
  if (!document.querySelector('.prose')) return

  const icon = (path) =>
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    path +
    '</svg>'
  const copy = icon(
    '<rect x="8" y="8" width="13" height="13" rx="2.5"/><path d="M16 5V4a2 2 0 0 0-2-2H5a3 3 0 0 0-3 3v9a2 2 0 0 0 2 2h1"/>',
  )
  const check = icon('<path d="m4 12 5 5L20 6"/>')
  const select = icon('<path d="M8 3H3v5m13-5h5v5M3 16v5h5m8 0h5v-5M8 12h8"/>')
  const make = (tag, cls) => Object.assign(document.createElement(tag), { className: cls })
  function copyButton(pre, raw) {
    const button = make('button', 'copy')
    button.type = 'button'
    button.setAttribute('aria-live', 'polite')
    function state(symbol, text) {
      button.innerHTML = symbol + '<span class="label">' + text + '</span>'
      button.title = text
      button.setAttribute('aria-label', text)
    }
    const reset = () => state(copy, 'Копировать')
    reset()
    let timer
    button.addEventListener('click', async () => {
      clearTimeout(timer)
      let ok = false
      try {
        await navigator.clipboard.writeText(raw)
        ok = true
      } catch {
        const range = document.createRange()
        range.selectNodeContents(pre)
        const selection = window.getSelection()
        selection.removeAllRanges()
        selection.addRange(range)
        try {
          ok = document.execCommand('copy')
        } catch {}
        if (ok) selection.removeAllRanges()
      }
      if (ok) state(check, 'Скопировано')
      else state(select, 'Код выделен')
      timer = setTimeout(reset, 2000)
    })
    return button
  }

  function decorate(scope) {
    for (const pre of scope.querySelectorAll('.prose pre')) {
      const raw = pre.textContent
      const lang = pre.dataset.language || 'text'
      const single = !raw.includes('\n') && raw.length < 48
      const block = make('div', single ? 'snippet single' : 'snippet')
      const label = make('span', 'lang')
      label.textContent = lang === 'text' ? 'Пример' : lang.toUpperCase()
      const cap = make('div', 'cap')
      cap.append(label, copyButton(pre, raw))
      pre.before(block)
      block.append(cap, pre)
      pre.tabIndex = 0
      pre.setAttribute('aria-label', 'Код · ' + label.textContent)
      if (raw === 'starting:opacity-0 leaving:opacity-0') {
        pre.innerHTML =
          '<span class="token t1">starting:opacity-0</span> <span class="token t2">leaving:opacity-0</span>'
      } else if (window.Prism && Object.hasOwn(Prism.languages, lang) && typeof Prism.languages[lang] === 'object') {
        try {
          pre.innerHTML = Prism.highlight(raw, Prism.languages[lang], lang)
        } catch {
          pre.textContent = raw
        }
      }
    }
    for (const table of scope.querySelectorAll('.prose table')) {
      const wrap = make('div', 'table')
      wrap.tabIndex = 0
      wrap.setAttribute('role', 'region')
      wrap.setAttribute('aria-label', 'Таблица с горизонтальной прокруткой')
      table.before(wrap)
      wrap.append(table)
    }
  }
  document.addEventListener('loadedstory', (e) => decorate(e.detail))
  decorate(document)
})()
