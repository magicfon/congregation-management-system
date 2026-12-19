'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import ServiceDutyIcon from './ServiceDutyIcon'
import RosterName from './RosterName'
import ServiceRosterGrid from './ServiceRosterGrid'
import SaveCheckDialog, { checkBeforeSave, type NewRule, type SaveIssue } from './ServiceSaveCheck'
import useRosterIdentity from './useRosterIdentity'
import type { SyncStatus, SyncWeek } from '@/lib/service-roster-sync-plan'
import { serviceRoles, qualifiedRoles, qualifies, assignmentConflicts, addDays, dateDay, weekLabel, type AvoidRule, avoidKindLabel, type ServicePersonData, type ServiceRole, type ServiceWeekData, type Assignments } from '@/lib/service-roster'
type Member = { id: string; name: string; gender?: string }
type Snapshot = { initialized: boolean; revision: number; weeks: ServiceWeekData[]; people?: ServicePersonData[]; members?: Member[]; rules?: AvoidRule[]; sync?: SyncStatus }
const button = 'min-h-12 rounded-lg border border-white/10 px-3 text-base hover:bg-mc-accent disabled:opacity-40'
const control = 'min-h-12 w-full rounded-lg border border-white/10 px-3 text-base'
const groups = [...new Set(serviceRoles.map(role => role.group))]


