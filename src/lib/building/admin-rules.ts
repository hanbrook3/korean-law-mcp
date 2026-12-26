/** 고시(행정규칙): 정해 둔 것을 열고, 물음에 걸리는 것을 더 열고, 나머지와 새로 찾은 것은 이름을 알린다 */
import { loadAdminRuleDoc, type AdminRuleDoc } from "../admin-rule-doc.js"
import { parseAdminRuleRows, type AdminRuleVersion } from "../admin-rule-history.js"
import { nameKey } from "../law-search.js"
import { queryWordsOf } from "../qna/search.js"
import { dropRules } from "./annex-table.js"
import { clip, guard, type Leg, type ReviewContext, type Source } from "./leg.js"
import { RULE_CATALOG, type CatalogRule } from "./rule-catalog.js"
import { annexExcerpt } from "./rule-annex.js"
import { isNoticeOnly, ruleExcerpt, type RuleTerms } from "./rule-excerpt.js"
import type { AdminRuleRef, BuildingTopic } from "./types.js"

const RULE_MAX = 5_000
const OMITTED_MAX = 12
const RULE_ANNEX_MAX = 6_000
const FOUND_ANNEX_MAX = 4_000
const FOUND_MAX = 15

const textKey = (s: string) => nameKey(s).toLowerCase()

/** 고시 별표는 본문 응답에 함께 온다. 따로 조회하지 않고 제목으로 고른다 */
function ruleAnnexLeg(name: string, doc: AdminRuleDoc, pattern: string, note: string): Leg {
  const annexes = doc.annexes ?? []
  const hit = annexes.find(a => a.content && new RegExp(pattern).test(a.title || a.content.slice(0, 100)))
  if (hit) return { title: `${name} 별표 ${hit.title}`, status: note ? "check" : "ok", text: note + clip(dropRules(hit.content), RULE_ANNEX_MAX, `「${name}」 별표`) }
  const titles = annexes.map(a => a.title || a.content.split("\n")[0].slice(0, 40)).filter(Boolean)
  return { title: `${name} 별표`, status: "check", text: `기준이 든 별표를 글로 받지 못했다. ${titles.length ? `받은 별표: ${titles.join(", ")}` : "별표가 응답에 없다"}. 고시 원본 파일을 연다` }
}

/** "공동주택의 화재안전기술기준(NFTC 608)"처럼 뒤에 코드가 붙는 이름이 있다 */
const sameRule = (rowName: string, name: string): boolean => {
  const [row, key] = [nameKey(rowName), nameKey(name)]
  return row === key || row.startsWith(`${key}(`)
}

function ruleLeg(ctx: ReviewContext, ref: AdminRuleRef, terms: RuleTerms): Source {
  return {
    title: ref.name,
    work: () => guard(ref.name, async () => {
      const rows = parseAdminRuleRows(await ctx.api.searchAdminRule({ query: ref.name, display: 20, apiKey: ctx.apiKey }))
      const row = rows.find(r => nameKey(r.name) === nameKey(ref.name)) ?? rows.find(r => sameRule(r.name, ref.name))
      if (!row) return { title: ref.name, status: "check", text: "현행 고시에서 같은 이름을 찾지 못했다. 이름이 바뀌었거나 폐지됐는지 확인한다" }
      const doc = await loadAdminRuleDoc(ctx.api, row.serial, ctx.apiKey)
      if (isNoticeOnly(doc)) {
        const files = doc.attachments.map(a => a.name).join(", ")
        return { title: row.name, status: "check", text: `기준이 첨부파일로만 있어 글을 싣지 못했다${files ? `: ${files}` : ""}. 원본 파일을 연다(일련번호 ${row.serial})` }
      }
      const note = ctx.date ? "⚠️ 현행 고시다. 기준일에 시행 중이던 고시는 따로 확인한다\n" : ""
      const picked = ruleExcerpt(doc, terms, RULE_MAX)
      const how = `get_admin_rule 에 id ${row.serial}`
      const cut = picked?.omitted.length
        ? `\n✂️ 물음에 맞는 조항부터 골라 실었다. 싣지 않은 조항 ${picked.omitted.length}곳: ${picked.omitted.slice(0, OMITTED_MAX).join(" / ")}${picked.omitted.length > OMITTED_MAX ? " 등" : ""}. 전문을 연다: ${how}`
        : ""
      const body: Leg = picked
        ? { title: `${row.name} — ${picked.matched.slice(0, 5).map(w => `'${w}'`).join(", ") || "관련 조항"}`, status: ctx.date ? "check" : "ok", text: note + dropRules(picked.text) + cut }
        : { title: row.name, status: "check", text: `고시를 열었으나 물음의 말이 든 조항이 없다. 전문에서 확인한다: ${how}` }
      const found = annexExcerpt(doc, terms, FOUND_ANNEX_MAX, ref.annex)
      return [
        body,
        ...(ref.annex ? [ruleAnnexLeg(row.name, doc, ref.annex, note)] : []),
        ...(found ? [{ title: `${row.name} 별표 — ${found.titles.join(", ")}`, status: note ? "check" as const : "ok" as const, text: `${note}${found.text}${found.omitted ? `\n✂️ 별표에서 물음에 맞는 부분만 실었다. 싣지 않은 부분 ${found.omitted}곳. 전문을 연다: ${how}` : ""}` }] : []),
      ]
    }),
  }
}

