import { createHash } from 'node:crypto'
import type { Payload, Where } from 'payload'

import mammoth from 'mammoth'
import sharp from 'sharp'

import {
  WORD_DOCX_MIME,
  downloadFile,
  downloadImage,
  exportDocAsHtml,
  listBlogDocs,
  type DriveDocFile,
} from './googleDrive'
import { markDocxRunStyles } from './docxStyles'
import { parseDocHtml, slugify, type DocImage, type LocalizedFields } from './parseDoc'
import { htmlToLexical } from './toLexical'

/**
 * Google Drive → Payload blog sync.
 *
 * Every Google Doc in the configured folder becomes (or updates) one
 * `blog-posts` document with `source: "drive"`. Articles created in the
 * Payload admin (`source: "payload"`) are never touched. When a Doc leaves the
 * folder its article is set to Draft, never deleted.
 *
 * Nothing goes live by itself: Doc changes are saved as a *draft version*
 * (Payload versions). The website keeps showing the last published version
 * until someone previews the change and presses Publish in the admin
 * (`publishDrivePost` below). Only hiding is immediate: a Status row that
 * says Draft, or a Doc leaving the folder, takes the article off the website.
 */

export type SyncTrigger = 'cron' | 'admin'

type ReportItem = { doc: string; slug?: string; message?: string }

export type SyncReport = {
  trigger: SyncTrigger
  force: boolean
  startedAt: string
  finishedAt?: string
  docsFound: number
  created: ReportItem[]
  updated: ReportItem[]
  unpublished: ReportItem[]
  /** Docs in the folder whose Status row says Draft, so they are not on the website. */
  drafts: ReportItem[]
  unchanged: number
  skipped: ReportItem[]
  warnings: ReportItem[]
  errors: ReportItem[]
}

export type SyncResult = { status: 'ok'; report: SyncReport } | { status: 'busy'; startedAt?: string }

const COLLECTION = 'blog-posts'
const LOG_GLOBAL = 'drive-sync-log'
/**
 * A run that has not finished after this long is assumed to have crashed.
 * Just over the route's 300 s limit, so a run the host killed does not block
 * "Sync now" for long.
 */
const STALE_LOCK_MS = 5.5 * 60 * 1000
/**
 * Stop starting new files after this long, so the run ends cleanly (and saves
 * its report) before the host's 300 s limit. The rest syncs on the next run.
 */
const SYNC_BUDGET_MS = 200 * 1000
/**
 * Marks a write as coming from the sync (see `guardDriveManagedPosts`). A new
 * object for every call: Payload hands the same object to its hooks as
 * `req.context`, and the cloud-storage plugin leaves flags on it. With one
 * shared object, only the first picture of a run was actually uploaded.
 */
const syncContext = () => ({ driveSync: true })

type DrivePost = {
  id: string
  slug: string
  title?: string | null
  /** Status of the newest version: "draft" = not (yet) what the website shows. */
  _status?: 'published' | 'draft' | null
  /** What the Doc's Status row says. */
  driveStatus?: 'published' | 'draft' | null
  source?: 'payload' | 'drive' | null
  driveFileId?: string | null
  driveModifiedTime?: string | null
}

export async function runDriveSync(
  payload: Payload,
  { trigger, force = false }: { trigger: SyncTrigger; force?: boolean },
): Promise<SyncResult> {
  const log = (await payload.findGlobal({ slug: LOG_GLOBAL as never, depth: 0 })) as {
    running?: boolean
    lastStartedAt?: string
  }
  if (log.running && log.lastStartedAt && Date.now() - Date.parse(log.lastStartedAt) < STALE_LOCK_MS) {
    return { status: 'busy', startedAt: log.lastStartedAt }
  }

  const report: SyncReport = {
    trigger,
    force,
    startedAt: new Date().toISOString(),
    docsFound: 0,
    created: [],
    updated: [],
    unpublished: [],
    drafts: [],
    unchanged: 0,
    skipped: [],
    warnings: [],
    errors: [],
  }

  await payload.updateGlobal({
    slug: LOG_GLOBAL as never,
    data: { running: true, lastStartedAt: report.startedAt } as never,
    context: syncContext(),
  })

  try {
    await syncAll(payload, report, force)
  } catch (err) {
    report.errors.push({ doc: '(sync)', message: errorMessage(err) })
  } finally {
    report.finishedAt = new Date().toISOString()
    await payload.updateGlobal({
      slug: LOG_GLOBAL as never,
      data: { running: false, lastFinishedAt: report.finishedAt, lastReport: report } as never,
      context: syncContext(),
    })
  }

  payload.logger.info(
    `[drive-sync] ${trigger}: ${report.created.length} created, ${report.updated.length} updated, ` +
      `${report.unpublished.length} set to draft, ${report.unchanged} unchanged, ` +
      `${report.skipped.length} skipped, ${report.errors.length} errors`,
  )
  return { status: 'ok', report }
}

