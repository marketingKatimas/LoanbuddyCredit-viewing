import type { Metadata } from 'next'
import { getPayload } from 'payload'
import configPromise from '@payload-config'

/** Public site address for full links (SITE_URL, else Vercel's production domain). */
function siteUrl(): URL | undefined {
  const raw = process.env.SITE_URL || process.env.VERCEL_PROJECT_PRODUCTION_URL
  if (!raw) return undefined
  try {
    return new URL(raw.startsWith('http') ? raw : `https://${raw}`)
  } catch {
    return undefined
  }
}

type LexicalNode = { type?: string; text?: string; children?: LexicalNode[] }

/** First ~155 characters of the article text, cut at a word boundary. */
function articleExcerpt(content: unknown, max = 155): string | undefined {
  const root = (content as { root?: LexicalNode } | null | undefined)?.root
  if (!root?.children) return undefined
  const textOf = (node: LexicalNode): string =>
    node.type === 'text' ? node.text ?? '' : (node.children ?? []).map(textOf).join('')
  let text = ''
  for (const block of root.children) {
    if (block.type !== 'paragraph') continue
    const part = textOf(block).replace(/\s+/g, ' ').trim()
    if (part) text = text ? `${text} ${part}` : part
    if (text.length >= max) break
  }
  if (!text) return undefined
  if (text.length <= max) return text
  const cut = text.slice(0, max)
  return `${cut.slice(0, cut.lastIndexOf(' ') > 80 ? cut.lastIndexOf(' ') : max).replace(/[\s,.;:]+$/, '')}…`
}

/**
 * Search engine / social share details for one blog article.
 *
 * The article page itself is a client component, so its <title> and
 * description are set here on the server. Uses the BM version (the site's
 * default language, which is what Google indexes):
 *   title       = Meta Title, else the article Title
 *   description = Meta Description, else the Summary (Payload only), else
 *                 the start of the article
 *   share image = the Featured Image
 */
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params

  try {
    const payload = await getPayload({ config: configPromise })
    const { docs } = await payload.find({
      collection: 'blog-posts',
      locale: 'ms',
      where: { and: [{ slug: { equals: slug } }, { _status: { equals: 'published' } }] },
      limit: 1,
      depth: 1,
    })
    const post = docs[0]
    if (!post) return {}

    const title = post.seo?.metaTitle || post.title
    const description = post.seo?.metaDescription || post.summary || articleExcerpt(post.content) || undefined
    const image =
      post.featuredImage && typeof post.featuredImage === 'object' && post.featuredImage.url
        ? post.featuredImage.url
        : undefined

    return {
      ...(siteUrl() ? { metadataBase: siteUrl() } : {}),
      // Meta Titles often already end with the brand name; don't repeat it.
      title: /loanbuddy/i.test(title) ? title : `${title} | Loanbuddy Credit`,
      description,
      alternates: { canonical: `/blog/${slug}` },
      openGraph: {
        type: 'article',
        title,
        description,
        url: `/blog/${slug}`,
        siteName: 'Loanbuddy Credit',
        ...(image ? { images: [{ url: image, alt: post.title }] } : {}),
      },
    }
  } catch {
    // Database unavailable: keep the site-wide title and description.
    return {}
  }
}

export default function BlogArticleLayout({ children }: { children: React.ReactNode }) {
  return children
}
