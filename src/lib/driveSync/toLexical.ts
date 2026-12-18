import { randomBytes } from 'node:crypto'
import { convertHTMLToLexical, editorConfigFactory } from '@payloadcms/richtext-lexical'
import { Window } from 'happy-dom'
import type { SanitizedConfig } from 'payload'

import { blogEditorFeatures } from '../blogEditor'
import { CAPTION_TOKEN_PATTERN, CELL_TOKEN_PATTERN, IMAGE_TOKEN_PATTERN, STYLE_TOKEN_PATTERN } from './parseDoc'

type LexicalNode = { type: string; text?: string; children?: LexicalNode[]; [key: string]: unknown }
type EditorState = { root: LexicalNode }

/** `convertHTMLToLexical` expects a JSDOM-like constructor; happy-dom provides the DOM. */
function createDomAdapter(openWindows: Window[]) {
  return class HappyDomAdapter {
    window: { document: Document }
    constructor(html: string) {
      const window = new Window()
      openWindows.push(window)
      window.document.write(`<!doctype html><html><body>${html}</body></html>`)
      this.window = { document: window.document as unknown as Document }
    }
  }
}

let editorConfigPromise: ReturnType<typeof editorConfigFactory.fromFeatures> | null = null

export async function htmlToLexical(
  html: string,
  config: SanitizedConfig,
  imageMediaIds: (string | undefined)[],
): Promise<EditorState> {
  // Same features as the Blog Posts content field, so tables are kept.
  editorConfigPromise ??= editorConfigFactory.fromFeatures({ config, features: blogEditorFeatures })
  const editorConfig = await editorConfigPromise

  const openWindows: Window[] = []
  let state: EditorState
  try {
    state = convertHTMLToLexical({
      editorConfig,
      html,
      JSDOM: createDomAdapter(openWindows),
    }) as unknown as EditorState
  } finally {
    await Promise.all(openWindows.map((w) => w.happyDOM.close()))
  }

  applyCellTokens(state.root)
  applyCaptionTokens(state.root)
  applyStyleTokens(state.root, [])
  state.root.children = replaceImageTokens(state.root.children ?? [], imageMediaIds)
  return state
}

/**
 * Moves each table cell's fill / border marker (see `cellToken`) onto the
 * cell: `backgroundColor` (white when the Doc cell has no fill, so the cell
 * looks like the Doc rather than the site's table style) and `borderColor`.
 */
function applyCellTokens(node: LexicalNode, cell?: LexicalNode): void {
  if (node.type === 'tablecell') cell = node
  if (node.type === 'text' && typeof node.text === 'string') {
    node.text = node.text.replace(CELL_TOKEN_PATTERN, (_, fill: string, border: string) => {
      if (cell) {
        cell.backgroundColor = /^#[0-9a-f]{6}$/.test(fill) ? fill : '#ffffff'
        if (/^#[0-9a-f]{6}$/.test(border)) cell.borderColor = border
      }
      return ''
    })
  }
  node.children?.forEach((c) => applyCellTokens(c, cell))
}

/** Moves a table's caption marker (see `captionToken`) onto the table node as `caption`. */
function applyCaptionTokens(node: LexicalNode, table?: LexicalNode): void {
  if (node.type === 'table') table = node
  if (node.type === 'text' && typeof node.text === 'string') {
    node.text = node.text.replace(CAPTION_TOKEN_PATTERN, (_, encoded: string) => {
      if (table) {
        try {
          table.caption = decodeURIComponent(encoded)
        } catch {
          // malformed marker: drop it
        }
      }
      return ''
    })
  }
  node.children?.forEach((c) => applyCaptionTokens(c, table))
}

/**
 * Walks the text in reading order, removing the colour/size markers from
 * `parseDoc` and giving the text between them that CSS as its `style`.
 * A marker and its text can land in different text nodes (e.g. bold inside
 * a coloured run), so the open styles are tracked across nodes.
 */
function applyStyleTokens(node: LexicalNode, open: string[]): void {
  if (!node.children) return
  const children: LexicalNode[] = []
  for (const child of node.children) {
    if (child.type !== 'text' || typeof child.text !== 'string') {
      applyStyleTokens(child, open)
      children.push(child)
      continue
    }
    const text = child.text
    const pushPiece = (piece: string) => {
      if (!piece) return
      const style = [child.style, ...open].filter(Boolean).join(';')
      // Word splits text into many runs; join neighbours that look the same.
      const prev = children[children.length - 1]
      if (
        prev?.type === 'text' &&
        prev.style === style &&
        prev.format === child.format &&
        prev.mode === child.mode &&
        prev.detail === child.detail
      ) {
        prev.text = `${prev.text ?? ''}${piece}`
        return
      }
      children.push({ ...child, text: piece, style })
    }
    let last = 0
    for (const match of text.matchAll(STYLE_TOKEN_PATTERN)) {
      pushPiece(text.slice(last, match.index))
      last = match.index + match[0].length
      if (match[1] !== undefined) open.push(match[1])
      else open.pop()
    }
    pushPiece(text.slice(last))
  }
  node.children = children
}

function uploadNode(mediaId: string): LexicalNode {
  return {
    type: 'upload',
    version: 3,
    format: '',
    id: randomBytes(12).toString('hex'),
    fields: null,
    relationTo: 'media',
    value: mediaId,
  }
}

/** Removes image tokens from text nodes and returns the image indexes found. */
function stripTokens(node: LexicalNode, found: number[]): void {
  if (node.type === 'text' && typeof node.text === 'string') {
    node.text = node.text.replace(IMAGE_TOKEN_PATTERN, (_, index: string) => {
      found.push(Number(index))
      return ''
    })
  }
  if (node.children) {
    node.children.forEach((child) => stripTokens(child, found))
    node.children = node.children.filter((child) => child.type !== 'text' || (child.text ?? '') !== '')
  }
}

const hasText = (node: LexicalNode): boolean =>
  (node.type === 'text' && (node.text ?? '').trim() !== '') || (node.children ?? []).some(hasText)

/**
 * Images become top-level upload blocks: a paragraph that only held an image
 * is replaced by it; otherwise the image goes right after its paragraph.
 */
function replaceImageTokens(children: LexicalNode[], imageMediaIds: (string | undefined)[]): LexicalNode[] {
  const output: LexicalNode[] = []
  for (const child of children) {
    const found: number[] = []
    stripTokens(child, found)
    if (found.length === 0) {
      output.push(child)
      continue
    }
    if (hasText(child)) output.push(child)
    for (const index of found) {
      const mediaId = imageMediaIds[index]
      if (mediaId) output.push(uploadNode(mediaId))
    }
  }
  return output
}