/**
 * Files staff keep in the folder that are not articles: the fill-in template
 * ("TEMPLATE …") and Word's temporary lock files ("~$…").
 */
const isIgnoredFile = (name: string) => /^\s*template\b/i.test(name) || name.startsWith('~$')

/** Google Docs are exported by Drive; Word files are downloaded and converted here. */
async function fetchArticleHtml(file: DriveDocFile): Promise<string> {
  if (file.mimeType === WORD_DOCX_MIME) {
    const original = await downloadFile(file.id)
    // Keep text colour / highlight / size (mammoth drops colour). If that
    // fails, the article still imports, just without them.
    const buffer = await markDocxRunStyles(original).catch(() => original)
    const { value } = await mammoth.convertToHtml({ buffer })
    return value
  }
  return exportDocAsHtml(file.id)
}

async function syncAll(payload: Payload, report: SyncReport, force: boolean) {
  const files = (await listBlogDocs()).filter((file) => !isIgnoredFile(file.name))
  report.docsFound = files.length

  // Newest version of every linked article (may be a draft that is not live yet).
  const linked = await payload.find({
    collection: COLLECTION,
    draft: true,
    where: { driveFileId: { exists: true } },
    pagination: false,
    depth: 0,
    locale: 'ms',
  })
  const postsByFileId = new Map<string, DrivePost>()
  for (const post of linked.docs as unknown as DrivePost[]) {
    if (post.driveFileId) postsByFileId.set(post.driveFileId, { ...post, id: String(post.id) })
  }
  const liveIds = await findLiveIds(payload)

  const imageCache = new Map<string, string>()
  const deadline = Date.now() + SYNC_BUDGET_MS
  let leftForNextRun = 0

  for (const file of files) {
    const existing = postsByFileId.get(file.id)
    try {
      const upToDate = existing && !force && existing.driveModifiedTime === file.modifiedTime
      if (Date.now() > deadline && !upToDate && !(existing && existing.source !== 'drive')) {
        leftForNextRun++
        continue
      }
      if (existing && existing.source !== 'drive') {
        report.skipped.push({ doc: file.name, slug: existing.slug, message: 'Detached in Payload; Doc changes are ignored.' })
        continue
      }
      if (existing && !force && existing.driveModifiedTime === file.modifiedTime) {
        report.unchanged++
        if (existing.driveStatus === 'draft') report.drafts.push({ doc: file.name, slug: existing.slug })
        continue
      }
      await syncDoc(payload, file, existing, Boolean(existing && liveIds.has(existing.id)), report, imageCache, force)
    } catch (err) {
      report.errors.push({ doc: file.name, slug: existing?.slug, message: errorMessage(err) })
    }
  }

  if (leftForNextRun > 0) {
    report.warnings.push({
      doc: '(sync)',
      message: `Ran out of time: ${leftForNextRun} file(s) are not synced yet. Press "Sync now" again to continue.`,
    })
  }

  // Docs that left the folder (deleted, trashed or moved): hide their articles.
  const presentIds = new Set(files.map((f) => f.id))
  const orphaned = [...postsByFileId.values()].filter((p) => p.source === 'drive' && !presentIds.has(p.driveFileId!))

  if (files.length === 0 && orphaned.length > 0) {
    report.errors.push({
      doc: '(folder)',
      message:
        'The Google Drive folder looks empty. Articles were NOT set to draft, in case the folder ' +
        'stopped being shared with the service account. Remove them in Payload if this was intended.',
    })
    return
  }

  for (const post of orphaned) {
    try {
      const isLive = liveIds.has(post.id)
      if (isLive || post.driveModifiedTime) {
        await payload.update({
          collection: COLLECTION,
          id: post.id,
          locale: 'ms',
          // Clearing the modified time makes the article re-sync fully if the Doc comes back.
          data: { _status: 'draft', driveModifiedTime: null } as never,
          context: syncContext(),
          depth: 0,
        })
        if (isLive) {
          report.unpublished.push({ doc: post.slug, slug: post.slug, message: 'Google Doc no longer in the folder.' })
        }
      }
    } catch (err) {
      report.errors.push({ doc: post.slug, slug: post.slug, message: errorMessage(err) })
    }
  }
}

