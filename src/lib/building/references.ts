/** 고시·해석례·질의회신·판례·행정심판 */
import { getAdminRule } from "../../tools/admin-rule.js"
import { getAdminAppealText, searchAdminAppeals } from "../../tools/admin-appeals.js"
import { getInterpretationText, searchInterpretations } from "../../tools/interpretations.js"
import { getMinistryInterpretationText, searchMinistryInterpretations } from "../../tools/ministry-interpretations.js"
import { getPrecedentText, searchPrecedents } from "../../tools/precedents.js"
import { loadAdminRuleDoc, type AdminRuleDoc } from "../admin-rule-doc.js"
import { parseAdminRuleRows } from "../admin-rule-history.js"
import { ministryLabel } from "../cgm-expc-ministries.js"
import { nameKey } from "../law-search.js"
import type { LooseToolResponse } from "../types.js"
import { bodyOf, clip, guard, isNotFound, type Leg, type ReviewContext, type Source } from "./leg.js"
import { dropRules } from "./annex-table.js"
import { digest } from "./digest.js"
import { pickRelevant, splitItems, type ListKind } from "./relevance.js"
import type { AdminRuleRef, BuildingTopic } from "./types.js"
import { topicWords } from "./words.js"

const RULE_MAX = 3_000
const RULE_ANNEX_MAX = 6_000
/** 관련된 것을 고르려고 받아 오는 건수 */
const FETCH = 100
const MAX_QUERIES = 3

/** 고시 별표는 본문 응답에 함께 온다. 따로 조회하지 않고 제목으로 고른다 */
function ruleAnnexLeg(name: string, doc: AdminRuleDoc, pattern: string, note: string): Leg {
  const annexes = doc.annexes ?? []
  const hit = annexes.find(a => a.content && new RegExp(pattern).test(a.title || a.content.slice(0, 100)))
  if (hit) return { title: `${name} 별표 ${hit.title}`, status: note ? "check" : "ok", text: note + clip(dropRules(hit.content), RULE_ANNEX_MAX, `「${name}」 별표`) }
  const titles = annexes.map(a => a.title || a.content.split("\n")[0].slice(0, 40)).filter(Boolean)
  return { title: `${name} 별표`, status: "check", text: `기준이 든 별표를 글로 받지 못했다. ${titles.length ? `받은 별표: ${titles.join(", ")}` : "별표가 응답에 없다"}. 고시 원본 파일을 연다` }
}

export function adminRuleLegs(ctx: ReviewContext, refs: readonly AdminRuleRef[]): Source[] {
  return refs.map(ref => ({
    title: ref.name,
    work: () => guard(ref.name, async () => {
      const rows = parseAdminRuleRows(await ctx.api.searchAdminRule({ query: ref.name, display: 20, apiKey: ctx.apiKey }))
      // "공동주택의 화재안전성능기준(NFPC 608)"처럼 뒤에 코드가 붙는 이름이 있다
      const key = nameKey(ref.name)
      const row = rows.find(r => nameKey(r.name) === key) ?? rows.find(r => nameKey(r.name).startsWith(`${key}(`))
      if (!row) return { title: ref.name, status: "check", text: "현행 고시에서 같은 이름을 찾지 못했다. 이름이 바뀌었거나 폐지됐는지 확인한다" }
      const doc = await loadAdminRuleDoc(ctx.api, row.serial, ctx.apiKey)
      if (!doc.hasContent && !doc.annexes?.some(a => a.content)) {
        const files = doc.attachments.map(a => a.name).join(", ")
        return { title: row.name, status: "check", text: `본문이 첨부파일로만 있어 글을 싣지 못했다${files ? `: ${files}` : ""}. 기준이 이 고시에 있으므로 원본 파일을 연다(일련번호 ${row.serial})` }
      }
      const r = await getAdminRule(ctx.api, { id: row.serial, keyword: ref.keyword, max_results: 4, apiKey: ctx.apiKey })
      const text = clip(dropRules(bodyOf(r)), RULE_MAX, `「${row.name}」 일련번호 ${row.serial}`)
      if (r.isError) return { title: ref.name, status: "failed", text }
      const note = ctx.date ? "⚠️ 현행 고시다. 기준일에 시행 중이던 고시는 따로 확인한다\n" : ""
      const body: Leg = { title: `${row.name} — '${ref.keyword}'이(가) 든 부분`, status: ctx.date ? "check" : "ok", text: note + text }
      return ref.annex ? [body, ruleAnnexLeg(row.name, doc, ref.annex, note)] : body
    }),
  }))
}

