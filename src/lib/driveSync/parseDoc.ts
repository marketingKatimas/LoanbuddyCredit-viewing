import { Window } from 'happy-dom'

/**
 * Parses the HTML that Google Drive exports for a blog Google Doc.
 *
 * Expected Doc layout (see docs/google-drive-blog.md):
 *
 *   ┌───────────────────────┬──────────────┬──────────────┐
 *   │ Field                 │ BM           │ EN           │  ← optional header row
 *   │ Tajuk / Title         │ …            │ …            │
 *   │ Slug                  │ my-article   │              │
 *   │ …                     │              │              │
 *   └───────────────────────┴──────────────┴──────────────┘
 *   [BM]
 *   Malay article body…
 *   [EN]
 *   English article body…
 */

export type DocImage = {
  src: string
  alt: string
  /** The alt text was written in the Doc (not the article-title fallback). */
  explicitAlt?: boolean
}

export type LocalizedFields = {
  title?: string
  category?: string
  tag?: string
  summary?: string
  metaTitle?: string
  metaDescription?: string
}

export type LocaleBody = {
  /** Cleaned HTML. Each image is replaced by an `imageToken(i)` text marker. */
  html: string
  images: DocImage[]
}

export type ParsedDoc = {
  slug?: string
  status: 'published' | 'draft'
  author?: string
  publishedDate?: string
  featuredImage?: DocImage
  ms: LocalizedFields
  en: LocalizedFields
  /** True when the details table has an EN column with at least one value. */
  hasEnFields: boolean
  body: { ms?: LocaleBody; en?: LocaleBody }
  warnings: string[]
}

export const imageToken = (index: number) => `@@DRIVE_IMAGE_${index}@@`
export const IMAGE_TOKEN_PATTERN = /@@DRIVE_IMAGE_(\d+)@@/g

/**
 * Text colour / highlight / size survive the HTML → Lexical conversion as
 * text markers around the styled run (Lexical drops inline CSS on import);
 * `toLexical` turns them back into the text nodes' `style`.
 */
export const styleOpenToken = (css: string) => `@@DRIVE_STYLE{${css}}@@`
export const STYLE_CLOSE_TOKEN = '@@DRIVE_STYLE_END@@'
export const STYLE_TOKEN_PATTERN = /@@DRIVE_STYLE\{([^}]*)\}@@|@@DRIVE_STYLE_END@@/g

/**
 * A table cell's fill and border colour travel the same way, as one marker at
 * the start of the cell: `@@DRIVE_CELL{#000000;#000000}@@` (fill;border, "-" = none).
 */
export const cellToken = (fill: string | undefined, border: string | undefined) =>
  `@@DRIVE_CELL{${fill ?? '-'};${border ?? '-'}}@@`
export const CELL_TOKEN_PATTERN = /@@DRIVE_CELL\{([^;}]*);([^}]*)\}@@/g

/**
 * A table's caption (from an "Alt-text for table:" line) travels as a marker
 * in its first cell; `toLexical` moves it onto the table node.
 */
export const captionToken = (text: string) => `@@DRIVE_CAPTION{${encodeURIComponent(text)}}@@`
export const CAPTION_TOKEN_PATTERN = /@@DRIVE_CAPTION\{([^}]*)\}@@/g

/** Text as a reader sees it: no style markers, non-breaking spaces as spaces. */
const visibleText = (el: Element) =>
  (el.textContent || '')
    .replace(STYLE_TOKEN_PATTERN, '')
    .replace(CELL_TOKEN_PATTERN, '')
    .replace(CAPTION_TOKEN_PATTERN, '')
    .replace(/ /g, ' ')

type SharedKey = 'slug' | 'status' | 'author' | 'publishedDate' | 'featuredImage'
type LocalizedKey = keyof LocalizedFields

const SHARED_LABELS: Record<SharedKey, string[]> = {
  slug: ['slug', 'slugurl', 'url'],
  status: ['status'],
  author: ['penulis', 'author'],
  publishedDate: ['tarikh', 'date', 'tarikhkemaskini', 'publisheddate', 'tarikhterbit'],
  featuredImage: ['gambarutama', 'featuredimage', 'coverimage', 'gambarkulit'],
}

