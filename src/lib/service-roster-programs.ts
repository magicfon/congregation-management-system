import type { PrismaClient } from '@prisma/client'
import { taipeiDate } from './google-sheets'
import { addDays, type ProgramDuties } from './service-roster'
import { isCancelled, type MeetingRecord } from './midweek'
import { datedPublicTalkRows, fetchPublicTalkRows } from './public-talk-reminder'

// 公眾演講秩序表欄位（同 ADR-0147）：講者、主席、誦讀；「守」只寫姓不比對。
const TALK_COL = { speaker: 3, chair: 4, reader: 6 } as const
const sheetName = (cell: string | undefined) => (cell ?? '').trim().replace(/[（(].*$/, '').trim()
const title = (text: string) => text.replace(/[[\]]/g, '').trim()
const mondayOf = (day: string) => addDays(day, -((new Date(`${day}T04:00:00Z`).getUTCDay() + 6) % 7))

// 自動補空缺用：本週起每週每位服務人員在週中節目、公眾演講的委派（ADR-0155）。
export async function serviceProgramDuties(db: PrismaClient, now = new Date(), loadTalkRows: () => Promise<string[][]> = fetchPublicTalkRows): Promise<{ weeks: Record<string, ProgramDuties>; notices: string[] }> {
  const monday = mondayOf(taipeiDate(now))
  const [people, members, records, talkRows] = await Promise.all([
    db.servicePerson.findMany({ select: { id: true, name: true, memberId: true } }),
    db.member.findMany({ select: { id: true, name: true } }),
    db.setting.findMany({ where: { key: { startsWith: 'midweek:record:' } } }),
    loadTalkRows().catch(() => null),
  ])
  const byName = new Map<string, Set<string>>()
  for (const person of people) {
    const names = [person.name, members.find(m => m.id === person.memberId)?.name].map(n => n?.trim()).filter(Boolean) as string[]
    for (const name of names) byName.set(name, (byName.get(name) ?? new Set()).add(person.id))
  }
  const weeks: Record<string, ProgramDuties> = {}
  const add = (date: string, name: string, duty: string) => {
    const week = mondayOf(date)
    if (week < monday) return
    for (const id of byName.get(name.trim()) ?? []) {
      const list = ((weeks[week] ??= {})[id] ??= [])
      if (!list.includes(duty)) list.push(duty)
    }
  }
  for (const row of records) {
    let record: MeetingRecord
    try { record = JSON.parse(row.value) as MeetingRecord } catch { continue }
    const meeting = record.published ?? record.draft
    if (!meeting?.date || isCancelled(meeting)) continue
    if (meeting.chair?.trim()) add(meeting.date, meeting.chair, '週中聚會主席')
    for (const item of meeting.items ?? []) {
      const role = item.role === '學生/助手' ? '學生' : item.role || '負責人'
      if (item.person?.trim()) add(meeting.date, item.person, `週中：${title(item.title)}（${role}）`)
      if (item.assistant?.trim()) add(meeting.date, item.assistant, `週中：${title(item.title)}（助手）`)
    }
  }
  if (talkRows) for (const row of datedPublicTalkRows(talkRows, monday)) {
    if (row.kind !== 'talk') continue
    const name = (col: number) => sheetName(row.row[col])
    if (name(TALK_COL.speaker)) add(row.date, name(TALK_COL.speaker), '公眾演講講者')
    if (name(TALK_COL.chair)) add(row.date, name(TALK_COL.chair), '週末聚會主席')
    if (name(TALK_COL.reader)) add(row.date, name(TALK_COL.reader), '守望台誦讀')
  }
  return { weeks, notices: talkRows ? [] : ['公眾演講秩序表暫時讀不到，這次沒有檢查公眾演講的委派。'] }
}

export type ProgramRosterNames = Record<string, Partial<Record<'chair' | 'reader' | 'watchtower', string>>>
// 服務安排的週中主席、週中朗讀、守望台朗讀以節目表為準（ADR-0160）：
// 週中用已發布的節目表（主席、會眾研經班朗讀），守望台朗讀用公眾演講秩序表的「誦讀」欄。
// 空字串代表節目表明示沒有（取消聚會、寫「沒有朗讀」），要清空；沒有資料的週次不在結果裡，維持原安排。
export async function programRosterNames(db: PrismaClient, now = new Date(), loadTalkRows: () => Promise<string[][]> = fetchPublicTalkRows): Promise<ProgramRosterNames> {
  const monday = mondayOf(taipeiDate(now))
  const [records, talkRows] = await Promise.all([
    db.setting.findMany({ where: { key: { startsWith: 'midweek:record:' } } }),
    loadTalkRows().catch(() => null),
  ])
  const weeks: ProgramRosterNames = {}
  for (const row of records) {
    let record: MeetingRecord
    try { record = JSON.parse(row.value) as MeetingRecord } catch { continue }
    const meeting = record.published
    if (!meeting?.date) continue
    const week = mondayOf(meeting.date)
    if (week < monday) continue
    if (isCancelled(meeting)) { weeks[week] = { ...weeks[week], chair: '', reader: '' }; continue }
    const study = (meeting.items ?? []).find(item => /研經/.test(item.title))
    const reader = (study?.assistant ?? '').trim()
    weeks[week] = { ...weeks[week], chair: (meeting.chair ?? '').trim(), ...(study ? { reader: /沒有|無/.test(reader) ? '' : reader } : {}) }
  }
  if (talkRows) for (const row of datedPublicTalkRows(talkRows, monday)) {
    if (row.kind !== 'talk') continue
    const week = mondayOf(row.date), name = sheetName(row.row[TALK_COL.reader])
    if (week < monday || !name || weeks[week]?.watchtower) continue
    weeks[week] = { ...weeks[week], watchtower: name }
  }
  return weeks
}
