"use client";

import React from 'react'

interface RichTextProps {
  content: any
  className?: string
}

export function RichText({ content, className = '' }: RichTextProps) {
  useDocFonts(content)

  if (!content) return null

  // If content is already a string (raw HTML or markdown string)
  if (typeof content === 'string') {
    return <div className={className} dangerouslySetInnerHTML={{ __html: content }} />
  }

  // If content is Lexical JSON
  if (content.root && Array.isArray(content.root.children)) {
    return (
      <div className={`article-rich-text ${className}`}>
        {content.root.children.map((node: any, idx: number) => (
          <RenderLexicalNode key={idx} node={node} />
        ))}
      </div>
    )
  }

  return null
}

function RenderLexicalNode({ node }: { node: any }) {
  if (!node) return null

  // Heading node
  if (node.type === 'heading') {
    const Tag = (node.tag || 'h3') as keyof React.JSX.IntrinsicElements
    const headingClasses: Record<string, string> = {
      h1: 'display-6 fw-bold text-blue mt-4 mb-3 fs-3',
      h2: 'text-blue mt-4 mb-3 fs-3',
      h3: 'text-blue mt-4 mb-3 fs-4',
      h4: 'text-blue mt-3 mb-2 fs-5',
      h5: 'text-blue mt-3 mb-2 fs-6',
      h6: 'text-blue mt-2 mb-2 fs-6',
    }
    return (
      <Tag className={headingClasses[node.tag] || 'text-blue mt-4 mb-3 fs-4'}>
        <RenderChildren node={node} />
      </Tag>
    )
  }

  // Paragraph node
  if (node.type === 'paragraph') {
    return (
      <p className="mb-3">
        <RenderChildren node={node} />
      </p>
    )
  }

  // List node
  if (node.type === 'list') {
    if (node.listType === 'number') {
      return (
        <ol className="mb-3 ps-4" style={{ listStyleType: 'decimal' }}>
          <RenderChildren node={node} />
        </ol>
      )
    }
    return (
      <ul className="mb-3 ps-4" style={{ listStyleType: 'disc' }}>
        <RenderChildren node={node} />
      </ul>
    )
  }

  // Listitem node
  if (node.type === 'listitem') {
    return (
      <li className="mb-2">
        <RenderChildren node={node} />
      </li>
    )
  }

  // Quote node
  if (node.type === 'quote') {
    return (
      <blockquote className="border-start border-primary ps-3 my-3 text-muted fst-italic">
        <RenderChildren node={node} />
      </blockquote>
    )
  }

  // Link node
  if (node.type === 'link') {
    const url = node.fields?.url || node.url || '#'
    const newTab = node.fields?.newTab ? '_blank' : undefined
    return (
      <a
        href={url}
        target={newTab}
        rel={newTab ? 'noopener noreferrer' : undefined}
        className="text-primary text-decoration-underline"
      >
        <RenderChildren node={node} />
      </a>
    )
  }

  // Image from the Media library (only rendered when the relation is populated)
  if (node.type === 'upload') {
    const media = node.value
    if (!media || typeof media !== 'object' || !media.url) return null
    return (
      <figure className="my-4">
        <img
          src={media.url}
          alt={media.alt || ''}
          width={media.width || undefined}
          height={media.height || undefined}
          loading="lazy"
          className="img-fluid rounded"
          style={{ height: 'auto' }}
        />
        {media.caption && <figcaption className="text-muted small mt-2">{media.caption}</figcaption>}
      </figure>
    )
  }

  // Table (e.g. a comparison table from a Google Doc / Word file)
  if (node.type === 'table') {
    return (
      <div className="article-table-wrap my-4">
        <table className="article-table">
          {/* From an "Alt-text for table:" line in the Doc: for screen readers only. */}
          {typeof node.caption === 'string' && node.caption && (
            <caption className="visually-hidden">{node.caption}</caption>
          )}
          <tbody>
            <RenderChildren node={node} />
          </tbody>
        </table>
      </div>
    )
  }

  if (node.type === 'tablerow') {
    return (
      <tr>
        <RenderChildren node={node} />
      </tr>
    )
  }

  if (node.type === 'tablecell') {
    // headerState > 0: header row/column cell
    const Cell = node.headerState > 0 ? 'th' : 'td'
    // Fill / border colour copied from the Google Doc / Word file
    const cellStyle: React.CSSProperties = {}
    if (typeof node.backgroundColor === 'string' && HEX_COLOR.test(node.backgroundColor)) {
      cellStyle.backgroundColor = node.backgroundColor
    }
    if (typeof node.borderColor === 'string' && HEX_COLOR.test(node.borderColor)) {
      cellStyle.borderColor = node.borderColor
    }
    const fromDoc = Object.keys(cellStyle).length > 0
    return (
      <Cell
        className={fromDoc ? 'doc-cell' : undefined}
        style={fromDoc ? cellStyle : undefined}
        colSpan={node.colSpan > 1 ? node.colSpan : undefined}
        rowSpan={node.rowSpan > 1 ? node.rowSpan : undefined}
      >
        <RenderChildren node={node} />
      </Cell>
    )
  }

  // Horizontal rule
  if (node.type === 'horizontalrule') {
    return <hr className="my-4" />
  }

  // Default fallback for any container node with children
  if (Array.isArray(node.children)) {
    return <RenderChildren node={node} />
  }

  return null
}

