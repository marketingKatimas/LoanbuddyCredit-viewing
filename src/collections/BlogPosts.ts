import { APIError, type CollectionBeforeChangeHook, type CollectionConfig } from 'payload'
import { lexicalEditor } from '@payloadcms/richtext-lexical'
import { blogEditorFeatures } from '@/lib/blogEditor'
import { revalidateHooks } from '@/lib/revalidate'

/**
 * Articles can come from two places:
 *  - `payload`: created and edited here in the admin panel.
 *  - `drive`:   synced from a Google Doc (see src/lib/driveSync). The Doc is the
 *               source of truth, so admin edits are blocked to stop the next sync
 *               from silently overwriting them. Switching Source to "Payload"
 *               detaches the article so it can be edited here from then on.
 *
 * Drafts / versions are on (Payload's own `_status`): the website shows the
 * last *published* version, while newer changes wait as a draft version until
 * someone previews and publishes them. The sync saves Doc changes as drafts;
 * for Drive articles the "Publish" button calls /api/drive-sync/review.
 */
const guardDriveManagedPosts: CollectionBeforeChangeHook = ({ data, originalDoc, operation, req }) => {
  if (req.context?.driveSync) return data

  if (operation === 'create') {
    // New admin posts (including duplicates of Drive posts) are always Payload-owned.
    return { ...data, source: 'payload', driveFileId: null, driveModifiedTime: null, driveUrl: null, driveStatus: null }
  }

  if (originalDoc?.source === 'drive') {
    if (data.source === 'payload') return data // detaching from Google Drive
    throw new APIError(
      'This article is managed in Google Drive. Edit the Google Doc instead, or change "Source" to "Payload" to detach it and edit it here.',
      403,
      undefined,
      true,
    )
  }

  // Only the sync can hand an article over to Google Drive.
  return data.source === 'drive' ? { ...data, source: 'payload' } : data
}

/**
 * Remembers when an article went on the website for the first time (used for
 * the "New" badge on the blog page). Publishing later changes keeps the date.
 */
const stampFirstPublished: CollectionBeforeChangeHook = ({ data, originalDoc }) => {
  if (data._status !== 'published' || data.firstPublishedAt || originalDoc?.firstPublishedAt) return data
  return { ...data, firstPublishedAt: new Date().toISOString() }
}

