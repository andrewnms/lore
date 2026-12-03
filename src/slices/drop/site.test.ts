import { describe, expect, it } from 'vitest'
import { adLibraries, detectTags, firstSentence, hasJsonLd, htmlToText, isThin, listItems, looksLikeFile, pageFacts, readLink, sameSite, siteKey, styleSignals } from './site'
import { innerLinks } from '../../core/html'

const HOME = `<!doctype html><html><head>
<title>Bramble Bakery &amp; Café</title>
<meta content="Sourdough baked at 4am in Leeds." name="description">
<meta property="og:site_name" content="Bramble">
<meta property='og:image' content='/og.png'>
<meta name="theme-color" content="#1d3b2a">
<link rel="icon" href="/favicon.ico"><link rel="stylesheet" href="/main.css">
<script>window.fbq=function(){};fbq('init','123')</script>
<script async src="https://www.googletagmanager.com/gtag/js?id=G-ABC123"></script>
<script type="application/ld+json">{"@type":"Bakery"}</script>
<style>body{color:red}</style>
</head><body>
<nav><a href="/about">About</a><a href="https://www.bramble.co/pricing/">Prices</a><a href="/blog">Blog</a><a href="https://other.com/about">x</a><a href="/about#team">again</a><a href="/blog/2024/a-post">deep</a><a href="/cart">Cart</a></nav>
<h1>Bread that <em>tastes</em> like bread</h1>
<p>We bake &ldquo;slow&rdquo; loaves.<br>Open 7&nbsp;days.</p>
<!-- hidden note -->
<noscript>enable js</noscript>
<svg><text>logo</text></svg>
</body></html>`

describe('htmlToText', () => {
  it('keeps the words a person reads and drops code, comments and the head', () => {
    const text = htmlToText(HOME)
    expect(text).toContain('Bread that tastes like bread')
    expect(text).toContain('We bake “slow” loaves.\nOpen 7 days.')
    expect(text).not.toMatch(/fbq|color:red|hidden note|enable js|logo|Bramble Bakery/)
  })

  it('decodes number entities', () => {
    expect(htmlToText('<p>caf&#233; &#x2014; ok</p>')).toBe('café — ok')
  })

  it('calls a page with almost no words thin', () => {
    expect(isThin(htmlToText('<html><body><div id="root"></div><script src="/app.js"></script></body></html>'))).toBe(true)
    expect(isThin('word '.repeat(120))).toBe(false)
  })
})

describe('pageFacts', () => {
  it('reads title, description, name, headline, image, colour, icons and stylesheets', () => {
    const facts = pageFacts(HOME, 'https://www.bramble.co/')
    expect(facts).toEqual({
      title: 'Bramble Bakery & Café',
      description: 'Sourdough baked at 4am in Leeds.',
      siteName: 'Bramble',
      headline: 'Bread that tastes like bread',
      image: 'https://www.bramble.co/og.png',
      themeColor: '#1d3b2a',
      icons: ['https://www.bramble.co/favicon.ico'],
      stylesheets: ['https://www.bramble.co/main.css'],
    })
  })

  it('falls back to og:title when there is no h1', () => {
    expect(pageFacts('<meta property="og:title" content="Hello there">', 'https://a.com').headline).toBe('Hello there')
  })
})

describe('innerLinks', () => {
  it('keeps same-site about, pricing and blog pages once, and skips other sites and deep posts', () => {
    expect(innerLinks(HOME, 'https://bramble.co')).toEqual(['https://bramble.co/about', 'https://www.bramble.co/pricing', 'https://bramble.co/blog'])
  })
})

