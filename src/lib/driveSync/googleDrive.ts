import { createPrivateKey, createSign } from 'node:crypto'

/**
 * Minimal Google Drive client for the blog sync.
 *
 * Authenticates as a Google service account (JWT bearer flow) using only
 * Node's built-in crypto, and requests the read-only Drive scope. Credentials
 * come from server-side environment variables and are never sent to the browser.
 */

const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const DRIVE_API = 'https://www.googleapis.com/drive/v3'
const SCOPE = 'https://www.googleapis.com/auth/drive.readonly'
export const GOOGLE_DOC_MIME = 'application/vnd.google-apps.document'
export const WORD_DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

export type DriveDocFile = {
  id: string
  name: string
  mimeType: string
  modifiedTime: string
  webViewLink?: string
}

export class DriveConfigError extends Error {}

function base64url(input: string | Buffer): string {
  return Buffer.from(input).toString('base64url')
}

/**
 * The private key as pasted into an env file or a hosting dashboard. Accepts
 * it with or without the surrounding quotes from the JSON key file / `.env`
 * (dashboards like Vercel keep pasted quotes as part of the value), and with
 * literal "\n" sequences or real line breaks.
 */
function normalizePrivateKey(raw: string | undefined): string | undefined {
  if (!raw) return undefined
  let key = raw.trim()
  if (key.length > 1 && (key[0] === '"' || key[0] === "'") && key.at(-1) === key[0]) key = key.slice(1, -1)
  key = key.replace(/\\r/g, '').replace(/\\n/g, '\n').replace(/\r\n/g, '\n').trim()
  return key || undefined
}

export function getDriveConfig() {
  const clientEmail = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim()
  const privateKey = normalizePrivateKey(process.env.GOOGLE_PRIVATE_KEY)
  const folderId = process.env.GOOGLE_DRIVE_BLOG_FOLDER_ID?.trim()

  const missing = [
    !clientEmail && 'GOOGLE_SERVICE_ACCOUNT_EMAIL',
    !privateKey && 'GOOGLE_PRIVATE_KEY',
    !folderId && 'GOOGLE_DRIVE_BLOG_FOLDER_ID',
  ].filter(Boolean)

  if (missing.length > 0) {
    throw new DriveConfigError(`Google Drive sync is not configured. Missing: ${missing.join(', ')}`)
  }

  try {
    createPrivateKey(privateKey!)
  } catch {
    throw new DriveConfigError(
      'GOOGLE_PRIVATE_KEY is not a valid private key. Copy the whole "private_key" value from the ' +
        'service account JSON file, from -----BEGIN PRIVATE KEY----- to -----END PRIVATE KEY-----.',
    )
  }

  return { clientEmail: clientEmail!, privateKey: privateKey!, folderId: folderId! }
}

let cachedToken: { value: string; expiresAt: number } | null = null