const LOCALIZED_LABELS: Record<LocalizedKey, string[]> = {
  title: ['tajuk', 'title', 'tajukartikel', 'posttitle'],
  category: ['kategori', 'category'],
  tag: ['tag', 'badge', 'lencana'],
  summary: ['ringkasan', 'summary', 'ringkasanartikel'],
  metaTitle: ['metatitle', 'seotitle', 'tajukseo'],
  metaDescription: ['metadescription', 'seodescription', 'penerangansseo', 'keteranganseo'],
}

const DRAFT_VALUES = ['draft', 'deraf', 'hide', 'hidden', 'sembunyi', 'unpublish', 'unpublished']

const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '')

/** "Tajuk / Title" → ["tajuk", "title"] */
const labelVariants = (label: string) => [normalize(label), ...label.split('/').map(normalize)].filter(Boolean)

function matchLabel<K extends string>(label: string, table: Record<K, string[]>): K | undefined {
  const variants = labelVariants(label)
  return (Object.keys(table) as K[]).find((key) => table[key].some((alias) => variants.includes(alias)))
}

/** A line starting with "[BM]" or "[EN]"; any text after it (e.g. "▼ write below") is ignored. */
const MARKER = /^\s*\[\s*(BM|EN)\s*\]/i
const isMarker = (el: Element) =>
  el.tagName !== 'TABLE' && !el.querySelector('img') && MARKER.test(visibleText(el))

type FormatFlags = { bold: boolean; italic: boolean; underline: boolean; strike: boolean }
export type TextStyle = { color?: string; background?: string; sizePt?: number; font?: string }

