/** 질문 문장 → 건축 쟁점 */
import { nameKey } from "../law-search.js"
import { TOPIC_ALIASES, TOPIC_EXTRAS } from "./topic-extras.js"
import { ACCESSIBILITY_TOPICS } from "./topics-accessibility.js"
import { BUILDING_TOPICS } from "./topics-building.js"
import { IMPACT_TOPICS } from "./topics-impact.js"
import { PROCEDURE_TOPICS } from "./topics-procedure.js"
import { SITE_TOPICS } from "./topics-site.js"
import type { BuildingTopic } from "./types.js"

export const ALL_TOPICS: readonly BuildingTopic[] = [...SITE_TOPICS, ...BUILDING_TOPICS, ...PROCEDURE_TOPICS, ...ACCESSIBILITY_TOPICS, ...IMPACT_TOPICS]
  .map(t => TOPIC_EXTRAS[t.id] ? { ...t, articlesWhen: TOPIC_EXTRAS[t.id] } : t)
export const TOPIC_IDS = ALL_TOPICS.map(t => t.id) as [string, ...string[]]

/** 관련도 순. 걸린 말의 글자 수를 더한다: "지하 주차장 램프"는 한 낱말만 걸린 쟁점보다 주차가 앞선다 */
export function matchTopics(query: string): BuildingTopic[] {
  const q = nameKey(query).toLowerCase()
  return ALL_TOPICS
    .map(topic => {
      const hits = [...topic.words, ...(TOPIC_ALIASES[topic.id] ?? [])].filter(w => q.includes(w))
      // "주차장"에 "주차"까지 겹쳐 세지 않는다
      const longest = hits.filter(w => !hits.some(o => o !== w && o.includes(w)))
      return { topic, score: longest.reduce((sum, w) => sum + w.length, 0) }
    })
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .map(x => x.topic)
}
