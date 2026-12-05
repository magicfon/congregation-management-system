import { NextRequest, NextResponse } from 'next/server'
import { requireApiUser } from '../../../../lib/api-auth'
import { prisma } from '../../../../lib/db'
import { taipeiDate } from '../../../../lib/google-sheets'
import { MeetingError } from '../../../../lib/midweek'
import { markNoticeHanded, resendStudentNotice, studentNoticeOverview } from '../../../../lib/student-notice'

export const dynamic = 'force-dynamic'
// GET /api/admin/student-notices — 今天起已發布各週的學生通知單內容與確認狀態（ADR-0146）
export async function GET() {
  const auth = await requireApiUser(['admin'])
  if ('response' in auth) return auth.response
  try {
    return NextResponse.json({ weeks: await studentNoticeOverview(prisma, taipeiDate(new Date())) }, { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return NextResponse.json({ error: '通知單資料暫時無法讀取，請重新整理。' }, { status: 503 })
  }
}

// POST /api/admin/student-notices — 未確認的學生再發一次通知單（ADR-0151）
export async function POST(request: NextRequest) {
  const auth = await requireApiUser(['admin'])
  if ('response' in auth) return auth.response
  const body = await request.json().catch(() => null)
  if (!body || typeof body.weekId !== 'string' || typeof body.key !== 'string') return NextResponse.json({ error: '操作格式錯誤' }, { status: 400 })
  try {
    // action「handed」：需自行轉交的標記已手動轉交（ADR-0152）；預設是再發一次。
    if (body.action === 'handed') return NextResponse.json(await markNoticeHanded(prisma, body.weekId, body.key, auth.user.name || auth.user.id || '管理員'))
    return NextResponse.json(await resendStudentNotice(prisma, body.weekId, body.key))
  } catch (e) {
    if (e instanceof MeetingError) return NextResponse.json({ error: e.message }, { status: 400 })
    return NextResponse.json({ error: '發送失敗，請稍後再試' }, { status: 503 })
  }
}
