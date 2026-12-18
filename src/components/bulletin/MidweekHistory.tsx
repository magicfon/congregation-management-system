'use client'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { HistoryEntry } from '@/lib/midweek-history'

const short = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())

// 委派紀錄查詢欄（固定在畫面右下角，捲到哪一週都看得到）：輸入姓名，或點節目表上的姓名欄自動切換，列出此人的週中委派與搭檔（ADR-0156）。
export default function MidweekHistory({ members }: { members: { id: string; name: string }[] }) {
  const [entries, setEntries] = useState<HistoryEntry[] | null>(null), [error, setError] = useState('')
  const [name, setName] = useState('')
  const fetchedAt = useRef(0)
  const load = useCallback(() => {
    if (Date.now() - fetchedAt.current < 15000) return
    fetchedAt.current = Date.now()
    fetch('/api/midweek/manage?history=1', { cache: 'no-store' }).then(async response => {
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || '讀取失敗')
      setEntries(data.entries); setError('')
    }).catch(e => { fetchedAt.current = 0; setError((e as Error).message) })
  }, [])
  useEffect(() => {
    load()
    const pick = (event: Event) => {
      const target = event.target
      if (!(target instanceof HTMLInputElement) || !target.hasAttribute('data-member-name')) return
      const value = target.value.trim()
      if (value) { setName(value); load() }
    }
    window.addEventListener('focus', load)
    document.addEventListener('focusin', pick); document.addEventListener('change', pick)
    return () => { window.removeEventListener('focus', load); document.removeEventListener('focusin', pick); document.removeEventListener('change', pick) }
  }, [load])
  const mine = useMemo(() => entries?.filter(entry => entry.name === name.trim()) ?? [], [entries, name])
  const now = today()
  const past = mine.filter(entry => entry.date < now), upcoming = mine.filter(entry => entry.date >= now)
  const partners = useMemo(() => {
    const map = new Map<string, { count: number; last: string }>()
    for (const entry of mine) if (entry.partner) {
      const current = map.get(entry.partner)
      map.set(entry.partner, { count: (current?.count ?? 0) + 1, last: current && current.last > entry.date ? current.last : entry.date })
    }
    return [...map].sort((a, b) => b[1].count - a[1].count || b[1].last.localeCompare(a[1].last))
  }, [mine])
  const brief = !name.trim() ? '' : !entries ? '' : mine.length ? `${name.trim()}：${mine.length} 次${past[0] ? `，上次 ${short(past[0].date)}` : ''}` : `${name.trim()}：沒有紀錄`
  return <details className="fixed inset-x-3 bottom-3 z-30 rounded-xl border border-white/15 bg-mc-bg px-4 shadow-2xl md:left-auto md:right-6 md:w-[28rem]">
    <summary className="cursor-pointer py-3 text-sm"><span className="font-semibold">委派紀錄</span>{brief && <span className="ml-2 text-mc-text/70">{brief}</span>}</summary>
    <div className="space-y-3 border-t border-white/10 py-3 max-h-[55vh] overflow-y-auto">
      <div className="flex flex-wrap items-center gap-2">
        <input aria-label="查詢姓名" list="history-members" placeholder="輸入姓名，或點節目表上的姓名" className="min-h-11 min-w-0 flex-1 rounded-lg border border-white/15 bg-mc-card px-3 text-base" value={name} onChange={e => setName(e.target.value)} />
        <datalist id="history-members">{members.map(m => <option key={m.id} value={m.name} />)}</datalist>
      </div>
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      {!entries && !error && <p className="text-sm text-mc-text/60">載入中…</p>}
      {entries && !name.trim() && <p className="text-sm text-mc-text/60">紀錄從 2026/10/16 系統開始排週中聚會起算；草稿是已儲存、尚未發布的內容。</p>}
      {entries && name.trim() && !mine.length && <p className="text-sm text-mc-text/60">找不到「{name.trim()}」的週中委派。</p>}
      {!!mine.length && <>
        <p className="text-sm">已做過 {past.length} 次{past[0] && `，上次 ${short(past[0].date)}（${past[0].title}）`}；已排 {upcoming.length} 次</p>
        {!!partners.length && <div className="text-sm"><span className="text-mc-text/70">搭配過：</span>{partners.map(([partner, info]) => <span key={partner} className={`mr-2 inline-block rounded px-2 py-0.5 ${info.count > 1 ? 'bg-amber-500/15 text-amber-300' : 'bg-white/5'}`}>{partner} ×{info.count}（最近 {short(info.last)}）</span>)}</div>}
        <table className="w-full text-left text-sm">
          <thead className="text-mc-text/60"><tr><th className="py-1 pr-3 font-normal">日期</th><th className="py-1 pr-3 font-normal">節目</th><th className="py-1 pr-3 font-normal">角色</th><th className="py-1 font-normal">搭檔</th></tr></thead>
          <tbody>{mine.map((entry, index) => <tr key={`${entry.week}-${index}`} className={`border-t border-white/5 ${entry.date >= now ? 'text-blue-300' : ''}`}>
            <td className="whitespace-nowrap py-1 pr-3">{short(entry.date)}{entry.date.slice(0, 4) !== now.slice(0, 4) && <span className="text-mc-text/50"> ’{entry.date.slice(2, 4)}</span>}{entry.draft && <span className="ml-1 rounded bg-white/10 px-1 text-xs">草稿</span>}</td>
            <td className="py-1 pr-3">{entry.title}</td><td className="whitespace-nowrap py-1 pr-3">{entry.role}</td><td className="py-1">{entry.partner || '—'}</td>
          </tr>)}</tbody>
        </table>
        {!!upcoming.length && <p className="text-xs text-mc-text/50">藍字是今天以後已排的委派。</p>}
      </>}
    </div>
  </details>
}
