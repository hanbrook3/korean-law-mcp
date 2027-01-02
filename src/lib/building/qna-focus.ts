/**
 * 모아 둔 회신이 쟁점을 정말 다룬 것인지 가린다.
 * 본문에 "주차장"이 한 번 스친 소방 회신이 부설주차장 쟁점에 실리던 일(2026-12-26)을 막으려고, 소관 분야와 말이 나온 자리를 함께 본다
 */
import { escapeRegex } from "../escape-regex.js"
import { nameKey } from "../law-search.js"
import type { QnaDoc } from "../qna/store.js"
import { FAR_CASE_RE, lawStems, MONEY_CASE_RE } from "./relevance.js"
import { BUILDING_LAWS, type BuildingTopic, type Ministry } from "./types.js"

/** 건축 기준과 먼 물음: 비용 부담, 농지, 약국 개설, 관리 분쟁 */
const FAR_TITLE_RE = /농지전용|약국|의료기관개설|사업자선정|용역비|과징금|주거이전비|보상여부/
const FIRE_RE = /소방|스프링클러|제연|소화|화재|피난기구|감지기|유도등/

const lower = (s: string): string => nameKey(s).toLowerCase()
/** "부설주차장"을 "주차"와 "주차장"으로 두 번 세지 않게, 다른 말을 품은 말은 세지 않는다 */
const countOf = (text: string, words: readonly string[]): number =>
  words.filter(w => !words.some(o => o !== w && w.includes(o))).reduce((n, w) => n + text.split(w).length - 1, 0)

/** 회신한 분야. 국토교통부와 지자체 건축 회신은 모든 쟁점에 열어 둔다 */
function fieldOf(id: string): Ministry | "mcst" | undefined {
  if (id.startsWith("fire")) return "nfa"
  const code = id.match(/^([a-z]+?)(?:CgmExpc)?-/)?.[1]
  return code && ["nfa", "mohw", "me", "motie", "mois", "moe", "khs", "mcst"].includes(code) ? code as Ministry | "mcst" : undefined
}

/** 사건명은 "손해배상(기)"처럼 내용을 알려 주지 않아 판시사항을 제목처럼 본다. 판시사항이 없는 판결은 여러 번 다룬 것만 싣는다 */
function caseFocus({ rec, title, question, answer }: QnaDoc, topic: BuildingTopic, must: readonly string[], keyword?: string): number {
  // 다룬 쟁점을 미리 가려 둔 판례는 그 쟁점에만 싣는다. "연면적"이 한 번 나온 이행강제금 사건이 면적 산정에 실리던 일을 막는다
  if (!keyword && rec.topics && !rec.topics.includes(topic.id)) return 0
  if (!keyword && topic.caseNear) {
    const near = new RegExp(`(?:${must.map(escapeRegex).join("|")}).{0,15}(?:${topic.caseNear})`)
    return near.test(title) || near.test(question) ? 2 : near.test(answer) ? 1 : 0
  }
  if (must.some(w => title.includes(w) || question.includes(w))) return 2
  return countOf(answer, must) >= (question ? 2 : 3) ? 1 : 0
}

/** 제목이 이 쟁점의 조문을 콕 집어 물었는가: "(「건축법 시행령」 제119조제1항 관련)" */
export function citesArticle(topic: BuildingTopic): (title: string) => boolean {
  const refs = topic.articles.map(([law, jo]) => new RegExp(`[「｢]${escapeRegex(lower(BUILDING_LAWS[law][0]))}[」｣]${jo}(?!의?\\d)`))
  return title => refs.some(re => re.test(lower(title)))
}

/** 0 이면 싣지 않는다. 제목에서 쟁점을 물은 것은 2, 글에서만 다룬 것은 1 */
export function qnaFocus(topic: BuildingTopic, query = "", keyword?: string): (doc: QnaDoc) => number {
  const must = (keyword ? [keyword] : (topic.core ?? topic.words)).map(lower)
  const context = (topic.context ?? []).map(lower)
  const fields = new Set<string>([...(topic.ministries ?? []), ...(topic.qnaFields ?? []), ...(FIRE_RE.test(`${query} ${keyword ?? ""}`) ? ["nfa"] : [])])
  const stems = lawStems(topic)
  const cites = citesArticle(topic)
  return doc => {
    const { rec, title, question } = doc
    if (!keyword && topic.cases?.includes(rec.docNo)) return 2
    const field = fieldOf(rec.id)
    if (field && !fields.has(field)) return 0
    if (FAR_TITLE_RE.test(title) || MONEY_CASE_RE.test(rec.title) || FAR_CASE_RE.test(rec.title)) return 0
    if (context.length > 0 && !context.some(w => title.includes(w) || question.includes(w) || doc.answer.includes(w))) return 0
    if (rec.tier === "court") return caseFocus(doc, topic, must, keyword)
    if (!keyword && rec.topics) {
      // 다룬 쟁점을 미리 가려 둔 회신. 가린 것이 틀릴 수도 있어 제목이 이 쟁점의 조문을 물은 것은 남긴다
      if (!rec.topics.includes(topic.id) && !cites(rec.title)) return 0
      return must.some(w => title.includes(w)) ? 2 : countOf(question, must) + countOf(doc.answer, must) > 0 ? 1 : 0
    }
    if (must.some(w => title.includes(w))) return 2
    // 해석례 제목의 「」에 이 쟁점의 법령이 없으면 다른 법령을 물은 것이다
    if (/[「｢]/.test(rec.title) && !stems.some(s => title.includes(s.toLowerCase()))) return 0
    // 질의에 한 번 스친 말로는 그 쟁점을 물었다고 보지 않는다
    return countOf(question, must) >= 2 ? 1 : 0
  }
}
