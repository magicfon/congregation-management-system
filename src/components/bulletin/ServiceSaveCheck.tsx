'use client'

import { useState } from 'react'
import { saveChecks, type AvoidRule, type ProgramDuties, type SaveCheck, type ServicePersonData, type ServiceWeekData } from '@/lib/service-roster'

export type SaveIssue = { week: string; messages: SaveCheck[] }
export type NewRule = Pick<AvoidRule, 'personId' | 'role' | 'kind' | 'note' | 'week'>
// 儲存前防呆檢查：讀節目委派後逐週檢查，讀不到委派時照樣檢查其他項並提示（ADR-0158）。
export async function checkBeforeSave(changed: ServiceWeekData[], people: ServicePersonData[], history: ServiceWeekData[]) {
  let programs: Record<string, ProgramDuties> = {}, unread = false
  try {
    const response = await fetch('/api/service-roster/manage/programs', { cache: 'no-store' })
    if (!response.ok) throw new Error()
    programs = (await response.json() as { weeks: Record<string, ProgramDuties> }).weeks
  } catch { unread = true }
  const issues = changed.map(week => ({ week: week.startDate, messages: saveChecks(week, people, history, programs[week.startDate]) })).filter(i => i.messages.length)
  return { issues, unread }
}

// 每條提醒右邊可寫註記；按「退回修改」時有寫的記下來，自動補空缺會避開（ADR-0162）。
export default function SaveCheckDialog({ issues, unread, busy, onBack, onConfirm, remember }: { issues: SaveIssue[]; unread: boolean; busy: boolean; onBack: () => void; onConfirm: () => void; remember: (rules: NewRule[]) => Promise<void> }) {
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const pending = issues.flatMap(issue => issue.messages.flatMap((check, i) => {
    const note = notes[`${issue.week}|${i}`]?.trim()
    return note && check.kind !== 'conflict' && check.personId && check.role ? [{ personId: check.personId, role: check.role, kind: check.kind, note, week: issue.week }] : []
  }))
  async function back() {
    if (!pending.length) return onBack()
    setSaving(true); setError('')
    try { await remember(pending); onBack() }
    catch { setError('註記沒有存成功，請再按一次') }
    finally { setSaving(false) }
  }
  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
    <div role="alertdialog" aria-modal="true" aria-labelledby="save-check-title" className="max-h-[85vh] w-full max-w-2xl overflow-auto rounded-xl border border-amber-300/50 bg-mc-card p-4 shadow-xl">
      <h2 id="save-check-title" className="text-lg font-semibold text-amber-200">儲存前請確認</h2>
      <p className="mt-1 text-sm text-mc-text/70">以下安排可能不適當。覺得不適當的，在右邊寫下註記再按「退回修改」，以後自動補空缺會避開。</p>
      <ul className="mt-3 space-y-3">{issues.map(issue => <li key={issue.week}>
        <p className="text-sm font-semibold">{issue.week.slice(5).replace('-', '/')} 週</p>
        <ul className="mt-1 space-y-2">{issue.messages.map((check, i) => <li key={i} className="grid gap-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:items-center sm:gap-3">
          <span className="text-base text-amber-200">• {check.message}</span>
          {check.kind === 'conflict'
            ? <span className="text-sm text-mc-text/60">自動補空缺本來就不會這樣排</span>
            : <input aria-label={`${check.message} 註記`} maxLength={200} placeholder="註記（例如：有節目那週別排他）" className="min-h-11 w-full rounded-lg border border-white/10 bg-transparent px-3 text-base" value={notes[`${issue.week}|${i}`] ?? ''} onChange={event => setNotes(all => ({ ...all, [`${issue.week}|${i}`]: event.target.value }))} />}
        </li>)}</ul>
      </li>)}</ul>
      {unread && <p className="mt-3 text-sm text-mc-text/60">週中節目與公眾演講委派讀不到，這次沒有檢查同週委派。</p>}
      {error && <p role="alert" className="mt-3 text-sm text-amber-200">{error}</p>}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button type="button" className="min-h-12 rounded-lg border border-white/10 px-4 text-base hover:bg-mc-accent disabled:opacity-40" disabled={saving} onClick={() => void back()}>{saving ? '記住註記中…' : pending.length ? `記住 ${pending.length} 則註記並退回修改` : '退回修改'}</button>
        <button type="button" className="min-h-12 rounded-lg bg-amber-500 px-4 text-base font-semibold text-black disabled:opacity-40" disabled={busy || saving} onClick={onConfirm}>仍要儲存並發布</button>
      </div>
    </div>
  </div>
}
