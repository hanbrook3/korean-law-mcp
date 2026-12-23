/** 자료 한 갈래의 조회 결과. "없음"과 "못 찾아봄"을 섞지 않는다 */
import { cutAtSafeBoundary } from "../truncate-text.js"
import type { LawApiClient } from "../api-client.js"
import type { LooseToolResponse } from "../types.js"
import { getRequestSignal, throwIfRequestCancelled } from "../session-state.js"

/** ok 원문 확보 · list 목록만 확보(본문 전) · check 받았으나 확인 필요 · empty 검색 0건 · failed 조회 실패 */
export type LegStatus = "ok" | "list" | "check" | "empty" | "failed"

export interface Leg {
  title: string
  status: LegStatus
  text: string
}

export const LEG_MARK: Record<LegStatus, string> = {
  ok: "✅ 원문 확보", list: "📄 목록 확보(본문 확인 전)", check: "⚠️ 확인필요", empty: "○ 검색 0건", failed: "❌ 조회 실패(확인필요)",
}

export interface ReviewContext {
  api: LawApiClient
  apiKey?: string
  /** 기준일 YYYYMMDD. 없으면 현행 */
  date?: string
}

/** 원문을 자르면 잘랐다고 적는다. 끝까지 있는 줄 알고 인용하면 단서·예외를 놓친다 */
export function clip(text: string, max: number, how: string): string {
  const t = text.trim()
  if (t.length <= max) return t
  return `${cutAtSafeBoundary(t, max)}\n✂️ 여기까지 ${max.toLocaleString("en-US")}자만 실었다(원문 ${t.length.toLocaleString("en-US")}자). 뒤에 단서·예외가 있을 수 있으니 전문을 연다: ${how}`
}

/** 한 갈래의 실패가 다른 갈래를 막지 않게 한다. 요청 취소는 그대로 올린다 */
export async function guard(title: string, work: () => Promise<Leg | Leg[]>): Promise<Leg[]> {
  try {
    throwIfRequestCancelled()
    const r = await work()
    return Array.isArray(r) ? r : [r]
  } catch (error) {
    if (getRequestSignal()?.aborted) throw error
    return [{ title, status: "failed", text: `사유: ${error instanceof Error ? error.message : String(error)}` }]
  }
}

export const bodyOf = (r: LooseToolResponse): string => r.content?.[0]?.text ?? ""
export const isNotFound = (text: string): boolean => text.trimStart().startsWith("[NOT_FOUND]")
