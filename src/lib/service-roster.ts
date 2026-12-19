export const serviceRoles = [
  { id: 'host', label: '招待當值', group: '招待' }, { id: 'backup', label: '替補招待', group: '招待' }, { id: 'attendant', label: '會堂招待員', group: '招待' },
  { id: 'watchtower', label: '守望台朗讀', group: '週末聚會' },
  { id: 'micA', label: '麥克風 A', group: '麥克風' }, { id: 'micB', label: '麥克風 B', group: '麥克風' },
  { id: 'stage', label: '講台', group: '講台／音響／影音' }, { id: 'video', label: '影像', group: '講台／音響／影音' }, { id: 'audio', label: '音響', group: '講台／音響／影音' },
  { id: 'chair', label: '週中主席', group: '週中聚會' }, { id: 'reader', label: '週中朗讀', group: '週中聚會' },
] as const
export type ServiceRole = typeof serviceRoles[number]['id']
export type Assignment = { personId: string; name: string }
export type Assignments = Partial<Record<ServiceRole, Assignment>>
export type ServiceWeekData = { startDate: string; endDate: string; stopped: boolean; note: string; assignments: Assignments }
export type ServicePersonData = { id: string; name: string; memberId: string | null; enabled: boolean; roles: ServiceRole[] }
export const autoRoles: ServiceRole[] = ['micA', 'micB', 'stage', 'video', 'audio']
// 自動補空缺會排的職務：招待三項加上五項輪值（ADR-0161）。autoRoles 仍代表不能兼任其他職務的五項。
export const fillRoles: ServiceRole[] = ['host', 'backup', 'attendant', ...autoRoles]
// 守望台朗讀與週中主席／朗讀人人都能排，不用設定資格（ADR-0104）；招待三項改回可設定資格（ADR-0159）。
export const openRoles: ServiceRole[] = ['watchtower', 'chair', 'reader']
export const qualifiedRoles = serviceRoles.filter(role => !openRoles.includes(role.id))
// 名單上沒有任何人勾選的職務也不限資格（ADR-0104）。
export function qualifies(person: Pick<ServicePersonData, 'roles'>, role: ServiceRole, people: Pick<ServicePersonData, 'roles'>[]) { return openRoles.includes(role) || person.roles.includes(role) || !people.some(p => p.roles.includes(role)) }
export function roleCategory(role: ServiceRole) { return role === 'micA' || role === 'micB' ? 'mic' : role }
export function dateDay(date: Date) { return date.toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' }) }
export function addDays(day: string, days: number) { const date = new Date(`${day}T04:00:00Z`); date.setUTCDate(date.getUTCDate() + days); return dateDay(date) }
export function validMonday(day: unknown): day is string { return typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) && dateDay(new Date(`${day}T04:00:00Z`)) === day && new Date(`${day}T04:00:00Z`).getUTCDay() === 1 }
export function weekLabel(day: string) {
  const date = new Date(`${day}T04:00:00Z`)
  date.setUTCDate(date.getUTCDate() + 3)
  const year = date.getUTCFullYear()
  const week = Math.ceil(((date.getTime() - Date.UTC(year, 0, 1, 4)) / 86400000 + 1) / 7)
  return `${year} W${week}`
}
export class RosterError extends Error {}

function conflictPairs(assignments: Assignments) {
  const pairs: [ServiceRole, ServiceRole, Assignment][] = []
  const entries = Object.entries(assignments) as [ServiceRole, Assignment][]
  for (let i = 0; i < entries.length; i++) for (let j = i + 1; j < entries.length; j++) {
    const [a, pa] = entries[i], [b, pb] = entries[j]
    if (pa.personId !== pb.personId || a === 'backup' || b === 'backup') continue
    // 招待當值可以兼守望台朗讀（ADR-0157）。
    if ((a === 'host' && b === 'watchtower') || (a === 'watchtower' && b === 'host')) continue
    const mid = (role: ServiceRole) => role === 'chair' || role === 'reader'
    if (autoRoles.includes(a) || autoRoles.includes(b) || mid(a) === mid(b)) pairs.push([a, b, pa])
  }
  return pairs
}
export function assignmentConflicts(assignments: Assignments): string[] {
  return conflictPairs(assignments).map(([a, b, p]) => `${p.name}：${serviceRoles.find(r => r.id === a)!.label}與${serviceRoles.find(r => r.id === b)!.label}重複`)
}
export function conflictRoles(assignments: Assignments) {
  return new Set(conflictPairs(assignments).flatMap(([a, b]) => [a, b]))
}

