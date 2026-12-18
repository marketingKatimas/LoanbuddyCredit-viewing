import type { Payload } from 'payload'

/**
 * One-time upgrade for blog posts saved before drafts / versions were switched on.
 *
 * Those posts have the old `status` field and no `_status`, so the website
 * (which only shows `_status: "published"`) would hide them, and the Google
 * Drive sync (which reads the newest *version*) would not find them. Saving
 * each one once gives it a `_status` and its first version.
 *
 * Safe to run on every start: posts that already have `_status` are skipped.
 */
export async function migrateBlogPostStatus(payload: Payload) {
  const model = payload.db.collections?.['blog-posts']
  if (!model) return

  // Raw query: the old `status` field is no longer in the Payload schema.
  const legacy = await model.collection
    .find({ _status: { $exists: false } }, { projection: { status: 1, source: 1 } })
    .toArray()
  if (legacy.length > 0) await upgradeLegacy(payload, legacy)
  await backfillFirstPublished(payload)
}

type LegacyDoc = { _id: unknown; status?: string; source?: string }

async function upgradeLegacy(payload: Payload, legacy: LegacyDoc[]) {
  let migrated = 0
  for (const doc of legacy) {
    const status = doc.status === 'draft' ? 'draft' : 'published'
    try {
      await payload.update({
        collection: 'blog-posts',
        id: String(doc._id),
        locale: 'ms',
        data: { _status: status, ...(doc.source === 'drive' ? { driveStatus: status } : {}) } as never,
        context: { driveSync: true },
        depth: 0,
      })
      migrated++
    } catch (err) {
      payload.logger.error(
        `[migrate] Blog post ${String(doc._id)} could not be upgraded: ${err instanceof Error ? err.message : String(err)}`,
      )
    }
  }
  payload.logger.info(`[migrate] Upgraded ${migrated} of ${legacy.length} blog posts to drafts / versions.`)
}

/**
 * Published posts from before `firstPublishedAt` existed get their creation
 * date, so they are not all shown as "New". Written straight to the database
 * (post and its versions): saving through Payload would also publish any
 * changes that are still waiting for review.
 */
async function backfillFirstPublished(payload: Payload) {
  const posts = payload.db.collections?.['blog-posts']
  const versions = payload.db.versions?.['blog-posts']
  if (!posts) return

  const missing = await posts.collection
    .find({ _status: 'published', firstPublishedAt: { $exists: false } }, { projection: { createdAt: 1 } })
    .toArray()
  for (const doc of missing) {
    const date = doc.createdAt ? new Date(doc.createdAt) : new Date()
    await posts.collection.updateOne({ _id: doc._id }, { $set: { firstPublishedAt: date } })
    await versions?.collection.updateMany(
      { parent: doc._id, 'version.firstPublishedAt': { $exists: false } },
      { $set: { 'version.firstPublishedAt': date } },
    )
  }
  if (missing.length > 0) payload.logger.info(`[migrate] Set "first published" on ${missing.length} blog posts.`)
}
