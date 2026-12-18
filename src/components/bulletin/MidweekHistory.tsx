'use client'
import { useEffect, useMemo, useState } from 'react'
import { loadMidweekHistory, useMidweekHistory } from './useMidweekHistory'

const short = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())

// 委派紀錄查詢欄（固定在畫面右下角，捲到哪一週都看得到）：輸入姓名，或點節目表上的姓名欄自動切換，列出此人的週中委派與搭檔（ADR-0156）。
export default function MidweekHistory({ members }: { members: { id: string; name: string }[] }) {
  const { entries, error } = useMidweekHistory()
  const [name, setName] = useState('')
  const load = loadMidweekHistory
  useEffect(() => {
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
  // 由上到下依離今天的天數由近到遠（不分過去或未來）。
  const distance = (date: string) => Math.abs(Date.parse(date) - Date.parse(now))
  const nearest = [...mine].sort((a, b) => distance(a.date) - distance(b.date) || a.date.localeCompare(b.date))
  const partners = useMemo(() => {
    const map = new Map<string, { count: number; last: string }>()
    for (const entry of mine) if (entry.partner) {
      const current = map.get(entry.partner)
      map.set(entry.partner, { count: (current?.count ?? 0) + 1, last: current && distance(current.last) <= distance(entry.date) ? current.last : entry.date })
    }
    return [...map].sort((a, b) => distance(a[1].last) - distance(b[1].last) || a[1].last.localeCompare(b[1].last))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mine, now])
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
        {!!partners.length && <div className="flex gap-2 text-sm"><span className="shrink-0 py-0.5 text-mc-text/70">搭配過：</span>
          <div className="grid grid-cols-[auto_auto_auto] justify-start gap-x-3 gap-y-1">{partners.map(([partner, info]) => <div key={partner} className={`col-span-3 grid grid-cols-subgrid rounded px-2 py-0.5 ${info.count > 1 ? 'bg-amber-500/15 text-amber-300' : 'bg-white/5'}`}><span>{partner}</span><span className="text-right">×{info.count}</span><span>最近 {short(info.last)}</span></div>)}</div>
        </div>}
        <table className="w-full text-left text-sm">
          <thead className="text-mc-text/60"><tr><th className="py-1 pr-3 font-normal">日期</th><th className="py-1 pr-3 font-normal">節目</th><th className="py-1 pr-3 font-normal">角色</th><th className="py-1 font-normal">搭檔</th></tr></thead>
          <tbody>{nearest.map((entry, index) => <tr key={`${entry.week}-${index}`} className={`border-t border-white/5 ${entry.date >= now ? 'text-blue-300' : ''}`}>
            <td className="whitespace-nowrap py-1 pr-3">{short(entry.date)}{entry.date.slice(0, 4) !== now.slice(0, 4) && <span className="text-mc-text/50"> ’{entry.date.slice(2, 4)}</span>}{entry.draft && <span className="ml-1 rounded bg-white/10 px-1 text-xs">草稿</span>}</td>
            <td className="py-1 pr-3">{entry.title}</td><td className="whitespace-nowrap py-1 pr-3">{entry.role}</td><td className="py-1">{entry.partner || '—'}</td>
          </tr>)}</tbody>
        </table>
        {!!upcoming.length && <p className="text-xs text-mc-text/50">藍字是今天以後已排的委派。</p>}
      </>}
    </div>
  </details>
}