// 只看資格，沒有「不可安排」：名單上的人一律可排（ADR-0105）。
export function effectiveEnabled() { return true }
// allowConflicts：Google Sheet 匯入照實收下重複（ADR-0157）；管理員看過儲存前檢查並確認後也可存（ADR-0158）。
export function validateAssignments(value: unknown, previous: Assignments, people: ServicePersonData[], { allowConflicts = false, allowUnqualified = false } = {}): Assignments {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new RosterError('安排格式錯誤')
  const result: Assignments = {}
  for (const [key, assignment] of Object.entries(value)) {
    if (!serviceRoles.some(role => role.id === key)) throw new RosterError('未知職務')
    const role = key as ServiceRole
    if (assignment === null) continue
    if (!assignment || typeof assignment !== 'object' || typeof assignment.personId !== 'string') throw new RosterError('人選格式錯誤')
    if (previous[role]?.personId === assignment.personId) { result[role] = previous[role]; continue }
    const person = people.find(p => p.id === assignment.personId)
    const label = serviceRoles.find(r => r.id === role)!.label
    if (!person || (!allowUnqualified && !qualifies(person, role, people))) throw new RosterError(`${label}人選尚未具備資格`)
    result[role] = { personId: person.id, name: person.name }
  }
  if (allowConflicts) return result
  const old = new Set(assignmentConflicts(previous))
  const conflicts = assignmentConflicts(result).filter(message => !old.has(message))
  if (conflicts.length) throw new RosterError(conflicts[0])
  return result
}

export type ProgramDuties = Record<string, string[]>
// 儲存前確認時寫下註記記住的避免情況，自動補空缺照此避開（ADR-0162）。
export type AvoidKind = 'never' | 'program' | 'lastWeek'
export type AvoidRule = { id: string; personId: string; name: string; role: ServiceRole; kind: AvoidKind; note: string; week: string; createdAt: string }
export const avoidKindLabel: Record<AvoidKind, string> = { never: '不排', program: '同週有節目時不排', lastWeek: '不連兩週排' }
export const RULE_WEIGHT = 1e7
export function matchingRules(rules: AvoidRule[], personId: string, role: ServiceRole, context: { program: boolean; lastWeek: boolean }) {
  return rules.filter(rule => rule.personId === personId && roleCategory(rule.role) === roleCategory(role) && (rule.kind === 'never' || (rule.kind === 'program' && context.program) || (rule.kind === 'lastWeek' && context.lastWeek)))
}
export type FillReason = { role: ServiceRole; personId: string; name: string; reason: string; fallback: boolean }
// 自動補空缺的優先規則，前一級比後面所有級加起來都重要；之後才看輪替負擔（ADR-0155）。
// 合格只有 2 人以下的職務改成交替優先：上週做過同類與同週有節目對調（ADR-0155 修訂）。
export const SMALL_POOL = 2
export const fillPriorities = [
  { id: 'program', label: '同週有週中節目或公眾演講委派', weight: 1e8 },
  { id: 'lastWeek', label: '上週做過同類職務', weight: 1e6 },
  { id: 'twoWeeks', label: '兩週前做過同類職務', weight: 1e4 },
] as const
const categoryLabel = (role: ServiceRole) => roleCategory(role) === 'mic' ? '麥克風' : serviceRoles.find(r => r.id === role)!.label

