import { NextResponse } from 'next/server'
import { getPayload } from 'payload'
import configPromise from '@payload-config'

import { listDriveReview, publishDrivePost } from '@/lib/driveSync/sync'

export const dynamic = 'force-dynamic'

const noStore = { 'Cache-Control': 'no-store, max-age=0' }

async function authed(request: Request) {
  const payload = await getPayload({ config: configPromise })
  const { user } = await payload.auth({ headers: request.headers })
  return user ? payload : null
}

/** Google Drive articles that are synced but not on the website yet. Admin login required. */
export async function GET(request: Request) {
  const payload = await authed(request)
  if (!payload) return NextResponse.json({ status: 'unauthorized' }, { status: 401, headers: noStore })

  try {
    return NextResponse.json(await listDriveReview(payload), { headers: noStore })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return NextResponse.json({ status: 'error', message }, { status: 500, headers: noStore })
  }
}

/** "Publish" button: makes the newest synced version of one article live. Admin login required. */
export async function POST(request: Request) {
  const payload = await authed(request)
  if (!payload) return NextResponse.json({ status: 'unauthorized' }, { status: 401, headers: noStore })

  const body = (await request.json().catch(() => ({}))) as { id?: unknown }
  if (typeof body.id !== 'string' || !body.id) {
    return NextResponse.json({ status: 'error', message: 'Missing article id.' }, { status: 400, headers: noStore })
  }

  const result = await publishDrivePost(payload, body.id)
  if (result.status === 'error') {
    return NextResponse.json({ status: 'error', message: result.message }, { status: result.code, headers: noStore })
  }
  payload.logger.info(`[drive-sync] published /blog/${result.slug}`)
  return NextResponse.json(result, { headers: noStore })
}
