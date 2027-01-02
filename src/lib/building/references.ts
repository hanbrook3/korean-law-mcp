/** 해석례·질의회신·판례·행정심판 */
import { getAdminAppealText, searchAdminAppeals } from "../../tools/admin-appeals.js"
import { getInterpretationText, searchInterpretations } from "../../tools/interpretations.js"
import { getMinistryInterpretationText, searchMinistryInterpretations } from "../../tools/ministry-interpretations.js"
import { getPrecedentText, searchPrecedents } from "../../tools/precedents.js"
import { ministryLabel } from "../cgm-expc-ministries.js"
import type { LooseToolResponse } from "../types.js"
import { bodyOf, clip, guard, isNotFound, type ReviewContext, type Source } from "./leg.js"
import { digest } from "./digest.js"
import { searchQna } from "../qna/search.js"
import { lawChangeNotes } from "../qna/law-changes.js"
import { overturnedNotes } from "../qna/overturned.js"
import { staleNotes } from "../qna/stale.js"
import { loadCases, loadQna, loadSkip } from "../qna/store.js"
import type { QnaRecord } from "../qna/types.js"
import { renderCase, renderQna } from "../qna/render.js"
import { citesArticle, qnaFocus } from "./qna-focus.js"
import { pickRelevant, splitItems, type ListKind } from "./relevance.js"
import type { BuildingTopic, Ministry } from "./types.js"
import { mentions, topicWords } from "./words.js"

/** 관련된 것을 고르려고 받아 오는 건수 */
const FETCH = 100
const MAX_QUERIES = 3
const UNREAD_MAX = 5

interface ListSpec {
  title: string
  kind: ListKind
  queries: readonly string[]
  /** 본문을 열어 볼 건수 */
  reads: number
  /** 먼저 끝난 갈래가 몫을 다 써도 이 갈래가 열 수 있게 떼어 둔 건수 */
  kept?: number
  search: (query: string) => Promise<LooseToolResponse>
  read: (id: string) => Promise<LooseToolResponse>
  /** 열어 보기 전에 걸러 낼 항목. 조회 몫을 무관한 것에 쓰지 않는다 */
  screen?: () => Promise<(item: string) => boolean>
  /** 법제처가 본문을 주지 못할 때 쓰는 모아 둔 원문 */
  stored?: (id: string) => Promise<string | undefined>
  /** 회신·선고 뒤에 바뀐 기준 */
  stale?: (id: string, item: string) => Promise<string[]>
  /** 검색 목록보다 앞세워 열 항목. 목록과 같은 꼴("[일련번호] 제목")이다 */
  leads?: () => Promise<string[]>
}

const idOf = (item: string): string => item.match(/^\[(\d+)\]/)![1]

/** 고른 것의 본문을 열어 쟁점을 다룬 것만 요지로 싣는다. 열지 못한 것은 제목만 적고 그렇다고 밝힌다 */
async function readPicked(ctx: ReviewContext, spec: ListSpec, picked: readonly string[], words: readonly string[]): Promise<{ used: string[]; notes: string[]; tried: readonly string[] }> {
  const take = picked.slice(0, Math.min(spec.reads, ctx.reads.left + (spec.kept ?? 0)))
  const own = Math.min(take.length, spec.kept ?? 0)
  spec.kept = (spec.kept ?? 0) - own
  ctx.reads.left -= take.length - own
  const results = await Promise.all(take.map(async item => ({ item, d: digest(item, await spec.read(idOf(item)), spec.kind, words) })))
  for (const r of results) {
    const text = r.d.kind === "unread" ? await spec.stored?.(idOf(r.item)) : undefined
    if (text) r.d = { kind: "used", text }
    else if (r.d.kind === "used") r.d = { kind: "used", text: [r.d.text, ...(await spec.stale?.(idOf(r.item), r.item) ?? []).map(n => `  ⚠️ ${n}`)].join("\n") }
  }
  const titleOf = (item: string) => item.split("\n")[0]
  const unrelated = results.filter(r => r.d.kind === "unrelated").map(r => titleOf(r.item))
  const unread = results.filter(r => r.d.kind === "unread").map(r => titleOf(r.item))
  return {
    tried: take,
    used: results.flatMap(r => r.d.kind === "used" ? [r.d.text] : []),
    notes: [
      ...(unrelated.length ? [`본문을 열어 보니 쟁점을 다루지 않았거나 각하돼 뺀 것: ${unrelated.join(" / ")}`] : []),
      ...(unread.length ? [`본문을 받지 못한 것(확인필요): ${unread.join(" / ")}`] : []),
    ],
  }
}

/** 쓰지 않은 몫은 돌려준다 */
const release = (ctx: ReviewContext, spec: ListSpec): void => {
  ctx.reads.left += spec.kept ?? 0
  spec.kept = 0
}