// Minimum-cost max matching: fill as many slots as possible, then break the fewest/lowest-priority rules.
export function fillServiceVacancies(week: ServiceWeekData, people: ServicePersonData[], history: ServiceWeekData[], programs: ProgramDuties = {}, rules: AvoidRule[] = []) {
  if (week.stopped) return { assignments: week.assignments, warnings: ['本週停排'], filled: 0, reasons: [] as FillReason[] }
  const assignments = { ...week.assignments }
  const roles = fillRoles.filter(role => !assignments[role])
  const candidates = people.filter(p => p.enabled).sort((a, b) => a.name.localeCompare(b.name, 'zh-TW'))
  // 只排有勾資格、且不會和本週已排職務重複的人；招待當值與替補招待不能同一人（ADR-0161）。
  const eligible = (person: ServicePersonData, role: ServiceRole) => person.roles.includes(role)
    && !(Object.entries(week.assignments) as [ServiceRole, Assignment][]).some(([other, a]) => a.personId === person.id && (conflictRoles({ [other]: a, [role]: a }).size > 0 || (other === 'host' && role === 'backup') || (other === 'backup' && role === 'host')))
  const before = history.filter(w => !w.stopped && w.startDate < week.startDate)
  // 人少的職務優先：有多種資格的人，每多一種比這項更少人可排的職務，加 20 分（ADR-0155 修訂）。
  const poolSize = (category: string) => people.filter(p => p.enabled && p.roles.some(r => fillRoles.includes(r) && roleCategory(r) === category)).length
  const categories = (person: ServicePersonData) => [...new Set(person.roles.filter(r => fillRoles.includes(r)).map(roleCategory))]
  const scarcer = (person: ServicePersonData, role: ServiceRole) => categories(person).filter(c => poolSize(c) < poolSize(roleCategory(role)))
  const stats = (person: ServicePersonData, role: ServiceRole) => {
    let same = 0, total = 0, last = Infinity
    for (const previous of before) {
      const distance = Math.round((Date.parse(week.startDate) - Date.parse(previous.startDate)) / 604800000)
      for (const [key, value] of Object.entries(previous.assignments) as [ServiceRole, Assignment][]) {
        if (!fillRoles.includes(key) || value.personId !== person.id) continue
        last = roleCategory(key) === roleCategory(role) ? Math.min(last, distance) : last
        // 輪替負擔只算最近 12 週（ADR-0155 修訂）。
        if (distance > 12) continue
        total++
        if (roleCategory(key) === roleCategory(role)) same++
      }
    }
    const broken = [programs[person.id]?.length ? 'program' : '', last === 1 ? 'lastWeek' : '', last === 2 ? 'twoWeeks' : ''].filter(Boolean)
    const remembered = matchingRules(rules, person.id, role, { program: broken.includes('program'), lastWeek: last === 1 })
    return { same, total, last, broken, remembered, fairness: same * 15 + total * 3 + scarcer(person, role).length * 20 }
  }
  const cost = (person: ServicePersonData, role: ServiceRole) => {
    const s = stats(person, role)
    const small = poolSize(roleCategory(role)) <= SMALL_POOL
    const weight = (rule: typeof fillPriorities[number]) => small && rule.id === 'program' ? 1e6 : small && rule.id === 'lastWeek' ? 1e8 : rule.weight
    // 記住的註記排在「同週有節目」之後、「上週做過同類」之前（ADR-0162）。
    return s.fairness + (s.remembered.length ? RULE_WEIGHT : 0) + fillPriorities.filter(rule => s.broken.includes(rule.id)).reduce((sum, rule) => sum + weight(rule), 0)
  }
  type Edge = { to: number; reverse: number; capacity: number; cost: number }
  const end = 1 + roles.length + candidates.length, graph: Edge[][] = Array.from({ length: end + 1 }, () => [])
  const add = (from: number, to: number, value: number) => {
    graph[from].push({ to, reverse: graph[to].length, capacity: 1, cost: value })
    graph[to].push({ to: from, reverse: graph[from].length - 1, capacity: 0, cost: -value })
  }
  roles.forEach((role, i) => { add(0, i + 1, 0); candidates.forEach((p, j) => { if (eligible(p, role)) add(i + 1, 1 + roles.length + j, cost(p, role)) }) })
  candidates.forEach((_, j) => add(1 + roles.length + j, end, 0))
  let filled = 0
  while (true) {
    const distance = Array(graph.length).fill(Infinity), path: [number, number][] = Array(graph.length)
    distance[0] = 0
    for (let iteration = 0; iteration < graph.length - 1; iteration++) {
      let changed = false
      graph.forEach((edges, from) => edges.forEach((edge, i) => { if (edge.capacity && distance[from] + edge.cost < distance[edge.to]) { distance[edge.to] = distance[from] + edge.cost; path[edge.to] = [from, i]; changed = true } }))
      if (!changed) break
    }
    if (!path[end]) break
    for (let to = end; to !== 0;) { const [from, i] = path[to], edge = graph[from][i]; edge.capacity--; graph[to][edge.reverse].capacity++; to = from }
    filled++
  }
  const reasons: FillReason[] = []
  roles.forEach((role, i) => {
    const selected = graph[i + 1].find(e => e.to > roles.length && e.to < end && e.capacity === 0)
    if (!selected) return
    const p = candidates[selected.to - 1 - roles.length], s = stats(p, role)
    assignments[role] = { personId: p.id, name: p.name }
    const pool = candidates.filter(c => eligible(c, role)).length
    const parts = [`${pool} 位有資格可排`]
    if (s.broken.includes('program')) parts.push(`本週有${programs[p.id].join('、')}，其他人都排不開才排`)
    if (s.remembered.length) parts.push(`違反記住的註記「${s.remembered.map(r => r.note).join('」「')}」，其他人都排不開才排`)
    if (s.broken.includes('lastWeek') || s.broken.includes('twoWeeks')) parts.push(`${s.last === 1 ? '上週' : '兩週前'}剛做過${categoryLabel(role)}，其他人都排不開才排`)
    parts.push(s.same ? `近 12 週做過${categoryLabel(role)} ${s.same} 次${s.last > 2 ? `，上次在 ${s.last} 週前` : ''}` : `近 12 週沒做過${categoryLabel(role)}`)
    parts.push(`近 12 週自動排的職務合計 ${s.total} 次`)
    const others = categories(p).filter(c => c !== roleCategory(role))
    if (others.length) {
      const less = scarcer(p, role)
      const label = (c: string) => `${c === 'mic' ? '麥克風' : serviceRoles.find(r => r.id === c)!.label}（${poolSize(c)} 人）`
      parts.push(less.length ? `也能排人更少的${less.map(label).join('、')}，本週那邊已有更合適的人` : `也有${others.map(label).join('、')}資格，${categoryLabel(role)}只有 ${poolSize(roleCategory(role))} 人可排，優先排這裡`)
    }
    reasons.push({ role, personId: p.id, name: p.name, reason: parts.join('；'), fallback: s.broken.length > 0 || s.remembered.length > 0 })
  })
  return { assignments, filled, reasons, warnings: roles.filter(role => !assignments[role]).map(role => `${serviceRoles.find(r => r.id === role)!.label}：沒有可用人選`) }
}

