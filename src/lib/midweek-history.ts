import { isCancelled, isPastWeek, type Meeting, type MeetingRecord } from './midweek'

// 週中委派紀錄：編排頁查某人過去與已排的委派和搭檔，避免一直排到相同組合（ADR-0156）。
export type HistoryEntry = { week: string; date: string; title: string; role: string; name: string; partner: string; draft: boolean }

function entriesOf(week: string, meeting: Meeting, draft: boolean): HistoryEntry[] {
  if (isCancelled(meeting)) return []
  const rows: HistoryEntry[] = []
  const add = (title: string, role: string, name: string, partner: string) => { if (name.trim()) rows.push({ week, date: meeting.date, title: title.replace(/^\[(.*)\]$/, '$1'), role, name: name.trim(), partner: partner.trim(), draft }) }
  add('主席', '主席', meeting.chair, '')
  for (const item of meeting.items) {
    // 職務標籤「學生/助手」「主持人/朗讀員」：斜線前是負責人那格，斜線後是助手那格。
    const [first, second] = item.role.split('/').map(part => part.trim())
    add(item.title, first || '負責人', item.person, item.assistant)
    add(item.title, second || '助手', item.assistant, item.person)
  }
  return rows
}

// 過去週次用公開版；本週起若有尚未發布的草稿就用草稿並標示，沒有則用公開版。
export function assignmentHistory(records: { week: string; record: MeetingRecord }[], today: string): HistoryEntry[] {
  const rows: HistoryEntry[] = []
  for (const { week, record } of records) {
    const { draft, published } = record
    const past = isPastWeek(draft.date, today)
    if (!past && (!published || JSON.stringify(draft) !== JSON.stringify(published))) rows.push(...entriesOf(week, draft, true))
    else if (published) rows.push(...entriesOf(week, published, false))
  }
  return rows.sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title))
}
