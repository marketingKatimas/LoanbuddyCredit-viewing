'use client'

import React, { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Banner, Button, PublishButton, SaveDraftButton, useDocumentInfo, useFormFields } from '@payloadcms/ui'

type ReportItem = { doc: string; slug?: string; message?: string }
type SyncReport = {
  trigger: 'cron' | 'admin'
  startedAt: string
  finishedAt?: string
  docsFound: number
  created: ReportItem[]
  updated: ReportItem[]
  unpublished: ReportItem[]
  drafts?: ReportItem[]
  unchanged: number
  skipped: ReportItem[]
  warnings: ReportItem[]
  errors: ReportItem[]
}

type ReviewItem = { id: string; title: string; slug: string; live: boolean; driveUrl?: string | null }
type Review = { pending: ReviewItem[]; hidden: ReviewItem[] }

/** One line of the review list (and its "Select all" line). */
const rowStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 12,
  marginTop: 8,
  paddingTop: 8,
  borderTop: '1px solid var(--theme-elevation-100)',
}
const checkboxStyle: React.CSSProperties = { width: 18, height: 18, margin: 0, flexShrink: 0, cursor: 'inherit' }

const previewUrl = (slug: string) => `/blog/${encodeURIComponent(slug)}?preview=1`

/** Makes the newest synced version of a Google Drive article live. Returns an error message, or null. */
async function publishDrivePost(id: string): Promise<string | null> {
  try {
    const res = await fetch('/api/drive-sync/review', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    })
    if (res.ok) return null
    const json = await res.json().catch(() => ({}))
    return json.message || `Could not publish (HTTP ${res.status}).`
  } catch {
    return 'Could not reach the server.'
  }
}

const formatTime = (iso?: string) =>
  iso ? new Date(iso).toLocaleString('en-MY', { dateStyle: 'medium', timeStyle: 'short' }) : '—'

