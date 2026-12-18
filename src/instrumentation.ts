/**
 * Runs once when the Next.js server starts.
 *
 * Starts the automatic Google Drive blog sync on servers that stay running
 * (`npm run dev`, `npm run start`). On Vercel the server does not stay
 * running, so the schedule there comes from Vercel Cron instead (see
 * docs/google-drive-blog.md).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs' || process.env.VERCEL) return

  const minutes = Number(process.env.DRIVE_AUTO_SYNC_MINUTES)
  if (!Number.isFinite(minutes) || minutes <= 0) return

  const { startDriveAutoSync } = await import('./lib/driveSync/autoSync')
  startDriveAutoSync(minutes)
}