describe('tags and files', () => {
  it('finds the pixels and tags in the HTML', () => {
    expect(detectTags(HOME)).toEqual(['Meta pixel', 'Google Analytics'])
    expect(detectTags('<script src="https://www.googletagmanager.com/gtm.js?id=GTM-X1Y2"></script><script src="https://snap.licdn.com/li.lms-analytics/insight.min.js"></script>')).toEqual([
      'Google Tag Manager',
      'LinkedIn Insight',
    ])
    expect(detectTags("<script>!function(){ttq.load('C1')}();posthog.init('phc_1');analytics.load('k')</script><script src='https://static.hotjar.com/c/hotjar-1.js'></script>")).toEqual([
      'TikTok pixel',
      'PostHog',
      'Segment',
      'Hotjar',
    ])
    expect(detectTags('<p>We love analytics and Facebook.</p>')).toEqual([])
  })

  it('finds JSON-LD', () => {
    expect(hasJsonLd(HOME)).toBe(true)
    expect(hasJsonLd('<script>1</script>')).toBe(false)
  })

  it('does not count an HTML 404 page as robots.txt, a sitemap or llms.txt', () => {
    const page = '<!DOCTYPE html><html><body>Not found</body></html>'
    expect(looksLikeFile(page, 'robots')).toBe(false)
    expect(looksLikeFile(page, 'llms')).toBe(false)
    expect(looksLikeFile('User-agent: *\nAllow: /', 'robots')).toBe(true)
    expect(looksLikeFile('<?xml version="1.0"?><urlset></urlset>', 'sitemap')).toBe(true)
    expect(looksLikeFile('# Bramble\n> Bread', 'llms')).toBe(true)
  })

  it('ranks colours and fonts by how often they appear', () => {
    const signals = styleSignals('<div style="color:#FFFFFF">', 'a{color:#ffffff;font-family: Inter, sans-serif}b{color:#000000;font-family:Inter, sans-serif}')
    expect(signals.colors).toEqual(['#ffffff (2)', '#000000 (1)'])
    expect(signals.fonts).toEqual(['Inter, sans-serif (2)'])
  })
})

describe('links', () => {
  it('reads what people paste', () => {
    expect(readLink('team-brain.com')).toBe('https://team-brain.com')
    expect(readLink('  https://Team-Brain.com/  ')).toBe('https://team-brain.com')
    expect(readLink('http://shop.example.co.uk/en/')).toBe('http://shop.example.co.uk/en')
    expect(readLink('we sell bread')).toBeNull()
    expect(readLink('localhost')).toBeNull()
    expect(readLink('')).toBeNull()
  })

  it('treats the same site with or without www, https, a slash or a hash as one link', () => {
    expect(siteKey('https://www.Team-Brain.com/#top')).toBe('team-brain.com')
    expect(sameSite('team-brain.com', 'https://www.team-brain.com/')).toBe(true)
    expect(sameSite('http://team-brain.com', 'https://team-brain.com')).toBe(true)
    expect(sameSite('team-brain.com', 'team-brain.com/blog')).toBe(false)
    expect(sameSite('team-brain.com', 'notion.com')).toBe(false)
    expect(sameSite('not a link at all', 'team-brain.com')).toBe(false)
  })

  it('links each rival to four ad libraries', () => {
    const libs = adLibraries('Notion Labs', 'https://www.notion.com/')
    expect(libs.map((l) => l.label)).toEqual(['Meta', 'Google', 'LinkedIn', 'TikTok'])
    expect(libs[0].url).toContain('q=Notion%20Labs')
    expect(libs[1].url).toContain('domain=notion.com')
  })
})

describe('panel lines', () => {
  it('takes the first sentence after the heading', () => {
    expect(firstSentence('# Story\n\nBramble bakes **slow** bread. It opens at 7.\n\nMore.')).toBe('Bramble bakes slow bread.')
  })

  it('takes the bold part of each list item', () => {
    const md = '# Never-say list\n\n- **"Artisanal"** — overused\n- **Cheap** — we are not\n- Gluten-free — we are not\n\n1. **Short lines.** Example'
    expect(listItems(md, 3)).toEqual(['"Artisanal"', 'Cheap', 'Gluten-free'])
    expect(listItems(md, 10)).toHaveLength(4)
  })
})