/** 쟁점을 다룬 것이 나올 때까지 검색어를 바꿔 본다. 끝내 없으면 본 것을 밝히고 확인필요로 둔다 */
function listLeg(ctx: ReviewContext, topic: BuildingTopic, keyword: string | undefined, spec: ListSpec): Source {
  const { title, kind } = spec
  const queries = [...new Set(spec.queries)].slice(0, MAX_QUERIES)
  const words = topic.core && !keyword ? topic.core : topicWords(topic, keyword)
  return {
    title,
    work: () => guard(title, async () => {
      const seen: string[] = []
      const notes: string[] = []
      const opened = new Set<string>()
      let failure: string | undefined
      const allowed = await spec.screen?.()
      const leads = await spec.leads?.() ?? []
      const leadIds = new Set(leads.map(idOf))
      for (const query of queries) {
        const r = await spec.search(query)
        const text = bodyOf(r)
        if (r.isError && !isNotFound(text)) failure = text
        const waiting = leads.filter(item => !opened.has(item))
        if (r.isError && waiting.length === 0) continue
        const { total, items } = r.isError ? { total: 0, items: [] } : splitItems(text)
        seen.push(`'${query}' ${total}건`)
        const picked = [...waiting, ...pickRelevant(items, topic, kind, keyword).filter(item => !opened.has(item) && !leadIds.has(idOf(item)) && (allowed?.(item) ?? true))]
        if (picked.length === 0) continue
        const result = await readPicked(ctx, spec, picked, words)
        result.tried.forEach(item => opened.add(item))
        notes.push(...result.notes)
        const more = picked.length - result.tried.length
        if (result.used.length === 0) {
          if (result.tried.length >= Math.min(spec.reads, picked.length)) continue
          const left = picked.slice(result.tried.length)
          return { title: `${title}(한도로 열지 못함)`, status: "check", text: [`검색어 '${query}'에서 제목이 쟁점과 맞는 ${left.length}건은 조회 한도로 본문을 열지 못했다. 다룬 것이 없다는 뜻이 아니다. 번호로 본문을 따로 연다: ${left.slice(0, UNREAD_MAX).map(item => item.split("\n")[0]).join(" / ")}`, ...notes].join("\n") }
        }
        const head = `검색 ${total}건 가운데 제목이 쟁점과 맞는 것${waiting.length > 0 ? `과 모아 둔 자료에서 물음에 가장 가까운 ${waiting.length}건을 합쳐` : ""} ${picked.length}건을 골라 앞에서부터 본문을 열었다${more > 0 ? `. 열지 않은 것이 ${more}건 더 있다` : ""}`
        return { title: `${title} — 검색어 '${query}'`, status: "read", text: [head, ...result.used, ...notes].join("\n\n") }
      }
      if (failure) return { title, status: "failed", text: clip(failure, 400, "다시 조회") }
      if (seen.length > 0) {
        const unread = notes.some(n => n.startsWith("본문을 받지 못한 것"))
        return { title, status: unread ? "check" : "none", text: [`검색에 걸린 것(${seen.join(", ")})을 제목과 본문으로 가렸으나 이 쟁점을 다룬 것이 없다. 이 검색어로 찾은 범위의 결과다`, ...notes].join("\n") }
      }
      return { title, status: "empty", text: `검색어: ${queries.join(", ")}. 이 검색어로 0건이라는 뜻이고 사례가 없다는 뜻이 아니다` }
    }),
  }
}

type LiveKind = "expc" | "prec" | `${Ministry}CgmExpc`

const storeOf = (kind: LiveKind) => (kind === "prec" ? loadCases() : loadQna()).catch(() => null)

/**
 * 모아 둔 것은 다룬 쟁점을 이미 알고 있다. 그 쟁점이 아닌 것은 열지 않는다.
 * 건축과 무관하다고 가려 둔 것도 열지 않는다. 모아 두지 않은 새 해석례·회신은 제목에 쟁점의 말이 있어야 연다. 판례는 사건명이 내용을 알려 주지 않아 그대로 연다
 */
async function screenLive(kind: LiveKind, topic: BuildingTopic, words: readonly string[], query?: string, keyword?: string): Promise<(item: string) => boolean> {
  const [store, skip] = await Promise.all([storeOf(kind), loadSkip(kind === "prec" ? "case" : "qna")])
  const known = new Map(store?.docs.map(d => [d.rec.id, d]))
  const focus = qnaFocus(topic, query, keyword)
  const cites = citesArticle(topic)
  return item => {
    const doc = known.get(`${kind}-${idOf(item)}`)
    if (doc) return focus(doc) > 0
    if (skip.has(`${kind}-${idOf(item)}`)) return false
    if (kind === "prec" || !store) return true
    const title = item.split("\n")[0]
    return mentions(title, words) > 0 || cites(title) || (topic.cases ?? []).some(no => item.includes(no))
  }
}