async function syncDoc(
  payload: Payload,
  file: DriveDocFile,
  existing: DrivePost | undefined,
  /** The article has a published version on the website right now. */
  isLive: boolean,
  report: SyncReport,
  imageCache: Map<string, string>,
  /** "Resync all": also upload pictures again (repairs files missing from storage). */
  force: boolean,
) {
  const parsed = parseDocHtml(await fetchArticleHtml(file))
  for (const warning of parsed.warnings) report.warnings.push({ doc: file.name, message: warning })

  const msTitle = parsed.ms.title || file.name
  const slug = slugify(parsed.slug || msTitle)
  if (!slug) {
    report.errors.push({ doc: file.name, message: 'Could not work out a URL slug; add a "Slug" row to the table.' })
    return
  }

  const other = await findSlugOwner(payload, slug, existing?.id)
  if (other) {
    const owner =
      other.source === 'drive'
        ? 'another file in the folder (is the same article there twice, e.g. as a Word file and a Google Doc?)'
        : 'an article in Payload'
    report.skipped.push({ doc: file.name, slug, message: `Slug "${slug}" is already used by ${owner}. Change the Slug row or remove the duplicate.` })
    return
  }

  const upload = (image: DocImage | undefined) =>
    image ? uploadImage(payload, image, msTitle, imageCache, file.name, report, force) : Promise.resolve(undefined)

  const featuredImage = (await upload(parsed.featuredImage)) ?? null
  const contentFor = async (locale: 'ms' | 'en') => {
    const body = parsed.body[locale]
    if (!body) return null
    const mediaIds: (string | undefined)[] = []
    for (const image of body.images) mediaIds.push(await upload(image))
    return htmlToLexical(body.html, payload.config, mediaIds)
  }

  const shared = {
    slug,
    driveStatus: parsed.status,
    source: 'drive',
    driveFileId: file.id,
    driveModifiedTime: file.modifiedTime,
    driveUrl: file.webViewLink ?? null,
    featuredImage,
    ...(parsed.author ? { author: parsed.author } : {}),
    ...(parsed.publishedDate ? { publishedDate: parsed.publishedDate } : {}),
  }

  const hasEnglish = Boolean(parsed.body.en || parsed.hasEnFields)
  const msData = {
    ...shared,
    // Only mark the Doc as synced on the last write, so a run that fails
    // half-way (BM saved, EN not) is retried next time.
    driveModifiedTime: hasEnglish ? null : file.modifiedTime,
    ...localizedData(parsed.ms, msTitle, await contentFor('ms')),
  }

  // `draft: true` saves a new draft version and leaves the published article alone.
  let id: string
  if (existing) {
    await payload.update({ collection: COLLECTION, id: existing.id, locale: 'ms', draft: true, data: msData as never, context: syncContext(), depth: 0 })
    id = existing.id
  } else {
    const created = await payload.create({ collection: COLLECTION, locale: 'ms', draft: true, data: msData as never, context: syncContext(), depth: 0 })
    id = String(created.id)
  }

  if (hasEnglish) {
    const enData = {
      driveModifiedTime: file.modifiedTime,
      ...localizedData(parsed.en, parsed.en.title || msTitle, await contentFor('en')),
    }
    await payload.update({ collection: COLLECTION, id, locale: 'en', draft: true, data: enData as never, context: syncContext(), depth: 0 })
  }

  const hidden = parsed.status === 'draft'
  if (hidden && isLive) {
    // Status row says Draft: take the published article off the website now.
    await payload.update({ collection: COLLECTION, id, locale: 'ms', data: { _status: 'draft' } as never, context: syncContext(), depth: 0 })
    report.unpublished.push({ doc: file.name, slug, message: 'Status row says Draft.' })
  }

  ;(existing ? report.updated : report.created).push({
    doc: file.name,
    slug,
    message: hidden
      ? 'Saved as draft (Status row says Draft).'
      : isLive
        ? 'Changes are waiting for review. The website still shows the previous version until you press Publish.'
        : 'Waiting for review. Not on the website until you press Publish.',
  })
  if (hidden) report.drafts.push({ doc: file.name, slug })
}

