/* QxAI Screen Control — release page motion */
;(function () {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const hasGsap = typeof window.gsap !== 'undefined'
  const root = document.documentElement
  const I18N = window.QXAI_I18N
  const T = (key, fallback) => {
    if (!I18N) return fallback
    const value = I18N.t(key)
    return value === key && fallback ? fallback : value
  }

  if (!hasGsap) {
    root.classList.add('no-motion')
    return
  }

  const gsap = window.gsap
  if (window.ScrollTrigger) gsap.registerPlugin(window.ScrollTrigger)

  document.querySelectorAll('.reveal').forEach((el) => {
    el.style.opacity = '1'
  })

  /* ---------------- nav ---------------- */

  const nav = document.getElementById('nav')
  const onScroll = () => nav.classList.toggle('is-scrolled', window.scrollY > 24)
  onScroll()
  window.addEventListener('scroll', onScroll, { passive: true })

  if (reduce) {
    root.classList.add('reduced-motion')
    document.querySelectorAll('.node').forEach((n) => n.classList.remove('is-active'))
    document.querySelectorAll('#demoSteps li').forEach((el) => el.classList.add('is-done'))
    const demoStatus = document.getElementById('demoStatus')
    if (demoStatus) demoStatus.textContent = T('demo.status5', '完成 · 日报已保存，流程结束')
    return
  }

  /* ---------------- hero intro ---------------- */

  const hero = document.querySelector('.hero')
  const stage = document.querySelector('.stage-tilt')
  const heroLines = gsap.utils.toArray('.hero h1 .line > span')
  const heroBits = ['.eyebrow', '.lede', '.cta-row', '.hero-points', '.stage-caption']

  gsap.set(heroLines, { yPercent: 115, rotate: 2 })
  gsap.set(heroBits, { autoAlpha: 0, y: 16 })
  gsap.set('.hero-stage', { autoAlpha: 0, y: 28, scale: 0.97 })
  gsap.set('.nav', { y: -16, autoAlpha: 0 })
  gsap.set('.hero h1', { autoAlpha: 1 })

  const intro = gsap.timeline({ defaults: { ease: 'power3.out' }, delay: 0.12 })
  intro
    .to('.nav', { y: 0, autoAlpha: 1, duration: 0.7 })
    .to(heroLines, { yPercent: 0, rotate: 0, duration: 1.15, stagger: 0.09 }, 0.12)
    .to('.eyebrow', { autoAlpha: 1, y: 0, duration: 0.7 }, 0.28)
    .to('.lede', { autoAlpha: 1, y: 0, duration: 0.8 }, 0.42)
    .to('.cta-row', { autoAlpha: 1, y: 0, duration: 0.8 }, 0.54)
    .to('.hero-points', { autoAlpha: 1, y: 0, duration: 0.8 }, 0.64)
    .to(
      '.hero-stage',
      { autoAlpha: 1, y: 0, scale: 1, duration: 1.15, ease: 'power3.out' },
      0.36
    )
    .to('.stage-caption', { autoAlpha: 1, y: 0, duration: 0.7 }, 1.0)
    .from(
      '.node',
      { y: 14, autoAlpha: 0, duration: 0.7, stagger: 0.08, ease: 'power2.out' },
      0.62
    )

  if (stage) gsap.set(stage, { rotateX: 3, rotateY: -4, rotateZ: 0.4 })

  /* pointer parallax on the hero stage */
  if (hero && stage) {
    const rotX = gsap.quickTo(stage, 'rotationX', { duration: 0.8, ease: 'power3' })
    const rotY = gsap.quickTo(stage, 'rotationY', { duration: 0.8, ease: 'power3' })
    hero.addEventListener('pointermove', (event) => {
      const rect = hero.getBoundingClientRect()
      const x = (event.clientX - rect.left) / rect.width - 0.5
      const y = (event.clientY - rect.top) / rect.height - 0.5
      rotY(-4 + x * 5)
      rotX(3 - y * 3.5)
    })
    hero.addEventListener('pointerleave', () => {
      rotY(-4)
      rotX(3)
    })
  }

  gsap.to(stage, {
    y: -5,
    duration: 5.5,
    yoyo: true,
    repeat: -1,
    ease: 'sine.inOut',
    delay: 1.6
  })

  /* ---------------- hero flow loop ---------------- */

  const heroNodes = [
    document.querySelector('.node-judge'),
    document.querySelector('.node-mouse'),
    document.querySelector('.node-ai'),
    document.querySelector('.node-done')
  ]
  const cursor = document.getElementById('heroCursor')
  const logText = document.querySelector('#heroLog .log-text')
  const progress = document.querySelector('.node-progress i')

  if (cursor && logText && heroNodes.every(Boolean)) {
    const positions = [
      { left: '22%', top: '49%' },
      { left: '61%', top: '32%' },
      { left: '22%', top: '69%' },
      { left: '67%', top: '69%' }
    ]
    const logs = [
      ['hero.log0', '窗口 AI 正在读取界面…'],
      ['hero.log1', 'AI 判断：今天还没填 → 打开新建'],
      ['hero.log2', '正在生成 40 字进展说明…'],
      ['hero.log3', '等待保存完成…']
    ]
    const logAt = (index) => T(logs[index][0], logs[index][1])

    const activate = (index, log) => {
      heroNodes.forEach((node, i) => node.classList.toggle('is-active', i === index))
      logText.textContent = log
    }

    const loop = gsap.timeline({ repeat: -1, repeatDelay: 1.8, delay: 2.2 })
    loop
      .call(() => {
        activate(0, logAt(0))
        gsap.set(progress, { width: '0%' })
        gsap.set(cursor, positions[0])
      })
      .to(cursor, { ...positions[1], duration: 0.85, ease: 'power2.inOut' }, 0.25)
      .call(() => activate(1, logAt(1)), null, 1.05)
      .to(cursor, { ...positions[2], duration: 0.95, ease: 'power2.inOut' }, 1.55)
      .call(() => activate(2, logAt(2)), null, 2.45)
      .to(cursor, { ...positions[3], duration: 0.85, ease: 'power2.inOut' }, 3.0)
      .call(() => activate(3, logAt(3)), null, 3.8)
      .to(progress, { width: '100%', duration: 0.75, ease: 'power1.inOut' }, 4.0)
      .call(() => {
        logText.textContent = T('hero.logDone', '完成 · 用时 6.2 秒')
      })
      .to({}, { duration: 1.6 })
  }

  /* ---------------- scroll reveals ---------------- */

  if (window.ScrollTrigger) {
    const headingBlocks = ['.section-head > *', '.nodes-copy > *', '.safety-copy > *', '.download-head > *']
    headingBlocks.forEach((selector) => {
      const items = gsap.utils.toArray(selector)
      if (!items.length) return
      gsap.from(items, {
        y: 26,
        autoAlpha: 0,
        duration: 0.9,
        stagger: 0.08,
        ease: 'power3.out',
        scrollTrigger: { trigger: items[0].parentElement, start: 'top 82%', once: true }
      })
    })

    gsap.utils.toArray('.reveal').forEach((el) => {
      gsap.from(el, {
        y: 34,
        autoAlpha: 0,
        duration: 1,
        ease: 'power3.out',
        scrollTrigger: { trigger: el, start: 'top 86%', once: true }
      })
    })

    gsap.from('.node-item', {
      y: 22,
      autoAlpha: 0,
      duration: 0.7,
      stagger: 0.055,
      ease: 'power2.out',
      scrollTrigger: { trigger: '.node-grid', start: 'top 84%', once: true }
    })

    gsap.from('.hotspot', {
      scale: 0.4,
      autoAlpha: 0,
      duration: 0.6,
      stagger: 0.18,
      ease: 'back.out(2)',
      scrollTrigger: { trigger: '.simple-visual', start: 'top 80%', once: true }
    })

    gsap.from('.g-node', {
      scale: 0.9,
      autoAlpha: 0,
      duration: 0.7,
      stagger: 0.12,
      ease: 'power2.out',
      scrollTrigger: { trigger: '.graph-visual', start: 'top 82%', once: true }
    })

    gsap.from('.approval-card', {
      y: 30,
      rotate: 1.2,
      autoAlpha: 0,
      duration: 1,
      ease: 'power3.out',
      scrollTrigger: { trigger: '.approval-card', start: 'top 84%', once: true }
    })

    gsap.from('.download-card', {
      y: 30,
      autoAlpha: 0,
      duration: 0.9,
      stagger: 0.12,
      ease: 'power3.out',
      scrollTrigger: { trigger: '.download-grid', start: 'top 86%', once: true }
    })
  }

  /* ---------------- demo timeline ---------------- */

  const shell = document.getElementById('demoShell')
  const steps = Array.from(document.querySelectorAll('#demoSteps li'))
  const status = document.getElementById('demoStatus')
  const fakeBtn = document.querySelector('.fake-btn')
  const scanline = document.querySelector('.scanline')
  const saveLabel = document.getElementById('saveLabel')
  const targetSave = document.getElementById('targetSave')
  const replay = document.getElementById('replay')

  if (shell && steps.length && status && fakeBtn && scanline) {
    let demo = null
    let shown = false

    const setStep = (index, text) => {
      steps.forEach((el, i) => {
        el.classList.toggle('is-active', i === index)
        el.classList.toggle('is-done', i < index)
      })
      status.textContent = text
    }

    const build = () => {
      if (demo) demo.kill()
      steps.forEach((el) => el.classList.remove('is-active', 'is-done'))
      fakeBtn.classList.remove('is-clicked')
      if (targetSave) targetSave.classList.remove('is-saved')
      if (saveLabel) saveLabel.textContent = T('demo.saveReady', '自动保存已开启')
      gsap.set(scanline, { y: 0, autoAlpha: 0 })
      demo = gsap.timeline({ paused: true, repeat: -1, repeatDelay: 2.6 })
      demo
        .call(() => setStep(0, T('demo.status0', '窗口 AI · 正在读取界面…')))
        .set(scanline, { autoAlpha: 1 }, 0.05)
        .fromTo(scanline, { y: 0 }, { y: '330%', duration: 1.1, ease: 'power1.inOut' }, 0.05)
        .to(scanline, { autoAlpha: 0, duration: 0.25 }, 1.0)
        .call(() => setStep(1, T('demo.status1', 'AI 判断 · 尚未填写，进入新建')), null, 1.5)
        .call(() => setStep(2, T('demo.status2', '鼠标 · 点击「新建日报」')), null, 2.7)
        .call(() => fakeBtn.classList.add('is-clicked'), null, 3.0)
        .call(() => fakeBtn.classList.remove('is-clicked'), null, 3.45)
        .call(
          () => setStep(3, T('demo.status3', 'AI 撰写 · 根据今天的工作生成进展')),
          null,
          3.8
        )
        .call(() => {
          setStep(4, T('demo.status4', '差异观察 · 等待保存完成'))
          if (saveLabel) saveLabel.textContent = T('demo.saveWait', '等待保存…')
        }, null, 5.2)
        .set(scanline, { autoAlpha: 1, y: 0 }, 5.35)
        .fromTo(scanline, { y: 0 }, { y: '330%', duration: 1.0, ease: 'power1.inOut' }, 5.35)
        .to(scanline, { autoAlpha: 0, duration: 0.25 }, 6.3)
        .call(() => {
          steps.forEach((el) => {
            el.classList.remove('is-active')
            el.classList.add('is-done')
          })
          status.textContent = T('demo.status5', '完成 · 日报已保存，流程结束')
          if (targetSave) targetSave.classList.add('is-saved')
          if (saveLabel) saveLabel.textContent = T('demo.saveDone', '已保存 09:31')
        }, null, 6.55)
        .to({}, { duration: 1.6 })
      return demo
    }

    build()

    if (window.ScrollTrigger) {
      window.ScrollTrigger.create({
        trigger: shell,
        start: 'top 78%',
        end: 'bottom 18%',
        onEnter: () => {
          shown = true
          demo.play()
        },
        onEnterBack: () => {
          shown = true
          demo.play()
        },
        onLeave: () => demo.pause(),
        onLeaveBack: () => demo.pause()
      })
    }

    if (replay) {
      replay.addEventListener('click', () => {
        build()
        if (shown) demo.play()
        else demo.progress(0.001).pause()
        status.textContent = T('demo.ready', '准备运行…')
      })
    }
  }

  /* ---------------- approval interaction ---------------- */

  const approve = document.getElementById('approveBtn')
  if (approve) {
    approve.addEventListener('click', () => {
      if (approve.dataset.busy === '1') return
      approve.dataset.busy = '1'
      const label = approve.textContent
      approve.classList.add('is-pressed')
      approve.textContent = T('approval.allowed', '已允许 ✓')
      gsap.fromTo(
        approve,
        { scale: 0.97 },
        { scale: 1, duration: 0.45, ease: 'back.out(2)', clearProps: 'scale' }
      )
      window.setTimeout(() => {
        approve.classList.remove('is-pressed')
        approve.textContent = label
        approve.dataset.busy = '0'
      }, 1600)
    })
  }

  const deny = document.querySelector('.deny')
  if (deny) {
    deny.addEventListener('click', () => {
      const card = deny.closest('.approval-card')
      if (!card) return
      gsap.fromTo(card, { x: -4 }, { x: 0, duration: 0.45, ease: 'elastic.out(1, 0.3)' })
    })
  }

  /* ---------------- live language switch ---------------- */

  document.addEventListener('qxai:lang', () => {
    const logEl = document.querySelector('#heroLog .log-text')
    if (logEl) logEl.textContent = T('hero.log0', '窗口 AI 正在读取界面…')

    if (status) {
      const active = steps.findIndex((el) => el.classList.contains('is-active'))
      const allDone =
        steps.length > 0 && steps.every((el) => el.classList.contains('is-done'))
      if (allDone) status.textContent = T('demo.status5')
      else if (active >= 0) status.textContent = T('demo.status' + active)
      else status.textContent = T('demo.ready', '准备运行…')
    }

    if (saveLabel && targetSave) {
      saveLabel.textContent = targetSave.classList.contains('is-saved')
        ? T('demo.saveDone', '已保存 09:31')
        : T('demo.saveReady', '自动保存已开启')
    }

    if (approve && approve.dataset.busy !== '1') {
      approve.textContent = T('approval.allow', '允许一次')
    }
  })

  /* ---------------- font/paint refresh ---------------- */

  if (window.ScrollTrigger) {
    window.addEventListener('load', () => window.ScrollTrigger.refresh())
  }
})()
