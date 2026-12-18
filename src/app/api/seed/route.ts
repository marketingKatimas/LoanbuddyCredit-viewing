import { NextResponse } from 'next/server'
import { getPayload } from 'payload'
import configPromise from '@payload-config'
import { seedDefaultPages } from '@/seed/seedPages'
import { seedBlogPosts } from '@/seed/seedBlogPosts'
import { seedFooter } from '@/seed/seedFooter'

export async function GET(request: Request) {
  try {
    const payload = await getPayload({ config: configPromise })
    // Re-seeding overwrites site content, so only logged-in admins may run it.
    const { user } = await payload.auth({ headers: request.headers })
    if (!user) {
      return NextResponse.json(
        { success: false, error: 'Log in to the admin panel first, then open this URL again.' },
        { status: 401 },
      )
    }
    // Re-seed all collections
    await seedDefaultPages(payload)
    await seedBlogPosts(payload)
    await seedFooter(payload)
    return NextResponse.json({ success: true, message: 'Pages, Blog Posts, and Footer successfully seeded/synced for both MS and EN!' })
  } catch (error) {
    console.error('[Seed Route Error]:', error)
    return NextResponse.json({ success: false, error: String(error) }, { status: 500 })
  }
}
