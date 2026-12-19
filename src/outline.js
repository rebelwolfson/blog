;(() => {
  const root = document.documentElement
  const mast = document.querySelector('.masthead')
  const main = document.querySelector('main')
  const small = matchMedia('(prefers-reduced-motion: reduce)')
  const data = new Map()
  const clamp = (x) => Math.max(0, Math.min(1, x))
  const native = CSS.supports('animation-timeline: scroll(root block)') && CSS.supports('animation-range: 0px 1px')
  let active,
    lastY = 0,
    origin = 0,
    jumping = false,
    stop
  const observer = new ResizeObserver(() => measure())
  // The bottom of an empty inline block sits on the text baseline.
  function baseline(element) {
    const marker = document.createElement('span')
    marker.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline'
    element.append(marker)
    return marker
  }
  function prepare(story) {
    story.querySelector('.rail')?.remove()
    const title = story.querySelector('h1')
    const heads = [title, ...story.querySelectorAll('.prose :is(h2,h3,h4,h5,h6)')].filter(
      (el) => !el.closest('details,aside,blockquote'),
    )
    const wrap = document.createElement('div')
    wrap.className = 'rail'
    wrap.innerHTML = '<nav class="toc" aria-label="Содержание статьи"><ol></ol></nav>'
    const nav = wrap.firstChild
    const stack = [{ level: 0, list: nav.firstChild }]
    const links = heads.map((heading, i) => {
      if (!heading.id) heading.id = story.id + '-heading-' + i
      const level = Number(heading.tagName.substring(1))
      while (stack.length > 1 && stack.at(-1).level >= level) stack.pop()
      const parent = stack.at(-1)
      if (!parent.list) parent.list = parent.item.appendChild(document.createElement('ol'))
      const li = parent.list.appendChild(document.createElement('li'))
      const a = li.appendChild(document.createElement('a'))
      a.href =
        '#' +
        (story.dataset.path ? heading.id.replace(story.id + '-', '').replace(/^title$/, 'post-title') : heading.id)
      a.textContent = heading.textContent
      a.style.setProperty('--indent', stack.length - 1)
      stack.push({ level, item: li })
      return a
    })
    story.querySelector('.story-head').after(wrap)
    const brand = story.querySelector('.compact-brand')
    const wordmark = brand.querySelector('span')
    const markers = data.get(story)?.markers ?? { title: baseline(title), label: baseline(wordmark) }
    data.set(story, {
      story,
      heads,
      links,
      nav,
      title,
      head: story.querySelector('.story-head'),
      brand,
      wordmark,
      markers,
      duration: story.querySelector('.headline small'),
      index: -1,
    })
    nav.addEventListener('click', (e) => {
      const a = e.target.closest('a')
      if (!a || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      e.preventDefault()
      history.replaceState(null, '', a.hash)
      jump(true)
    })
  }
  for (const story of document.querySelectorAll('.story')) prepare(story)
  document.addEventListener('loadedstory', (e) => {
    prepare(e.detail)
    if (e.detail.classList.contains('active')) sync()
  })
  // Only the reversal point depends on history. Keep a fixed range for the
  // whole gesture, including reversals that happen inside this range.
  function setOrigin(value, force = false) {
    value = Math.max(0, value)
    if (!force && origin === value) return
    origin = value
    for (const node of [mast, active.head, active.nav]) node.style.setProperty('--origin', value + 'px')
  }

  function jump(smooth = false) {
    const t = active?.heads[active.links.findIndex((a) => a.hash === location.hash)]
    if (!active?.heads.includes(t)) return
    jumping = true
    setOrigin(0)
    t.tabIndex = -1
    t.focus({ preventScroll: true })
    const top = t === active.title ? 0 : scrollY + t.getBoundingClientRect().top - active.mini - 22
    scrollTo({ top, behavior: smooth && !small.matches ? 'smooth' : 'instant' })
    settle()
  }
  function settle() {
    clearTimeout(stop)
    stop = setTimeout(() => {
      jumping = false
      lastY = scrollY
    }, 160)
  }

  function measure() {
    const d = active
    if (!d || main.classList.contains('journey')) return
    const edge = d.story.querySelector('.prose').getBoundingClientRect().right
    const up = document.querySelector('.up')
    const room = root.clientWidth - edge
    up.style.left = (room >= up.offsetWidth + 26 ? edge + 16 : edge - up.offsetWidth) + 'px'
    const css = getComputedStyle(mast)
    d.height = parseFloat(css.height)
    d.bar = d.height + parseFloat(css.marginBottom)
    const brandBox = d.brand.getBoundingClientRect()
    const label = d.markers.label.getBoundingClientRect()
    const titleSize = parseFloat(getComputedStyle(d.title).fontSize)
    d.mini = brandBox.height
    d.rim = (d.mini - (d.head.querySelector('.back')?.offsetWidth || parseFloat(css.getPropertyValue('--control')))) / 2
    d.pad = parseFloat(getComputedStyle(d.head).paddingLeft)
    d.shift = d.brand.offsetWidth
    d.restPad = parseFloat(css.paddingLeft)
    // Keep collapse and pause unchanged. The push now spans 18 units instead of 9.
    d.unit = (d.bar + 160 - d.height) / 15
    d.travel = 34 * d.unit
    for (const node of [mast, d.head, d.nav]) node.style.setProperty('--travel', d.travel + 'px')
    d.middleScale = Math.min(1, parseFloat(getComputedStyle(mast.querySelector('.brand')).fontSize) / titleSize)
    const titleCenter = d.title.parentElement.offsetTop + d.title.offsetTop + d.title.offsetHeight / 2
    d.middleRise = d.height / 2 - titleCenter
    const hasLabel = d.wordmark.offsetHeight > 0
    const compactSize = hasLabel ? parseFloat(getComputedStyle(d.wordmark).fontSize) : 18
    d.ratio = Math.min(
      d.middleScale,
      compactSize / titleSize,
      (d.title.parentElement.clientWidth - d.shift + 2 * (d.pad - d.rim)) / Math.max(1, d.title.offsetWidth),
    )
    d.rise = d.mini / 2 - titleCenter
    if (hasLabel && d.title.offsetHeight < titleSize * 1.5) {
      // Undo the current title transform before projecting its baseline at the final scale.
      const box = d.title.getBoundingClientRect()
      const center = box.top + box.height / 2
      const transform = getComputedStyle(d.title).transform
      const matrix = new DOMMatrix(transform === 'none' ? undefined : transform)
      const restCenter = center - matrix.f - d.head.getBoundingClientRect().top
      const baselineOffset = (d.markers.title.getBoundingClientRect().top - center) / matrix.d
      d.rise = label.top - brandBox.top - restCenter - baselineOffset * d.ratio
    }
    d.total = Math.max(1, root.scrollHeight - innerHeight)
    d.visible = d.nav.clientWidth > 0
    d.positions = d.heads.map((h) => h.getBoundingClientRect().top + scrollY)
    d.head.style.setProperty('--rest-pad', d.restPad + 'px')
    d.head.style.setProperty('--middle-scale', d.middleScale)
    d.head.style.setProperty('--middle-rise', d.middleRise + 'px')
    d.head.style.setProperty('--rise', d.rise + 'px')
    d.head.style.setProperty('--ratio', d.ratio)
    d.head.style.setProperty('--indent-width', d.shift + 'px')
    update()
  }

  function sync() {
    if (main.classList.contains('journey')) return
    observer.disconnect()
    active = data.get(document.querySelector('.story.active,.story:not(.preview)'))
    root.classList.toggle('running', !!active)
    mast.inert = false
    mast.style.removeProperty('--shift')
    lastY = scrollY
    if (!active) return
    setOrigin(0, true)
    measure()
    for (const box of [active.story, active.story.querySelector('.prose'), mast, active.title]) observer.observe(box)
    if (location.hash) jump()
  }

  function fallback(d, y, reveal, first, push, height) {
    const fold = (160 - height) / (160 - d.mini)
    const style = d.head.style
    mast.style.setProperty('--shift', -first * d.height + 'px')
    mast.style.setProperty('--separator', 1 - first)
    style.setProperty('--reveal', reveal + 'px')
    d.nav.style.setProperty('--rail-y', reveal + height - d.bar - 160 + 'px')
    style.setProperty('--fold', fold)
    style.setProperty('--line-y', height - 3 + 'px')
    d.brand.style.opacity = clamp(push * 5)
    d.brand.style.transform = 'translate(' + (push - 1) * 100 + '%,' + ((1 - push) * (d.height - d.mini)) / 2 + 'px)'
    const blend = (mid, final) => first * mid + push * (final - mid)
    const inset = blend(d.restPad - d.pad, d.rim - d.pad)
    style.setProperty('--back-x', -inset + 'px')
    style.setProperty('--title-x', inset + d.shift * push + 'px')
    style.setProperty('--title-y', blend(d.middleRise, d.rise) + 'px')
    style.setProperty('--title-scale', 1 + blend(d.middleScale - 1, d.ratio - 1))
    d.duration.style.opacity = clamp(1 - first / 0.75)
    style.setProperty('--read', clamp(y / d.total))
  }
  function update() {
    const d = active
    if (!d || main.classList.contains('journey')) return
    const y = Math.max(0, Math.min(scrollY, d.total))
    if (!jumping) {
      if (y <= 0) setOrigin(0)
      else if (y < lastY && lastY >= origin + d.travel) setOrigin(lastY - d.travel)
      else if (y > lastY && lastY < origin) setOrigin(lastY)
    }
    lastY = y
    const units = (y - origin) / d.unit
    const first = clamp(units / 15)
    const push = clamp((units - 16) / 18)
    const reveal = d.bar * (1 - first)
    const height = 160 - (160 - d.height) * first - (d.height - d.mini) * push
    const hidden = first === 1
    if (mast.inert !== hidden) mast.inert = hidden
    d.brand.classList.toggle('available', push === 1)
    if (!native || small.matches) fallback(d, y, reveal, first, push, height)
    if (!d.visible) return
    let index = 0
    const line = y + height + 26 + reveal
    while (index + 1 < d.positions.length && d.positions[index + 1] <= line) index++
    if (y >= d.total - 1) index = d.heads.length - 1
    if (index === d.index) return
    d.links[d.index]?.removeAttribute('aria-current')
    d.index = index
    const current = d.links[index]
    current.setAttribute('aria-current', 'location')
    const top = current.offsetTop
    if (top < d.nav.scrollTop || top + current.offsetHeight > d.nav.scrollTop + d.nav.clientHeight)
      d.nav.scrollTop = top - (d.nav.clientHeight - current.offsetHeight) / 2
  }
  addEventListener(
    'scroll',
    () => {
      if (jumping) settle()
      update()
    },
    { passive: true },
  )
  small.addEventListener('change', measure)
  addEventListener('resize', measure)
  addEventListener('load', measure)
  document.addEventListener('storychange', sync)
  document.addEventListener('storyjump', () => jump())
  document.fonts.ready.then(measure)
  sync()
})()