interface ListSpec {
  title: string
  kind: ListKind
  queries: readonly string[]
  /** 본문을 열어 볼 건수 */
  reads: number
  search: (query: string) => Promise<LooseToolResponse>
  read: (id: string) => Promise<LooseToolResponse>
}

/** 고른 것의 본문을 열어 쟁점을 다룬 것만 요지로 싣는다. 열지 못한 것은 제목만 적고 그렇다고 밝힌다 */
async function readPicked(ctx: ReviewContext, spec: ListSpec, picked: readonly string[], words: readonly string[]): Promise<{ used: string[]; notes: string[] }> {
  const take = picked.slice(0, Math.min(spec.reads, ctx.reads.left))
  ctx.reads.left -= take.length
  const results = await Promise.all(take.map(async item => ({ item, d: digest(item, await spec.read(item.match(/^\[(\d+)\]/)![1]), spec.kind, words) })))
  const titleOf = (item: string) => item.split("\n")[0]
  const unrelated = results.filter(r => r.d.kind === "unrelated").map(r => titleOf(r.item))
  const unread = results.filter(r => r.d.kind === "unread").map(r => titleOf(r.item))
  return {
    used: results.flatMap(r => r.d.kind === "used" ? [r.d.text] : []),
    notes: [
      ...(unrelated.length ? [`본문을 열어 보니 쟁점을 다루지 않았거나 각하돼 뺀 것: ${unrelated.join(" / ")}`] : []),
      ...(unread.length ? [`본문을 받지 못한 것(확인필요): ${unread.join(" / ")}`] : []),
    ],
  }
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
      for (const query of queries) {
        const r = await spec.search(query)
        const text = bodyOf(r)
        if (r.isError) {
          if (!isNotFound(text)) failure = text
          continue
        }
        const { total, items } = splitItems(text)
        seen.push(`'${query}' ${total}건`)
        const picked = pickRelevant(items, topic, kind, keyword).filter(item => !opened.has(item))
        if (picked.length === 0) continue
        picked.slice(0, spec.reads).forEach(item => opened.add(item))
        const result = await readPicked(ctx, spec, picked, words)
        notes.push(...result.notes)
        if (result.used.length === 0) continue
        const more = picked.length - spec.reads
        const head = `검색 ${total}건 가운데 제목이 쟁점과 맞는 ${picked.length}건을 골라 앞에서부터 본문을 열었다${more > 0 ? `. 열지 않은 것이 ${more}건 더 있다` : ""}`
        return { title: `${title} — 검색어 '${query}'`, status: "read", text: [head, ...result.used, ...notes].join("\n\n") }
      }
      if (failure) return { title, status: "failed", text: clip(failure, 400, "다시 조회") }
      if (seen.length > 0) {
        return { title, status: "check", text: [`검색에는 걸렸으나(${seen.join(", ")}) 이 쟁점을 다룬 것을 찾지 못했다. keyword 에 다른 낱말을 넣어 한 번 더 찾는다`, ...notes].join("\n") }
      }
      return { title, status: "empty", text: `검색어: ${queries.join(", ")}. 이 검색어로 0건이라는 뜻이고 사례가 없다는 뜻이 아니다` }
    }),
  }
}

export function decisionLegs(ctx: ReviewContext, topic: BuildingTopic, keyword?: string): Source[] {
  const lead = keyword ? [keyword] : []
  const queries = [...lead, ...topic.search]
  const caseQueries = [...lead, ...(topic.caseSearch ?? topic.search)]
  const { api, apiKey } = ctx
  const base = { display: FETCH, page: 1, apiKey }
  const leg = (spec: ListSpec) => listLeg(ctx, topic, keyword, spec)
  return [
    leg({
      title: "법제처 법령해석례", kind: "interpretation", queries, reads: 3,
      search: query => searchInterpretations(api, { ...base, query }),
      read: id => getInterpretationText(api, { id, apiKey }),
    }),
    ...(topic.ministries ?? ["molit"]).map(ministry => leg({
      title: `${ministryLabel(`${ministry}CgmExpc`)} 질의회신(1차 해석)`, kind: "ministry", queries, reads: 2,
      search: query => searchMinistryInterpretations(api, { ...base, query, ministry }),
      read: id => getMinistryInterpretationText(api, { id, ministry, apiKey }),
    })),
    leg({
      title: "법원 판례", kind: "case", queries: caseQueries, reads: 4,
      search: query => searchPrecedents(api, { ...base, query, search: 2 }),
      read: id => getPrecedentText(api, { id, apiKey }),
    }),
    leg({
      title: "행정심판 재결례", kind: "case", queries: caseQueries, reads: 2,
      search: query => searchAdminAppeals(api, { ...base, query }),
      read: id => getAdminAppealText(api, { id, apiKey }),
    }),
  ]
}
