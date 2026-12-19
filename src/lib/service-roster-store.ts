import type { Prisma, PrismaClient } from '@prisma/client'
import { readServiceSource } from './service-roster-import'
import { addDays, effectiveEnabled, validMonday, serviceRoles, RosterError, validateAssignments, fillServiceVacancies, avoidKindLabel, type AvoidRule, type Assignments, type ServicePersonData, type ServiceWeekData } from './service-roster'
import { randomUUID } from 'crypto'
const json = (value: unknown) => value as Prisma.InputJsonValue
export class RosterConflict extends RosterError {}

export async function initializeServiceRoster(db: PrismaClient) {
  if (await db.serviceRosterState.findUnique({ where: { id: 'main' } })) return
  const source = await readServiceSource()
  await db.$transaction(async tx => {
    if (await tx.serviceRosterState.findUnique({ where: { id: 'main' } })) return
    await tx.serviceRosterState.create({ data: { id: 'main' } })
    const members = await tx.member.findMany({ where: { active: true, deletedAt: null }, select: { id: true, name: true } })
    const names = new Set([...source.qualifications.keys(), ...source.weeks.flatMap(w => Object.values(w.names))])
    const people = new Map<string, { id: string; name: string }>()
    for (const name of names) {
      const matches = members.filter(m => m.name.trim() === name)
      const match = matches.length === 1 ? matches[0] : null
      const person = await tx.servicePerson.create({ data: { name, memberId: match?.id, enabled: true, roles: source.qualifications.get(name) ?? [] } })
      people.set(name, person)
    }
    for (const week of source.weeks) {
      const assignments = Object.fromEntries(Object.entries(week.names).map(([role, name]) => [role, { personId: people.get(name)!.id, name }]))
      await tx.serviceWeek.create({ data: { startDate: week.startDate, endDate: week.endDate, note: week.note, stopped: week.stopped, assignments } })
    }
  }, { isolationLevel: 'Serializable', timeout: 30000 })
}

// 記住的註記存在 settings，一份 JSON 清單（ADR-0162）。
const RULES_KEY = 'service_roster_avoid_rules_v1'
type Db = PrismaClient | Prisma.TransactionClient
export async function readAvoidRules(db: Db): Promise<AvoidRule[]> {
  const row = await db.setting.findUnique({ where: { key: RULES_KEY } })
  try { return row ? JSON.parse(row.value) as AvoidRule[] : [] } catch { return [] }
}
export async function editAvoidRules(db: PrismaClient, body: Record<string, unknown>) {
  return db.$transaction(async tx => {
    let rules = await readAvoidRules(tx)
    if (body.action === 'forget') rules = rules.filter(rule => rule.id !== body.id)
    else {
      if (!Array.isArray(body.rules) || !body.rules.length || body.rules.length > 50) throw new RosterError('註記格式錯誤')
      const people = await tx.servicePerson.findMany({ select: { id: true, name: true } })
      for (const raw of body.rules as Record<string, unknown>[]) {
        const person = people.find(p => p.id === raw?.personId)
        const note = typeof raw?.note === 'string' ? raw.note.trim().slice(0, 200) : ''
        if (!person || !serviceRoles.some(r => r.id === raw.role) || !Object.keys(avoidKindLabel).includes(String(raw.kind)) || !note || !validMonday(raw.week)) throw new RosterError('註記格式錯誤')
        rules.push({ id: randomUUID(), personId: person.id, name: person.name, role: raw.role as AvoidRule['role'], kind: raw.kind as AvoidRule['kind'], note, week: raw.week as string, createdAt: new Date().toISOString() })
      }
    }
    await tx.setting.upsert({ where: { key: RULES_KEY }, create: { key: RULES_KEY, value: JSON.stringify(rules) }, update: { value: JSON.stringify(rules) } })
  })
}

export async function rosterSnapshot(db: PrismaClient, privateData = false) {
  return db.$transaction(async tx => {
    const state = await tx.serviceRosterState.findUnique({ where: { id: 'main' } })
    const weeks = await tx.serviceWeek.findMany({ orderBy: { startDate: 'asc' } })
    if (!privateData) return { initialized: Boolean(state), revision: state?.revision ?? 0, weeks }
    const members = await tx.member.findMany({ where: { active: true, deletedAt: null }, select: { id: true, name: true, gender: true }, orderBy: { name: 'asc' } })
    const people = await tx.servicePerson.findMany({ orderBy: { name: 'asc' } })
    return { initialized: Boolean(state), revision: state?.revision ?? 0, weeks, members, people: people.map(p => ({ ...p, enabled: effectiveEnabled() })), rules: await readAvoidRules(tx) }
  }, { isolationLevel: 'RepeatableRead' })
}