const storedRecord = async (kind: LiveKind, id: string): Promise<QnaRecord | undefined> =>
  (await storeOf(kind))?.docs.find(d => d.rec.id === `${kind}-${id}`)?.rec

/** 목록에 적힌 회신일·선고일. 첫 날짜가 그것이다 */
const itemDate = (item: string): string => {
  const m = item.match(/(?:회신|해석|선고)일자?:\s*(\d{4})\D?(\d{2})\D?(\d{2})/)
  return m ? `${m[1]}-${m[2]}-${m[3]}` : ""
}

async function staleText(kind: LiveKind, id: string, item: string): Promise<string[]> {
  const rec = await storedRecord(kind, id)
  if (!rec) return [...(kind === "prec" ? overturnedNotes(item) : []), ...lawChangeNotes(item, itemDate(item))]
  return staleNotes(rec).filter(n => n !== "회신일 확인필요")
}

async function storedText(kind: LiveKind, id: string): Promise<string | undefined> {
  const rec = await storedRecord(kind, id)
  return rec && `[${id}] 법제처가 본문을 주지 않아 모아 둔 원문을 싣는다\n${kind === "prec" ? renderCase(rec) : renderQna(rec)}`
}

/**
 * 법제처 검색은 물음 전체를 견주지 못해 제목에 쟁점의 말이 든 순서로만 온다.
 * 모아 둔 해석례와 부처 회신에서 물음의 낱말이 가장 많이 맞는 것을 먼저 열고, 본문은 법제처에서 새로 받는다
 */
async function storedLeads(kind: Exclude<LiveKind, "prec">, topic: BuildingTopic, query: string | undefined, keyword: string | undefined, limit: number): Promise<string[]> {
  const text = `${query ?? ""} ${keyword ?? ""}`.trim()
  const store = text ? await loadQna().catch(() => null) : null
  if (!store) return []
  return searchQna(store.docs, { text, focus: qnaFocus(topic, query, keyword), tiers: [kind === "expc" ? "moleg" : "ministry"], limit, only: `${kind}-` })
    .hits.map(({ doc: { rec } }) => `[${rec.id.slice(kind.length + 1)}] ${rec.title}\n  ${kind === "expc" ? "해석례번호" : "안건번호"}: ${rec.docNo || "확인필요"}\n  회신일자: ${rec.date ? rec.date.replace(/-/g, ".") : "확인필요"}`)
}

export function decisionLegs(ctx: ReviewContext, topic: BuildingTopic, keyword?: string, query?: string): Source[] {
  const lead = keyword ? [keyword] : []
  const queries = [...lead, ...topic.search]
  const caseQueries = [...lead, ...(topic.caseSearch ?? topic.search)]
  const words = topic.core && !keyword ? topic.core : topicWords(topic, keyword)
  const from = (kind: LiveKind) => ({ screen: () => screenLive(kind, topic, words, query, keyword), stored: (id: string) => storedText(kind, id), stale: (id: string, item: string) => staleText(kind, id, item) })
  const { api, apiKey } = ctx
  const base = { display: FETCH, page: 1, apiKey }
  const leg = (spec: ListSpec) => {
    const source = listLeg(ctx, topic, keyword, spec)
    return { ...source, work: () => source.work().finally(() => release(ctx, spec)) }
  }
  const keep = (): number => ctx.reads.left > 0 ? (ctx.reads.left--, 1) : 0
  return [
    leg({
      title: "법제처 법령해석례", kind: "interpretation", queries, reads: 3, kept: keep(),
      search: query => searchInterpretations(api, { ...base, query }),
      read: id => getInterpretationText(api, { id, apiKey }),
      leads: () => storedLeads("expc", topic, query, keyword, 3), ...from("expc"),
    }),
    ...(topic.ministries ?? ["molit"]).map(ministry => leg({
      title: `${ministryLabel(`${ministry}CgmExpc`)} 질의회신(1차 해석)`, kind: "ministry", queries, reads: 2,
      search: query => searchMinistryInterpretations(api, { ...base, query, ministry }),
      read: id => getMinistryInterpretationText(api, { id, ministry, apiKey }),
      leads: () => storedLeads(`${ministry}CgmExpc`, topic, query, keyword, 2), ...from(`${ministry}CgmExpc`),
    })),
    leg({
      title: "법원 판례", kind: "case", queries: caseQueries, reads: 4, kept: keep(),
      search: query => searchPrecedents(api, { ...base, query, search: 2 }),
      read: id => getPrecedentText(api, { id, apiKey }),
      ...from("prec"),
    }),
    leg({
      title: "행정심판 재결례", kind: "case", queries: caseQueries, reads: 2,
      search: query => searchAdminAppeals(api, { ...base, query }),
      read: id => getAdminAppealText(api, { id, apiKey }),
    }),
  ]
}
