'use client'
import { useEffect, useSyncExternalStore } from 'react'
import type { HistoryEntry } from '@/lib/midweek-history'

// 委派紀錄共用一份：查詢欄與節目表的「近期搭配過」提示讀同一筆資料，最多每 15 秒讀一次（ADR-0156）。
let entries: HistoryEntry[] | null = null, error = '', fetchedAt = 0
const listeners = new Set<() => void>()
const emit = () => listeners.forEach(listener => listener())
export function loadMidweekHistory() {
  if (Date.now() - fetchedAt < 15000) return
  fetchedAt = Date.now()
  fetch('/api/midweek/manage?history=1', { cache: 'no-store' }).then(async response => {
    const data = await response.json()
    if (!response.ok) throw new Error(data.error || '讀取失敗')
    entries = data.entries; error = ''; emit()
  }).catch(e => { fetchedAt = 0; error = (e as Error).message; emit() })
}
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
let snapshot: { entries: HistoryEntry[] | null; error: string } = { entries, error }
const getSnapshot = () => (snapshot.entries === entries && snapshot.error === error ? snapshot : (snapshot = { entries, error }))
export function useMidweekHistory() {
  useEffect(() => { loadMidweekHistory() }, [])
  return useSyncExternalStore(subscribe, getSnapshot, () => snapshot)
}
// 這兩人在其他週同一個節目搭配過幾次（本週不算）。每個節目對任一方各有一筆，只算其中一方的。
export function pairCount(list: HistoryEntry[] | null, a: string, b: string, date: string) {
  const x = a.trim(), y = b.trim()
  if (!list || !x || !y) return 0
  return list.filter(entry => entry.date !== date && entry.name === x && entry.partner === y).length
}
