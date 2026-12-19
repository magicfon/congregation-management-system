'use client'

import { saveChecks, type ProgramDuties, type ServicePersonData, type ServiceWeekData } from '@/lib/service-roster'

export type SaveIssue = { week: string; messages: string[] }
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

export default function SaveCheckDialog({ issues, unread, busy, onBack, onConfirm }: { issues: SaveIssue[]; unread: boolean; busy: boolean; onBack: () => void; onConfirm: () => void }) {
  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onBack}>
    <div role="alertdialog" aria-modal="true" aria-labelledby="save-check-title" className="max-h-[85vh] w-full max-w-lg overflow-auto rounded-xl border border-amber-300/50 bg-mc-card p-4 shadow-xl" onClick={event => event.stopPropagation()}>
      <h2 id="save-check-title" className="text-lg font-semibold text-amber-200">儲存前請確認</h2>
      <p className="mt-1 text-sm text-mc-text/70">以下安排可能不適當，要退回修改還是照這樣儲存並發布？</p>
      <ul className="mt-3 space-y-2">{issues.map(issue => <li key={issue.week}>
        <p className="text-sm font-semibold">{issue.week.slice(5).replace('-', '/')} 週</p>
        <ul className="ml-3 list-disc pl-3 text-base text-amber-200">{issue.messages.map(message => <li key={message}>{message}</li>)}</ul>
      </li>)}</ul>
      {unread && <p className="mt-3 text-sm text-mc-text/60">週中節目與公眾演講委派讀不到，這次沒有檢查同週委派。</p>}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button type="button" autoFocus className="min-h-12 rounded-lg border border-white/10 px-4 text-base hover:bg-mc-accent" onClick={onBack}>退回修改</button>
        <button type="button" className="min-h-12 rounded-lg bg-amber-500 px-4 text-base font-semibold text-black disabled:opacity-40" disabled={busy} onClick={onConfirm}>仍要儲存並發布</button>
      </div>
    </div>
  </div>
}
