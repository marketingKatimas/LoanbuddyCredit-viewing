import { DOMParser, XMLSerializer } from '@xmldom/xmldom'
import JSZip from 'jszip'

import { STYLE_CLOSE_TOKEN, cellToken, fontName, mergeStyles, runCss, styleOpenToken, type TextStyle } from './parseDoc'

/**
 * Text colour, highlight and size for Word (.docx) articles.
 *
 * mammoth (the .docx → HTML converter) drops text colour, so before it runs
 * this marks every styled run in word/document.xml with the same style
 * markers the Google Docs parser uses: a tiny run holding
 * `@@DRIVE_STYLE{color:#ff0000}@@` before it and `@@DRIVE_STYLE_END@@` after.
 * They travel through mammoth as plain text and `toLexical` turns them into
 * the text's style.
 *
 * Every run gets its effective colour, size and font (document defaults →
 * paragraph style → character style → the run's own formatting), so the
 * article looks like the Doc.
 */

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'

/** Word's fixed highlight colours (`<w:highlight w:val="yellow"/>`). */
const HIGHLIGHT_COLORS: Record<string, string> = {
  yellow: '#ffff00',
  green: '#00ff00',
  cyan: '#00ffff',
  magenta: '#ff00ff',
  blue: '#0000ff',
  red: '#ff0000',
  darkBlue: '#000080',
  darkCyan: '#008080',
  darkGreen: '#008000',
  darkMagenta: '#800080',
  darkRed: '#800000',
  darkYellow: '#808000',
  darkGray: '#808080',
  lightGray: '#c0c0c0',
  black: '#000000',
  white: '#ffffff',
}

const attr = (el: Element | null | undefined, name: string) => el?.getAttribute(name) || undefined

/** First direct child element with this tag name. */
function child(el: Element | null | undefined, tagName: string): Element | undefined {
  if (!el) return undefined
  for (let node = el.firstChild; node; node = node.nextSibling) {
    if (node.nodeType === 1 && (node as Element).tagName === tagName) return node as Element
  }
  return undefined
}

const hexColor = (value: string | undefined) =>
  value && /^[0-9a-f]{6}$/i.test(value) ? `#${value.toLowerCase()}` : undefined

/** "minorHAnsi" → the theme's body font, "majorHAnsi" → its heading font. */
type ThemeFonts = { minor?: string; major?: string }

function readThemeFonts(themeXml: string | undefined): ThemeFonts {
  if (!themeXml) return {}
  const doc = new DOMParser().parseFromString(themeXml, 'text/xml')
  const latin = (tag: string) => attr(child(doc.getElementsByTagName(tag)[0], 'a:latin'), 'typeface')
  return { minor: fontName(latin('a:minorFont')), major: fontName(latin('a:majorFont')) }
}

/** A `<w:rPr>` → colour, highlight, size, font. */
function readRunProperties(rPr: Element | undefined, theme: ThemeFonts): TextStyle {
  if (!rPr) return {}
  const rFonts = child(rPr, 'w:rFonts')
  const themeFont = attr(rFonts, 'w:asciiTheme') ?? attr(rFonts, 'w:hAnsiTheme')
  const font =
    fontName(attr(rFonts, 'w:ascii') ?? attr(rFonts, 'w:hAnsi')) ??
    (themeFont ? (themeFont.startsWith('major') ? theme.major : theme.minor) : undefined)
  const halfPoints = Number(attr(child(rPr, 'w:sz'), 'w:val'))
  const highlight = attr(child(rPr, 'w:highlight'), 'w:val')
  return {
    color: hexColor(attr(child(rPr, 'w:color'), 'w:val')), // "auto" → undefined
    background:
      (highlight && HIGHLIGHT_COLORS[highlight]) || hexColor(attr(child(rPr, 'w:shd'), 'w:fill')),
    sizePt: halfPoints > 0 ? halfPoints / 2 : undefined,
    font,
  }
}

type StyleDef = { basedOn?: string; name?: string; run: TextStyle }

function readStyles(stylesXml: string | undefined, theme: ThemeFonts) {
  const defs = new Map<string, StyleDef>()
  let docDefaults: TextStyle = {}
  let defaultParagraphStyle: string | undefined
  if (stylesXml) {
    const doc = new DOMParser().parseFromString(stylesXml, 'text/xml')
    const rPrDefault = doc.getElementsByTagName('w:rPrDefault')[0]
    docDefaults = readRunProperties(child(rPrDefault, 'w:rPr'), theme)
    const styles = doc.getElementsByTagName('w:style')
    for (let i = 0; i < styles.length; i++) {
      const style = styles[i]
      const id = attr(style, 'w:styleId')
      if (!id) continue
      defs.set(id, {
        basedOn: attr(child(style, 'w:basedOn'), 'w:val'),
        name: attr(child(style, 'w:name'), 'w:val'),
        run: readRunProperties(child(style, 'w:rPr'), theme),
      })
      if (attr(style, 'w:type') === 'paragraph' && ['1', 'true'].includes(attr(style, 'w:default') ?? '')) {
        defaultParagraphStyle = id
      }
    }
  }

  const resolved = new Map<string, TextStyle>()
  const resolve = (id: string | undefined, seen = new Set<string>()): TextStyle => {
    if (!id || seen.has(id)) return {}
    const cached = resolved.get(id)
    if (cached) return cached
    seen.add(id)
    const def = defs.get(id)
    const style = def ? mergeStyles(resolve(def.basedOn, seen), def.run) : {}
    resolved.set(id, style)
    return style
  }

  return {
    paragraph: (styleId: string | undefined) =>
      // Word's built-in defaults when a file states none: black, 10pt, Times New Roman.
      mergeStyles(
        { color: '#000000', sizePt: 10, font: 'Times New Roman' },
        docDefaults,
        resolve(styleId ?? defaultParagraphStyle),
      ),
    character: (styleId: string | undefined) => resolve(styleId),
    isHyperlinkStyle: (styleId: string | undefined) =>
      Boolean(styleId) && (styleId === 'Hyperlink' || defs.get(styleId!)?.name?.toLowerCase() === 'hyperlink'),
  }
}