function ItemList({ title, items }: { title: string; items: ReportItem[] }) {
  if (items.length === 0) return null
  return (
    <div style={{ marginTop: 8 }}>
      <strong>{title}</strong>
      <ul style={{ margin: '4px 0 0', paddingLeft: 20 }}>
        {items.map((item, i) => (
          <li key={i}>
            {item.doc}
            {item.slug && item.slug !== item.doc ? ` (/blog/${item.slug})` : ''}
            {item.message ? ` — ${item.message}` : ''}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Panel shown above the Blog Posts list: last sync result + "Sync now". */
export function DriveSyncPanel() {
  const router = useRouter()
  const [report, setReport] = useState<SyncReport | null>(null)
  const [running, setRunning] = useState(false)
  const [message, setMessage] = useState<{ type: 'error' | 'info'; text: string } | null>(null)
  const [showDetails, setShowDetails] = useState(false)
  const [review, setReview] = useState<Review | null>(null)
  const [publishing, setPublishing] = useState(false)
  /** IDs of the ticked articles in the review list. */
  const [selected, setSelected] = useState<Set<string>>(new Set())

  const loadReview = useCallback(() => {
    fetch('/api/drive-sync/review', { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (json?.pending && json?.hidden) {
          setReview(json)
          // Forget ticks on articles that are no longer waiting.
          const ids = new Set((json.pending as ReviewItem[]).map((item) => item.id))
          setSelected((prev) => new Set([...prev].filter((id) => ids.has(id))))
        }
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    loadReview()
  }, [loadReview])

  const toggle = useCallback((id: string) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  /** Publishes the ticked articles, one after another. */
  const publishSelected = useCallback(async () => {
    const items = (review?.pending ?? []).filter((item) => selected.has(item.id))
    if (items.length === 0) return
    const question =
      items.length === 1
        ? `Publish "${items[0].title}"? It goes on the website now.`
        : `Publish ${items.length} articles? They go on the website now.`
    if (!window.confirm(question)) return
    setPublishing(true)
    setMessage(null)
    const failed: string[] = []
    for (const item of items) {
      const error = await publishDrivePost(item.id)
      if (error) failed.push(`${item.title}: ${error}`)
    }
    setPublishing(false)
    if (failed.length > 0) {
      setMessage({
        type: 'error',
        text: `${items.length - failed.length} of ${items.length} published. Not published — ${failed.join(' · ')}`,
      })
    } else {
      setMessage({
        type: 'info',
        text: items.length === 1 ? `"${items[0].title}" is published.` : `${items.length} articles are published.`,
      })
    }
    loadReview()
    router.refresh()
  }, [review, selected, loadReview, router])

  useEffect(() => {
    fetch('/api/globals/drive-sync-log?depth=0', { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : null))
      .then((log) => {
        if (log?.lastReport) setReport(log.lastReport)
        if (log?.running) setMessage({ type: 'info', text: 'A sync is running right now.' })
      })
      .catch(() => {})
  }, [])

  const runSync = useCallback(
    async (force: boolean) => {
      setRunning(true)
      setMessage(null)
      try {
        const res = await fetch('/api/drive-sync', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ force }),
        })
        const json = await res.json().catch(() => ({}))
        if (res.ok && json.report) {
          setReport(json.report)
          setShowDetails(true)
          loadReview()
          router.refresh()
        } else {
          setMessage({ type: 'error', text: json.message || `Sync failed (HTTP ${res.status}).` })
        }
      } catch {
        setMessage({ type: 'error', text: 'Could not reach the server.' })
      } finally {
        setRunning(false)
      }
    },
    [loadReview, router],
  )

  const problems = report ? report.errors.length + report.skipped.length : 0
  const pending = review?.pending ?? []
  const hidden = review?.hidden ?? []
  const selectedCount = pending.filter((item) => selected.has(item.id)).length
  const allSelected = pending.length > 0 && selectedCount === pending.length
  const busy = running || publishing

  return (
    <div style={{ margin: '0 var(--gutter-h) 24px', padding: 16, border: '1px solid var(--theme-elevation-150)', borderRadius: 4 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div>
          <strong>Google Drive sync</strong>
          <div style={{ color: 'var(--theme-elevation-600)', fontSize: 13, marginTop: 4 }}>
            Press &quot;Sync now&quot; to fetch new and changed articles from the shared Google Drive folder. Nothing
            goes on the website until you preview it and press &quot;Publish&quot; below. Articles created here in
            Payload are never changed.
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <Button buttonStyle="secondary" size="small" margin={false} disabled={running} onClick={() => runSync(true)}>
            Resync all
          </Button>
          <Button buttonStyle="primary" size="small" margin={false} disabled={running} onClick={() => runSync(false)}>
            {running ? 'Syncing…' : 'Sync now'}
          </Button>
        </div>
      </div>

      {message && (
        <div style={{ marginTop: 12 }}>
          <Banner type={message.type === 'error' ? 'error' : 'info'}>{message.text}</Banner>
        </div>
      )}

      {pending.length > 0 && (
        <div style={{ marginTop: 12, padding: 12, border: '1px solid var(--theme-warning-500)', borderRadius: 4 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <div>
              <strong>Waiting for your review ({pending.length}) — not on the website yet</strong>
              <div style={{ color: 'var(--theme-elevation-600)', fontSize: 13, marginTop: 4 }}>
                Preview each article, tick the ones that are ready, then press Publish selected.
              </div>
            </div>
            <Button buttonStyle="primary" size="small" margin={false} disabled={busy || selectedCount === 0} onClick={publishSelected}>
              {publishing ? 'Publishing…' : `Publish selected (${selectedCount})`}
            </Button>
          </div>

          <label style={{ ...rowStyle, cursor: busy ? 'default' : 'pointer', fontSize: 13 }}>
            <input
              type="checkbox"
              style={checkboxStyle}
              checked={allSelected}
              ref={(el) => {
                if (el) el.indeterminate = selectedCount > 0 && !allSelected
              }}
              disabled={busy}
              onChange={() => setSelected(allSelected ? new Set() : new Set(pending.map((item) => item.id)))}
            />
            <strong>Select all</strong>
          </label>

          {pending.map((item) => (
            <div key={item.id} style={rowStyle}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 12, flex: 1, minWidth: 0, cursor: busy ? 'default' : 'pointer' }}>
                <input
                  type="checkbox"
                  style={checkboxStyle}
                  checked={selected.has(item.id)}
                  disabled={busy}
                  onChange={() => toggle(item.id)}
                />
                <span>
                  {item.title}
                  <span style={{ display: 'block', color: 'var(--theme-elevation-600)', fontSize: 13 }}>
                    {item.live
                      ? 'Changes to a live article (the website still shows the previous version)'
                      : 'New article'}
                  </span>
                </span>
              </label>
              <Button buttonStyle="secondary" size="small" margin={false} el="anchor" url={previewUrl(item.slug)} newTab>
                Preview
              </Button>
            </div>
          ))}
        </div>
      )}

      {hidden.length > 0 && (
        <div style={{ marginTop: 12 }}>
          <Banner type="info">
            <strong>
              {hidden.length === 1 ? '1 article is' : `${hidden.length} articles are`} kept off the website
            </strong>{' '}
            because the Status row in the Doc says <strong>Draft</strong>:
            <ul style={{ margin: '4px 0', paddingLeft: 20 }}>
              {hidden.map((item) => (
                <li key={item.id}>
                  {item.title} (
                  <a href={previewUrl(item.slug)} target="_blank" rel="noopener noreferrer">
                    preview
                  </a>
                  )
                </li>
              ))}
            </ul>
            To publish, change Status to <strong>Publish</strong> in the Doc, press &quot;Sync now&quot;, then press
            &quot;Publish&quot; here.
          </Banner>
        </div>
      )}

      {report && (
        <div style={{ marginTop: 12, fontSize: 13 }}>
          Last sync {formatTime(report.finishedAt)} ({report.trigger === 'cron' ? 'scheduled' : 'manual'}):{' '}
          {report.docsFound} Docs · {report.created.length} added · {report.updated.length} updated ·{' '}
          {report.unpublished.length} set to draft · {report.unchanged} unchanged
          {problems > 0 && <span style={{ color: 'var(--theme-error-500)' }}> · {problems} need attention</span>}{' '}
          <button
            type="button"
            onClick={() => setShowDetails((v) => !v)}
            style={{ background: 'none', border: 0, padding: 0, color: 'var(--theme-success-500)', cursor: 'pointer', textDecoration: 'underline' }}
          >
            {showDetails ? 'Hide details' : 'Details'}
          </button>
          {showDetails && (
            <>
              <ItemList title="Errors" items={report.errors} />
              <ItemList title="Skipped" items={report.skipped} />
              <ItemList title="Added" items={report.created} />
              <ItemList title="Updated" items={report.updated} />
              <ItemList title="Set to draft" items={report.unpublished} />
              <ItemList title="Warnings" items={report.warnings} />
            </>
          )}
        </div>
      )}
    </div>
  )
}

/** Banner at the top of a blog post that comes from Google Drive. */
export function DriveDocNotice() {
  const source = useFormFields(([fields]) => fields.source?.value as string | undefined)
  const driveUrl = useFormFields(([fields]) => fields.driveUrl?.value as string | undefined)
  const driveFileId = useFormFields(([fields]) => fields.driveFileId?.value as string | undefined)
  const driveStatus = useFormFields(([fields]) => fields.driveStatus?.value as string | undefined)
  const status = useFormFields(([fields]) => fields._status?.value as string | undefined)
  const slug = useFormFields(([fields]) => fields.slug?.value as string | undefined)
  const { hasPublishedDoc } = useDocumentInfo()

  if (source === 'drive') {
    const preview = slug ? (
      <a href={previewUrl(slug)} target="_blank" rel="noopener noreferrer">
        Preview it
      </a>
    ) : (
      'Preview it'
    )
    return (
      <div style={{ marginBottom: 24 }}>
        {status === 'draft' && driveStatus === 'draft' && (
          <Banner type="info">
            This article is kept off the website because the Status row in the Doc says <strong>Draft</strong>.{' '}
            {preview} to see how it will look. To publish, change Status to <strong>Publish</strong> in the Doc and
            press &quot;Sync now&quot; on the Blog Posts list.
          </Banner>
        )}
        {status === 'draft' && driveStatus !== 'draft' && (
          <Banner type="info">
            <strong>
              {hasPublishedDoc
                ? 'The newest changes from the Doc are not on the website yet.'
                : 'This article is not on the website yet.'}
            </strong>{' '}
            {preview}, then press <strong>Publish changes</strong> (top right) to make it live.
          </Banner>
        )}
        <Banner type="info">
          This article is managed in Google Drive, so changes made here can&apos;t be saved.{' '}
          {driveUrl ? (
            <a href={driveUrl} target="_blank" rel="noopener noreferrer">
              Open the Google Doc
            </a>
          ) : (
            'Edit the Google Doc'
          )}{' '}
          to update it, or change <strong>Source</strong> (sidebar) to <strong>Payload</strong> to detach it and edit it
          here instead.
        </Banner>
      </div>
    )
  }

  if (driveFileId) {
    return (
      <div style={{ marginBottom: 24 }}>
        <Banner type="default">
          This article was detached from Google Drive. It is edited here now, and changes to the Google Doc are ignored.
        </Banner>
      </div>
    )
  }

  return null
}

/**
 * Publish button of the blog post edit view. Articles written in Payload keep
 * the normal button. Google Drive articles can't be saved from the form, so
 * theirs publishes the newest synced version instead (and is hidden when
 * there is nothing waiting).
 */
export function BlogPublishButton() {
  const source = useFormFields(([fields]) => fields.source?.value as string | undefined)
  const status = useFormFields(([fields]) => fields._status?.value as string | undefined)
  const driveStatus = useFormFields(([fields]) => fields.driveStatus?.value as string | undefined)
  const { id } = useDocumentInfo()
  const [busy, setBusy] = useState(false)

  if (source !== 'drive') return <PublishButton />
  if (!id || status !== 'draft' || driveStatus === 'draft') return null

  const publish = async () => {
    if (!window.confirm('Publish this version to the website now?')) return
    setBusy(true)
    const error = await publishDrivePost(String(id))
    if (error) {
      setBusy(false)
      window.alert(error)
      return
    }
    // Reload so the form shows the published state.
    window.location.reload()
  }

  return (
    <Button buttonStyle="primary" size="medium" margin={false} disabled={busy} onClick={publish}>
      {busy ? 'Publishing…' : 'Publish changes'}
    </Button>
  )
}

/** "Save Draft" only makes sense for articles edited in Payload. */
export function BlogSaveDraftButton() {
  const source = useFormFields(([fields]) => fields.source?.value as string | undefined)
  return source === 'drive' ? null : <SaveDraftButton />
}
