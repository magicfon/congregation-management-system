'use client'
import { useEffect, useRef, useState } from 'react'
import { cancelReasons, isCancelled, newMeeting, sectionNames, sourceChangeCount, type Meeting, type MeetingItem, type MeetingRecord, type Section, type SourceWeek } from '@/lib/midweek'
import MeetingSheet from './MeetingSheet'
import StudentNotices from './StudentNotices'
import { useMemberNameCheck } from './useMemberNameCheck'
import SourceChanges from './SourceChanges'
import { versionDatesOf, draftBaseVersionOf, draftOwnerStale, publishedVersionOf, sameContent, previewVersion, versionLabel, type MeetingVersion, type Palette } from '@/lib/midweek-versions'

export type ManagedWeek = { id: string; date: string; week?: string; reading: string; publishedAt?: string | null; changedSource?: boolean }
const field = 'w-full min-w-0 min-h-11 rounded-lg border border-white/15 bg-mc-card px-3 py-2 text-base font-normal text-mc-text'
const button = 'min-h-11 rounded-lg border border-white/15 px-4 py-2 disabled:opacity-40'
const tool = 'inline-flex min-h-10 flex-1 basis-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-white/15 px-2 text-sm sm:basis-auto sm:px-3 hover:bg-mc-accent disabled:opacity-40 sm:flex-none'
const toolOn = 'bg-mc-accent font-semibold'
const Icon = ({ d }: { d: string }) => <svg aria-hidden="true" viewBox="0 0 24 24" className="hidden h-4 w-4 shrink-0 sm:block" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
const endpoint = '/api/midweek/manage'
async function api(url: string, options?: RequestInit) {
  const response = await fetch(url, { cache: 'no-store', ...options })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || '讀取失敗')
  return data
}
// 編排頁連續多週中的一週：自己讀取、編輯、發布（ADR-0099）；每週一張卡片、深藍標題列（ADR-0113）。
// readOnly：過去週次只能閱覽，可切換版次查看但不能編輯、發布或發送通知單（ADR-0112）。
export default function MidweekWeek({ week, members, palette, onLoaded, readOnly = false }: { week: ManagedWeek; members: { id: string; name: string }[]; palette: Palette; onLoaded: (id: string) => void; readOnly?: boolean }) {
  const id = week.id
  const [source, setSource] = useState<SourceWeek | null>(null), [record, setRecord] = useState<MeetingRecord | null>(null)
  const [meeting, setMeeting] = useState<Meeting | null>(null), [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false), [loading, setLoading] = useState(true)
  const [error, setError] = useState(''), [message, setMessage] = useState('')
  const [selected, setSelected] = useState<number | null>(null)
  const [versionNumber, setVersionNumber] = useState(0)
  const [me, setMe] = useState('')
  const [comparing, setComparing] = useState(false)
  const [cancelReason, setCancelReason] = useState<string | null>(null)
  const [notices, setNotices] = useState(false)
  const versions = record?.versions || []
  const dates = record?.versionDates || {}
  const historical = versions.find(v=>v.number===versionNumber)
  // 別人儲存了草稿就只能看，發布或放棄前不能編輯（ADR-0102）。
  const lockedBy = record?.draftOwner && me && record.draftOwner.id !== me ? record.draftOwner : undefined
  const ownDraft = Boolean(record?.draftOwner && record.draftOwner.id === me)
  const editable = !historical && !lockedBy && !readOnly
  const baseVersion = record ? draftBaseVersionOf(record) : undefined
  const publishedVersion = record ? publishedVersionOf(record) : undefined
  const laterVersions = baseVersion ? versions.filter(version => version.number > baseVersion.number) : []
  const deleteNeedsPublish = Boolean(record?.published && baseVersion && publishedVersion && publishedVersion.number > baseVersion.number)
  const draftChanged = Boolean(meeting && (!baseVersion || !sameContent(meeting, baseVersion.meeting)))
  const backToBase = Boolean(!draftChanged && baseVersion && (!record?.published || publishedVersion?.number !== baseVersion.number))
  // 草稿與公開版相同時，選單顯示公開版；一改內容就變成下一版草稿（ADR-0092）。
  const showingPublished = Boolean(record?.published && publishedVersion && !draftChanged && !backToBase)
  const range = (list: MeetingVersion[]) => list.length > 1 ? `第${list[0].number}～第${list.at(-1)!.number}版` : `第${list[0]?.number}版`
  const shown = historical || (meeting ? previewVersion(meeting, baseVersion) : undefined)
  const dialog = useRef<HTMLDialogElement>(null)
  const nameCheck = useMemberNameCheck(members)
  useEffect(() => {
    if (selected !== null && dialog.current && !dialog.current.open) dialog.current.showModal()
    if (selected === null) dialog.current?.close()
  }, [selected])
  const loadedOnce = useRef(onLoaded)
  useEffect(() => {
    const controller = new AbortController()
    api(`${endpoint}?id=${id}`, { signal: controller.signal }).then(data => {
      setSource(data.source); setRecord(data.record); setMe(data.me || ''); setMeeting(data.record?.draft || newMeeting(data.source))
      // 過去週次預設顯示當時公開的版本，而不是沒發布的草稿。
      const published = readOnly && data.record?.published ? publishedVersionOf(data.record) : undefined, base = published && draftBaseVersionOf(data.record)
      if (published && !(base && base.number === published.number && sameContent(data.record.draft, published.meeting))) setVersionNumber(published.number)
    }).catch(e => { if (!controller.signal.aborted) setError(e.message) }).finally(() => { if (!controller.signal.aborted) { setLoading(false); loadedOnce.current(id) } })
    return () => controller.abort()
  }, [id, readOnly])
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  const change = (patch: Partial<Meeting>) => { setMeeting(current => current && { ...current, ...patch }); setDirty(true); setMessage('') }
  const itemChange = (index: number, patch: Partial<MeetingItem>) => change({ items: meeting!.items.map((r, i) => i === index ? { ...r, ...patch } : r) })
  async function save(action: string, override?: Meeting) {
    const target = override ?? meeting
    if (!target || busy) return
    if (action === 'restore' && (!historical || !confirm(`用第${historical.number}版的內容取代目前草稿（含尚未儲存的修改）？公布欄暫時不變，之後的版本都會保留。`))) return
    if (action === 'reset' && !confirm('以最新手冊重新建立草稿？目前草稿的人員與修改將被清除，已發布版本會保留。')) return
    if (action === 'unpublish' && !confirm('下架這週節目？公開公布欄將不再顯示。')) return
    if (action === 'discard' && !confirm(publishedVersion ? `放棄草稿，改回第${publishedVersion.number}版的內容？尚未發布的修改都會清除。` : '放棄草稿，改回手冊原稿？尚未發布的修改都會清除。')) return
    if (action === 'take-over' && (!lockedBy || !confirm(`接手${lockedBy.name}的草稿？草稿內容保留，之後由你編輯與發布。`))) return
    let deleteLaterVersions = false
    if (action === 'delete-later') {
      if (!baseVersion || !laterVersions.length) return
      if (deleteNeedsPublish) { setError(`請先發布第${baseVersion.number}版，再刪除後續版本`); return }
      if (!confirm(`刪除${range(laterVersions)}？第${baseVersion.number}版及之前的版本保留，刪除後無法復原。`)) return
      deleteLaterVersions = true
    }
    if (action === 'publish' && baseVersion && !sameContent(target, baseVersion.meeting)) {
      const later = versions.filter(version => version.number > baseVersion.number)
      if (later.length) {
        if (!confirm(`發布第${baseVersion.number + 1}版，並刪除舊的${range(later)}？刪除後無法復原。`)) return
        deleteLaterVersions = true
      }
    }
    setBusy(true); setError(''); setMessage('')
    try {
      const data = await api(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, action, revision: record?.revision || 0, deleteLaterVersions, meeting: action === 'restore' ? { number: historical!.number } : target }) })
      setRecord(data.record); setSource(data.source)
      if (!['unpublish', 'delete-later', 'take-over'].includes(action)) { setMeeting(data.record.draft); setDirty(false) }
      if (action === 'restore') { setVersionNumber(0); setSelected(null) }
      if (override) setCancelReason(null)
      setMessage(override ? (isCancelled(override) ? `已公開「本週無聚會：${override.cancelled}」` : '已恢復聚會，原本的節目已重新公開') : action === 'restore' ? `草稿已換成第${historical!.number}版。不再修改就按「${record?.published ? '改回' : ''}公開第${historical!.number}版」；修改後發布會成為第${historical!.number + 1}版` : action === 'publish' ? `已發布第${data.record.publishedVersion}版到公布欄` : action === 'unpublish' ? '已下架' : action === 'delete-later' ? `已刪除${range(laterVersions)}` : action === 'discard' ? '已放棄草稿' : action === 'take-over' ? '已接手草稿，現在由你編輯' : '草稿已儲存')
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  // 本週取消聚會：一鍵發布「無聚會：原因」，節目與人員保留，恢復聚會就回來（ADR-0131）。
  const cancelled = Boolean(meeting && isCancelled(meeting))
  function cancelWeek() {
    const reason = cancelReason?.trim()
    if (!meeting || !reason) return
    if (draftChanged && !confirm('目前草稿有尚未發布的修改，會一起保留在這週，恢復聚會時才公開。確定取消這週聚會？')) return
    save('publish', { ...meeting, cancelled: reason })
  }
  function resumeWeek() {
    if (!meeting || !confirm('恢復這週聚會？原本的節目與人員會重新公開。')) return
    const { cancelled: _cancelled, ...rest } = meeting
    save('publish', rest)
  }
  const move = (index: number, direction: number) => {
    const items = [...meeting!.items], target = index + direction
    if (target < 0 || target >= items.length) return
    ;[items[index], items[target]] = [items[target], items[index]]; change({ items })
  }
  const canNotify = Boolean(!readOnly && !historical && record?.published)
  const status = loading ? '' : record?.published && isCancelled(record.published) ? '無聚會' : record?.published ? '已發布' : versions.length ? '已下架' : '草稿'
  return <section aria-labelledby={`week-${id}`} className="min-w-0 space-y-4 overflow-hidden rounded-2xl border border-mc-text/20 bg-mc-card px-3 pb-4 shadow-md sm:px-5 sm:pb-5">
    <h2 id={`week-${id}`} className="-mx-3 flex flex-wrap items-center gap-x-3 gap-y-1 bg-blue-900 px-3 py-3 text-lg font-semibold text-white sm:-mx-5 sm:px-5 sm:text-xl">
      <span>{week.date.slice(5).replace('-', '/')}　{week.reading}</span>
      {status && <span className={`rounded-full px-2.5 py-0.5 text-sm font-semibold ${status === '無聚會' ? 'bg-red-200 text-red-900' : record?.published ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-200 text-amber-900'}`}>{status}</span>}
      {lockedBy && !readOnly && <span className="rounded-full bg-orange-200 px-2.5 py-0.5 text-sm font-semibold text-orange-900">{lockedBy.name}編輯中</span>}
    </h2>
    {error && <p role="alert" className="rounded-lg bg-red-500/10 p-3 text-red-300">{error}</p>}
    {message && <p role="status" className="text-green-300">{message}</p>}
    {loading && <p role="status">載入中…</p>}
    {meeting && <>
      <section className="space-y-3 rounded-xl border border-mc-text/15 bg-mc-accent/40 p-3 sm:p-4">
        <h3 className="text-sm font-semibold">版次紀錄</h3>
        {baseVersion && baseVersion.number !== publishedVersion?.number && <p className="text-sm text-mc-text/60">草稿來自第{baseVersion.number}版</p>}
        {!!versions.length && <select aria-label="選擇版次" className="min-h-11 w-full min-w-0 rounded-lg border border-white/15 bg-mc-card px-3 text-sm" value={versionNumber} disabled={busy || loading} onChange={e=>{setVersionNumber(Number(e.target.value));setSelected(null)}}>
          <option value={0}>{showingPublished ? `${versionLabel(publishedVersion!.number, publishedVersion!.date || dates[publishedVersion!.number], publishedVersion!.by)}（目前公開）` : `第${previewVersion(meeting, baseVersion).number}版草稿（${readOnly ? '未發布' : '編輯中'}）`}</option>
          {[...versions].reverse().filter(v => !showingPublished || v.number !== publishedVersion?.number).map(v=><option key={v.number} value={v.number}>{versionLabel(v.number,v.date || dates[v.number],v.by)}{record?.published && v.number === publishedVersion?.number ? '（目前公開）' : ''}</option>)}
        </select>}
        {editable && !!laterVersions.length && <div className="space-y-2"><button className={`${button} text-red-300`} disabled={busy || deleteNeedsPublish} onClick={() => save('delete-later')}>刪除{range(laterVersions)}</button>{deleteNeedsPublish && <p className="text-sm text-mc-text/60">公布欄還在用這些版本，請先按「改回公開第{baseVersion?.number}版」再刪除。</p>}</div>}
        {!readOnly && !historical && (source || record?.published) && <details className="text-sm"><summary className="cursor-pointer py-2 text-mc-text/70">這週的手冊與下架</summary><div className="flex flex-wrap items-center gap-3">{source && <><a className="underline" href={source.url} target="_blank" rel="noreferrer">{source.week} 週次手冊</a>{!lockedBy && <button className={button} disabled={busy} onClick={() => save('reset')}>從最新手冊重建草稿</button>}</>}{record?.published && <button className={button} disabled={busy} onClick={() => save('unpublish')}>下架這週</button>}</div></details>}
      </section>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-mc-text/15 bg-mc-accent/40 p-3 sm:p-4">
        <div className="text-sm text-mc-text/70">{readOnly ? <p>過去週次，只能閱覽{historical ? `：第${historical.number}版` : record?.published ? `：公開的第${publishedVersion?.number || 1}版` : '（未發布）'}</p> : historical ? <p>查看第{historical.number}版（只能看）</p> : lockedBy ? <p className="text-amber-300">{lockedBy.name}正在編輯草稿（{new Date(lockedBy.at).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })}儲存），發布或放棄前其他人只能看。{draftOwnerStale(lockedBy) ? '已超過24小時沒更新，可以接手。' : ''}</p> : <>
          <p>{record?.published ? `公開中：第${publishedVersion?.number || 1}版` : versions.length ? '已下架' : '尚未公開'}{backToBase && baseVersion && `・草稿是第${baseVersion.number}版`}{dirty ? '・有未儲存的修改' : draftChanged && versions.length ? '・有修改尚未發布' : ''}</p>
          {draftChanged && !!laterVersions.length && <p className="text-amber-300">發布會成為第{(baseVersion?.number || 0) + 1}版，並刪除舊的{range(laterVersions)}</p>}
        </>}</div>
        <div className="flex w-full gap-2 sm:w-auto">
          {readOnly ? null : lockedBy && !historical ? (draftOwnerStale(lockedBy) && <button className={`${button} flex-1 sm:flex-none`} disabled={busy} onClick={() => save('take-over')}>接手草稿</button>) : historical ? <><button className={`${button} flex-1 sm:flex-none`} disabled={busy} onClick={() => setVersionNumber(0)}>返回編輯</button>{!lockedBy && <button className={`${button} flex-1 sm:flex-none`} disabled={busy || loading} onClick={() => save('restore')}>用這版當草稿</button>}</> : <>{ownDraft && <button className={`${button} flex-1 text-red-300 sm:flex-none`} disabled={busy} onClick={() => save('discard')}>放棄草稿</button>}<button className={`${button} flex-1 sm:flex-none`} disabled={busy || !dirty} onClick={() => save('save')}>儲存草稿</button><button className={`${button} flex-1 bg-blue-600 font-semibold text-white sm:flex-none`} disabled={busy || (!draftChanged && !backToBase)} onClick={() => save('publish')}>{draftChanged ? `發布第${shown?.number || 1}版` : backToBase ? `${record?.published ? '改回' : ''}公開第${baseVersion!.number}版` : '已發布'}</button></>}
        </div>
      </div>
      {editable && cancelled && <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-400/40 bg-red-500/10 p-3 sm:p-4"><p className="font-semibold text-red-200">本週無聚會：{meeting.cancelled}</p><button className={`${button} w-full sm:w-auto`} disabled={busy} onClick={resumeWeek}>恢復聚會</button></div>}
      {/* 本週工具列：節目表設定、學生通知單、取消聚會收成一列小按鈕，點開才展開面板。 */}
      {(editable || canNotify) && <div className="flex gap-2">
        {editable && !cancelled && <button className={tool} disabled={busy} onClick={() => setSelected(-1)}><Icon d="M10.3 4.3a1.7 1.7 0 0 1 3.4 0l.2 1a7 7 0 0 1 1.6.9l1-.4a1.7 1.7 0 0 1 2.3 2.4l-.7.8a7 7 0 0 1 0 1.9l.7.8a1.7 1.7 0 0 1-2.3 2.4l-1-.4a7 7 0 0 1-1.6.9l-.2 1a1.7 1.7 0 0 1-3.4 0l-.2-1a7 7 0 0 1-1.6-.9l-1 .4a1.7 1.7 0 0 1-2.3-2.4l.7-.8a7 7 0 0 1 0-1.9l-.7-.8a1.7 1.7 0 0 1 2.3-2.4l1 .4a7 7 0 0 1 1.6-.9zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5" />節目表設定</button>}
        {canNotify && <button className={`${tool} ${notices ? toolOn : ''}`} aria-expanded={notices} onClick={() => { setNotices(open => !open); setCancelReason(null) }}><Icon d="M4 6h16v12H4zM4 7l8 6 8-6" />學生通知單</button>}
        {editable && !cancelled && <button className={`${tool} text-red-300 ${cancelReason !== null ? toolOn : ''}`} aria-expanded={cancelReason !== null} disabled={busy} onClick={() => { setCancelReason(reason => reason === null ? '' : null); setNotices(false) }}><Icon d="M5 5l14 14M19 5L5 19" />取消聚會</button>}
      </div>}
      {editable && !cancelled && cancelReason !== null && <div className="space-y-3 rounded-xl border border-red-400/40 bg-red-500/10 p-3 sm:p-4">
          <p className="text-sm">選擇或填寫沒有聚會的原因，公布欄會顯示「本週無聚會：原因」，節目與人員保留，之後可恢復。</p>
          <div className="flex flex-wrap gap-2">{cancelReasons.map(reason => <button key={reason} className={`${button} ${cancelReason === reason ? 'border-red-300 bg-red-500/20 font-semibold' : ''}`} aria-pressed={cancelReason === reason} disabled={busy} onClick={() => setCancelReason(reason)}>{reason}</button>)}</div>
          <label className="flex flex-col gap-2 text-sm">原因（可自填）<input className={field} maxLength={60} placeholder="例如：區域大會" value={cancelReason} onChange={e => setCancelReason(e.target.value)} /></label>
          <div className="flex gap-2"><button className={`${button} flex-1 sm:flex-none`} disabled={busy} onClick={() => setCancelReason(null)}>返回</button><button className={`${button} flex-1 bg-red-700 font-semibold text-white sm:flex-none`} disabled={busy || !cancelReason.trim()} onClick={cancelWeek}>取消聚會並公開</button></div>
        </div>}
      {canNotify && notices && <StudentNotices key={`${id}:${record?.publishedVersion}`} weekId={id} onClose={() => setNotices(false)} />}
      {editable && <>
        {nameCheck.dialog}
        {source && record && source.hash !== record.sourceHash && sourceChangeCount(record.sourceSnapshot || meeting, source) > 0 && <div className="flex flex-wrap items-center gap-3"><p className="text-sm text-amber-300">手冊已更新，現有安排已保留。</p><button className={button} onClick={() => setComparing(true)}>查看手冊更動</button></div>}
        {comparing && source && <SourceChanges snapshot={record?.sourceSnapshot} draft={meeting} source={source} onClose={() => setComparing(false)} />}
        <dialog ref={dialog} aria-label="編排設定" onCancel={() => setSelected(null)} className="m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-2xl border border-white/15 bg-mc-bg p-5 text-mc-text shadow-2xl backdrop:bg-black/60 sm:p-6"><div className="mb-5 flex items-center justify-between gap-3"><h2 className="text-lg font-semibold">{selected === -1 ? '日期與節目表設定' : '節目設定'}</h2><button className={button} onClick={() => setSelected(null)}>完成</button></div><fieldset disabled={busy} className="space-y-4 [&_label]:flex [&_label]:flex-col [&_label]:gap-2 [&_label]:text-sm [&_label]:font-medium">
          {selected === -1 && <div className="grid gap-3 sm:grid-cols-2"><label>聚會日期<input type="date" className={field} value={meeting.date} onChange={e => change({ date: e.target.value })} /></label><label>開始時間<input type="time" className={field} value={meeting.start} onChange={e => change({ start: e.target.value })} /></label><label>更新標示<input placeholder="例如：10/9 更新" className={field} value={meeting.note} onChange={e => change({ note: e.target.value })} /></label></div>}
          {meeting.items.map((item, index) => selected === index && <div key={item.id}><div className="grid gap-3 sm:grid-cols-2">
            <label className="sm:col-span-2">節目名稱<input className={field} value={item.title} onChange={e => itemChange(index, { title: e.target.value })} /></label>
            <label>分鐘<input type="number" min="0" max="180" className={field} value={item.minutes} onChange={e => itemChange(index, { minutes: Number(e.target.value) })} /></label>
            <label>講評／轉場分鐘<input type="number" min="0" max="30" className={field} value={item.counsel} onChange={e => itemChange(index, { counsel: Number(e.target.value) })} /></label>
            <label>負責人／學生<input list="meeting-members" data-member-name className={field} value={item.person} onBlur={nameCheck.onBlur} onChange={e => itemChange(index, { person: e.target.value })} /></label><label>助手<input list="meeting-members" data-member-name className={field} value={item.assistant} onBlur={nameCheck.onBlur} onChange={e => itemChange(index, { assistant: e.target.value })} /></label>
            <label>職務標籤<input className={field} value={item.role} onChange={e => itemChange(index, { role: e.target.value })} /></label>
            <label>段落<select className={field} value={item.section} onChange={e => itemChange(index, { section: e.target.value as Section })}>{Object.entries(sectionNames).map(([key, name]) => <option key={key} value={key}>{name || '開場'}</option>)}</select></label>
            <div className="flex flex-wrap gap-2 sm:col-span-2"><button className={button} disabled={index === 0} onClick={() => { move(index, -1); setSelected(index - 1) }}>上移</button><button className={button} disabled={index === meeting.items.length - 1} onClick={() => { move(index, 1); setSelected(index + 1) }}>下移</button><button className={`${button} text-red-300`} disabled={meeting.items.length === 1} onClick={() => { change({ items: meeting.items.filter((_, i) => i !== index) }); setSelected(null) }}>刪除</button></div>
          </div></div>)}
        </fieldset></dialog>
      </>}
      <fieldset disabled={busy} className="min-w-0">
        <div className="overflow-hidden rounded border border-mc-text/15"><MeetingSheet meeting={shown?.meeting || meeting} marks={shown?.marks} palette={palette} dates={versionDatesOf(versions, dates)} editor={editable && !cancelled ? { change, itemChange, settings: setSelected, members } : undefined} /></div>
        {editable && !cancelled && <button className={`${button} mt-4`} onClick={() => { change({ items: [...meeting.items, { id: crypto.randomUUID(), section: 'living', title: '新增節目', minutes: 5, counsel: 0, role: '', person: '', assistant: '', highlight: '' }] }); setSelected(meeting.items.length) }}>＋新增節目</button>}
      </fieldset>
    </>}
  </section>
}