export const BlogPosts: CollectionConfig = {
  slug: 'blog-posts',
  hooks: {
    ...revalidateHooks.hooks,
    beforeChange: [guardDriveManagedPosts, stampFirstPublished],
  },
  admin: {
    useAsTitle: 'title',
    defaultColumns: ['title', 'category', '_status', 'source', 'updatedAt'],
    description: 'Manage and create individual blog articles and news updates.',
    // "Preview" link in the edit view: the newest saved version, live or not.
    preview: (doc) => (typeof doc?.slug === 'string' && doc.slug ? `/blog/${doc.slug}?preview=1` : null),
    components: {
      beforeList: ['/components/admin/DriveSync#DriveSyncPanel'],
      edit: {
        // Google Drive articles are published through the sync, not the form.
        PublishButton: '/components/admin/DriveSync#BlogPublishButton',
        SaveDraftButton: '/components/admin/DriveSync#BlogSaveDraftButton',
      },
    },
  },
  versions: {
    drafts: true,
    maxPerDoc: 20,
  },
  access: {
    // Visitors only see published posts; logged-in admins see drafts too.
    read: ({ req }) => (req.user ? true : { _status: { equals: 'published' } }),
  },
  fields: [
    {
      name: 'driveNotice',
      type: 'ui',
      admin: {
        components: {
          Field: '/components/admin/DriveSync#DriveDocNotice',
        },
      },
    },
    {
      name: 'source',
      type: 'select',
      label: 'Source',
      defaultValue: 'payload',
      options: [
        { label: 'Payload (edit here)', value: 'payload' },
        { label: 'Google Drive (edit the Google Doc)', value: 'drive' },
      ],
      admin: {
        position: 'sidebar',
        description: 'Change a Google Drive article to "Payload" to detach it and edit it here instead.',
        condition: (data) => Boolean(data?.driveFileId) || data?.source === 'drive',
      },
    },
    {
      name: 'firstPublishedAt',
      type: 'date',
      label: 'First published',
      index: true,
      admin: {
        position: 'sidebar',
        readOnly: true,
        date: { pickerAppearance: 'dayAndTime' },
        description: 'Set automatically the first time the article is published. Shows a "New" badge on the blog page for 7 days.',
        condition: (data) => Boolean(data?.firstPublishedAt),
      },
    },
    {
      name: 'driveUrl',
      type: 'text',
      label: 'Google Doc link',
      admin: {
        position: 'sidebar',
        readOnly: true,
        condition: (data) => Boolean(data?.driveUrl),
      },
    },
    {
      name: 'driveFileId',
      type: 'text',
      label: 'Google Drive file ID',
      index: true,
      admin: {
        position: 'sidebar',
        readOnly: true,
        condition: (data) => Boolean(data?.driveFileId),
      },
    },
    {
      // What the Doc's Status row says. "draft" = keep this article off the website.
      name: 'driveStatus',
      type: 'select',
      options: [
        { label: 'Publish', value: 'published' },
        { label: 'Draft', value: 'draft' },
      ],
      admin: { hidden: true },
    },
    {
      name: 'driveModifiedTime',
      type: 'text',
      label: 'Google Doc last modified',
      admin: {
        position: 'sidebar',
        readOnly: true,
        condition: (data) => Boolean(data?.driveModifiedTime),
      },
    },
    {
      name: 'title',
      type: 'text',
      required: true,
      label: 'Tajuk Artikel / Post Title',
      localized: true,
      admin: {
        placeholder: 'e.g. Tips Pengurusan Kewangan & Penyatuan Hutang 2026',
        description: 'Main headline for the blog article.',
      },
    },
    {
      name: 'slug',
      type: 'text',
      required: true,
      unique: true,
      label: 'Slug URL',
      admin: {
        placeholder: 'e.g. tips-pengurusan-kewangan-2026',
        description: 'URL identifier used to access this post (e.g. /blog/tips-pengurusan-kewangan-2026).',
      },
    },
    {
      type: 'row',
      fields: [
        {
          name: 'category',
          type: 'text',
          label: 'Kategori / Category',
          localized: true,
          admin: {
            width: '50%',
            placeholder: 'e.g. Kewangan / Pinjaman / Tips',
          },
        },
        {
          name: 'tag',
          type: 'text',
          label: 'Tag / Badge',
          defaultValue: 'Artikel Terbaru!',
          localized: true,
          admin: {
            width: '50%',
            placeholder: 'e.g. Artikel Terbaru!',
          },
        },
      ],
    },
    {
      type: 'row',
      fields: [
        {
          name: 'author',
          type: 'text',
          label: 'Penulis / Author',
          defaultValue: 'Pasukan Kewangan Loanbuddy Credit',
          admin: {
            width: '50%',
          },
        },
        {
          name: 'publishedDate',
          type: 'text',
          label: 'Tarikh Kemaskini / Published Date',
          defaultValue: '2026',
          admin: {
            width: '50%',
            placeholder: 'e.g. 2026 or 19 Ogos 2026',
          },
        },
      ],
    },
    {
      name: 'featuredImage',
      type: 'upload',
      relationTo: 'media',
      label: 'Gambar Utama / Featured Image',
      admin: {
        description: 'Upload or choose the main cover image for this blog post.',
      },
    },
    {
      name: 'summary',
      type: 'textarea',
      label: 'Ringkasan Artikel / Summary',
      localized: true,
      admin: {
        description: 'Brief overview displayed in search cards and meta descriptions.',
      },
    },
    {
      name: 'content',
      type: 'richText',
      label: 'Kandungan Artikel / Article Content',
      localized: true,
      editor: lexicalEditor({ features: blogEditorFeatures }),
      admin: {
        description: 'Write and format the main body of the article with headings, lists, bold text, and links.',
      },
    },
    {
      name: 'ctaBox',
      type: 'group',
      label: 'Bottom CTA Box',
      admin: {
        description: 'Call-to-action banner displayed at the end of the article.',
      },
      fields: [
        {
          name: 'heading',
          type: 'text',
          label: 'CTA Heading',
          defaultValue: 'Perlukan Pinjaman Peribadi?',
          localized: true,
        },
        {
          name: 'description',
          type: 'textarea',
          label: 'CTA Description',
          defaultValue: 'Dapatkan khidmat nasihat pinjaman peribadi daripada Loanbuddy Credit hari ini secara percuma dan pantas.',
          localized: true,
        },
        {
          type: 'row',
          fields: [
            {
              name: 'buttonText',
              type: 'text',
              label: 'CTA Button Text',
              defaultValue: 'Mohon Sekarang',
              localized: true,
              admin: {
                width: '50%',
              },
            },
            {
              name: 'buttonLink',
              type: 'text',
              label: 'CTA Button Link',
              defaultValue: '/mohon-pinjaman-online',
              admin: {
                width: '50%',
              },
            },
          ],
        },
      ],
    },
    {
      name: 'seo',
      type: 'group',
      label: 'Search Engine Optimization (SEO)',
      fields: [
        {
          name: 'metaTitle',
          type: 'text',
          label: 'Meta Title',
          localized: true,
        },
        {
          name: 'metaDescription',
          type: 'textarea',
          label: 'Meta Description',
          localized: true,
        },
      ],
    },
  ],
}
