;(() => {
  const root = document.documentElement
  const theme = document.querySelector('.theme')
  function syncTheme() {
    theme.title = root.dataset.theme === 'dark' ? 'Светлая тема' : 'Тёмная тема'
    theme.setAttribute('aria-label', theme.title)
  }
  theme.hidden = false
  syncTheme()
  theme.addEventListener('click', () => {
    root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark'
    try {
      localStorage.setItem('devlog-theme', root.dataset.theme)
    } catch {}
    syncTheme()
  })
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

  for (const pre of document.querySelectorAll('.prose pre')) {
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
      pre.innerHTML = '<span class="token t1">starting:opacity-0</span> <span class="token t2">leaving:opacity-0</span>'
    } else if (window.Prism && Object.hasOwn(Prism.languages, lang) && typeof Prism.languages[lang] === 'object') {
      try {
        pre.innerHTML = Prism.highlight(raw, Prism.languages[lang], lang)
      } catch {
        pre.textContent = raw
      }
    }
  }
  for (const table of document.querySelectorAll('.prose table')) {
    const wrap = make('div', 'table')
    wrap.tabIndex = 0
    wrap.setAttribute('role', 'region')
    wrap.setAttribute('aria-label', 'Таблица с горизонтальной прокруткой')
    table.before(wrap)
    wrap.append(table)
  }

  const progress = document.getElementById('progress')
  let frame = 0
  function update() {
    frame = 0
    const total = Math.max(1, root.scrollHeight - window.innerHeight)
    const frac = Math.min(1, Math.max(0, window.scrollY / total))
    progress.style.transform = 'scaleX(' + frac + ')'
  }
  function queue() {
    if (!frame) frame = requestAnimationFrame(update)
  }
  window.addEventListener('scroll', queue, { passive: true })
  window.addEventListener('resize', queue)
  window.addEventListener('load', queue)
  window.addEventListener('hashchange', queue)
  queue()
})()
;(() => {
  const previews = [...document.querySelectorAll('.preview')]
  if (!previews.length) return
  const root = document.documentElement
  root.classList.add('interactive')
  function render() {
    const active = previews.find((p) => '#' + p.id === location.hash)
    previews.forEach((p) => p.classList.toggle('active', p === active))
    window.scrollTo(0, 0)
  }
  function change() {
    if (document.startViewTransition) document.startViewTransition(render)
    else render()
  }
  render()
  window.addEventListener('popstate', change)
  document.addEventListener('click', (e) => {
    const link = e.target.closest('a[href^="#"]')
    if (!link || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button !== 0) return
    e.preventDefault()
    if (link.hash === location.hash) return window.scrollTo(0, 0)
    history.pushState(null, '', link.hash)
    change()
  })
})()
