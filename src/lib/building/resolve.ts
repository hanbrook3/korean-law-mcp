/**
 * 물음에 맞게 쟁점을 정한다: 갈래로 좁히고, 물음의 말에 걸리는 조문을 더하고, 용도가 다른 기준을 뺀다.
 * 근린생활시설을 물었는데 공동주택에만 걸리는 주택건설기준이 "원문 확보"로 실리면 기준을 잘못 읽는다(2026-12-27 전 쟁점 점검)
 */
import { nameKey } from "../law-search.js"
import { fixedCalls } from "./budget.js"
import { focusTopic } from "./facets.js"
import type { Leg } from "./leg.js"
import { BUILDING_LAWS, type ArticleRef, type BuildingLawKey, type BuildingTopic, type TopicExtra } from "./types.js"
import { useWords } from "./words.js"

/** 전체 한도 48 에서 해석례·판례를 여는 최소 몫과 재시도 몫을 뺀 수 */
const CAP = 43
const HOUSING_LAWS: ReadonlySet<BuildingLawKey> = new Set(["주택법", "주택영", "주택규칙", "주택기준", "주택기준규칙"])
const HOUSING_WORDS = /주택|아파트|사업계획|사용검사|주상복합|세대|입주/
const HOUSING_RULE = /주택/

/** 물음이 주택이 아닌 용도만 가리키는가. 용도를 적지 않았으면 빼지 않는다 */
export const isNotHousing = (text: string): boolean => {
  const uses = useWords(text)
  return uses.length > 0 && !uses.includes("공동주택") && !HOUSING_WORDS.test(text)
}

const articleName = ([law, jo, title]: ArticleRef): string => `${BUILDING_LAWS[law][0]} ${jo}(${title})`
const extraNames = (e: TopicExtra): string[] => [...(e.articles ?? []).map(articleName), ...(e.annexes ?? [])]

function add(topic: BuildingTopic, extra: TopicExtra): BuildingTopic {
  const have = new Set(topic.articles.map(([law, jo]) => `${law} ${jo}`))
  const articles = [...topic.articles, ...(extra.articles ?? []).filter(([law, jo]) => !have.has(`${law} ${jo}`))]
  const annexes = [...new Set([...(topic.annexes ?? []), ...(extra.annexes ?? [])])]
  return { ...topic, articles, ...(annexes.length > 0 ? { annexes } : {}) }
}

function withoutHousing(topic: BuildingTopic): { topic: BuildingTopic; dropped: string[] } {
  const isHousing = ([law]: ArticleRef) => HOUSING_LAWS.has(law)
  const articles = topic.articles.filter(a => !isHousing(a))
  if (articles.length === 0) return { topic, dropped: [] }
  const rules = (topic.adminRules ?? []).filter(r => !HOUSING_RULE.test(r.name))
  const ordinances = topic.ordinances?.filter(o => o.kind !== "주택")
  return {
    topic: {
      ...topic, articles, adminRules: rules, ...(ordinances ? { ordinances } : {}),
      articlesWhen: topic.articlesWhen?.map(w => ({ ...w, articles: w.articles?.filter(a => !isHousing(a)) })),
    },
    dropped: [
      ...topic.articles.filter(isHousing).map(articleName),
      ...(topic.adminRules ?? []).filter(r => HOUSING_RULE.test(r.name)).map(r => r.name),
      ...(topic.ordinances?.some(o => o.kind === "주택") ? ["주택 조례"] : []),
    ],
  }
}

export interface Resolved { topic: BuildingTopic; notHousing: boolean; notes: Leg[] }

export function resolveTopic(asked: BuildingTopic, query = "", keyword = "", dated = false): Resolved {
  const text = `${query} ${keyword}`
  const key = nameKey(text).toLowerCase()
  const notHousing = isNotHousing(text)
  const focused = focusTopic(asked, query, keyword)
  const gated = notHousing ? withoutHousing(focused) : { topic: focused, dropped: [] }
  const skipped: string[] = []
  let topic = gated.topic
  for (const extra of gated.topic.articlesWhen ?? []) {
    if (!extra.words.some(w => key.includes(nameKey(w).toLowerCase()))) continue
    const next = add(topic, extra)
    if (fixedCalls(next, dated) <= CAP) topic = next
    else skipped.push(...extraNames(extra))
  }
  return {
    topic: { ...topic, articlesWhen: undefined }, notHousing,
    notes: [
      ...(gated.dropped.length > 0 ? [{ title: "주택에만 걸리는 기준은 뺐다", status: "note" as const, text: `물음의 용도가 주택이 아니어서 싣지 않았다: ${gated.dropped.join(" / ")}. 같은 건축물에 주택이 있으면 물음에 '공동주택'을 넣어 다시 본다` }] : []),
      ...(skipped.length > 0 ? [{ title: "물음에 걸리지만 한 번에 열지 못한 조문", status: "check" as const, text: `조회 한도 때문에 열지 않았다. get_law_text 와 get_annexes 로 이어서 연다: ${skipped.join(" / ")}` }] : []),
    ],
  }
}
