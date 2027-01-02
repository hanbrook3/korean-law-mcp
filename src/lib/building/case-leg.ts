/** 모아 둔 판례에서 쟁점과 물음에 맞는 것을 고른다. 데이터베이스가 없는 서버에서는 갈래 자체를 만들지 않는다 */
import { CASE_RULE, renderCase } from "../qna/render.js"
import { searchQna, type QnaHit } from "../qna/search.js"
import { loadCases } from "../qna/store.js"
import { guard, type Leg, type Source } from "./leg.js"
import { qnaFocus } from "./qna-focus.js"
import { ministryLabel } from "../cgm-expc-ministries.js"
import type { BuildingTopic, Ministry } from "./types.js"

const TITLE = "모아 둔 판례"
const MAX = 4
const MINISTRIES: readonly Ministry[] = ["molit", "nfa", "mohw", "me", "motie", "mois", "moe", "khs"]

export function caseLegs(topic: BuildingTopic, query: string | undefined, keyword?: string): Source[] {
  return [{
    title: TITLE,
    work: () => guard(TITLE, async () => {
      const store = await loadCases()
      if (!store) return []
      const focus = qnaFocus(topic, query, keyword)
      const picked = new Map<string, QnaHit>()
      for (const text of [query ?? "", ...(keyword ? [keyword] : []), ...(topic.caseSearch ?? topic.search)]) {
        if (picked.size >= MAX || !text.trim()) continue
        for (const hit of searchQna(store.docs, { text, focus, limit: MAX }).hits) if (picked.size < MAX) picked.set(hit.doc.rec.id, hit)
      }
      const size = `${store.docs.length.toLocaleString("en-US")}건`
      if (picked.size === 0) return { title: TITLE, status: "empty", text: `모아 둔 ${size}(${store.updated}까지 갱신)에서 이 쟁점의 말이 든 것을 찾지 못했다. 판례가 없다는 뜻이 아니다` }
      return {
        title: `${TITLE} ${size}(${store.updated}까지 갱신) 가운데 ${picked.size}건`, status: "read",
        text: [`${CASE_RULE}. 더 찾으려면 execute_tool(tool_name="search_building_qna", params={query, kind:"case"})를 부른다`, ...[...picked.values()].map(h => renderCase(h.doc.rec))].join("\n\n"),
      }
    }),
  }]
}

/** 실시간 갈래의 제목으로 모아 둔 자료의 id 앞글을 안다. 번호는 자료 종류마다 따로 매겨져 종류까지 맞아야 같은 것이다 */
function kindOf(title: string): string | undefined {
  if (title.startsWith("법원 판례")) return "prec"
  if (title.startsWith("법제처 법령해석례")) return "expc"
  return MINISTRIES.find(m => title.startsWith(`${ministryLabel(`${m}CgmExpc`)} 질의회신`))?.concat("CgmExpc")
}

/** 실시간으로 연 판례·회신과 겹치는 것을 모아 둔 쪽에서 뺀다 */
export function dropRepeated(legs: readonly Leg[]): Leg[] {
  const live = new Set(legs.filter(l => l.status === "read").flatMap(l => {
    const kind = kindOf(l.title)
    return kind ? [...l.text.matchAll(/^\[(\d+)\] /gm)].map(m => `${kind}-${m[1]}`) : []
  }))
  if (live.size === 0) return [...legs]
  return legs.flatMap(leg => {
    if (!leg.title.startsWith("모아 둔 ") || leg.status !== "read") return [leg]
    const [head, ...blocks] = leg.text.split(/\n\n(?=\[[a-zA-Z]+-[\w-]+\] )/)
    const kept = blocks.filter(b => !live.has(b.slice(1, b.indexOf("]"))))
    return kept.length === 0 ? [] : [{ ...leg, title: leg.title.replace(/\d+건$/, `${kept.length}건`), text: [head, ...kept].join("\n\n") }]
  })
}