// 儲存前防呆檢查：兼任重複、資格不符、五項輪值同週有節目委派或上週做過同類（ADR-0158）。
// 每項帶人與職務，確認視窗可在右邊寫註記記住（ADR-0162）；兼任重複自動補空缺本來就不會排，不另記。
export type SaveCheck = { message: string; kind: 'conflict' | AvoidKind; personId?: string; name?: string; role?: ServiceRole }
export function saveChecks(week: ServiceWeekData, people: ServicePersonData[], history: ServiceWeekData[], programs: ProgramDuties = {}): SaveCheck[] {
  if (week.stopped) return []
  const label = (role: ServiceRole) => serviceRoles.find(r => r.id === role)!.label
  const entries = Object.entries(week.assignments) as [ServiceRole, Assignment][]
  const lastWeek = history.find(w => !w.stopped && w.startDate === addDays(week.startDate, -7))
  const item = (kind: AvoidKind, role: ServiceRole, a: Assignment, message: string): SaveCheck => ({ kind, role, personId: a.personId, name: a.name, message })
  return [
    ...assignmentConflicts(week.assignments).map(message => ({ kind: 'conflict' as const, message })),
    ...entries.filter(([role, a]) => { const p = people.find(p => p.id === a.personId); return !p || !qualifies(p, role, people) }).map(([role, a]) => item('never', role, a, `${a.name}沒有${label(role)}資格`)),
    ...entries.filter(([role, a]) => autoRoles.includes(role) && programs[a.personId]?.length).map(([role, a]) => item('program', role, a, `${a.name}本週有${programs[a.personId].join('、')}，又排${label(role)}`)),
    ...entries.filter(([role, a]) => autoRoles.includes(role) && Object.entries(lastWeek?.assignments ?? {}).some(([r, b]) => autoRoles.includes(r as ServiceRole) && roleCategory(r as ServiceRole) === roleCategory(role) && b!.personId === a.personId)).map(([role, a]) => item('lastWeek', role, a, `${a.name}上週也做${categoryLabel(role)}`)),
  ]
}