const HEX_COLOR = /^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i
const FONT_SIZE = /^((?:[0-9]*\.)?[0-9]+)(em|pt)$/
const FONT_NAME = /^[A-Za-z0-9][A-Za-z0-9 _-]{0,60}$/

/** Fonts every device has (or has a close match for); the rest are loaded from Google Fonts. */
const SYSTEM_FONTS = new Set([
  'arial', 'helvetica', 'times new roman', 'times', 'georgia', 'verdana', 'tahoma', 'trebuchet ms',
  'courier new', 'courier', 'calibri', 'cambria', 'segoe ui', 'impact', 'comic sans ms', 'garamond',
])

function fontNameOf(css: unknown): string | undefined {
  if (typeof css !== 'string') return undefined
  const value = /(?:^|;)\s*font-family\s*:\s*([^;]+)/i.exec(css)?.[1].trim()
  return value && FONT_NAME.test(value) ? value : undefined
}

/** Loads the article's non-system fonts (set in the Google Doc / Word file) from Google Fonts. */
function useDocFonts(content: any) {
  const families = React.useMemo(() => {
    const found = new Set<string>()
    const walk = (node: any) => {
      const font = node?.type === 'text' ? fontNameOf(node.style) : undefined
      if (font && !SYSTEM_FONTS.has(font.toLowerCase())) found.add(font)
      if (Array.isArray(node?.children)) node.children.forEach(walk)
    }
    if (content?.root) walk(content.root)
    return Array.from(found).sort()
  }, [content])

  React.useEffect(() => {
    if (families.length === 0) return
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href =
      'https://fonts.googleapis.com/css2?' +
      families
        .map((f) => `family=${encodeURIComponent(f).replace(/%20/g, '+')}:ital,wght@0,400;0,700;1,400;1,700`)
        .join('&') +
      '&display=swap'
    document.head.appendChild(link)
    return () => link.remove()
  }, [families])
}

/**
 * A text node's inline CSS → React style. Only text colour, highlight, font
 * size and font name are allowed, with strictly checked values; anything
 * else in the string is ignored.
 */
function textStyle(css: unknown): React.CSSProperties | undefined {
  if (typeof css !== 'string' || !css) return undefined
  const style: React.CSSProperties = {}
  for (const declaration of css.split(';')) {
    const [rawName, ...rest] = declaration.split(':')
    const name = rawName?.trim().toLowerCase()
    const value = rest.join(':').trim()
    if (name === 'color' && HEX_COLOR.test(value)) style.color = value
    else if (name === 'background-color' && HEX_COLOR.test(value)) style.backgroundColor = value
    else if (name === 'font-size') {
      const size = FONT_SIZE.exec(value)
      const n = size ? Number.parseFloat(size[1]) : NaN
      if (size && (size[2] === 'em' ? n >= 0.5 && n <= 3 : n >= 4 && n <= 96)) style.fontSize = value
    } else if (name === 'font-family' && FONT_NAME.test(value)) {
      // The site forces its own font with !important, so the font goes through a
      // CSS variable that `.doc-font` (globals.css) applies with !important.
      ;(style as Record<string, string>)['--doc-font'] = `"${value}", sans-serif`
    }
  }
  return Object.keys(style).length > 0 ? style : undefined
}

function RenderChildren({ node }: { node: any }) {
  if (!node || !Array.isArray(node.children)) return null

  return (
    <>
      {node.children.map((child: any, idx: number) => {
        if (child.type === 'text') {
          let text: React.ReactNode = child.text

          // Lexical format bitmask: 1 = Bold, 2 = Italic, 4 = Strikethrough, 8 = Underline, 16 = Code
          const format = child.format || 0
          if (format & 1) text = <strong key="b">{text}</strong>
          if (format & 2) text = <em key="i">{text}</em>
          if (format & 4) text = <s key="s">{text}</s>
          if (format & 8) text = <u key="u">{text}</u>
          if (format & 16) text = <code key="c">{text}</code>

          // Text colour / highlight / size (e.g. set in a Google Doc)
          const style = textStyle(child.style)
          if (style) {
            const hasFont = '--doc-font' in style
            return <span key={idx} className={hasFont ? 'doc-font' : undefined} style={style}>{text}</span>
          }

          return <React.Fragment key={idx}>{text}</React.Fragment>
        }

        if (child.type === 'linebreak') {
          return <br key={idx} />
        }

        return <RenderLexicalNode key={idx} node={child} />
      })}
    </>
  )
}
