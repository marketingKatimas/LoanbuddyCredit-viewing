# Blog articles from Google Drive

Blog articles can be managed in two ways, side by side:

| | Payload admin | Google Drive |
|---|---|---|
| Add | Blog Posts → Create New → **Publish** | Copy the TEMPLATE file in the blog folder and fill it in → Sync now → Preview → tick → **Publish selected** |
| Update | Edit → **Publish changes** | Edit the file → Sync now → Preview → tick → **Publish selected** |
| Remove | **Unpublish**, or delete | Set Status to Draft, or delete / move the file out of the folder (the article becomes Draft) |

The blog folder may hold **Google Docs or Word (.docx) files**; both are read.
Files whose name starts with `TEMPLATE` (and Word lock files `~$…`) are ignored,
so the fill-in template can live in the same folder.

Files can be organised in **sub-folders**, for example by year and month:

```
Loanbuddy blog folder/
  TEMPLATE - Blog Article (make a copy).docx
  2026/
    11 November/
      Cara Kurangkan Komitmen Kewangan….docx
    12 December/
      …
```

Folder names don't matter to the website; they only keep the folder tidy.
Moving a file into another folder (inside the blog folder) keeps its article
as it is. Up to 4 levels of sub-folders are read; shortcuts are not followed.
New sub-folders are shared automatically, because they inherit the blog
folder's sharing.

Each article belongs to one place. Articles made in Payload are never touched
by the sync. Articles from Google Drive can't be edited in Payload (the admin
shows a notice with a link to the Doc), unless you **detach** them: change
**Source** in the sidebar to **Payload** and save. After that, the Doc is ignored.

## Preview before it goes live

Nothing from Google Drive goes on the website by itself. A new or changed
file is first saved as a **draft version**; the website keeps showing the last
published version until someone approves the change:

1. Edit the file in Google Drive.
2. In the admin, open **Blog Posts** and press **Sync now**.
3. The article appears under **Waiting for your review**. Press **Preview**: the
   article opens exactly as it will look on the website (`/blog/<slug>?preview=1`),
   with a "Preview" label in the bottom-left corner. Only people logged in to
   the admin can see it; visitors still get the published version.
4. Happy with it? Tick it and press **Publish selected** (**Select all** ticks
   every article in the list). Not happy? Fix the file and sync again;
   the website has not changed in the meantime.

The same Preview link and a **Publish changes** button are on the article's
own page in the admin. With automatic sync switched on, changes are fetched
by themselves but still wait for **Publish**.

*Hiding* is the one thing that is immediate: a Status row that says `Draft`, or
a file deleted / moved out of the folder, takes the article off the website at
the next sync. A `Draft` article can still be previewed.

Articles written in Payload work the same way with Payload's own buttons:
**Save Draft** keeps changes off the website, **Preview** shows them, **Publish
changes** makes them live. Each article keeps its last 20 versions (the
**Versions** tab), so an older one can be restored.

---

## For staff

Staff should follow **Blog Article Guide.pdf** (step by step, with pictures),
using the template **TEMPLATE - Blog Article (make a copy).docx**. Both are kept
with the article files, outside this repository.

### File format (what the sync reads)

1. Anything above the first `[BM]` / `[EN]` line that isn't a details table is
   ignored — that's where the template's "How to use" box lives.
2. **Details tables** (one or more, above the first `[BM]`/`[EN]` line): first
   column = field name, then BM, then EN. Extra columns (the template's "Hint")
   are ignored. Field names in the template (BM or EN half of the label is
   enough): `Status`, `Tajuk / Title`, `Kategori / Category`,
   `Gambar Utama / Featured Image` (image in the cell), `Slug`,
   `Penulis / Author`, `Tarikh / Date`, `Meta Title`, `Meta Description`.
   Older Docs may also have `Ringkasan / Summary` and `Tag` rows; they are
   still read but are not in the template (Tag is not shown on the site).
   `CTA …` rows in older Docs are ignored: every Google Drive article shows the
   website's standard CTA box at the end (heading, text and "Mohon Sekarang"
   button to `/mohon-pinjaman-online`, in the visitor's language).
3. A line starting with `[BM]` begins the Malay article, a line starting with
   `[EN]` the English one (text after the marker on that line is ignored).
   A file with no markers is treated as one BM article.
4. **SEO** (`src/app/(frontend)/blog/[slug]/layout.tsx`): each article's
   Google title is Meta Title (else Title) and its description is Meta
   Description (else Summary, else the first ~155 characters of the article),
   using the BM version. The Featured Image is the share preview picture. Set
   `SITE_URL` (e.g. `https://www.loanbuddy.com.my`) so links in these tags are
   absolute; on Vercel the production domain is used if it is empty.

- **Slug** is the web address `/blog/<slug>`; empty = made from the BM title.
  If another article already uses it, the file is skipped and the admin says why.
- **Status** `Draft` keeps the article off the website (it can still be
  previewed). Anything else means "ready": after the sync it waits for
  **Publish** in the admin (see *Preview before it goes live*).
- **Featured image**: if empty, the first image in the article is used.
- Supported in the body: headings, paragraphs, bold, italic, underline,
  strikethrough, links, bullet and numbered lists, images, tables (the first
  row becomes the header row), horizontal lines.
- **Text colour, size, font and highlight** are copied exactly from the file:
  all article text shows in the Doc's own colour, point size (11pt stays 11pt)
  and font, instead of the website's text styles. Sizes are fixed, so they do
  not shrink on phones. Link text keeps the website's link colour.
  **Table cells** keep their fill colour and border colour (a cell with no
  fill is white). White text is only kept on a highlight or a dark cell fill;
  on the white page it would be invisible.
  Fonts that devices don't have built in (anything other than Arial, Times New
  Roman, Georgia, Verdana…) are loaded from Google Fonts; a font that is not
  on Google Fonts falls back to a plain sans-serif.
  How: Word files are marked in `src/lib/driveSync/docxStyles.ts` (mammoth
  drops colour), Google Docs in `parseDoc.ts`; both pass `@@DRIVE_STYLE{…}@@`
  markers that `toLexical.ts` turns into the text's style, and
  `src/components/RichText.tsx` renders only colour, highlight, size and font.
  The font is applied through the `.doc-font` rule in `globals.css`, because
  the site forces its own font with `!important`.
  Existing articles pick up their styles on the next change or **Resync all**.
