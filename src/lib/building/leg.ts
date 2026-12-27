/** 자료 한 갈래의 조회 결과. "없음"과 "못 찾아봄"을 섞지 않는다 */
import { cutAtSafeBoundary } from "../truncate-text.js"
import type { LawApiClient } from "../api-client.js"
import type { LooseToolResponse } from "../types.js"
import { getRequestSignal, throwIfRequestCancelled } from "../session-state.js"

/** ok 원문 확보 · partial 원문을 받았으나 일부만 실음 · read 본문을 열어 요지 확보 · absent 끝까지 찾아봤으나 해당 조례·조문 없음 · check 받았으나 확인 필요 · empty 검색 0건 · none 찾아봤으나 쟁점에 맞는 것 없음 · note 알아 둘 것(확인할 일이 아님) · failed 조회 실패 */
export type LegStatus = "ok" | "partial" | "read" | "absent" | "check" | "empty" | "none" | "note" | "failed"

export interface Leg {
  title: string
  status: LegStatus
  text: string
}

/** 자료 한 갈래를 가져오는 일. 시간 한도에 걸리면 title 로 못 받은 자리를 적는다 */
export interface Source { title: string; work: () => Promise<Leg[]> }

export const LEG_MARK: Record<LegStatus, string> = {
  ok: "✅ 원문 확보", partial: "✂️ 원문 일부만 실음(전문 확인 필요)", read: "📄 본문 확인·요지 확보", absent: "○ 해당 조례·조문 없음(자동 확인)", check: "⚠️ 확인필요", empty: "○ 검색 0건", none: "○ 찾아봤으나 맞는 것 없음", note: "ℹ️ 참고", failed: "❌ 조회 실패(확인필요)",
}

export interface ReviewContext {
  api: LawApiClient
  apiKey?: string
  /** 기준일 YYYYMMDD. 없으면 현행 */
  date?: string
  /** 해석례·판례 본문을 더 열 수 있는 횟수. 요청 한 건의 업스트림 한도(48)를 넘기지 않게 갈래들이 나눠 쓴다 */
  reads: { left: number }
  /** 조문이 가리킨 조례 별표 파일을 더 열 수 있는 횟수 */
  annexReads: { left: number }
}

/** 잘라 실은 자료를 "원문 확보"로 적으면 빠진 기준을 없는 것으로 읽는다 */
export const markCut = (leg: Leg): Leg => leg.status === "ok" && leg.text.includes("✂️") ? { ...leg, status: "partial" } : leg

/** 전체 한도에 맞춰 긴 것부터 줄인다. 고르게 자르면 짧은 조문까지 단서를 잃는다 */
export function fitLegs(legs: readonly Leg[], budget: number): Leg[] {
  const total = legs.reduce((sum, l) => sum + l.text.length, 0)
  if (total <= budget) return [...legs]
  const sizes = legs.map(l => l.text.length).sort((a, b) => a - b)
  let left = budget
  let cap = 0
  for (let i = 0; i < sizes.length; i++) {
    cap = Math.floor(left / (sizes.length - i))
    if (sizes[i] > cap) break
    left -= sizes[i]
  }
  // 잘랐다는 안내가 붙을 자리를 남긴다
  return legs.map(l => l.text.length <= cap ? l : markCut({ ...l, text: clip(l.text, Math.max(200, cap - 160), `${l.title}을(를) 따로 조회`) }))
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