/** IDs of the Drive-linked articles that have a published version on the website. */
async function findLiveIds(payload: Payload): Promise<Set<string>> {
  const live = await payload.find({
    collection: COLLECTION,
    where: { and: [{ driveFileId: { exists: true } }, { _status: { equals: 'published' } }] },
    pagination: false,
    depth: 0,
  })
  return new Set(live.docs.map((doc) => String(doc.id)))
}

/** Another article using this slug, either live or in a draft waiting for review. */
async function findSlugOwner(payload: Payload, slug: string, ownId?: string): Promise<DrivePost | undefined> {
  const where: Where = ownId ? { and: [{ slug: { equals: slug } }, { id: { not_equals: ownId } }] } : { slug: { equals: slug } }
  for (const draft of [false, true]) {
    const found = await payload.find({ collection: COLLECTION, draft, where, limit: 1, depth: 0 })
    if (found.docs[0]) return found.docs[0] as unknown as DrivePost
  }
  return undefined
}

export type ReviewItem = {
  id: string
  title: string
  slug: string
  /** True when an older version is on the website; false for a brand-new article. */
  live: boolean
  driveUrl?: string | null
}

type ReviewPost = DrivePost & { driveUrl?: string | null }

/**
 * Google Drive articles whose newest version is not on the website:
 * `pending` waits for someone to press Publish, `hidden` is kept off the
 * website by the Doc's own Status row.
 */
export async function listDriveReview(payload: Payload): Promise<{ pending: ReviewItem[]; hidden: ReviewItem[] }> {
  const drafts = await payload.find({
    collection: COLLECTION,
    draft: true,
    where: { and: [{ source: { equals: 'drive' } }, { _status: { equals: 'draft' } }] },
    pagination: false,
    depth: 0,
    locale: 'ms',
  })
  const liveIds = await findLiveIds(payload)

  const pending: ReviewItem[] = []
  const hidden: ReviewItem[] = []
  for (const post of drafts.docs as unknown as ReviewPost[]) {
    // No modified time = half-synced, or the Doc left the folder.
    if (!post.driveModifiedTime) continue
    const id = String(post.id)
    const item = { id, title: post.title || post.slug, slug: post.slug, live: liveIds.has(id), driveUrl: post.driveUrl }
    ;(post.driveStatus === 'draft' ? hidden : pending).push(item)
  }
  const byTitle = (a: ReviewItem, b: ReviewItem) => a.title.localeCompare(b.title)
  return { pending: pending.sort(byTitle), hidden: hidden.sort(byTitle) }
}

export type PublishResult = { status: 'ok'; slug: string } | { status: 'error'; code: number; message: string }

/** Makes the newest synced version of a Google Drive article the live one. */
export async function publishDrivePost(payload: Payload, id: string): Promise<PublishResult> {
  const found = await payload.find({
    collection: COLLECTION,
    draft: true,
    where: { id: { equals: id } },
    limit: 1,
    depth: 0,
    locale: 'ms',
  })
  const post = found.docs[0] as unknown as DrivePost | undefined
  if (!post) return { status: 'error', code: 404, message: 'Article not found.' }
  if (post.source !== 'drive') {
    return { status: 'error', code: 400, message: 'This article is edited in Payload. Use its own Publish button.' }
  }
  if (post.driveStatus === 'draft') {
    return {
      status: 'error',
      code: 409,
      message: 'The Status row in the Doc says Draft. Change it to Publish, press "Sync now", then publish.',
    }
  }
  if (!post.driveModifiedTime) {
    return { status: 'error', code: 409, message: 'This article has not finished syncing. Press "Sync now" first.' }
  }

  try {
    // Only the status is sent: Payload fills in everything else (both languages) from the newest version.
    await payload.update({ collection: COLLECTION, id, locale: 'ms', data: { _status: 'published' } as never, context: syncContext(), depth: 0 })
  } catch (err) {
    return { status: 'error', code: 400, message: `Could not publish: ${errorMessage(err)}` }
  }
  return { status: 'ok', slug: post.slug }
}

