/**
 * Timer for the automatic Google Drive sync on long-running servers.
 *
 * It calls the same protected endpoint as Vercel Cron
 * (GET /api/drive-sync with the CRON_SECRET), so both schedules behave the
 * same and share the lock that stops two syncs running at once. The
 * "Sync now" button keeps working alongside it.
 */

const TIMER_KEY = Symbol.for('loanbuddy.driveAutoSync')
type GlobalWithTimer = typeof globalThis & { [TIMER_KEY]?: ReturnType<typeof setInterval> }

export function startDriveAutoSync(minutes: number) {
  const secret = process.env.CRON_SECRET
  if (!secret) {
    console.warn('[drive-sync] DRIVE_AUTO_SYNC_MINUTES is set but CRON_SECRET is empty; auto-sync is off.')
    return
  }

  // The dev server can run register() again after a reload; keep one timer.
  const g = globalThis as GlobalWithTimer
  if (g[TIMER_KEY]) clearInterval(g[TIMER_KEY])

  const port = process.env.PORT || '3000'
  const url = `http://127.0.0.1:${port}/api/drive-sync`

  const run = async () => {
    try {
      const res = await fetch(url, { headers: { Authorization: `Bearer ${secret}` }, cache: 'no-store' })
      // 409 means a sync (e.g. "Sync now") is already running; the next tick catches up.
      if (!res.ok && res.status !== 409) {
        const body = (await res.json().catch(() => ({}))) as { message?: string }
        console.error(`[drive-sync] Auto-sync failed (HTTP ${res.status})${body.message ? `: ${body.message}` : ''}`)
      }
    } catch (err) {
      console.error(`[drive-sync] Auto-sync could not reach ${url}:`, err instanceof Error ? err.message : err)
    }
  }

  const timer = setInterval(run, minutes * 60 * 1000)
  timer.unref?.()
  g[TIMER_KEY] = timer
  console.log(`[drive-sync] Auto-sync every ${minutes} minute(s).`)
}
