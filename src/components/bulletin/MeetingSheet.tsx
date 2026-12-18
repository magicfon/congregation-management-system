'use client'
import { Fragment, useEffect, useRef, useState } from 'react'
import { isCancelled, sectionColors, sectionNames, timeline, type Meeting, type MeetingItem, type Highlight } from '@/lib/midweek'
import styles from './MeetingSheet.module.css'
import { useSheetGestures } from './useSheetGestures'
import { useMemberNameCheck } from './useMemberNameCheck'
import { pairCount, useMidweekHistory } from './useMidweekHistory'
import { fieldKey, revisionTags, versionColor, type Marks, type Palette } from '@/lib/midweek-versions'
export const markColor = (value: Highlight) => value === 'yellow' ? '#ffff00' : value === 'green' ? '#00ff00' : undefined
type Editor = {
  change: (patch: Partial<Meeting>) => void
  itemChange: (index: number, patch: Partial<MeetingItem>) => void
  settings: (index: number) => void
  members: { id: string; name: string }[]
}
function TextField({ value, label, onChange, placeholder = '' }: { value: string; label: string; onChange: (value: string) => void; placeholder?: string }) {
  return <span className={styles.textField}><span aria-hidden="true">{value || placeholder}{'\u200b'}</span><textarea rows={1} aria-label={label} value={value} placeholder={placeholder} onChange={e => onChange(e.target.value.replace(/\n/g, ''))} /></span>
}
function NameField({ value, label, onChange, members }: { value: string; label: string; onChange: (value: string) => void; members: { name: string }[] }) {
  const [focused, setFocused] = useState(false)
  const check = useMemberNameCheck(members)
  return <>{check.dialog}<input aria-label={label} data-member-name list={focused ? 'meeting-members' : undefined} onFocus={() => setFocused(true)} onBlur={e => { setFocused(false); check.onBlur(e) }} className={styles.nameField} value={value} placeholder="姓名" style={{ width: `${Math.max(2, Array.from(value || '姓名').length) + (focused ? 1.8 : .05)}em` }} onChange={e => onChange(e.target.value)} /></>
}
type Dates = Record<number, string | null>
// 編排時學生與助手在其他週搭配過，就在姓名下標「近期搭配過 N 次」（ADR-0156）。只在編排畫面載入紀錄。
function PairHint({ person, assistant, date }: { person: string; assistant: string; date: string }) {
  const { entries } = useMidweekHistory()
  const count = pairCount(entries, person, assistant, date)
  return count ? <span className={styles.pairHint}>近期搭配過 {count} 次</span> : null
}
function SheetContent({ meeting, editor, marks, palette = {}, dates }: { meeting: Meeting; editor?: Editor; marks?: Marks; palette?: Palette; dates?: Dates }) {
  const background = (key: string, legacy?: Highlight) => marks ? versionColor(marks[key] || 0, palette) : markColor(legacy || '')
  const name = (value: string, key: string) => value || (marks?.[key] ? '待安排' : '')
  const rows = timeline(meeting)
  const [, month, day] = meeting.date.split('-')
  const tags = dates ? revisionTags(marks, dates) : []
  return <>
      {!!tags.length && <p className={styles.revisions} aria-label="改版日期">{tags.map(tag => <span key={tag.number} style={{ background: versionColor(tag.number, palette) }}>{Number(tag.date.slice(5, 7))}/{Number(tag.date.slice(8, 10))}更新</span>)}</p>}
      {editor && <datalist id="meeting-members">{editor.members.map(m => <option key={m.id} value={m.name} />)}</datalist>}
      {meeting.note && <p className={styles.note}><span style={{ background: background('note', meeting.noteHighlight) }}>{editor ? <TextField value={meeting.note} label="更新標示" onChange={note => editor.change({ note })} /> : meeting.note}</span></p>}
      <h2 className={styles.heading}><span style={{ background: background('date') }}>{editor ? <button type="button" className={styles.editable} aria-label="日期與整張節目表設定" onClick={() => editor.settings(-1)}>[{Number(month)}月{Number(day)}日]</button> : `[${Number(month)}月${Number(day)}日]`}</span>｜每週閱讀經文：<span style={{ background: background('reading') }}>{editor ? <TextField value={meeting.reading} label="每週閱讀經文" onChange={reading => editor.change({ reading })} /> : meeting.reading}</span></h2>
      {isCancelled(meeting) ? <div className={styles.cancelled} role="note"><p>本週無聚會</p><p><span style={{ background: background('cancelled') }}>{meeting.cancelled}</span></p></div> : <>
      <div className={styles.chair}><small>主席：</small><span>{(editor || name(meeting.chair, 'chair')) && <>[<span style={{ background: background('chair') }}>{editor ? <NameField value={meeting.chair} label="主席" members={editor.members} onChange={chair => editor.change({ chair })} /> : name(meeting.chair, 'chair')}</span>]</>}</span></div>
      {rows.map((row, index) => <Fragment key={row.id}>
        {row.section !== 'opening' && rows[index - 1]?.section !== row.section && <div className={styles.section}><h3 style={{ background: sectionColors[row.section] }}>{sectionNames[row.section]}</h3>{row.section !== 'living' && <small>第一班</small>}</div>}
        <div className={styles.row} data-meeting-row={row.id}>
          <time><span style={{ background: background(fieldKey(row.id, 'at'), row.timeHighlight) }}>{editor ? <button type="button" className={styles.editable} aria-label={`${index + 1} 時間設定`} onClick={() => editor.settings(index === 0 ? -1 : index)}>{row.at}</button> : row.at}</span></time>
          <div className={styles.title}><span style={{ color: sectionColors[row.section] }}>●</span><span><span style={{ background: background(fieldKey(row.id, 'title'), row.highlight) }}>{editor ? <TextField value={row.title} label={`${index + 1} 節目名稱`} onChange={title => editor.itemChange(index, { title })} /> : row.title}</span>{!row.title.startsWith('唱') && (row.minutes > 0 || editor) && <span className={styles.minutes} style={{ background: background(fieldKey(row.id, 'minutes'), row.highlight) }}>（{editor ? <input aria-label={`${index + 1} 分鐘`} className={styles.minuteField} type="number" min={0} max={180} value={row.minutes} onChange={e => editor.itemChange(index, { minutes: Number(e.target.value) })} /> : row.minutes}分鐘）</span>}</span></div>
          <div className={styles.assignee}><small>{row.role && `${row.role}：`}</small><span>
            {((editor && (row.role || (!row.title.startsWith('唱') && !/^(開場白|結語)/.test(row.title)))) || row.person || row.assistant || marks?.[fieldKey(row.id, 'person')] || marks?.[fieldKey(row.id, 'assistant')]) && <>
              [<span style={{ background: background(fieldKey(row.id, 'person'), row.personHighlight) }}>{editor ? <NameField value={row.person} label={`${index + 1} 負責人／學生`} members={editor.members} onChange={person => editor.itemChange(index, { person })} /> : name(row.person, fieldKey(row.id, 'person'))}</span>
              {(row.assistant || /助手|朗讀員/.test(row.role) || marks?.[fieldKey(row.id, 'assistant')]) && <>/<span style={{ background: background(fieldKey(row.id, 'assistant'), row.personHighlight) }}>{editor ? <NameField value={row.assistant} label={`${index + 1} 助手`} members={editor.members} onChange={assistant => editor.itemChange(index, { assistant })} /> : name(row.assistant, fieldKey(row.id, 'assistant'))}</span></>}]
              {editor && row.person.trim() && row.assistant.trim() && <PairHint person={row.person} assistant={row.assistant} date={meeting.date} />}
            </>}
          </span></div>
          {editor && <button type="button" aria-label={`${index + 1} 節目設定`} className={styles.rowSettings} onClick={() => editor.settings(index)}>⋯</button>}
        </div>
      </Fragment>)}
      </>}
  </>
}
// 列印用：固定 1200px 寬、不縮放不手勢，由列印版面整頁縮小成 A4（ADR-0132）。
export function PrintSheet({ meeting }: { meeting: Meeting }) {
  return <article className={`${styles.sheet} ${styles.printSheet}`}><SheetContent meeting={meeting} /></article>
}
export default function MeetingSheet({ meeting, editor, marks, palette = {}, dates }: { meeting: Meeting; editor?: Editor; marks?: Marks; palette?: Palette; dates?: Dates }) {
  const viewport = useRef<HTMLDivElement>(null), sheet = useRef<HTMLElement>(null)
  const [width, setWidth] = useState(1200), [height, setHeight] = useState(1400), [zoom, setZoom] = useState<number | null>(null)
  useEffect(() => {
    const observer = new ResizeObserver(() => { if (viewport.current) setWidth(viewport.current.clientWidth); if (sheet.current) setHeight(sheet.current.offsetHeight) })
    if (viewport.current) observer.observe(viewport.current)
    if (sheet.current) observer.observe(sheet.current)
    return () => observer.disconnect()
  }, [])
  const scale = zoom ?? Math.min(1, width / 1200)
  useSheetGestures(viewport, sheet, !!editor, scale, Math.min(1, width / 1200), setZoom)
  return <div>
    <div ref={viewport} className={`${styles.viewport} ${styles.gestures}`} tabIndex={0} aria-label="週中聚會節目表">
    <div style={{ width: 1200 * scale, height: height * scale, margin: 'auto', position: 'relative' }}>
    <article ref={sheet} className={styles.sheet} style={{ transform: `scale(${scale})`, transformOrigin: 'top left' }}>
      <SheetContent meeting={meeting} editor={editor} marks={marks} palette={palette} dates={dates} />
    </article></div></div>
  </div>
}
