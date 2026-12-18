import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { getPayload } from 'payload'
import configPromise from '@payload-config'

import { DriveConfigError } from '@/lib/driveSync/googleDrive'
import { runDriveSync, type SyncTrigger } from '@/lib/driveSync/sync'

export const dynamic = 'force-dynamic'
// Syncing many Docs with images can take a while.
export const maxDuration = 300

const noStore = { 'Cache-Control': 'no-store, max-age=0' }

function hasValidCronSecret(request: Request): boolean {
  const secret = process.env.CRON_SECRET
  if (!secret) return false
  const expected = Buffer.from(`Bearer ${secret}`)
  const received = Buffer.from(request.headers.get('authorization') || '')
  return received.length === expected.length && timingSafeEqual(received, expected)
}

async function sync(trigger: SyncTrigger, force: boolean) {
  const payload = await getPayload({ config: configPromise })
  try {
    const result = await runDriveSync(payload, { trigger, force })
    if (result.status === 'busy') {
      return NextResponse.json(
        { status: 'busy', message: 'A sync is already running. Try again in a minute.', startedAt: result.startedAt },
        { status: 409, headers: noStore },
      )
    }
    return NextResponse.json(result, { headers: noStore })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    payload.logger.error(`[drive-sync] ${message}`)
    return NextResponse.json(
      { status: 'error', message },
      { status: err instanceof DriveConfigError ? 503 : 500, headers: noStore },
    )
  }
}

/** Scheduled sync (e.g. Vercel Cron). Requires `Authorization: Bearer $CRON_SECRET`. */
export async function GET(request: Request) {
  if (!hasValidCronSecret(request)) {
    return NextResponse.json({ status: 'unauthorized' }, { status: 401, headers: noStore })
  }
  const force = new URL(request.url).searchParams.get('force') === '1'
  return sync('cron', force)
}

/** "Sync now" button in the admin panel. Requires a logged-in Payload user. */
export async function POST(request: Request) {
  const payload = await getPayload({ config: configPromise })
  const { user } = await payload.auth({ headers: request.headers })
  if (!user) {
    return NextResponse.json({ status: 'unauthorized' }, { status: 401, headers: noStore })
  }
  const body = (await request.json().catch(() => ({}))) as { force?: boolean }
  return sync('admin', body.force === true)
}
