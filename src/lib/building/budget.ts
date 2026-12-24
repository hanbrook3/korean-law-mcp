/** 요청 한 건이 쓸 수 있는 업스트림 호출(48회)에서 본문을 더 열어 볼 몫을 셈한다 */
import type { RulePlan } from "./admin-rules.js"
import { ANNEX_REF_RE } from "./annexes.js"
import { KIND } from "./ordinance-kinds.js"
import type { BuildingTopic } from "./types.js"

/** 전체 한도 48 에서 재시도 몫을 남긴다 */
const USABLE = 45
const MIN_READS = 2
const MAX_READS = 11

/** 두 단계(시·군·구와 시·도) 지자체를 볼 때의 최대 호출 수. 해석례·판례 본문은 뺀다 */
export function fixedCalls(topic: BuildingTopic, dated: boolean): number {
  const laws = new Set(topic.articles.map(([key]) => key)).size
  const annexLaws = new Set((topic.annexes ?? []).map(a => a.match(ANNEX_REF_RE)![1])).size
  const ordinances = (topic.ordinances ?? [{ kind: "건축" as const }])
    .reduce((sum, ref) => sum + (ref.kind === "도시계획" ? 1 : 2) * (2 + (ref.annex ? 2 : 0)) + (KIND[ref.kind].dedicated ? 1 : 0), 0)
  const searches = 3 + (topic.ministries ?? ["molit"]).length
  return laws * (dated ? 3 : 2) + (topic.annexes ?? []).length * (dated ? 3 : 2) + annexLaws + ordinances + (topic.adminRules ?? []).length * 2 + Math.ceil(searches * 1.5)
}

/** 물음에 걸리는 고시를 더 여는 상한 */
const MAX_EXTRA_RULES = 3

/** 해석례·판례를 여는 최소 몫을 남기고 고시를 얼마나 더 볼 수 있는지 */
export function rulePlan(topic: BuildingTopic, dated: boolean, matched: (max: number) => number): RulePlan {
  const room = USABLE - fixedCalls(topic, dated) - MIN_READS
  const search = room >= 1
  return { search, extras: matched(Math.max(0, Math.min(MAX_EXTRA_RULES, Math.floor((room - 1) / 2)))) }
}

export const ruleCalls = (plan: RulePlan): number => plan.extras * 2 + (plan.search ? 1 : 0)

export const readBudget = (topic: BuildingTopic, dated: boolean, plan: RulePlan): number =>
  Math.max(MIN_READS, Math.min(MAX_READS, USABLE - fixedCalls(topic, dated) - ruleCalls(plan)))