/** The paragraph (and table cell) a run belongs to, and whether it sits inside a link. */
function runContext(run: Element): { paragraph?: Element; cell?: Element; inHyperlink: boolean } {
  let inHyperlink = false
  let paragraph: Element | undefined
  for (let node = run.parentNode; node; node = node.parentNode) {
    if (node.nodeType !== 1) continue
    const tag = (node as Element).tagName
    if (tag === 'w:hyperlink' && !paragraph) inHyperlink = true
    if (tag === 'w:p' && !paragraph) paragraph = node as Element
    if (tag === 'w:tc') return { paragraph, cell: node as Element, inHyperlink }
  }
  return { paragraph, inHyperlink }
}

const cellFill = (cell: Element | undefined) => hexColor(attr(child(child(cell, 'w:tcPr'), 'w:shd'), 'w:fill'))

/** Colour of a visible border in a `<w:tcBorders>` / `<w:tblBorders>`. */
function borderColor(borders: Element | undefined): string | undefined {
  for (const side of ['w:top', 'w:insideH', 'w:left', 'w:bottom']) {
    const border = child(borders, side)
    const kind = attr(border, 'w:val')
    if (!border || !kind || kind === 'nil' || kind === 'none') continue
    return hexColor(attr(border, 'w:color')) ?? '#000000' // "auto" = black
  }
  return undefined
}

function cellBorder(cell: Element): string | undefined {
  const own = borderColor(child(child(cell, 'w:tcPr'), 'w:tcBorders'))
  if (own) return own
  for (let node = cell.parentNode; node; node = node.parentNode) {
    if (node.nodeType === 1 && (node as Element).tagName === 'w:tbl') {
      return borderColor(child(child(node as Element, 'w:tblPr'), 'w:tblBorders'))
    }
  }
  return undefined
}

function hasVisibleText(run: Element): boolean {
  for (let node = run.firstChild; node; node = node.nextSibling) {
    if (node.nodeType === 1 && (node as Element).tagName === 'w:t' && (node.textContent || '').trim()) return true
  }
  return false
}

function tokenRun(doc: Document, text: string): Element {
  const run = doc.createElementNS(W_NS, 'w:r')
  const t = doc.createElementNS(W_NS, 'w:t')
  t.appendChild(doc.createTextNode(text))
  run.appendChild(t)
  return run
}

/** Returns the .docx with style markers added; the file itself is untouched. */
export async function markDocxRunStyles(docx: Buffer): Promise<Buffer> {
  const zip = await JSZip.loadAsync(docx)
  const documentFile = zip.file('word/document.xml')
  if (!documentFile) return docx

  const theme = readThemeFonts(await zip.file('word/theme/theme1.xml')?.async('string'))
  const styles = readStyles(await zip.file('word/styles.xml')?.async('string'), theme)
  const doc = new DOMParser().parseFromString(await documentFile.async('string'), 'text/xml')

  const paragraphBase = new Map<Element, TextStyle>()
  const runs = Array.from(doc.getElementsByTagName('w:r') as unknown as ArrayLike<Element>)
  let marked = 0

  for (const run of runs) {
    if (!hasVisibleText(run)) continue
    const { paragraph, cell, inHyperlink } = runContext(run)

    let base = paragraph ? paragraphBase.get(paragraph) : undefined
    if (!base) {
      base = styles.paragraph(attr(child(child(paragraph, 'w:pPr'), 'w:pStyle'), 'w:val'))
      if (paragraph) paragraphBase.set(paragraph, base)
    }

    const rPr = child(run, 'w:rPr')
    const runStyleId = attr(child(rPr, 'w:rStyle'), 'w:val')
    const effective = mergeStyles(base, styles.character(runStyleId), readRunProperties(rPr, theme))
    const css = runCss(effective, inHyperlink || styles.isHyperlinkStyle(runStyleId), cellFill(cell))
    if (!css) continue

    run.parentNode!.insertBefore(tokenRun(doc, styleOpenToken(css)), run)
    run.parentNode!.insertBefore(tokenRun(doc, STYLE_CLOSE_TOKEN), run.nextSibling)
    marked++
  }

  // Table cells: fill and border colour, as a marker at the start of the cell.
  for (const cell of Array.from(doc.getElementsByTagName('w:tc') as unknown as ArrayLike<Element>)) {
    const paragraph = child(cell, 'w:p')
    if (!paragraph) continue
    const first = child(paragraph, 'w:pPr')?.nextSibling ?? paragraph.firstChild
    paragraph.insertBefore(tokenRun(doc, cellToken(cellFill(cell), cellBorder(cell))), first)
    marked++
  }

  if (marked === 0) return docx
  zip.file('word/document.xml', new XMLSerializer().serializeToString(doc))
  return zip.generateAsync({ type: 'nodebuffer' })
}
