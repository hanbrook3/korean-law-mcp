/**
 * MST(공포본 번호)만 준 조회의 시점 맞추기.
 *
 * lawService target=law&MST 는 그 공포본보다 먼저 공포됐지만 아직 시행되지 않은 개정까지 합친 글을 준다.
 * 실측(2027-01-02) 건축법 시행령 MST 293829: 기본정보의 시행일은 2027-01-01 인데 제61조는 2027-04-07 시행 문구였다.
 * eflaw 에 MST 와 그 시행일을 함께 주면 그날의 문구가 온다.
 */
import { lawCache } from "./cache.js"
import { todayKst } from "./law-lineage.js"
import { formatDateDot } from "./schemas.js"
import { isHtmlPage, isBlankBody } from "./body-shape.js"

/** 시행일 판을 받지 못해 공포본 글을 그대로 쓴 응답의 표지(법령 노드 안) */
const UNMATCHED = "시행일판미확인"
const DAY = 24 * 60 * 60 * 1000

/** 공포본의 (마지막) 시행일. 공포본마다 정해져 있어 하루 둔다 */
export const knownEffectiveDate = (mst: string): string | undefined => lawCache.get<string>(`mstefyd:${mst}`) ?? undefined

/** target=law 응답에서 시행일을 읽어 기억한다. 읽지 못하면 undefined */
export function rememberEffectiveDate(mst: string, text: string): string | undefined {
  try {
    const efYd = String(JSON.parse(text)?.법령?.기본정보?.시행일자 ?? "")
    if (!/^\d{8}$/.test(efYd)) return undefined
    lawCache.set(`mstefyd:${mst}`, efYd, DAY)
    return efYd
  } catch {
    return undefined
  }
}

/** eflaw 응답에 그 시행일 판이 들어 있는지 */
export function hasVersion(text: string): boolean {
  if (isBlankBody(text) || isHtmlPage(text)) return false
  try {
    return Boolean(JSON.parse(text)?.법령)
  } catch {
    return false
  }
}

/** 공포본 글에 "시행일 판을 확인하지 못함" 표지를 단다 */
export function markUnmatched(text: string): string {
  const json = JSON.parse(text)
  json.법령[UNMATCHED] = true
  return JSON.stringify(json)
}

/** 읽는 쪽이 본문 앞에 붙일 알림 한 줄. 알릴 것이 없으면 빈 글 */
export function versionNote(lawData: any, today = todayKst()): string {
  const info = lawData?.기본정보
  const id = info?.법령ID ? ` 오늘 시행 중인 글은 lawId="${info.법령ID}" 로 조회할 것.` : ""
  if (lawData?.[UNMATCHED]) return `⚠️ 이 공포본의 시행일 당시 글을 따로 받지 못해 공포본 글을 그대로 실음. 시행 전 문구가 섞였을 수 있음.${id}\n`
  const efYd = String(info?.시행일자 ?? "")
  return /^\d{8}$/.test(efYd) && efYd > today ? `⚠️ 시행 예정 버전 (시행 ${formatDateDot(efYd)}, 조회기준일 ${today} 현재 미시행). 현재 효력 있는 조문과 다를 수 있음.${id}\n` : ""
}