export async function getAccessToken(): Promise<string> {
  if (cachedToken && cachedToken.expiresAt - 60_000 > Date.now()) {
    return cachedToken.value
  }

  const { clientEmail, privateKey } = getDriveConfig()
  const now = Math.floor(Date.now() / 1000)
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const claims = base64url(
    JSON.stringify({ iss: clientEmail, scope: SCOPE, aud: TOKEN_URL, iat: now, exp: now + 3600 }),
  )
  const unsigned = `${header}.${claims}`
  const signature = createSign('RSA-SHA256').update(unsigned).sign(privateKey).toString('base64url')

  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${unsigned}.${signature}`,
    }),
    cache: 'no-store',
  })

  if (!res.ok) {
    throw new Error(`Google sign-in failed (${res.status}): ${await res.text()}`)
  }

  const json = (await res.json()) as { access_token: string; expires_in: number }
  cachedToken = { value: json.access_token, expiresAt: Date.now() + json.expires_in * 1000 }
  return json.access_token
}

async function driveFetch(url: string): Promise<Response> {
  const token = await getAccessToken()
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  })
  if (!res.ok) {
    throw new Error(`Google Drive request failed (${res.status}): ${await res.text()}`)
  }
  return res
}

const FOLDER_MIME = 'application/vnd.google-apps.folder'
/** Blog folder → year → month is 2 levels; a few more are allowed, deeper ones are ignored. */
const MAX_FOLDER_DEPTH = 4

/**
 * Lists every Google Doc and Word (.docx) file in the blog folder, including
 * its sub-folders (e.g. `2026/11 November/…`). Folder names don't matter;
 * they are only for staff to keep things tidy. Trashed items are excluded,
 * and shortcuts are not followed.
 *
 * If any folder can't be read, this throws instead of returning a partial
 * list, so the sync never hides articles just because a folder failed.
 */
export async function listBlogDocs(): Promise<DriveDocFile[]> {
  const { folderId } = getDriveConfig()
  const files: DriveDocFile[] = []
  const seen = new Set<string>([folderId])
  let level = [folderId]

  for (let depth = 0; depth <= MAX_FOLDER_DEPTH && level.length > 0; depth++) {
    const next: string[] = []
    for (const parent of level) {
      for (const item of await listFolder(parent)) {
        if (item.mimeType === FOLDER_MIME) {
          if (!seen.has(item.id)) {
            seen.add(item.id)
            next.push(item.id)
          }
        } else {
          files.push(item)
        }
      }
    }
    level = next
  }

  return files
}

/** Docs, Word files and sub-folders directly inside one folder. */
async function listFolder(folderId: string): Promise<DriveDocFile[]> {
  const items: DriveDocFile[] = []
  let pageToken: string | undefined

  do {
    const params = new URLSearchParams({
      q:
        `'${folderId.replace(/'/g, "\\'")}' in parents and trashed = false and ` +
        `(mimeType = '${GOOGLE_DOC_MIME}' or mimeType = '${WORD_DOCX_MIME}' or mimeType = '${FOLDER_MIME}')`,
      fields: 'nextPageToken, files(id, name, mimeType, modifiedTime, webViewLink)',
      pageSize: '100',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
    })
    if (pageToken) params.set('pageToken', pageToken)

    const res = await driveFetch(`${DRIVE_API}/files?${params}`)
    const json = (await res.json()) as { files: DriveDocFile[]; nextPageToken?: string }
    items.push(...json.files)
    pageToken = json.nextPageToken
  } while (pageToken)

  return items
}

/** Downloads a stored (non-Google) file such as a .docx. */
export async function downloadFile(fileId: string): Promise<Buffer> {
  const params = new URLSearchParams({ alt: 'media', supportsAllDrives: 'true' })
  const res = await driveFetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?${params}`)
  return Buffer.from(await res.arrayBuffer())
}

/** Exports a Google Doc as HTML. */
export async function exportDocAsHtml(fileId: string): Promise<string> {
  const params = new URLSearchParams({ mimeType: 'text/html' })
  const res = await driveFetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}/export?${params}`)
  return res.text()
}

/**
 * Downloads an image referenced by an exported Doc. Export image links are
 * usually public, signed URLs; fall back to the service account token if not.
 */
export async function downloadImage(src: string): Promise<{ data: Buffer; mimetype: string }> {
  if (src.startsWith('data:')) {
    const match = /^data:([^;,]+)(;base64)?,([\s\S]*)$/.exec(src)
    if (!match) throw new Error('Unsupported inline image')
    const [, mimetype, isBase64, payload] = match
    return {
      data: isBase64 ? Buffer.from(payload, 'base64') : Buffer.from(decodeURIComponent(payload)),
      mimetype,
    }
  }

  let res = await fetch(src, { cache: 'no-store' })
  if (res.status === 401 || res.status === 403) {
    res = await fetch(src, {
      headers: { Authorization: `Bearer ${await getAccessToken()}` },
      cache: 'no-store',
    })
  }
  if (!res.ok) {
    throw new Error(`Image download failed (${res.status})`)
  }

  const mimetype = res.headers.get('content-type')?.split(';')[0].trim() || 'image/png'
  if (!mimetype.startsWith('image/')) {
    throw new Error(`Image link returned ${mimetype}, not an image`)
  }
  return { data: Buffer.from(await res.arrayBuffer()), mimetype }
}
