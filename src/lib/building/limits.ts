/** 계획값과 한도 견주기. 반올림이나 면적 재기가 조금만 달라져도 뒤집힐 값을 '준수'로만 적지 않는다 */

export interface LimitCheck {
  item: string
  plan: number
  limit: number
  /** max 는 "이하"(건폐율·높이), min 은 "이상"(조경·주차·이격거리) */
  rule: "max" | "min"
  unit?: string
  basis?: string
}

export type Verdict = "준수" | "재확인" | "미달" | "초과"

/** 이 비율 안으로 붙으면 재확인. 법령의 기준이 아니라 이 도구가 정한 표시 기준이다 */
export const CLOSE_RATIO = 0.001
/** 낱개로 세는 수는 딱 맞아도 뒤집히지 않는다 */
const COUNTED = /^(?:대|세대|층|개|개소|명|인|실|호|가구)$/
/** 부동소수점 찌꺼기(200.48 - 200.475 = 0.00499…)를 지운다 */
const tidyNumber = (n: number): number => Number(n.toFixed(6))

export function judgeLimit(check: LimitCheck): LimitCheck & { margin: number; verdict: Verdict } {
  const { plan, limit, rule, unit } = check
  const margin = tidyNumber(rule === "max" ? limit - plan : plan - limit)
  if (margin < 0) return { ...check, margin, verdict: rule === "max" ? "초과" : "미달" }
  const counted = COUNTED.test(unit ?? "") && Number.isInteger(plan) && Number.isInteger(limit)
  const close = margin <= Math.abs(limit) * CLOSE_RATIO
  return { ...check, margin, verdict: close && !counted ? "재확인" : "준수" }
}
