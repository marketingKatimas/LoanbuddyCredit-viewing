import type { GlobalConfig } from 'payload'

/**
 * Bookkeeping for the Google Drive → blog sync: a simple run lock so the
 * scheduled job and the admin button never run at the same time, plus the
 * report of the last run (shown above the Blog Posts list).
 */
export const DriveSyncLog: GlobalConfig = {
  slug: 'drive-sync-log',
  label: 'Google Drive Sync Log',
  admin: {
    group: 'System',
    description: 'Written automatically by the Google Drive blog sync. Read-only.',
  },
  access: {
    read: ({ req }) => Boolean(req.user),
    // Only the server-side sync (local API, overrideAccess) writes here.
    update: () => false,
  },
  fields: [
    {
      name: 'running',
      type: 'checkbox',
      defaultValue: false,
      admin: { readOnly: true },
    },
    {
      name: 'lastStartedAt',
      type: 'date',
      admin: { readOnly: true, date: { pickerAppearance: 'dayAndTime' } },
    },
    {
      name: 'lastFinishedAt',
      type: 'date',
      admin: { readOnly: true, date: { pickerAppearance: 'dayAndTime' } },
    },
    {
      name: 'lastReport',
      type: 'json',
      admin: { readOnly: true },
    },
  ],
}
