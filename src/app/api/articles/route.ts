import { NextResponse } from 'next/server'
import { getPayload } from 'payload'
import configPromise from '@payload-config'

export const dynamic = 'force-dynamic'

// The website's article API. Keep it off `/api/blog-posts`: that path belongs to
// Payload's REST API (admin Delete / bulk actions), and a custom route there
// takes priority over Payload's catch-all route and answers 405.

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const slug = searchParams.get('slug')
  const locale = (searchParams.get('locale') || 'ms') as 'ms' | 'en'
  // An article with no English yet (e.g. a Google Doc with an empty [EN]
  // section) shows its Malay text to English visitors instead of a blank card.
  const fallbackLocale = 'ms' as any

  try {
    const payload = await getPayload({ config: configPromise })

    // Preview (logged-in admins only): the newest saved version of the
    // article, even when it is a draft that is not on the website yet.
    if (slug && searchParams.get('preview') === '1') {
      const { user } = await payload.auth({ headers: request.headers })
      if (user) {
        const draft = await payload.find({
          collection: 'blog-posts',
          draft: true,
          locale: locale as any,
          fallbackLocale,
          where: { slug: { equals: slug } },
          limit: 1,
          depth: 2,
        })
        if (draft.docs[0]) {
          return NextResponse.json(
            { doc: draft.docs[0], preview: true },
            { headers: { 'Cache-Control': 'no-store, max-age=0' } }
          )
        }
      }
      // Not logged in (or nothing saved under this slug): behave like the public page.
    }

    // If slug is provided, return that specific post
    if (slug) {
      const result = await payload.find({
        collection: 'blog-posts',
        locale: locale as any,
        fallbackLocale,
        where: {
          slug: {
            equals: slug,
          },
        },
        depth: 2,
      })

      if (result.docs && result.docs.length > 0) {
        // Draft articles (e.g. a Google Doc removed from the Drive folder) stay hidden,
        // and must not fall through to the seeded defaults below.
        const post = result.docs[0] as { _status?: string | null }
        return NextResponse.json(
          { doc: post._status === 'published' ? post : null },
          { headers: { 'Cache-Control': 'no-store, max-age=0' } }
        )
      }

      // Not in the database: the article was deleted (or is waiting for the
      // Google Drive sync). Don't re-create it from the seed defaults; that
      // would bring deleted articles back and block a Google Doc with the
      // same slug from syncing.
      return NextResponse.json(
        { doc: null },
        { headers: { 'Cache-Control': 'no-store, max-age=0' } }
      )
    }

    // Otherwise, return all published blog posts: only what the blog list shows
    // (not each article's full text), so the list loads quickly.
    const allPosts = await payload.find({
      collection: 'blog-posts',
      locale: locale as any,
      fallbackLocale,
      where: {
        _status: {
          equals: 'published',
        },
      },
      select: {
        title: true,
        slug: true,
        featuredImage: true,
        category: true,
        tag: true,
        firstPublishedAt: true,
      },
      sort: '-createdAt',
      limit: 100,
      depth: 1,
    })

    // An empty list stays empty: never fill it with the built-in seed articles,
    // or visitors would see old articles that are not on the website any more.
    return NextResponse.json(
      { docs: allPosts.docs ?? [] },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    )
  } catch (error) {
    console.error('[API Articles] Error:', error)
    // Report the failure instead of serving old built-in articles.
    return NextResponse.json(
      slug ? { doc: null, error: 'unavailable' } : { docs: [], error: 'unavailable' },
      { status: 503, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    )
  }
}
