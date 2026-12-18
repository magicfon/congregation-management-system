'use client'

import { useEffect, useState } from 'react'
import ServiceDutyIcon from './ServiceDutyIcon'
import SaveCheckDialog, { checkBeforeSave, type SaveIssue } from './ServiceSaveCheck'
import { serviceRoles, autoRoles, qualifies, conflictRoles, fillServiceVacancies, type Assignments, type FillReason, type ProgramDuties, type ServicePersonData, type ServiceRole, type ServiceWeekData } from '@/lib/service-roster'

// 管理頁一覽表：每列一週、每欄一職務，格內直接選人，多週一起儲存（ADR-0079）。
export default function ServiceRosterGrid({ weeks, people, revision, today, busy, save, openWeek, onDirtyChange }: {
  weeks: ServiceWeekData[]; people: ServicePersonData[]; revision: number; today: string; busy: boolean
  save: (body: Record<string, unknown>) => Promise<unknown>; openWeek: (startDate: string) => void; onDirtyChange: (dirty: boolean) => void
}) {
  const [drafts, setDrafts] = useState<Record<string, Assignments>>({})
  const [showPast, setShowPast] = useState(false)
  const [notice, setNotice] = useState('')
  const [reasons, setReasons] = useState<{ week: string; items: FillReason[] }[]>([])
  const [loading, setLoading] = useState(false)
  const [picking, setPicking] = useState<Set<string> | null>(null)
  const [checking, setChecking] = useState<{ issues: SaveIssue[]; unread: boolean } | null>(null)
  const [verifying, setVerifying] = useState(false)
  useEffect(() => { setDrafts({}); setNotice(''); setReasons([]); setPicking(null) }, [revision])
  const changed = weeks.filter(w => drafts[w.startDate] && !sameAssignments(drafts[w.startDate], w.assignments))
  useEffect(() => { onDirtyChange(changed.length > 0) }, [changed.length, onDirtyChange])

  const past = weeks.filter(w => w.endDate < today)
  const shown = showPast ? weeks : weeks.filter(w => w.endDate >= today)
  const current = (w: ServiceWeekData) => drafts[w.startDate] ?? w.assignments

  function choose(week: ServiceWeekData, role: ServiceRole, personId: string) {
    const person = people.find(p => p.id === personId)
    setDrafts(all => {
      const next = { ...(all[week.startDate] ?? week.assignments) }
      if (person) next[role] = { personId: person.id, name: person.name }
      else delete next[role]
      return { ...all, [week.startDate]: next }
    })
    setNotice('')
  }
  const vacancies = (w: ServiceWeekData) => autoRoles.filter(role => !current(w)[role]).length
  // 可選擇要補的週次：本週起、未停排、還有空缺的週（ADR-0155）。
  const fillable = weeks.filter(w => !w.stopped && w.endDate >= today && vacancies(w) > 0)
  // 依週次先後補空缺，前面補上的人也算進後面週次的輪替紀錄；每格附理由（ADR-0155）。
  async function autofill(selected: Set<string>) {
    setPicking(null)
    setLoading(true)
    let programs: Record<string, ProgramDuties> = {}, extra: string[] = []
    try {
      const response = await fetch('/api/service-roster/manage/programs', { cache: 'no-store' })
      if (!response.ok) throw new Error()
      const body = await response.json() as { weeks: Record<string, ProgramDuties>; notices: string[] }
      programs = body.weeks; extra = body.notices
    } catch { extra = ['週中節目與公眾演講委派讀不到，這次沒有避開有節目的人。'] }
    finally { setLoading(false) }
    const history = weeks.map(w => ({ ...w, assignments: current(w) }))
    const next = { ...drafts }
    const explained: { week: string; items: FillReason[] }[] = []
    let filled = 0
    for (const week of history) {
      if (week.stopped || week.endDate < today || !selected.has(week.startDate)) continue
      const result = fillServiceVacancies(week, people, history, programs[week.startDate])
      if (!result.filled) continue
      week.assignments = result.assignments
      next[week.startDate] = result.assignments
      filled += result.filled
      explained.push({ week: week.startDate, items: result.reasons })
    }
    setDrafts(next)
    setReasons(old => [...old.filter(w => !explained.some(e => e.week === w.week)), ...explained].sort((a, b) => a.week.localeCompare(b.week)))
    const fallback = explained.reduce((n, w) => n + w.items.filter(i => i.fallback).length, 0)
    setNotice([filled ? `已補 ${filled} 格（藍框），儲存後才發布。${fallback ? `其中 ${fallback} 格排不出更合適的人，理由以黃字標示。` : ''}` : '選的週次沒有可自動補的空缺。', ...extra].join(' '))
  }
  function store(confirmed: boolean) {
    setChecking(null)
    void save({ action: 'weeks', confirmed, weeks: changed.map(w => ({ startDate: w.startDate, note: w.note, stopped: w.stopped, assignments: drafts[w.startDate] })) }).catch(() => {})
  }
  // 按儲存先做防呆檢查，有問題跳出確認，沒問題直接存（ADR-0158）。
  async function submit() {
    setVerifying(true)
    try {
      const history = weeks.map(w => ({ ...w, assignments: current(w) }))
      const result = await checkBeforeSave(history.filter(w => changed.some(c => c.startDate === w.startDate)), people, history)
      if (result.issues.length) setChecking(result)
      else store(false)
    } finally { setVerifying(false) }
  }

  return <section aria-labelledby="roster-grid-title" className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 id="roster-grid-title" className="text-lg font-semibold">一覽表 <span className="text-base font-normal text-mc-text/60">{shown.length} 週<span className="lg:hidden"> · 可左右滑動</span></span></h2>
      <div className="flex flex-wrap gap-2">
        {past.length > 0 && <button type="button" className={button} onClick={() => setShowPast(value => !value)}>{showPast ? '隱藏過去週次' : `顯示過去 ${past.length} 週`}</button>}
        <button type="button" className={button} disabled={busy || loading} title={`本週起的${autoRoles.map(r => serviceRoles.find(role => role.id === r)!.label).join('、')}空缺`} onClick={() => setPicking(picking ? null : new Set(fillable.map(w => w.startDate)))}>{loading ? '讀取委派中…' : '自動補空缺'}</button>
      </div>
    </div>
    {picking && <div className="rounded-xl border border-blue-400/40 bg-mc-card p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-base font-semibold">選擇要自動補的週次</p>
        <div className="flex gap-2 text-sm">
          <button type="button" className="underline underline-offset-4" onClick={() => setPicking(new Set(fillable.map(w => w.startDate)))}>全選</button>
          <button type="button" className="underline underline-offset-4" onClick={() => setPicking(new Set())}>全不選</button>
        </div>
      </div>
      {fillable.length ? <ul className="mt-2 flex flex-wrap gap-2">{fillable.map(w => <li key={w.startDate}>
        <label className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 text-base ${picking.has(w.startDate) ? 'border-blue-400 bg-blue-500/10' : 'border-white/10'}`}>
          <input type="checkbox" checked={picking.has(w.startDate)} onChange={event => { const next = new Set(picking); if (event.target.checked) next.add(w.startDate); else next.delete(w.startDate); setPicking(next) }} />
          <span>{w.startDate.slice(5).replace('-', '/')}{w.startDate <= today ? ' 本週' : ''}</span>
          <span className="text-sm text-mc-text/60">缺 {vacancies(w)} 格</span>
        </label>
      </li>)}</ul> : <p className="mt-2 text-base text-mc-text/70">本週起沒有可自動補的空缺。</p>}
      <div className="mt-3 flex gap-2">
        <button type="button" className="min-h-12 rounded-lg bg-blue-500 px-4 text-base text-white disabled:opacity-40" disabled={busy || loading || picking.size === 0} onClick={() => { void autofill(picking) }}>補選取的 {picking.size} 週</button>
        <button type="button" className={button} onClick={() => setPicking(null)}>取消</button>
      </div>
    </div>}
    {notice && <p role="status" className="text-base text-blue-300">{notice}</p>}
    {reasons.length > 0 && <details open className="rounded-xl border border-white/10 bg-mc-card p-3">
      <summary className="cursor-pointer text-base font-semibold">自動安排理由</summary>
      <p className="mt-1 text-sm text-mc-text/60">優先順序：同週沒有週中節目或公眾演講委派 → 上週沒做過同類 → 兩週前沒做過同類 → 近 12 週做得越少越先排；有多種資格的人優先排人少的職務。</p>
      <ul className="mt-2 space-y-2">{reasons.map(w => <li key={w.week}>
        <p className="text-sm font-semibold">{w.week.slice(5).replace('-', '/')} 週</p>
        <ul className="ml-3 space-y-0.5 text-sm">{w.items.map(item => <li key={item.role} className={item.fallback ? 'text-amber-200' : 'text-mc-text/80'}>
          {item.fallback ? '⚠ ' : ''}{serviceRoles.find(r => r.id === item.role)!.label}：<strong>{item.name}</strong>（{item.reason}）
        </li>)}</ul>
      </li>)}</ul>
    </details>}
    <div role="region" aria-label="服務安排一覽表" tabIndex={0} className="max-h-[70vh] max-w-full overflow-auto rounded-xl border border-white/10">
      <table className="w-full border-separate border-spacing-0 text-left">
        <caption className="sr-only">每列一週、每欄一項工作，選單可直接改人選</caption>
        <thead>
          <tr>
            <th scope="col" className="sticky left-0 top-0 z-30 min-w-24 lg:min-w-20 border-b border-r border-white/10 bg-mc-card px-2 py-2 text-base">週次</th>
            {serviceRoles.map(role => <th key={role.id} scope="col" data-roster-group={role.group} className="sticky top-0 z-20 min-w-32 border-b border-r border-white/10 bg-mc-card p-1.5 last:border-r-0 lg:min-w-24 lg:p-1">
              <span className="roster-duty-title flex items-center gap-1 whitespace-nowrap rounded px-1.5 py-1 text-base font-bold lg:px-1"><ServiceDutyIcon role={role.id} /><span>{role.label}</span></span>
            </th>)}
          </tr>
        </thead>
        <tbody>{shown.map((week, index) => {
          const assignments = current(week)
          const conflicts = conflictRoles(assignments)
          const thisWeek = week.startDate <= today && week.endDate >= today
          const usedBy = new Map(Object.entries(assignments).filter(([role]) => role !== 'backup').map(([role, a]) => [a!.personId, role as ServiceRole]))
          // 隔週交替底色，方便橫向對照同一週（ADR-0144）。
          return <tr key={week.startDate} className={`group ${index % 2 ? 'roster-band' : ''} ${week.endDate < today ? 'opacity-70' : ''}`}>
            <th scope="row" className={`sticky left-0 z-10 border-b border-r border-white/10 px-2 py-1.5 align-middle text-base font-semibold ${thisWeek ? 'bg-mc-accent' : 'bg-mc-card'}`}>
              <button type="button" title="開啟單週編輯（停排、備註）" className="text-left underline-offset-4 hover:underline" onClick={() => openWeek(week.startDate)}>
                <span className="block text-xs font-normal text-mc-text/60">{week.startDate.slice(0, 4)}{thisWeek ? ' · 本週' : ''}</span>
                <time dateTime={week.startDate}>{week.startDate.slice(5).replace('-', '/')}</time>
              </button>
            </th>
            {week.stopped ? <td colSpan={serviceRoles.length} className="border-b border-white/10 bg-mc-card px-3 py-2 text-base text-mc-text/70">停排{week.note ? `：${week.note}` : ''}</td> : serviceRoles.map(role => {
              const assigned = assignments[role.id]
              const eligible = people.filter(p => p.enabled && qualifies(p, role.id, people))
              const edited = (assigned?.personId ?? '') !== (week.assignments[role.id]?.personId ?? '')
              const why = edited ? reasons.find(r => r.week === week.startDate)?.items.find(r => r.role === role.id && r.personId === assigned?.personId) : undefined
              const warn = conflicts.has(role.id) || Boolean(assigned && !eligible.some(p => p.id === assigned.personId)) || Boolean(why?.fallback)
              return <td key={role.id} className="border-b border-r border-white/10 bg-mc-card p-1 last:border-r-0">
                <select aria-label={`${week.startDate} ${role.label}`} title={why ? `${why.name}：${why.reason}` : undefined} disabled={busy} value={assigned?.personId ?? ''} onChange={event => choose(week, role.id, event.target.value)}
                  className={`min-h-11 w-full rounded-md border px-1.5 text-base ${warn ? 'border-amber-300 text-amber-200' : edited ? 'border-blue-400 ring-1 ring-blue-400' : 'border-white/10'} ${assigned ? '' : 'text-mc-text/50'}`}>
                  <option value="">—</option>
                  {assigned && !eligible.some(p => p.id === assigned.personId) && <option value={assigned.personId}>{assigned.name}（資格待確認）</option>}
                  {eligible.map(p => { const other = usedBy.get(p.id); return <option key={p.id} value={p.id}>{p.name}{other && other !== role.id && role.id !== 'backup' ? `（已排${serviceRoles.find(r => r.id === other)!.label}）` : ''}</option> })}
                </select>
              </td>
            })}
          </tr>
        })}</tbody>
      </table>
    </div>
    <p className="text-sm text-mc-text/60">藍框為尚未儲存的修改，黃字為兼任重複或資格待確認。點日期可設定停排與備註。週中主席、週中朗讀、守望台朗讀在同步時以節目表為準自動帶入。</p>
    {changed.length > 0 && <div className="sticky bottom-3 z-40 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-400/40 bg-mc-card p-3 shadow-lg">
      <span className="text-base">{changed.length} 週有修改，尚未發布</span>
      <div className="flex gap-2">
        <button type="button" className={button} disabled={busy} onClick={() => { setDrafts({}); setNotice(''); setReasons([]) }}>捨棄</button>
        <button type="button" className="min-h-12 rounded-lg bg-blue-500 px-4 text-base text-white disabled:opacity-40" disabled={busy || verifying} onClick={() => void submit()}>{busy ? '處理中…' : verifying ? '檢查中…' : '儲存並發布'}</button>
      </div>
    </div>}
    {checking && <SaveCheckDialog issues={checking.issues} unread={checking.unread} busy={busy} onBack={() => setChecking(null)} onConfirm={() => store(true)} />}
  </section>
}

const button = 'min-h-12 rounded-lg border border-white/10 px-3 text-base hover:bg-mc-accent disabled:opacity-40'
function sameAssignments(a: Assignments, b: Assignments) {
  return serviceRoles.every(role => (a[role.id]?.personId ?? '') === (b[role.id]?.personId ?? ''))
}