async function effectivePeople(tx: Prisma.TransactionClient): Promise<ServicePersonData[]> {
  return (await tx.servicePerson.findMany()).map(p => ({ ...p, enabled: effectiveEnabled(), roles: p.roles as ServicePersonData['roles'] }))
}
export async function editServiceRoster(db: PrismaClient, body: Record<string, unknown>) {
  if (!Number.isInteger(body.revision)) throw new RosterError('請重新載入最新安排')
  return db.$transaction(async tx => {
    const state = await tx.serviceRosterState.findUnique({ where: { id: 'main' } })
    if (!state || state.revision !== body.revision) throw new RosterConflict('安排已更新，請重新載入再編輯')
    const people = await effectivePeople(tx)
    if (body.action === 'preview') {
      const week = await tx.serviceWeek.findUnique({ where: { startDate: String(body.startDate) } })
      if (!week) throw new RosterError('找不到週次')
      const assignments = validateAssignments(body.assignments, week.assignments as Assignments, people)
      return fillServiceVacancies({ ...week, assignments, stopped: typeof body.stopped === 'boolean' ? body.stopped : week.stopped }, people, (await tx.serviceWeek.findMany()) as unknown as ServiceWeekData[], {}, await readAvoidRules(tx))
    }
    const locked = await tx.serviceRosterState.updateMany({ where: { id: 'main', revision: Number(body.revision) }, data: { revision: { increment: 1 } } })
    if (!locked.count) throw new RosterConflict('安排已更新，請重新載入再編輯')
    const saveWeek = async (week: Record<string, unknown>, create: boolean) => {
      if (!validMonday(week.startDate) || typeof week.note !== 'string' || week.note.length > 300 || typeof week.stopped !== 'boolean') throw new RosterError('請選擇星期一，並填寫有效停排資訊')
      if (week.stopped && !week.note.trim()) throw new RosterError('停排週請填原因')
      const previous = await tx.serviceWeek.findUnique({ where: { startDate: week.startDate } })
      if (create === Boolean(previous)) throw new RosterError(previous ? '這個週次已存在' : '找不到週次')
      // 管理員看過儲存前檢查並按「仍要儲存」才放寬（ADR-0158）。
      const force = body.confirmed === true
      const assignments = validateAssignments(week.assignments, (previous?.assignments ?? {}) as Assignments, people, { allowConflicts: force, allowUnqualified: force })
      const data = { startDate: week.startDate, endDate: addDays(week.startDate, 6), stopped: week.stopped, note: week.note.trim(), assignments: json(assignments) }
      if (previous) await tx.serviceWeek.update({ where: { startDate: week.startDate }, data })
      else await tx.serviceWeek.create({ data })
    }
    if (body.action === 'week' || body.action === 'create') await saveWeek(body, body.action === 'create')
    else if (body.action === 'weeks') {
      // 一覽表一次儲存多週（ADR-0079），任一週不通過則整批不寫入。
      if (!Array.isArray(body.weeks) || !body.weeks.length || body.weeks.length > 60 || body.weeks.some(week => !week || typeof week !== 'object' || Array.isArray(week))) throw new RosterError('安排格式錯誤')
      for (const week of body.weeks as Record<string, unknown>[]) {
        try { await saveWeek(week, false) }
        catch (error) { throw error instanceof RosterError && !(error instanceof RosterConflict) ? new RosterError(`${String(week.startDate).slice(5).replace('-', '/')} 那週：${error.message}`) : error }
      }
    } else if (body.action === 'person') {
      if (!Array.isArray(body.roles) || body.roles.some(role => !serviceRoles.some(r => r.id === role))) throw new RosterError('資格設定格式錯誤')
      const roles = json([...new Set(body.roles)])
      if (!body.memberId) {
        // 不連成員的人只改資格，名字沿用名單上的寫法（ADR-0081）。
        const person = typeof body.id === 'string' && body.id ? await tx.servicePerson.findUnique({ where: { id: body.id } }) : null
        if (!person || person.memberId) throw new RosterError('請選擇啟用成員')
        await tx.servicePerson.update({ where: { id: person.id }, data: { roles } })
        return { saved: true }
      }
      if (typeof body.memberId !== 'string' || typeof body.enabled !== 'boolean') throw new RosterError('資格設定格式錯誤')
      const member = await tx.member.findFirst({ where: { id: body.memberId, active: true, deletedAt: null } })
      if (!member) throw new RosterError('請選擇啟用成員')
      const bound = await tx.servicePerson.findFirst({ where: { memberId: member.id } })
      if (bound && bound.id !== body.id) throw new RosterError('這位成員已在資格名單，請編輯現有人員')
      const data = { memberId: member.id, name: member.name, enabled: body.enabled, roles }
      if (typeof body.id === 'string' && body.id) await tx.servicePerson.update({ where: { id: body.id }, data })
      else await tx.servicePerson.create({ data })
    } else throw new RosterError('未知操作')
    return { saved: true }
  }, { isolationLevel: 'Serializable', timeout: 15000 })
}