/**
 * Google Drive articles always show the website's standard CTA box. Empty
 * values make the article page fall back to the site's own CTA text (in the
 * visitor's language) and link. CTA rows left in older Docs are ignored.
 */
const STANDARD_CTA = { heading: null, description: null, buttonText: null, buttonLink: null }

function localizedData(fields: LocalizedFields, title: string, content: unknown) {
  return {
    title,
    category: fields.category || null,
    summary: fields.summary || null,
    content,
    seo: {
      metaTitle: fields.metaTitle || null,
      metaDescription: fields.metaDescription || null,
    },
    ctaBox: STANDARD_CTA,
    // Tag has a sensible default; only override it when the Doc provides one.
    ...(fields.tag ? { tag: fields.tag } : {}),
  }
}

const EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/svg+xml': 'svg',
}

/**
 * Doc images in these formats are converted to AVIF before upload (much
 * smaller files). GIF (may be animated) and SVG (vector) are kept as they are.
 */
const AVIF_SOURCES = new Set(['image/png', 'image/jpeg', 'image/webp'])
const AVIF_QUALITY = 60
const AVIF_EFFORT = 2
/** Wider pictures are scaled down; the article column is far narrower than this. */
const IMAGE_MAX_WIDTH = 1600

/**
 * Uploads a Doc image to the Media library, reusing an earlier upload of the
 * same bytes so re-syncing a Doc does not fill the library with copies.
 */
async function uploadImage(
  payload: Payload,
  image: DocImage,
  fallbackAlt: string,
  cache: Map<string, string>,
  docName: string,
  report: SyncReport,
  /** Upload again even when the Media library already has this picture. */
  reupload = false,
): Promise<string | undefined> {
  const cached = cache.get(image.src)
  if (cached) return cached

  try {
    const original = await downloadImage(image.src)
    // Hash the original bytes, so a re-sync finds the earlier upload without converting again.
    const hash = createHash('sha1').update(original.data).digest('hex').slice(0, 20)
    const toAvif = AVIF_SOURCES.has(original.mimetype)
    const filename = `gdrive-${hash}.${toAvif ? 'avif' : (EXTENSIONS[original.mimetype] ?? 'png')}`

    const found = await payload.find({
      collection: 'media',
      where: { filename: { equals: filename } },
      limit: 1,
      depth: 0,
    })
    const convert = async () => {
      let file = { data: original.data, mimetype: original.mimetype, name: filename }
      if (toAvif) {
        try {
          // Encoding a full-size picture at the default effort takes ~5 s of CPU on a
          // laptop and far longer on a serverless function, where it made the sync
          // time out. Capped width + lower effort is ~7x faster, at about the same size.
          const data = await sharp(original.data)
            .rotate()
            .resize({ width: IMAGE_MAX_WIDTH, withoutEnlargement: true })
            .avif({ quality: AVIF_QUALITY, effort: AVIF_EFFORT })
            .toBuffer()
          file = { data, mimetype: 'image/avif', name: filename }
        } catch {
          // Conversion failed: keep the image as it is in the Doc.
          file.name = `gdrive-${hash}.${EXTENSIONS[original.mimetype] ?? 'png'}`
        }
      }
      return { ...file, size: file.data.length }
    }

    let id: string
    const existing = found.docs[0] as { id: string | number; alt?: string | null } | undefined
    if (existing) {
      id = String(existing.id)
      // Same picture uploaded before: give it the Doc's alt text if that is new.
      const alt = image.explicitAlt && image.alt && existing.alt !== image.alt ? { alt: image.alt } : {}
      if (reupload) {
        // Same file name, so the article's links to it stay valid.
        await payload.update({
          collection: 'media',
          id,
          data: alt,
          file: await convert(),
          overwriteExistingFiles: true,
          context: syncContext(),
          depth: 0,
        })
      } else if ('alt' in alt) {
        await payload.update({ collection: 'media', id, data: alt, context: syncContext(), depth: 0 })
      }
    } else {
      const created = await payload.create({
        collection: 'media',
        data: { alt: image.alt || fallbackAlt },
        file: await convert(),
        context: syncContext(),
        depth: 0,
      })
      id = String(created.id)
    }

    cache.set(image.src, id)
    return id
  } catch (err) {
    report.warnings.push({ doc: docName, message: `An image could not be copied: ${errorMessage(err)}` })
    return undefined
  }
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}