/** 물음에 걸리는 고시. 걸린 말이 길수록 앞에 둔다("간이스프링클러"가 "스프링클러"보다 먼저) */
export function pickCatalog(topic: BuildingTopic, query: string, max: number): CatalogRule[] {
  const q = textKey(query)
  return (RULE_CATALOG[topic.id] ?? [])
    .map(rule => ({ rule, hits: rule.words.filter(w => q.includes(textKey(w))).sort((a, b) => b.length - a.length) }))
    .filter(r => r.hits.length > 0)
    .sort((a, b) => b.hits[0].length - a.hits[0].length)
    .slice(0, max)
    .map(r => r.rule)
}

/** 기관 안 주차장 운영규정처럼 설계 기준이 아닌 것이 제목 검색에 많이 걸린다 */
const DESIGN_ORG = /국토교통부|소방청|국립소방연구원|보건복지부|기후에너지환경부|산업통상부|행정안전부|과학기술정보통신부|교육부|국가유산청/
const NOT_DESIGN = /기준시가|가격|표준계약서|인증기관|시험기관|위탁기관|지정 고시|지정고시|통계|수수료|운영세칙|선정지침|회계|임대료|공모|성능인증 및 제품검사|형식승인|우수품질인증/

export const designRules = (rows: readonly AdminRuleVersion[]): AdminRuleVersion[] =>
  rows.filter(r => DESIGN_ORG.test(r.org) && !NOT_DESIGN.test(r.name))

/** 목록에 없는 고시도 제목으로 찾는다. 열지 않은 것을 숨기지 않는다 */
function othersLeg(ctx: ReviewContext, topic: BuildingTopic, opened: readonly string[], search: string | undefined): Source {
  const title = "이 쟁점에 걸릴 수 있는 다른 고시"
  return {
    title,
    work: () => guard(title, async () => {
      const isOpened = (name: string) => opened.some(o => sameRule(name, o))
      const known = (RULE_CATALOG[topic.id] ?? []).map(r => r.name).filter(name => !isOpened(name))
      const lines = known.length ? [`정해 둔 목록 가운데 열지 않은 것: ${known.join(" / ")}`] : []
      if (search) {
        const xml = await ctx.api.searchAdminRule({ query: search, display: 100, apiKey: ctx.apiKey })
        const found = designRules(parseAdminRuleRows(xml)).filter(r => !isOpened(r.name) && !known.some(k => sameRule(r.name, k)))
        lines.push(found.length
          ? `제목에 '${search}'이(가) 든 현행 고시: ${found.slice(0, FOUND_MAX).map(r => `${r.name}(${r.org}, 일련번호 ${r.serial})`).join(" / ")}${found.length > FOUND_MAX ? ` 외 ${found.length - FOUND_MAX}건` : ""}`
          : `제목에 '${search}'이(가) 든 다른 설계 관련 고시는 찾지 못했다`)
      } else {
        lines.push("조회 한도 때문에 제목 검색은 하지 않았다")
      }
      const pending = known.length > 0 || !search || lines.some(l => l.includes("일련번호"))
      return {
        title: pending ? `${title}(열지 않음)` : title, status: pending ? "check" : "empty",
        text: [...lines, ...(pending ? ["물음과 관련된 것은 execute_tool(tool_name=\"search_admin_rule\", params={query})로 찾아 get_admin_rule 로 연다"] : [])].join("\n"),
      }
    }),
  }
}

export interface RulePlan { extras: number; search: boolean }

export function adminRuleLegs(ctx: ReviewContext, topic: BuildingTopic, plan: RulePlan, query = "", keyword?: string): Source[] {
  const fixed = topic.adminRules ?? []
  const extras = pickCatalog(topic, `${query} ${keyword ?? ""}`, plan.extras)
  const asked = [...queryWordsOf(query), ...(keyword ? [keyword] : [])]
  const subject = topic.words.find(w => textKey(query).includes(textKey(w)))
  const opened = [...fixed.map(r => r.name), ...extras.map(e => e.name)]
  return [
    ...fixed.map(ref => ruleLeg(ctx, ref, { asked, usual: [ref.keyword] })),
    ...extras.map(rule => ruleLeg(ctx, rule, { asked, usual: [rule.keyword, ...rule.words] })),
    othersLeg(ctx, topic, opened, plan.search ? keyword ?? subject ?? topic.words[0] : undefined),
  ]
}
