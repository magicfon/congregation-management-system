import { NextResponse } from 'next/server'
import { requireApiUser } from '@/lib/api-auth'
import { prisma } from '@/lib/db'
import { serviceProgramDuties } from '@/lib/service-roster-programs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30
// 自動補空缺前讀取本週起的週中節目、公眾演講委派（ADR-0155）。
export async function GET() {
  const auth = await requireApiUser(['admin'])
  if ('response' in auth) return auth.response
  try { return NextResponse.json(await serviceProgramDuties(prisma), { headers: { 'Cache-Control': 'no-store' } }) }
  catch { return NextResponse.json({ error: '節目委派暫時無法讀取' }, { status: 503 }) }
}
