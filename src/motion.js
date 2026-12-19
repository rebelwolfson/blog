;(() => {
  const main = document.querySelector('main')
  const pages = [...main.querySelectorAll('.preview')]
  const feed = main.querySelector('.feed')
  const root = document.documentElement
  const motion = matchMedia('(prefers-reduced-motion: no-preference)')
  if (!pages.length) return
  let flight = null,
    serial = 0,
    listY = 0
  root.classList.add('interactive')
  history.scrollRestoration = 'manual'
  // Use the same natural image dimensions and focal point at rest and in flight.
  function fit(img, r, x = 0, y = 0) {
    const w = img.naturalWidth,
      h = img.naturalHeight
    const scale = Math.max(r.width / w, r.height / h)
    return (
      'translate3d(' +
      (x + (r.width - w * scale) * 0.7) +
      'px,' +
      (y + (r.height - h * scale) * 0.53) +
      'px,0) scale(' +
      scale +
      ')'
    )
  }
  function updateImage(box) {
    const img = box.querySelector('.cover'),
      r = box.getBoundingClientRect()
    if (!img.naturalWidth || !r.width || !r.height) return
    img.style.setProperty('--fit', fit(img, r))
    img.classList.add('fitted')
  }
  const sizes = new ResizeObserver((records) => records.forEach(({ target }) => updateImage(target)))
  main.querySelectorAll('.entry,.story-head').forEach((box) => {
    sizes.observe(box)
    box.querySelector('.cover').addEventListener('load', () => updateImage(box))
  })
  const home = new URL(location.href)
  home.hash = ''
  const online = location.protocol.startsWith('http') && pages.some((p) => p.dataset.path)
  if (!online && pages.some((p) => p.dataset.path)) return
  const routes = new Map()
  if (online) {
    for (const node of main.querySelectorAll('img[src],a.entry')) {
      if (node.matches('img')) node.src = node.src
      else node.href = node.href
    }
    for (const page of pages) routes.set(new URL(page.dataset.path, home).pathname, page)
  }
  const requested = () =>
    online ? routes.get(location.pathname) : document.getElementById(location.hash.slice(1))?.closest('.preview')
  const pending = new Set()
  async function load(page) {
    if (!online || !page || pending.has(page) || !page.querySelector('[aria-busy]')) return
    pending.add(page)
    const url = new URL(page.dataset.path, home)
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(15000) })
      if (!response.ok) throw Error('article')
      const fragment = document.createElement('template')
      fragment.innerHTML = await response.text()
      const article = fragment.content.querySelector('article#post-body')
      if (!article) throw Error('article')
      article.id = page.id + '-body'
      for (const img of article.querySelectorAll('img')) img.src = new URL(img.getAttribute('src'), url)
      for (const a of article.querySelectorAll('a[href]')) a.href = new URL(a.getAttribute('href'), url)
      for (const h of article.querySelectorAll('[id^="section-"]')) h.id = page.id + '-' + h.id
      page.querySelector('.prose').replaceWith(article)
      document.dispatchEvent(new CustomEvent('loadedstory', { detail: page }))
    } catch {
      if (requested() === page) location.replace(url)
    } finally {
      pending.delete(page)
    }
  }
  const warm = Promise.allSettled(
    ['300 16px Ubuntu', '400 16px Ubuntu', '700 16px Ubuntu', '400 16px "Ubuntu Mono"', '700 16px "Ubuntu Mono"'].map(
      (font) => document.fonts.load(font, 'Aa Яя 123'),
    ),
  )
  let revealID = 0
  async function reveal(page) {
    const id = ++revealID
    await warm
    if (page.querySelector('.prose[aria-busy]')) return
    const body = page.querySelector('.prose')
    void body.offsetWidth
    await document.fonts.ready
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    if (id !== revealID || flight || requested() !== page || !page.classList.contains('active')) return
    page.classList.remove('preparing')
    if (motion.matches)
      for (const el of page.querySelectorAll('.prose,.end,.rail'))
        el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 235, easing: 'ease-out' })
  }
  document.addEventListener('loadedstory', (e) => {
    if (!flight && e.detail.classList.contains('active')) reveal(e.detail)
  })
  function show(page) {
    ++revealID
    if (page) {
      page.classList.add('preparing')
      reveal(page)
    }

    for (const p of pages) p.classList.toggle('active', p === page)
    if (page) updateImage(page.querySelector('.story-head'))
    else feed.querySelectorAll('.entry').forEach(updateImage)
    document.title = page ? page.querySelector('h1').textContent + ' · dev.on.land' : 'dev.on.land'
    feed.inert = !!page
    scrollTo(0, page ? 0 : listY)
    document.dispatchEvent(new Event('storychange'))
  }
  function finish() {
    if (!flight) return
    const { tile, frame, page } = flight
    const target = requested()
    const focus = document.activeElement
    flight = null
    frame.remove()
    tile.classList.remove('chosen')
    tile.parentElement.classList.remove('current')
    main.classList.remove('journey', 'play', 'open')
    show(target)
    if (focus === document.body || focus === tile || focus.closest('.story')) {
      const next = target ? page.querySelector('.back') : tile
      next.focus({ preventScroll: true })
    }
  }
  function animate(open) {
    const current = flight
    const rev = ++serial
    main.classList.toggle('open', open)
    const animations = current.frame.getAnimations({ subtree: true })
    Promise.allSettled(
      [
        ...animations,
        ...current.page.querySelector('.story-head').getAnimations({ subtree: true }),
        ...current.tile.querySelector('.caption').getAnimations(),
        ...current.page.querySelector('.prose').getAnimations(),
      ].map((a) => a.finished),
    ).then(() => {
      if (rev === serial && flight === current) finish()
    })
  }
  let returning
  function collapse(page, tile) {
    const rect = (node) => node.getBoundingClientRect()
    const head = page.querySelector('.story-head'),
      mast = document.querySelector('.masthead')
    const from = rect(head),
      title = rect(head.querySelector('h1')),
      bar = rect(mast)
    const source = rect(head.querySelector('img'))
    const bottom = rect(head.querySelector('.reading-line')).bottom
    const shade = getComputedStyle(head, '::before').backgroundImage
    const tint = getComputedStyle(head, '::after')
    const overlay = tint.backgroundImage,
      strength = tint.opacity
    const copy = head.cloneNode(true)
    copy.querySelector('img').remove()
    copy.querySelector('h1').removeAttribute('id')
    copy.querySelector('h1').style.visibility = 'hidden'
    for (const sel of ['.compact-brand', '.back', '.headline small', '.reading-line']) {
      const original = head.querySelector(sel),
        node = copy.querySelector(sel)
      const cs = getComputedStyle(original)
      node.style.transform = cs.transform
      node.style.opacity = cs.opacity
    }
    const progress = getComputedStyle(head.querySelector('.reading-line'), '::after').transform
    if (progress.startsWith('matrix')) copy.style.setProperty('--read', new DOMMatrix(progress).a)
    const layer = document.createElement('div')
    layer.className = 'return-layer'
    layer.inert = true
    const cover = tile.querySelector('img')
    const img = cover.cloneNode()
    img.removeAttribute('style')
    img.removeAttribute('class')
    const gradient = document.createElement('div'),
      veil = gradient.cloneNode()
    gradient.className = veil.className = 'shade'
    gradient.style.background = shade
    veil.style.background = overlay
    veil.style.opacity = strength
    const text = rect(page.querySelector('.prose'))
    page.style.setProperty('--text-top', text.top + 'px')
    page.style.setProperty('--text-x', text.left + 'px')
    page.style.setProperty('--text-width', text.width + 'px')
    page.style.setProperty('--reader-top', bottom + 'px')
    if (page.querySelector('.end')) page.style.setProperty('--end-top', rect(page.querySelector('.end')).top + 'px')
    tile.classList.add('landing')
    main.classList.add('returning')
    show(null)
    page.inert = true
    page.classList.add('departing')
    const fade = page.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 170, fill: 'both', easing: 'ease-out' })
    const to = rect(tile),
      caption = tile.querySelector('.caption'),
      box = rect(caption),
      end = rect(caption.querySelector('h2'))
    const panel = caption.cloneNode(true)
    const position = (node, r) =>
      Object.assign(node.style, {
        left: r.left + 'px',
        top: r.top + 'px',
        width: r.width + 'px',
        height: r.height + 'px',
      })
    position(panel, box)
    position(copy, from)
    layer.append(img, gradient, veil, copy, panel)
    document.body.append(layer)
    const w = layer.clientWidth,
      h = layer.clientHeight
    const clip = (r, b) => 'inset(' + r.top + 'px ' + (w - r.right) + 'px ' + (h - b) + 'px ' + r.left + 'px)'
    const timing = { duration: 690, easing: 'cubic-bezier(.44,0,.18,1)', fill: 'both' }
    const move = (node, frames, opts) => node.animate(frames, { ...timing, ...opts })
    const anim = move(layer, [{ clipPath: clip(from, bottom) }, { clipPath: clip(to, to.bottom) }])
    move(img, [
      {
        transform:
          'translate(' + source.left + 'px,' + source.top + 'px) scale(' + source.width / cover.naturalWidth + ')',
        filter: 'grayscale(0) sepia(0)',
      },
      { transform: fit(cover, to, to.left, to.top), filter: 'grayscale(1) sepia(.65)' },
    ])
    for (const node of [gradient, veil, copy])
      move(node, [{ opacity: getComputedStyle(node).opacity }, { opacity: 0 }], { duration: node === copy ? 175 : 390 })
    const dy = bar.top - rect(mast).top
    const slide = move(mast, [{ transform: 'translateY(' + dy + 'px)' }, { transform: 'translateY(0px)' }])
    const label = panel.querySelector('h2')
    move(label, [
      {
        transform:
          'translate(' +
          (title.left - end.left) +
          'px,' +
          (title.top - end.top) +
          'px) scale(' +
          title.width / end.width +
          ',' +
          title.height / end.height +
          ')',
      },
      { transform: 'translate(0px,0px) scale(1,1)' },
    ])
    move(panel, [{ backgroundColor: 'transparent' }, { backgroundColor: getComputedStyle(caption).backgroundColor }], {
      delay: 270,
      duration: 320,
    })
    for (const node of panel.children)
      if (node !== label) move(node, [{ opacity: 0 }, { opacity: 1 }], { delay: 375, duration: 290 })
    const done = () => {
      if (returning !== done) return
      returning = null
      slide.cancel()
      page.classList.remove('departing')
      page.inert = false
      fade.cancel()
      layer.remove()
      tile.classList.remove('landing')
      main.classList.remove('returning')
      tile.focus({ preventScroll: true })
    }
    returning = done
    anim.finished.then(done, done)
  }
  async function change() {
    returning?.()

    const target = requested()
    load(target)
    if (flight) {
      if (!target || target === flight.page) return animate(!!target)
      return finish()
    }
    const previous = main.querySelector('.preview.active')
    if (target === previous) {
      ++serial
      if (target && location.hash !== '#' + target.id) document.dispatchEvent(new Event('storyjump'))
      else scrollTo(0, 0)
      return
    }
    const page = target || previous
    const tile = feed.querySelector('[data-page="' + page.id + '"]')
    if (!previous) listY = scrollY
    if (previous && scrollY > 0 && !target && motion.matches && tile?.querySelector('img').naturalWidth)
      return collapse(page, tile)
    if (!motion.matches || !tile || (target && previous) || scrollY > innerHeight * 0.65 || listY > innerHeight * 0.65)
      return show(target)
    if (previous && scrollY > 0) scrollTo(0, 0)
    const ticket = ++serial
    const img = tile.querySelector('.cover')
    try {
      if (!img.complete || !img.naturalWidth) await img.decode()
      await document.fonts.load('700 18px Ubuntu', tile.textContent)
    } catch {
      if (ticket === serial) show(target)
      return
    }
    if (ticket !== serial || requested() !== target) return
    const frame = document.createElement('div')
    frame.className = 'frame'
    frame.setAttribute('aria-hidden', 'true')
    const photo = img.cloneNode(false)
    photo.removeAttribute('style')
    photo.removeAttribute('class')
    frame.append(photo)
    main.prepend(frame)
    flight = { frame, tile, page }
    main.classList.add('journey', 'visited')
    main.classList.toggle('open', !!previous)
    tile.classList.add('chosen')
    tile.parentElement.classList.add('current')
    page.classList.add('active')
    const rect = (node) => node.getBoundingClientRect()
    const origin = rect(main)
    const a = rect(tile),
      b = rect(page.querySelector('.story-head'))
    const left = a.left - origin.left,
      top = a.top - origin.top
    const transform = (r) => fit(img, r, r.left - origin.left, r.top - origin.top)
    frame.style.setProperty('--box', top + a.height + 'px')
    frame.style.setProperty(
      '--crop',
      'inset(' + top + 'px ' + (origin.width - left - a.width) + 'px 0px ' + left + 'px)',
    )
    frame.style.setProperty('--tile', transform(a))
    frame.style.setProperty('--banner', transform(b))
    for (const [from, to] of [
      ['h2', 'h1'],
      ['b', 'b'],
    ]) {
      const src = rect(tile.querySelector(from)),
        dst = page.querySelector('.headline ' + to)
      dst.style.removeProperty('--from')
      const end = rect(dst)
      dst.style.setProperty(
        '--from',
        'translate(' +
          (src.left - end.left) +
          'px,' +
          (src.top - end.top) +
          'px) scale(' +
          src.width / end.width +
          ',' +
          src.height / end.height +
          ')',
      )
    }
    void main.offsetWidth
    main.classList.add('play')
    animate(!!target)
  }
  show(requested())
  addEventListener('popstate', change)
  addEventListener('resize', () => {
    returning?.()
    finish()
  })
  motion.addEventListener('change', finish)
  document.addEventListener('click', (e) => {
    if (online) {
      const a = e.target.closest('a.entry,.back,.compact-brand,.masthead .brand')
      if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
      e.preventDefault()
      history.pushState(null, '', a.matches('.entry') ? a.href : home)
      change()
      return
    }
    const link = e.target.closest('a[href^="#"]')
    if (link?.closest('.toc') || !link || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button !== 0) return
    e.preventDefault()
    if (link.hash === location.hash) return scrollTo(0, 0)
    history.pushState(null, '', link.hash)
    change()
  })
})()