/** A single font name that is safe to store ("Times New Roman"); otherwise undefined. */
export function fontName(value: string | undefined): string | undefined {
  const first = value?.split(',')[0].trim().replace(/^["']|["']$/g, '').trim()
  return first && /^[A-Za-z0-9][A-Za-z0-9 _-]{0,60}$/.test(first) ? first : undefined
}

function parseFormatFlags(css: string): FormatFlags {
  const declarations = css.toLowerCase()
  const weight = /font-weight\s*:\s*(\d+|bold)/.exec(declarations)?.[1]
  return {
    bold: weight === 'bold' || (weight !== undefined && Number(weight) >= 600),
    italic: /font-style\s*:\s*italic/.test(declarations),
    underline: /text-decoration[^;]*underline/.test(declarations),
    strike: /text-decoration[^;]*line-through/.test(declarations),
  }
}

/** `#abc`, `#aabbcc` or `rgb(r, g, b)` → `#aabbcc`; anything else → undefined. */
function normalizeColor(value: string | undefined): string | undefined {
  const v = value?.trim().toLowerCase()
  if (!v) return undefined
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(v)?.[1]
  if (hex) return `#${hex.length === 3 ? hex.replace(/./g, (c) => c + c) : hex}`
  const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(v)
  if (rgb && (rgb[4] === undefined || Number(rgb[4]) > 0)) {
    return `#${rgb.slice(1, 4).map((n) => Math.min(255, Number(n)).toString(16).padStart(2, '0')).join('')}`
  }
  return undefined
}

function parseTextStyle(css: string): TextStyle {
  const d = css.toLowerCase()
  // `(?:^|[;{\s])` so "background-color" doesn't count as "color".
  const color = normalizeColor(/(?:^|[;{\s])color\s*:\s*([^;]+)/.exec(d)?.[1])
  const background = normalizeColor(/background(?:-color)?\s*:\s*([^;]+)/.exec(d)?.[1])
  const size = /font-size\s*:\s*([\d.]+)\s*(pt|px)/.exec(d)
  const sizePt = size ? Number(size[1]) * (size[2] === 'px' ? 0.75 : 1) : undefined
  const font = fontName(/font-familys*:s*([^;]+)/i.exec(css)?.[1])
  return { color, background, sizePt: sizePt && sizePt > 0 ? sizePt : undefined, font }
}

/** Later values win, like later CSS declarations. */
export const mergeStyles = (...styles: TextStyle[]): TextStyle =>
  styles.reduce<TextStyle>(
    (acc, s) => ({
      color: s.color ?? acc.color,
      background: s.background ?? acc.background,
      sizePt: s.sizePt ?? acc.sizePt,
      font: s.font ?? acc.font,
    }),
    {},
  )

/**
 * Google Docs exports formatting as a <style> block: classes per text run
 * (`.c3{font-weight:700;color:#ff0000}`) plus the Doc's paragraph styles
 * (`p{color:#000000;font-size:11pt}`, `h1{…}`, `.title{…}`).
 * Returns selector → declarations.
 */
function readCssRules(document: Document): Map<string, string> {
  const rules = new Map<string, string>()
  const css = Array.from(document.querySelectorAll('style'))
    .map((style) => style.textContent || '')
    .join('\n')
    .replace(/@import[^;]*;/g, '')
  for (const match of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    for (const selector of match[1].split(',')) {
      const key = selector.trim()
      if (key) rules.set(key, `${rules.get(key) ?? ''};${match[2]}`)
    }
  }
  return rules
}

const classStyle = (el: Element, rules: Map<string, string>) =>
  mergeStyles(...Array.from(el.classList).map((cls) => parseTextStyle(rules.get(`.${cls}`) ?? '')))

/**
 * The colour, size and font text has from its paragraph style (Normal text,
 * Heading 1, Title…), before the run's own formatting.
 */
function paragraphStyle(block: Element | null, rules: Map<string, string>): TextStyle {
  const normal = parseTextStyle(rules.get('p') ?? '')
  if (!block) return mergeStyles({ color: '#000000' }, normal)
  const tag = parseTextStyle(rules.get(block.tagName.toLowerCase()) ?? '')
  return mergeStyles({ color: '#000000' }, normal, tag, classStyle(block, rules))
}

/** A Google Docs table cell's fill and border colour (from its classes / inline style). */
function cellColors(cell: Element | null, rules: Map<string, string>): { fill?: string; border?: string } {
  if (!cell) return {}
  const css = [...Array.from(cell.classList).map((cls) => rules.get(`.${cls}`) ?? ''), cell.getAttribute('style') || '']
    .join(';')
    .toLowerCase()
  const fill = normalizeColor(/background(?:-color)?\s*:\s*([^;]+)/.exec(css)?.[1])
  const border = normalizeColor(/border(?:-top)?-color\s*:\s*([^;]+)/.exec(css)?.[1])
  return { fill, border }
}

/** 0 (black) … 1 (white) */
function lightness(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/**
 * CSS that makes a text run look as it does in the Doc: exact colour, size
 * (in pt) and font, plus highlight.
 */
export function runCss(run: TextStyle, inLink: boolean, cellFill?: string): string {
  const css: string[] = []
  const background = run.background && run.background !== '#ffffff' ? run.background : undefined
  // Links keep the website's link colour (Docs colours every link blue).
  // White-ish text is only kept on something dark (its own highlight or a
  // shaded table cell); on the page's white background it would be invisible.
  const onDark = background || (cellFill && lightness(cellFill) <= 0.9)
  const invisible = run.color && !onDark && lightness(run.color) > 0.9
  if (!inLink && !invisible && run.color) css.push(`color:${run.color}`)
  if (background) css.push(`background-color:${background}`)
  if (run.sizePt) css.push(`font-size:${Number(Math.min(96, Math.max(4, run.sizePt)).toFixed(2))}pt`)
  if (run.font) css.push(`font-family:${run.font}`)
  return css.join(';')
}

/** Google wraps outgoing links as https://www.google.com/url?q=<real>&sa=D… */
function unwrapGoogleRedirect(href: string): string {
  try {
    const url = new URL(href)
    if (/(^|\.)google\.[a-z.]+$/.test(url.hostname) && url.pathname === '/url' && url.searchParams.get('q')) {
      return url.searchParams.get('q')!
    }
  } catch {
    // relative or malformed link: keep as-is
  }
  return href
}

function cellText(cell: Element): string {
  const paragraphs = Array.from(cell.querySelectorAll('p, li'))
  const lines = (paragraphs.length > 0 ? paragraphs : [cell])
    .map((el) => visibleText(el).trim())
    .filter(Boolean)
  return lines.join('\n')
}

function imageFromElement(img: Element, fallbackAlt = ''): DocImage | undefined {
  const src = img.getAttribute('src')
  if (!src) return undefined
  const own = (img.getAttribute('alt') || img.getAttribute('title') || '').trim()
  return own ? { src, alt: own, explicitAlt: true } : { src, alt: fallbackAlt.trim() }
}

/**
 * A writer's note under a picture or table, e.g.
 *   "Alt-text for image: red arrow for financial risk"
 *   "Alt-text for table: Comparison of …"
 * (also "Alt text:", "Teks alt untuk gambar/jadual:").
 */
const ALT_LINE =
  /^(?:alt[\s-]*text|teks[\s-]*alt)\s*(?:(?:for|untuk)\s+)?(image|picture|photo|gambar|imej|foto|table|jadual)?\s*:\s*([\s\S]*)$/i

/**
 * Turns alt-text notes into what they describe and removes them from the
 * article: under a picture → that picture's alt text (read by Google and
 * screen readers); under a table → the table's caption (hidden on the page,
 * read by screen readers). A note with nothing to attach to is dropped with
 * a warning, so it never shows on the website.
 */
function applyAltLines(elements: Element[], warnings: string[]): Element[] {
  const kept: Element[] = []
  for (const el of elements) {
    const match =
      el.tagName !== 'TABLE' && !el.querySelector('img') ? ALT_LINE.exec(visibleText(el).trim()) : null
    if (!match) {
      kept.push(el)
      continue
    }

    const text = match[2].replace(/\s+/g, ' ').trim()
    if (!text) continue
    const forTable = /^(table|jadual)$/i.test(match[1] ?? '')
    const forImage = Boolean(match[1]) && !forTable

    // The nearest thing above the note, skipping empty lines.
    let above: Element | undefined
    for (let i = kept.length - 1; i >= 0 && !above; i--) {
      const candidate = kept[i]
      if (candidate.tagName === 'TABLE' || candidate.querySelector('img') || visibleText(candidate).trim()) {
        above = candidate
      }
    }

    if (above?.tagName === 'TABLE' && !forImage) {
      const cell = above.querySelector('td, th')
      const target = cell?.querySelector('p') ?? cell
      target?.insertBefore(above.ownerDocument.createTextNode(captionToken(text)), target.firstChild)
      continue
    }
    const images = above && above.tagName !== 'TABLE' ? Array.from(above.querySelectorAll('img')) : []
    if (images.length > 0 && !forTable) {
      images[images.length - 1].setAttribute('alt', text)
      continue
    }
    warnings.push(
      `An alt-text line was removed because there is no ${forTable ? 'table' : forImage ? 'picture' : 'picture or table'} ` +
        `right above it: "${text.length > 60 ? `${text.slice(0, 60)}…` : text}"`,
    )
  }
  return kept
}

export function slugify(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120)
}

export function parseDocHtml(html: string): ParsedDoc {
  const window = new Window()
  try {
    const document = window.document as unknown as Document
    document.write(html)
    return parseDocument(document)
  } finally {
    void window.happyDOM.close()
  }
}

function parseDocument(document: Document): ParsedDoc {
  const warnings: string[] = []
  const body = document.body
  const result: ParsedDoc = { status: 'published', ms: {}, en: {}, hasEnFields: false, body: {}, warnings }

  // --- 1. Details tables ------------------------------------------------
  // Every table above the first [BM]/[EN] line whose first column holds known
  // field names (the template has a "required" and an "optional" table).
  // Without markers, only the first such table counts.
  const isDetailsTable = (table: Element) =>
    Array.from(table.querySelectorAll('tr')).some((row) => {
      const label = row.querySelector('td, th')
      return label ? Boolean(matchLabel(cellText(label), { ...SHARED_LABELS, ...LOCALIZED_LABELS })) : false
    })
  const topLevel = Array.from(body.children)
  const firstMarkerIndex = topLevel.findIndex((el) => isMarker(el))
  const detailsTables =
    firstMarkerIndex >= 0
      ? topLevel.slice(0, firstMarkerIndex).filter((el) => el.tagName === 'TABLE' && isDetailsTable(el))
      : Array.from(body.querySelectorAll('table')).filter(isDetailsTable).slice(0, 1)

  if (detailsTables.length === 0) {
    warnings.push('No details table found at the top of the Doc; using the file name as the title.')
  }
  for (const detailsTable of detailsTables) {
    for (const row of Array.from(detailsTable.querySelectorAll('tr'))) {
      const cells = Array.from(row.querySelectorAll('td, th'))
      if (cells.length < 2) continue
      const label = cellText(cells[0])
      const bm = cellText(cells[1])
      const en = cells[2] ? cellText(cells[2]) : ''

      const sharedKey = matchLabel(label, SHARED_LABELS)
      if (sharedKey === 'featuredImage') {
        const img = cells.slice(1).map((cell) => cell.querySelector('img')).find(Boolean)
        result.featuredImage = img ? imageFromElement(img) : undefined
        continue
      }
      if (sharedKey === 'status') {
        if (bm) result.status = DRAFT_VALUES.includes(normalize(bm)) ? 'draft' : 'published'
        continue
      }
      if (sharedKey) {
        if (bm) result[sharedKey] = bm
        continue
      }

      const localizedKey = matchLabel(label, LOCALIZED_LABELS)
      if (localizedKey) {
        if (bm) result.ms[localizedKey] = bm
        if (en) {
          result.en[localizedKey] = en
          result.hasEnFields = true
        }
      }
    }
    detailsTable.remove()
  }

  // --- 2. Clean up Google's export markup -------------------------------
  const cssRules = readCssRules(document)
  const BLOCKS = 'p, h1, h2, h3, h4, h5, h6, li'

  // Reviewer comments: the threads appended at the end (each in its own <div>
  // whose anchor links back to "#cmnt_refN"), then the inline "[a]" references.
  body.querySelectorAll('a[href^="#cmnt_ref"]').forEach((a) => {
    const thread = a.closest('div')
    if (thread && thread.parentElement === body) thread.remove()
    else a.remove()
  })
  body.querySelectorAll('a[href^="#cmnt"]').forEach((a) => (a.closest('sup') || a).remove())

  body.querySelectorAll('a[href]').forEach((a) => {
    const href = a.getAttribute('href') || ''
    if (href.startsWith('#')) {
      // Internal bookmark / heading links do not exist on the website.
      a.replaceWith(...Array.from(a.childNodes))
      return
    }
    a.setAttribute('href', unwrapGoogleRedirect(href))
  })

  // Turn class-based formatting into semantic tags Lexical understands, and
  // colour / highlight / size into style markers (see STYLE_TOKEN_PATTERN).
  // Innermost spans first, so replacing an outer span keeps the inner result.
  Array.from(body.querySelectorAll('span')).reverse().forEach((span) => {
    const flags: FormatFlags = { bold: false, italic: false, underline: false, strike: false }
    const declarations = [
      ...Array.from(span.classList).map((cls) => cssRules.get(`.${cls}`) ?? ''),
      span.getAttribute('style') || '',
    ]
    for (const css of declarations) {
      const f = parseFormatFlags(css)
      flags.bold ||= f.bold
      flags.italic ||= f.italic
      flags.underline ||= f.underline
      flags.strike ||= f.strike
    }
    const inLink = Boolean(span.closest('a') || span.querySelector('a'))
    // Docs underlines every link; that is styling, not emphasis.
    if (inLink) flags.underline = false

    // Whitespace-only runs (e.g. an empty line) need no colour or size.
    const css = visibleText(span).trim()
      ? runCss(
          mergeStyles(paragraphStyle(span.closest(BLOCKS), cssRules), ...declarations.map(parseTextStyle)),
          inLink,
          cellColors(span.closest('td, th'), cssRules).fill,
        )
      : ''

    let inner = span.innerHTML
    if (flags.strike) inner = `<s>${inner}</s>`
    if (flags.underline) inner = `<u>${inner}</u>`
    if (flags.italic) inner = `<em>${inner}</em>`
    if (flags.bold) inner = `<strong>${inner}</strong>`
    if (css) inner = `${styleOpenToken(css)}${inner}${STYLE_CLOSE_TOKEN}`
    span.outerHTML = inner
  })

  // Table cell fill and border colour, as a marker at the start of each cell.
  body.querySelectorAll('td, th').forEach((cell) => {
    const { fill, border } = cellColors(cell, cssRules)
    const target = cell.querySelector('p') ?? cell
    target.insertBefore(document.createTextNode(cellToken(fill, border)), target.firstChild)
  })

  body.querySelectorAll('[class], [style], [id]').forEach((el) => {
    el.removeAttribute('class')
    el.removeAttribute('style')
    el.removeAttribute('id')
  })

  // Article tables: the first row is the header, every other row is normal.
  // Word often marks all rows as "header rows" and Google Docs marks none,
  // so the Doc's own setting is not reliable.
  body.querySelectorAll('table').forEach((table) => {
    Array.from(table.querySelectorAll('tr')).forEach((row, rowIndex) => {
      Array.from(row.children).forEach((cell) => {
        const tag = rowIndex === 0 ? 'th' : 'td'
        if (cell.tagName.toLowerCase() === tag) return
        const replacement = document.createElement(tag)
        for (const attr of ['colspan', 'rowspan']) {
          const value = cell.getAttribute(attr)
          if (value) replacement.setAttribute(attr, value)
        }
        replacement.append(...Array.from(cell.childNodes))
        cell.replaceWith(replacement)
      })
    })
  })

  // --- 3. Split into BM / EN sections -----------------------------------
  const sections: Record<'ms' | 'en', Element[]> = { ms: [], en: [] }
  let current: 'ms' | 'en' | null = null
  let sawMarker = false
  const hasMarkers = Array.from(body.children).some((el) => isMarker(el))

  for (const el of Array.from(body.children)) {
    const text = visibleText(el)
    if (isMarker(el)) {
      current = MARKER.exec(text)![1].toUpperCase() === 'EN' ? 'en' : 'ms'
      sawMarker = true
      continue
    }
    // With markers, everything above the first one (the template's
    // instructions and headings) is ignored. Without markers, it is all BM.
    if (current === null && hasMarkers) continue
    sections[current ?? 'ms'].push(el)
  }

  if (!sawMarker) {
    warnings.push('No [BM] / [EN] lines found; treating the whole Doc as the BM article.')
  }

  for (const locale of ['ms', 'en'] as const) {
    const images: DocImage[] = []
    const fallbackAlt = result[locale].title || result.ms.title || ''
    const html = applyAltLines(sections[locale], warnings)
      .map((el) => {
        el.querySelectorAll('img').forEach((img) => {
          const image = imageFromElement(img, fallbackAlt)
          if (!image) {
            img.remove()
            return
          }
          img.replaceWith(document.createTextNode(imageToken(images.length)))
          images.push(image)
        })
        return el
      })
      .filter((el) => {
        const hasText = visibleText(el).trim().length > 0
        return hasText || el.tagName === 'HR'
      })
      .map((el) => el.outerHTML)
      .join('\n')

    if (html.trim()) {
      result.body[locale] = { html, images }
    }
  }

  if (!result.body.ms) warnings.push('The BM article body is empty.')
  if (!result.body.en && !result.hasEnFields) {
    warnings.push('No English version found ([EN] section and EN column are empty).')
  }

  // Fall back to the first body image when no featured image was given.
  if (!result.featuredImage) {
    result.featuredImage = result.body.ms?.images[0] ?? result.body.en?.images[0]
  }

  return result
}
