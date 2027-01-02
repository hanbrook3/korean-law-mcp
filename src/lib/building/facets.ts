/**
 * 쟁점 안에서 물음이 가리키는 갈래로 좁힌다.
 * "층수"를 물었는데 쟁점의 검색어가 '바닥면적 산정' 하나뿐이면 층수 해석례가 빠지고, "연면적"이 든 이행강제금 판례가 실린다(2026-12-27 실측)
 */
import { nameKey } from "../law-search.js"
import type { BuildingTopic, TopicFacet } from "./types.js"

/** 물음의 말이 든 갈래. 적힌 순서가 먼저 찾는 순서다 */
export function facetsAsked(topic: BuildingTopic, query = "", keyword = ""): TopicFacet[] {
  const asked = nameKey(`${query} ${keyword}`)
  return (topic.facets ?? []).filter(f => f.ask.some(w => asked.includes(nameKey(w))))
}

const union = (lists: ReadonlyArray<readonly string[]>): string[] => [...new Set(lists.flat())]

/** 갈래를 돌아가며 하나씩 뽑는다. 앞 갈래의 검색어가 조회 수를 다 쓰면 뒤 갈래는 찾아보지도 못한다 */
function interleave(lists: ReadonlyArray<readonly string[]>): string[] {
  const longest = Math.max(...lists.map(l => l.length))
  return [...new Set(Array.from({ length: longest }, (_, i) => lists.flatMap(l => l[i] ?? [])).flat())]
}

/** 걸린 갈래가 없으면 쟁점을 그대로 돌려준다 */
export function focusTopic(topic: BuildingTopic, query?: string, keyword?: string): BuildingTopic {
  const facets = facetsAsked(topic, query, keyword)
  if (facets.length === 0) return topic
  const search = interleave(facets.map(f => f.search)) as [string, ...string[]]
  const core = union(facets.map(f => f.core))
  const annexes = union([topic.annexes ?? [], ...facets.map(f => f.annexes ?? [])])
  return { ...topic, words: core, core, search, caseSearch: search, ...(annexes.length > 0 ? { annexes } : {}) }
}
