/** 모아 둔 질의회신(질의회신집·부처 회신)에서 쟁점과 물음에 맞는 것을 고른다. 데이터베이스가 없는 서버에서는 갈래 자체를 만들지 않는다 */
import { QNA_RULE, renderQna } from "../qna/render.js"
import { searchQna, type QnaHit } from "../qna/search.js"
import { loadQna } from "../qna/store.js"
import type { QnaTier } from "../qna/types.js"
import { guard, type Source } from "./leg.js"
import { qnaFocus } from "./qna-focus.js"
import type { BuildingTopic } from "./types.js"

const TITLE = "모아 둔 질의회신"
/** 물음의 낱말로 찾은 것이 이보다 적으면 쟁점의 검색어로 채운다 */
const MAX = 5
/** 법제처 해석례는 바로 앞 갈래에서 최신 자료로 열어 보므로 부처 회신과 회신집을 먼저 본다 */
const TIERS = ["ministry", "ministry_reply", "collection"] as const
/** 부처 회신이 이보다 적으면 모아 둔 법제처 해석례로 채운다 */
const ENOUGH = 2

export function qnaLegs(topic: BuildingTopic, query: string | undefined, keyword?: string): Source[] {
  return [{
    title: TITLE,
    work: () => guard(TITLE, async () => {
      const store = await loadQna()
      if (!store) return []
      const focus = qnaFocus(topic, query, keyword)
      const picked = new Map<string, QnaHit>()
      let total = 0
      const fill = (tiers: readonly QnaTier[]) => {
        for (const text of [query ?? "", ...(keyword ? [keyword] : []), ...topic.search]) {
          if (picked.size >= MAX || !text.trim()) continue
          const r = searchQna(store.docs, { text, focus, tiers, limit: MAX })
          total = Math.max(total, r.total)
          for (const hit of r.hits) if (picked.size < MAX) picked.set(hit.doc.rec.id, hit)
        }
      }
      fill(TIERS)
      if (picked.size < ENOUGH) fill(["moleg"])
      // 지자체가 민원인에게 한 안내라 무게가 가장 가볍다. 앞의 자료로 다 차지 않을 때만 싣는다
      fill(["public_reply"])
      const size = `${store.docs.length.toLocaleString("en-US")}건(${store.updated}까지 갱신)`
      if (picked.size === 0) return { title: TITLE, status: "empty", text: `모아 둔 ${size}에서 이 쟁점의 말이 든 것을 찾지 못했다. 사례가 없다는 뜻이 아니다` }
      const hits = [...picked.values()]
      return {
        title: `${TITLE} ${size} 가운데 ${hits.length}건`, status: "read",
        text: [`${QNA_RULE}. 더 찾으려면 execute_tool(tool_name="search_building_qna", params={query})를 부른다(맞는 것이 적어도 ${total}건)`, ...hits.map(h => renderQna(h.doc.rec))].join("\n\n"),
      }
    }),
  }]
}
