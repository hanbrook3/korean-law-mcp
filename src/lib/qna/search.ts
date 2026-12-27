/** 모아 둔 질의회신에서 찾기. 물음의 낱말이 제목·질의·회답에 얼마나 드물고 많이 나오는지로 줄을 세운다 */
import { nameKey } from "../law-search.js"
import { dateKey } from "./stale.js"
import type { QnaDoc } from "./store.js"
import { TIER_WEIGHT, type QnaTier } from "./types.js"

/** 거의 모든 질의에 나와 가르는 힘이 없는 말 */
const STOP = new Set("여부 경우 기준 적용 대한 관련 해당 질의 회신 대상 가능 의무 방법 무엇 어떻게 어떤 있는지 없는지 하는지 되는지 인지 가능한지 해야 건축물 건축 설치 규정 위한 따라 따른 및 또는".split(" "))
const TAIL = /(?:에서의|으로서|에서|으로|에게|까지|부터|이란|하는|되는|하여|이나|은|는|이|가|을|를|의|에|로|와|과|도|만|나)$/

export function queryWordsOf(text: string): string[] {
  const words = text.toLowerCase().split(/[^0-9a-z가-힣㎡]+/).filter(Boolean).map(w => {
    const bare = w.replace(TAIL, "")
    return bare.length >= 2 ? bare : w
  })
  return [...new Set(words.filter(w => w.length >= 2 && !STOP.has(w)))]
}

export interface QnaHit { doc: QnaDoc; score: number; matched: string[] }

export interface QnaQuery {
  text: string
  /** 쟁점에 맞는 정도로 점수를 곱한다. 0 이면 낱말이 맞아도 싣지 않는다 */
  focus?: (doc: QnaDoc) => number
  agency?: string
  tiers?: readonly QnaTier[]
  limit?: number
  /** 이 글로 시작하는 id 만 */
  only?: string
}

const TITLE = 4
const QUESTION = 2
const ANSWER = 1

export function searchQna(docs: readonly QnaDoc[], q: QnaQuery): { total: number; hits: QnaHit[] } {
  const words = queryWordsOf(q.text).map(w => nameKey(w))
  const pool = docs.filter(d =>
    (!q.agency || nameKey(`${d.rec.agency}${d.rec.source}`).includes(nameKey(q.agency))) && (!q.tiers || q.tiers.includes(d.rec.tier)) && (!q.only || d.rec.id.startsWith(q.only)))
  const inDoc = (d: QnaDoc, w: string) => d.title.includes(w) || d.question.includes(w) || d.answer.includes(w)
  const idf = new Map(words.map(w => [w, Math.log(1 + pool.length / (1 + pool.reduce((n, d) => n + (inDoc(d, w) ? 1 : 0), 0)))]))
  const phrase = words.length > 1 ? words.join("") : ""
  const hits = pool.flatMap((doc): QnaHit[] => {
    const matched = words.filter(w => inDoc(doc, w))
    if (matched.length === 0 || (matched.length < Math.ceil(words.length / 2))) return []
    const focus = q.focus?.(doc) ?? 1
    if (focus === 0) return []
    const base = matched.reduce((sum, w) => sum + idf.get(w)! * ((doc.title.includes(w) ? TITLE : 0) + (doc.question.includes(w) ? QUESTION : 0) + (doc.answer.includes(w) ? ANSWER : 0)), 0)
    const bonus = phrase && (doc.title.includes(phrase) || doc.question.includes(phrase)) ? 1.3 : 1
    // 빠진 낱말이 있으면 세게 깎는다. 흔한 말 하나로 걸린 것이 앞에 서지 않게 한다
    return [{ doc, matched, score: focus * base * bonus * (matched.length / words.length) ** 2 * TIER_WEIGHT[doc.rec.tier] }]
  })
  hits.sort((a, b) => b.score - a.score || dateKey(b.doc.rec).localeCompare(dateKey(a.doc.rec)))
  return { total: hits.length, hits: dedupe(hits).slice(0, q.limit ?? 5) }
}

/** 같은 안건이 책과 법제처 자료에 함께 있거나 번호만 달리 두 번 실린다. 무거운 쪽(앞엣것)을 남긴다 */
function dedupe(hits: readonly QnaHit[]): QnaHit[] {
  const seen = new Set<string>()
  return hits.filter(({ doc }) => {
    const keys = [`a:${doc.answer.slice(0, 200)}`, ...(/^\d{2}-\d{4}$/.test(doc.rec.docNo) ? [`n:${doc.rec.docNo}`] : [])]
    if (keys.some(k => seen.has(k))) return false
    keys.forEach(k => seen.add(k))
    return true
  })
}