- **Alt text**: a line starting with `Alt-text for image:` straight under a
  picture becomes that picture's alt text (read by Google and screen readers),
  and `Alt-text for table:` under a table becomes the table's caption (hidden
  on the page, read by screen readers). The line itself is not shown on the
  website. Also accepted: `Alt text:` and `Teks alt untuk gambar/jadual:`. A
  line with no picture or table right above it is removed and the sync report
  shows a warning. Pictures reused in several articles share one alt text.
- Not supported: line spacing, column widths, footnotes. Comments are ignored.

---

## One-time setup (developer)

### Google Cloud

1. In [Google Cloud Console](https://console.cloud.google.com/), pick or create a project.
2. **APIs & Services → Library** → enable **Google Drive API**.
3. **IAM & Admin → Service Accounts → Create service account** (e.g. `blog-sync`).
   No roles are needed.
4. Open it → **Keys → Add key → Create new key → JSON**. A file downloads.
   Treat it like a password; delete it from Downloads once the values are copied.
5. In Google Drive, create the blog folder and **Share** it with the service
   account's email (`blog-sync@<project>.iam.gserviceaccount.com`) as **Viewer**.
   Share it with staff as **Editor**.

### Environment variables

Set these in `.env.local` locally and in the hosting dashboard (Vercel →
Project → Settings → Environment Variables) for production. Never commit them
and never prefix them with `NEXT_PUBLIC_`.

| Variable | Value |
|---|---|
| `GOOGLE_SERVICE_ACCOUNT_EMAIL` | `client_email` from the JSON key |
| `GOOGLE_PRIVATE_KEY` | `private_key` from the JSON key, in double quotes, keeping the `\n` |
| `GOOGLE_DRIVE_BLOG_FOLDER_ID` | The last part of the folder URL `drive.google.com/drive/folders/<ID>` |
| `CRON_SECRET` | Long random string (e.g. `openssl rand -hex 32`). Needed for automatic sync |
| `DRIVE_AUTO_SYNC_MINUTES` | Local / self-hosted only: sync every N minutes, e.g. `5`. Empty = button only |

### Automatic sync

The **Sync now** button always works. On top of that, the folder can be synced
automatically. The scheduler calls `GET /api/drive-sync` with the header
`Authorization: Bearer <CRON_SECRET>` (add `?force=1` to re-import every Doc).
Without `CRON_SECRET`, that endpoint rejects every request. Only changed Docs
are re-imported, so frequent runs are cheap; runs never overlap (a run that
finds another one in progress is skipped).

- **Local (`npm run dev` / `npm run start`)**: set `CRON_SECRET` and
  `DRIVE_AUTO_SYNC_MINUTES=5` in `.env.local` and restart the server. The timer
  (`src/instrumentation.ts`, `src/lib/driveSync/autoSync.ts`) calls the endpoint
  on `http://127.0.0.1:$PORT` (this project runs on port 3100, see package.json). It is switched off on Vercel.
- **Vercel Pro**: set `CRON_SECRET` in the Vercel project's Environment
  Variables and add `"crons": [{ "path": "/api/drive-sync", "schedule": "*/5 * * * *" }]`
  to `vercel.json`. Vercel sends the header automatically.
- **Vercel Hobby**: cron jobs may run at most once a day (a more frequent
  schedule makes the deployment fail). For every 5 minutes, use an external
  scheduler such as cron-job.org that calls
  `https://<site>/api/drive-sync` with the header above.

### How it works

- Code: `src/lib/driveSync/` (Google client, Doc parser, sync), `src/app/api/drive-sync/route.ts`,
  `src/app/api/drive-sync/review/route.ts` (review list + Publish), admin UI in
  `src/components/admin/DriveSync.tsx`.
- Review / preview: `blog-posts` has Payload drafts switched on (`versions.drafts`). The sync writes
  with `draft: true`, which adds a version and leaves the published article alone; **Publish** saves
  that newest version as `_status: "published"`. The website only reads `_status: "published"`;
  `/api/articles?slug=…&preview=1` returns the newest version instead, for logged-in admins only.
  (The website's article API is `/api/articles`, not `/api/blog-posts`: a custom route at
  `/api/blog-posts` would shadow Payload's REST API for the collection and break Delete in the admin.)
  `driveStatus` (hidden field) remembers what the Doc's Status row says.
- Posts saved before this existed are upgraded once, when the server starts
  (`src/lib/migrateBlogPostStatus.ts`): the old `status` field becomes `_status` and each post gets
  its first version. Restart the server after deploying this change.
- Only files whose "last modified" time changed are re-imported. **Resync all** in the admin forces all.
- Images are copied into the Media library (re-used if identical, so re-syncs don't duplicate them).
- If the folder suddenly appears empty (e.g. sharing removed), nothing is set to Draft — the admin shows an error instead.
- The last run's result is stored in the **Google Drive Sync Log** global and shown above the Blog Posts list.
- Word files are downloaded and converted with `mammoth`; Google Docs are exported as HTML by Drive.
- The seed (`/api/seed`, admin login required) only creates the default articles on an empty blog
  and never overwrites articles from Google Drive.