export default function ServiceRoster({ management = false }: { management?: boolean }) {
  const { personId: ownPersonId } = useRosterIdentity()
  const [data, setData] = useState<Snapshot | null>(null)
  const [admin, setAdmin] = useState(false)
  const canManage = management && admin
  const [selected, setSelected] = useState('')
  const [editing, setEditing] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [draft, setDraft] = useState<Assignments>({})
  const [note, setNote] = useState('')
  const [stopped, setStopped] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [createDate, setCreateDate] = useState('')
  const [view, setView] = useState<'grid' | 'week'>('grid')
  const [gridDirty, setGridDirty] = useState(false)
  const [checking, setChecking] = useState<{ issues: SaveIssue[]; unread: boolean } | null>(null)
  const [verifying, setVerifying] = useState(false)
  const onGridDirty = useCallback((value: boolean) => setGridDirty(value), [])
  const grid = canManage && view === 'grid'
  const today = dateDay(new Date())
  const week = data?.weeks.find(w => w.startDate === selected)
  const weekIndex = data?.weeks.findIndex(w => w.startDate === selected) ?? -1
  const currentWeek = data?.weeks.find(w => w.startDate <= today && w.endDate >= today)

  // 記住／刪除註記不動安排與編輯中的草稿，只更新註記清單（ADR-0162）。
  async function editRules(body: Record<string, unknown>) {
    const response = await fetch('/api/service-roster/manage', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const result = await response.json()
    if (!response.ok) throw new Error(result.error || '操作失敗')
    setData(current => current ? { ...current, rules: result.rules } : current)
  }
  const remember = (rules: NewRule[]) => editRules({ action: 'remember', rules })
  function accept(next: Snapshot) {
    setData(next)
    setSelected(current => next.weeks.some(w => w.startDate === current) ? current : next.weeks.find(w => w.startDate <= today && w.endDate >= today)?.startDate ?? next.weeks.find(w => w.startDate > today)?.startDate ?? next.weeks.at(-1)?.startDate ?? '')
    setCreateDate(next.weeks.length ? addDays(next.weeks.at(-1)!.startDate, 7) : today)
  }
  async function load() {
    setError(''); setBusy(true)
    try {
      const response = await fetch(management ? '/api/service-roster/manage' : '/api/service-roster', { cache: 'no-store' })
      if (!response.ok) throw new Error(management ? '管理資料暫時無法讀取，請確認管理員登入狀態' : '服務安排暫時無法讀取')
      accept(await response.json())
      if (management) setAdmin(true)
      else {
        const me = await fetch('/api/me', { cache: 'no-store' })
        setAdmin(me.ok && (await me.json()).isAdmin === true)
      }
      setEditing(false); setDirty(false)
    } catch (err) { setError(err instanceof Error ? err.message : '讀取失敗') }
    finally { setBusy(false) }
  }
  useEffect(() => { void load() }, [])
  useEffect(() => { setDraft(week?.assignments ?? {}); setNote(week?.note ?? ''); setStopped(week?.stopped ?? false); setDirty(false) }, [week])

  async function act(body: Record<string, unknown>): Promise<Record<string, unknown>> {
    if (!canManage) throw new Error('請至管理頁進行安排')
    setBusy(true); setError(''); setNotice('')
    try {
      const response = await fetch('/api/service-roster/manage', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ revision: data?.revision, ...body }) })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || '操作失敗')
      if (body.action !== 'preview') {
        accept(result); setEditing(false); setDirty(false); setGridDirty(false)
        const pending = result.sync?.errors?.length || result.sync?.conflicts?.length
        setNotice(body.action === 'sync' || body.action === 'resolve-sync' ? pending ? '同步有待確認項目，請查看下方' : '已同步 Google' : pending ? '本站已儲存並發布；Google 同步有待確認項目' : body.action === 'person' ? '資格已儲存' : body.action === 'weeks' ? `已儲存並發布 ${(body.weeks as unknown[]).length} 週` : '已儲存並發布')
      }
      return result
    } catch (err) { setError(err instanceof Error ? err.message : '操作失敗'); throw err }
    finally { setBusy(false) }
  }
  function changeView(next: 'grid' | 'week', startDate?: string) {
    if (next === view && !startDate) return
    if ((gridDirty || dirty) && !window.confirm('捨棄尚未儲存的安排？')) return
    if (startDate) setSelected(startDate)
    setView(next); setEditing(false); setDirty(false); setGridDirty(false); setNotice(''); setError('')
  }
  function changeWeek(value: string) {
    if (dirty && !window.confirm('捨棄尚未儲存的安排？')) return
    setSelected(value); setEditing(false); setNotice(''); setError('')
  }
  async function preview() {
    try {
      const result = await act({ action: 'preview', startDate: selected, assignments: draft, stopped })
      setDraft(result.assignments as Assignments); setDirty(true)
      setNotice(`已補 ${result.filled} 項，儲存後才發布。${(result.warnings as string[]).join('；')}`)
    } catch {}
  }
  function storeWeek(confirmed: boolean) {
    setChecking(null)
    void act({ action: 'week', startDate: selected, note, stopped, assignments: draft, confirmed }).catch(() => {})
  }
  // 單週儲存同樣先做防呆檢查（ADR-0158）。
  async function submitWeek() {
    if (!week || !data) return
    setVerifying(true)
    try {
      const edited = { ...week, note, stopped, assignments: draft }
      const result = await checkBeforeSave([edited], data.people ?? [], data.weeks.map(w => w.startDate === selected ? edited : w))
      if (result.issues.length) setChecking(result)
      else storeWeek(false)
    } finally { setVerifying(false) }
  }
  const warnings = canManage && week ? [
    ...assignmentConflicts(editing ? draft : week.assignments),
    ...Object.entries(editing ? draft : week.assignments).filter(([role, value]) => { const p = data?.people?.find(p => p.id === value!.personId); return !p?.enabled || !qualifies(p, role as ServiceRole, data?.people ?? []) }).map(([role, value]) => `${value!.name}的${serviceRoles.find(r => r.id === role)!.label}資格待確認`),
  ] : []

  const hasSyncIssues = Boolean(data?.sync?.errors.length || data?.sync?.conflicts.length)

  return <div className="space-y-4">
    {!management && <Link href="/bulletin/service-roster/all" className={`${button} flex items-center justify-center border-blue-400/30 bg-blue-400/10 font-semibold text-blue-300`}>所有週次・查個人安排</Link>}
    {!management && admin && <div className="flex justify-end"><Link href="/service-roster/manage" className={`${button} inline-flex items-center`}>管理安排</Link></div>}
    {error && <p role="alert" className="rounded-xl border border-white/10 p-3 text-base">{error}<button type="button" className={`${button} ml-2`} disabled={busy} onClick={() => void load()}>重新載入</button></p>}
    {notice && <p role="status" className="text-base text-blue-300">{notice}</p>}
    {canManage && hasSyncIssues && <a href="#roster-sync" className="flex min-h-11 items-center rounded-lg bg-amber-400/10 px-4 py-2 text-sm text-amber-200 underline underline-offset-4">Google 同步有待確認項目 · 查看詳情</a>}
    {!data && !error && <p role="status" className="text-base text-mc-text/60">正在載入安排…</p>}
    {data && !data.initialized && <div className="rounded-xl border border-white/10 p-4"><p className="text-base">本站輪值資料尚未匯入。</p>{canManage && <button type="button" className={`${button} mt-3`} disabled={busy} onClick={() => void act({ action: 'initialize' }).catch(() => {})}>{busy ? '匯入中…' : '首次匯入 Google 輪值資料'}</button>}</div>}
    {data?.initialized && <>
      {canManage && <div role="group" aria-label="檢視方式" className="grid grid-cols-2 gap-1 rounded-xl border border-white/10 bg-mc-card p-1">{([['grid', '一覽表'], ['week', '單週']] as const).map(([id, label]) => <button key={id} type="button" aria-pressed={view === id} className={`min-h-11 rounded-lg text-base ${view === id ? 'bg-mc-accent font-semibold' : 'text-mc-text/70 hover:bg-mc-accent/50'}`} onClick={() => changeView(id)}>{label}</button>)}</div>}
      {grid && <ServiceRosterGrid weeks={data.weeks} people={data.people ?? []} revision={data.revision} today={today} busy={busy} save={act} rules={data.rules ?? []} remember={remember} openWeek={startDate => changeView('week', startDate)} onDirtyChange={onGridDirty} />}
      {!grid && <>
      <div className="rounded-2xl border border-white/10 bg-mc-card p-3 sm:p-4">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-base font-medium text-blue-300">{week?.startDate.slice(0, 4)} · {currentWeek?.startDate === selected ? '本週安排' : '每週安排'}{dirty ? ' · 尚未儲存' : ''}</span>
          <div className="flex items-center gap-2">
            {currentWeek && currentWeek.startDate !== selected && <button type="button" className={button} disabled={busy} onClick={() => changeWeek(currentWeek.startDate)}>回本週</button>}
            {canManage && week && <button type="button" className={button} disabled={busy} onClick={() => { setDraft(week.assignments); setNote(week.note); setStopped(week.stopped); setEditing(!editing); setDirty(false); setNotice('') }}>{editing ? '取消編輯' : '安排'}</button>}
          </div>
        </div>
        <div className="grid grid-cols-[48px_minmax(0,1fr)_48px] items-center gap-2">
          <button type="button" aria-label="上一週" className={`${button} flex items-center justify-center px-0`} disabled={busy || weekIndex <= 0} onClick={() => changeWeek(data.weeks[weekIndex - 1].startDate)}><ChevronLeft aria-hidden="true" className="h-5 w-5" /></button>
          <label className="min-w-0 text-center"><span className="sr-only">查看週次</span><select aria-label="查看週次" className={`${control} !px-1 text-center font-semibold`} value={selected} disabled={busy} onChange={event => changeWeek(event.target.value)}>{data.weeks.map(w => <option key={w.startDate} value={w.startDate}>{w.startDate === selected ? '' : `${w.startDate.slice(0, 4)} · `}{w.startDate.slice(5).replace('-', '/')}～{w.endDate.slice(0, 4) !== w.startDate.slice(0, 4) ? `${w.endDate.slice(0, 4)}/` : ''}{w.endDate.slice(5).replace('-', '/')}{w.stopped ? '（停排）' : ''}</option>)}</select></label>
          <button type="button" aria-label="下一週" className={`${button} flex items-center justify-center px-0`} disabled={busy || weekIndex < 0 || weekIndex >= data.weeks.length - 1} onClick={() => changeWeek(data.weeks[weekIndex + 1].startDate)}><ChevronRight aria-hidden="true" className="h-5 w-5" /></button>
        </div>
      </div>
      {week && <>
        <h2 className="sr-only">{weekLabel(week.startDate)} 服務安排</h2>
        {editing && <fieldset disabled={busy} className="flex flex-wrap items-center gap-3 rounded-xl border border-white/10 bg-mc-card p-3"><label className="flex min-h-12 items-center gap-2 text-base"><input type="checkbox" checked={stopped} onChange={event => { setStopped(event.target.checked); setDirty(true) }} />本週停排</label><label className="min-w-0 flex-1"><span className="sr-only">備註或停排原因</span><input type="text" aria-label="備註或停排原因" className={control} maxLength={300} placeholder="備註／停排原因" value={note} onChange={event => { setNote(event.target.value); setDirty(true) }} /></label></fieldset>}
        {(editing ? stopped : week.stopped) ? <p className="rounded-xl border border-white/10 bg-mc-card p-5 text-base">本週停排{(editing ? note : week.note) ? `：${editing ? note : week.note}` : ''}</p> : <>
          {!editing && week.note && <p className="text-base text-mc-text/60">{week.note}</p>}
          <fieldset disabled={busy} className="grid items-start gap-3 md:grid-cols-2">
            {groups.map(group => <section key={group} data-roster-group={group} className="roster-group overflow-hidden rounded-xl border bg-mc-card"><h3 className="roster-group-title px-4 py-3 text-lg font-semibold">{group}</h3><dl className={editing ? 'space-y-2 p-3' : 'grid grid-cols-1 gap-x-4 gap-y-4 p-4 min-[380px]:grid-cols-2'}>{serviceRoles.filter(r => r.group === group).map(role => {
              const assigned = (editing ? draft : week.assignments)[role.id]
              const eligible = data.people?.filter(p => p.enabled && qualifies(p, role.id, data.people ?? [])) ?? []
              return <div key={role.id} className={editing ? 'grid min-h-12 grid-cols-1 items-center gap-2 sm:grid-cols-[10rem_minmax(0,1fr)]' : 'min-w-0 py-1'}><dt className={editing ? 'roster-duty-title flex w-fit max-w-full items-start gap-1.5 rounded px-1 py-1 text-lg font-bold leading-7' : 'roster-duty-title mb-2 flex w-fit max-w-full items-start gap-1.5 rounded px-1 py-1 text-xl font-bold leading-7'}><ServiceDutyIcon role={role.id} /><span>{role.label}</span></dt><dd>{editing ? <select className={control} aria-label={role.label} value={assigned?.personId ?? ''} onChange={event => { const person = data.people?.find(p => p.id === event.target.value); setDraft(current => { const next = { ...current }; if (person) next[role.id] = { personId: person.id, name: person.name }; else delete next[role.id]; return next }); setDirty(true) }}><option value="">待安排</option>{assigned && !eligible.some(p => p.id === assigned.personId) && <option value={assigned.personId}>{assigned.name}（原安排）</option>}{eligible.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select> : <RosterName assignment={assigned} ownPersonId={ownPersonId} />}</dd></div>
            })}</dl></section>)}
          </fieldset>
        </>}
        {editing && <div className="flex flex-wrap items-center gap-2"><button type="button" className={button} disabled={busy || stopped} onClick={() => void preview()}>自動補空缺</button><button type="button" className="min-h-12 rounded-lg bg-blue-500 px-4 text-base text-white disabled:opacity-40" disabled={busy || verifying || !dirty} onClick={() => void submitWeek()}>{busy ? '處理中…' : verifying ? '檢查中…' : '儲存並發布'}</button></div>}
        {checking && <SaveCheckDialog issues={checking.issues} unread={checking.unread} busy={busy} onBack={() => setChecking(null)} onConfirm={() => storeWeek(true)} remember={remember} />}
        {canManage && warnings.length > 0 && <details className="text-base text-mc-text/60"><summary className="cursor-pointer py-2">{warnings.length} 項資格／兼任提醒</summary><ul className="space-y-1 py-2">{warnings.map((warning, i) => <li key={i}>{warning}</li>)}</ul></details>}
      </>}
      </>}
      {canManage && <details id="roster-sync" key={hasSyncIssues ? "issues" : "normal"} open={hasSyncIssues} className="scroll-mt-20 rounded-xl border border-white/10 bg-mc-card p-4">
        <summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold">Google 同步 · {hasSyncIssues ? "有待確認項目" : data.sync?.lastRun ? "已檢查" : "尚無檢查紀錄"}</summary>
        <div className="space-y-3 pt-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-semibold">Google 每週安排同步</h2><button type="button" className={button} disabled={busy || editing || gridDirty} onClick={() => void act({ action: 'sync' }).catch(() => {})}>{busy ? '處理中…' : '立即同步'}</button></div>
        <p className="text-base text-mc-text/70">儲存後同步；Google 修改由排程帶回。人員資格只在本站管理。</p>
        {data.sync?.lastRun && <p className="text-base text-mc-text/70">上次檢查：{new Date(data.sync.lastRun).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei' })} · 匯入 {data.sync.pulled} 週／寫回 {data.sync.pushed} 列</p>}
        {!!data.sync?.errors.length && <ul role="alert" className="space-y-2 text-base">{data.sync.errors.map((message, i) => <li key={i}>{message}</li>)}</ul>}
        {!!data.sync?.conflicts.length && <details open><summary className="cursor-pointer text-lg font-semibold">{data.sync.conflicts.length} 週安排待確認</summary><div className="mt-3 space-y-4">{data.sync.conflicts.map(conflict => <article key={conflict.id} className="rounded-lg border border-white/10 p-3">
          <h3 className="text-lg font-semibold">{conflict.date} · {conflict.reason}</h3>
          <div className="mt-3 grid gap-3 md:grid-cols-3">{[{ label: '本站', choice: 'local', week: conflict.local }, ...conflict.remote.map(remote => ({ label: `Google ${remote.sheet}`, choice: remote.sheet, week: remote.week }))].map(version => <div key={version.choice} className="rounded-lg bg-mc-accent/20 p-3"><h4 className="font-semibold">{version.label}</h4><SyncWeekDetails week={version.week} /><button type="button" className={`${button} mt-3`} disabled={busy || editing || gridDirty || !version.week} onClick={() => void act({ action: 'resolve-sync', date: conflict.date, id: conflict.id, choice: version.choice }).catch(() => {})}>採用{version.label}</button></div>)}</div>
        </article>)}</div></details>}
        </div>
      </details>}
      {canManage && !editing && !gridDirty && <>
        <details className="rounded-xl border border-white/10 bg-mc-card p-4"><summary className="cursor-pointer text-base font-semibold">新增週次</summary><form className="mt-3 flex flex-wrap items-center gap-2" onSubmit={event => { event.preventDefault(); void act({ action: 'create', startDate: createDate, note: '', stopped: false, assignments: {} }).then(() => setSelected(createDate)).catch(() => {}) }}><label className="flex-1 text-base">週開始（星期一）<input type="date" required className={`${control} mt-2`} value={createDate} disabled={busy} onChange={event => setCreateDate(event.target.value)} /></label><button className={`${button} mt-7`} disabled={busy}>新增</button></form></details>
        <details className="rounded-xl border border-white/10 bg-mc-card p-4"><summary className="cursor-pointer text-base font-semibold">記住的註記（{data.rules?.length ?? 0}）</summary>
          <p className="mt-2 text-sm text-mc-text/60">儲存前確認時寫下的註記。自動補空缺會避開這些情況，排不出人才會違反並標黃。</p>
          {data.rules?.length ? <ul className="mt-3 divide-y divide-white/10">{data.rules.map(rule => <li key={rule.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span className="text-base"><strong>{rule.name}</strong>：{avoidKindLabel[rule.kind]}{rule.role === 'micA' || rule.role === 'micB' ? '麥克風' : serviceRoles.find(r => r.id === rule.role)!.label}<span className="block text-sm text-mc-text/60">「{rule.note}」· {rule.week.slice(5).replace('-', '/')} 週記下</span></span>
            <button type="button" className={button} onClick={() => { if (window.confirm(`刪除「${rule.note}」？`)) void editRules({ action: 'forget', id: rule.id }).catch(err => setError(err instanceof Error ? err.message : '刪除失敗')) }}>刪除</button>
          </li>)}</ul> : <p className="mt-3 text-sm text-mc-text/60">還沒有記住的註記。</p>}
        </details>
        <PersonEditor people={data.people ?? []} members={data.members ?? []} busy={busy} save={act} />
      </>}
      {canManage && <RosterStats data={data} />}
    </>}
  </div>
}

function SyncWeekDetails({ week }: { week: SyncWeek | null }) {
  if (!week) return <p className="mt-2">無此週次</p>
  return <div className="mt-2 text-base">{week.stopped ? <p>停排：{week.note}</p> : <><dl className="space-y-1">{serviceRoles.map(role => <div key={role.id}><dt className="inline text-mc-text/60">{role.label}：</dt><dd className="inline">{week.names[role.id] || '待安排'}</dd></div>)}</dl>{week.note && <p>備註：{week.note}</p>}</>}</div>
}

function PersonEditor({ people, members, busy, save }: { people: ServicePersonData[]; members: Member[]; busy: boolean; save: (body: Record<string, unknown>) => Promise<unknown> }) {
  const [id, setId] = useState('new'), [memberId, setMemberId] = useState(''), [roles, setRoles] = useState<ServiceRole[]>([])
  useEffect(() => { const person = people.find(p => p.id === id); setMemberId(person?.memberId ?? ''); setRoles(person?.roles ?? []) }, [id, people])
  const form = useRef<HTMLFormElement>(null)
  const [advanced, setAdvanced] = useState(false)
  function remove(p: ServicePersonData, role: ServiceRole) {
    if (!window.confirm(`確定移除${p.name}的${serviceRoles.find(r => r.id === role)!.label}資格？`)) return
    void save({ action: 'person', id: p.id, memberId: p.memberId, roles: p.roles.filter(r => r !== role), enabled: true }).catch(() => {})
  }
  // 總表：依職務列出有資格的人，點名字帶進下方進階設定（ADR-0075）；職務列可直接新增、移除（ADR-0080）。
  const status = (p: ServicePersonData) => p.enabled ? 0 : 1
  const rows = [...people].sort((a, b) => status(a) - status(b) || a.name.localeCompare(b.name, 'zh-TW'))
  return <details className="rounded-xl border border-white/10 bg-mc-card p-4"><summary className="cursor-pointer text-base font-semibold">人員資格</summary>
    <dl className="mt-4 divide-y divide-white/10 rounded-lg border border-white/10">{qualifiedRoles.map(role => {
      const holders = rows.filter(p => p.roles.includes(role.id))
      const ready = holders.filter(p => !status(p)).length
      return <div key={role.id} className="grid gap-2 px-3 py-3 sm:grid-cols-[12rem_minmax(0,1fr)] sm:gap-4">
        <dt className="font-semibold">{role.label}<span className={`ml-2 whitespace-nowrap text-sm font-normal tabular-nums ${ready ? 'text-mc-text/60' : 'text-amber-200'}`}>{ready} 人可安排</span></dt>
        <dd className="flex flex-wrap gap-2">{holders.length ? holders.map(p => <span key={p.id} className={`flex min-h-11 items-stretch overflow-hidden rounded-lg border ${p.id === id && advanced ? 'border-blue-300 bg-mc-accent' : 'border-white/15'} ${status(p) ? 'text-mc-text/60' : ''}`}>
          <button type="button" title="點選以進階設定" onClick={() => { setId(p.id); setAdvanced(true); requestAnimationFrame(() => form.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })) }} className="px-3 text-base hover:bg-mc-accent">{p.name}{!p.enabled && <span className="ml-1 text-xs">停用</span>}</button>
          <button type="button" disabled={busy} aria-label={`移除${p.name}的${role.label}資格`} onClick={() => remove(p, role.id)} className="border-l border-white/10 px-2.5 text-base text-mc-text/60 hover:bg-mc-accent hover:text-red-300 disabled:opacity-40">×</button>
        </span>) : <span className="py-2 text-sm text-mc-text/60">未設定資格，人人可排</span>}<AddHolder role={role.id} people={people} members={members} busy={busy} save={save} /></dd>
      </div>
    })}</dl>
    <details open={advanced} onToggle={event => setAdvanced(event.currentTarget.open)} className="mt-4 rounded-lg border border-white/10 p-3"><summary className="min-h-11 cursor-pointer py-2 text-base">進階設定：連結成員</summary>
    <form ref={form} className="mt-3 space-y-3" onSubmit={event => { event.preventDefault(); void save({ action: 'person', id: id === 'new' ? null : id, memberId, roles, enabled: true }).catch(() => {}) }}><fieldset disabled={busy} className="space-y-3">
    <label className="block text-base">人員<select className={`${control} mt-2`} value={id} onChange={event => setId(event.target.value)}><option value="new">新增成員</option>{people.map(p => <option key={p.id} value={p.id}>{p.name}{!p.enabled ? '（停用）' : ''}</option>)}</select></label>
    <label className="block text-base">連結成員<select required={id === 'new' || Boolean(people.find(p => p.id === id)?.memberId)} className={`${control} mt-2`} value={memberId} onChange={event => setMemberId(event.target.value)}><option value="">{id !== 'new' && !people.find(p => p.id === id)?.memberId ? '不連結（照名單姓名）' : '選擇啟用成員'}</option>{members.filter(m => m.gender === 'brother' || m.id === memberId).map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
    <div className="grid grid-cols-2 gap-2">{qualifiedRoles.map(role => <label key={role.id} className="flex min-h-12 items-center gap-2 text-base"><input type="checkbox" checked={roles.includes(role.id)} onChange={event => setRoles(current => event.target.checked ? [...current, role.id] : current.filter(r => r !== role.id))} />{role.label}</label>)}</div>
    <button className={button}>儲存資格</button>
  </fieldset></form></details></details>
}

// 在職務列直接加人：選成員即存檔，已在名單者沿用原資格（ADR-0080）。
function AddHolder({ role, people, members, busy, save }: { role: ServiceRole; people: ServicePersonData[]; members: Member[]; busy: boolean; save: (body: Record<string, unknown>) => Promise<unknown> }) {
  const [open, setOpen] = useState(false)
  const label = serviceRoles.find(r => r.id === role)!.label
  // 先只開放弟兄加入（ADR-0082）。
  const options = members.filter(m => m.gender === 'brother' && !people.some(p => p.memberId === m.id && p.roles.includes(role)))
  function add(memberId: string) {
    const person = people.find(p => p.memberId === memberId)
    void save({ action: 'person', id: person?.id ?? null, memberId, roles: [...(person?.roles ?? []), role], enabled: true }).then(() => setOpen(false)).catch(() => {})
  }
  if (!open) return <button type="button" disabled={busy} aria-label={`新增${label}人員`} onClick={() => setOpen(true)} className="min-h-11 rounded-lg border border-dashed border-blue-400/50 px-3 text-base text-blue-300 hover:bg-mc-accent disabled:opacity-40">＋新增</button>
  return <span className="flex items-center gap-2">
    <select autoFocus aria-label={`選擇要加入${label}的成員`} disabled={busy} value="" onChange={event => event.target.value && add(event.target.value)} className="min-h-11 min-w-0 rounded-lg border border-blue-400/50 px-2 text-base">
      <option value="">{busy ? '儲存中…' : '選擇成員'}</option>
      {options.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
      {!options.length && <option value="" disabled>沒有可加入的弟兄</option>}
    </select>
    <button type="button" disabled={busy} onClick={() => setOpen(false)} className="min-h-11 rounded-lg border border-white/10 px-3 text-base">取消</button>
  </span>
}

function RosterStats({ data }: { data: Snapshot }) {
  const people = new Map<string, { name: string; duties: { role: ServiceRole; date: string }[] }>()
  for (const p of data.people ?? []) if (p.enabled) people.set(p.id, { name: p.name, duties: [] })
  for (const week of data.weeks) if (!week.stopped) for (const [role, assignment] of Object.entries(week.assignments)) {
    if (role === 'backup') continue
    const person = people.get(assignment!.personId) ?? { name: assignment!.name, duties: [] }
    person.duties.push({ role: role as ServiceRole, date: week.startDate }); people.set(assignment!.personId, person)
  }
  return <details className="rounded-xl border border-white/10 bg-mc-card p-4"><summary className="cursor-pointer text-base font-semibold">安排統計</summary><p className="my-3 text-base text-mc-text/60">含未來安排，不代表已完成勤務；替補招待不計次。</p><div className="max-h-96 space-y-3 overflow-auto">{[...people].sort(([, a], [, b]) => a.duties.length - b.duties.length).map(([id, p]) => <div key={id} className="border-t border-white/10 pt-3"><div className="flex items-center justify-between text-base"><span className="font-medium">{p.name}</span><span>{p.duties.length} 次</span></div><div className="mt-2 flex flex-wrap gap-1">{data.weeks.filter(w => !w.stopped && p.duties.some(d => d.date === w.startDate)).map(w => <span key={w.startDate} className="rounded bg-mc-accent px-2 py-1 text-base text-mc-text/70">{w.startDate.slice(5)} {p.duties.filter(d => d.date === w.startDate).map(d => serviceRoles.find(r => r.id === d.role)!.label).join('、')}</span>)}</div></div>)}</div></details>
}
