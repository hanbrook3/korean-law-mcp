/** 고시(행정규칙): 정해 둔 것을 열고, 물음에 걸리는 것을 더 열고, 나머지와 새로 찾은 것은 이름을 알린다 */
import { loadAdminRuleDoc, type AdminRuleDoc } from "../admin-rule-doc.js"
import { parseAdminRuleRows, type AdminRuleVersion } from "../admin-rule-history.js"
import { nameKey } from "../law-search.js"
import { queryWordsOf } from "../qna/search.js"
import { loadRuleText } from "../qna/store.js"
import { dropRules } from "./annex-table.js"
import { lawFileText, pickAttachment } from "./file-text.js"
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

/** 본문은 "첨부파일 참조"뿐이고 기준은 파일에 있는 고시가 있다. 파일을 글로 풀어 본문처럼 고른다 */
async function fromAttachment(doc: AdminRuleDoc, serial: string): Promise<{ doc: AdminRuleDoc } | { reason: string }> {
  const kept = await loadRuleText(serial)
  if (kept) return { doc: { ...doc, articlesText: kept, hasContent: true, parsed: undefined } }
  const pick = pickAttachment(doc.attachments)
  if (!pick) return { reason: "기준 본문으로 보이는 첨부파일이 없다" }
  const r = await lawFileText(pick.link)
  return "reason" in r ? r : { doc: { ...doc, articlesText: r.text, hasContent: true, parsed: undefined } }
}

function ruleLeg(ctx: ReviewContext, ref: AdminRuleRef, terms: RuleTerms): Source {
  return {
    title: ref.name,
    work: () => guard(ref.name, async () => {
      const rows = parseAdminRuleRows(await ctx.api.searchAdminRule({ query: ref.name, display: 20, apiKey: ctx.apiKey }))
      const row = rows.find(r => nameKey(r.name) === nameKey(ref.name)) ?? rows.find(r => sameRule(r.name, ref.name))
      if (!row) return { title: ref.name, status: "check", text: "현행 고시에서 같은 이름을 찾지 못했다. 이름이 바뀌었거나 폐지됐는지 확인한다" }
      const received = await loadAdminRuleDoc(ctx.api, row.serial, ctx.apiKey)
      const file = isNoticeOnly(received) ? await fromAttachment(received, row.serial) : undefined
      if (file && "reason" in file) {
        const files = received.attachments.map(a => `${a.name} ${a.link}`).join(", ")
        return { title: row.name, status: "check", text: `기준이 첨부파일로만 있는데 글을 싣지 못했다(${file.reason})${files ? `: ${files}` : ""}. 원본 파일을 연다(일련번호 ${row.serial})` }
      }
      const doc = file ? file.doc : received
      const note = ctx.date ? "⚠️ 현행 고시다. 기준일에 시행 중이던 고시는 따로 확인한다\n" : ""
      const picked = ruleExcerpt(doc, terms, RULE_MAX)
      // 첨부파일을 푼 글은 get_admin_rule 로 열리지 않는다
      const how = file ? `조항 이름을 물음에 넣어 다시 묻거나 고시 첨부파일 원문을 본다(일련번호 ${row.serial})` : `get_admin_rule 에 id ${row.serial}`
      const cut = picked?.omitted.length
        ? `\n✂️ 물음에 맞는 조항부터 골라 실었다. 싣지 않은 조항 ${picked.omitted.length}곳: ${picked.omitted.slice(0, OMITTED_MAX).join(" / ")}${picked.omitted.length > OMITTED_MAX ? " 등" : ""}. 나머지를 보려면: ${how}`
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

/** 제목 검색에는 학자금 고시와 산업단지 승인 고시까지 걸린다(2026-12-27 전 쟁점 점검). 건축 설계 기준의 이름만 남긴다 */
const DESIGN_ORG = /국토교통부|소방청|국립소방연구원|보건복지부|기후에너지환경부|산업통상부|행정안전부|과학기술정보통신부|교육부|국가유산청/
const DESIGN_NAME = /건축|주택|주차|승강|화재안전|피난|방화|내화|내진|단열|조경|편의시설|장애물없는|보도설치|설계기준|설계및설치|설치기준|시설기준|영향평가.*지침|협의업무|지표조사|지구단위계획/
const NOT_DESIGN = /기준시가|가격|표준계약서|기관|지정고시|통계|수수료|운영세칙|운영규정|운영규칙|선정지침|회계|임대료|공모|성능인증및제품검사|형식승인|우수품질인증|대가|대행|비용|기술자|경력|교육|교환|업자|능력|정보|온실가스|목표관리|모니터링|이행전략|후원명칭|고시제|승인$|변경$|결정$|처분|터널|철도|항공|항만|댐|골프장|국가산업단지|재정영향|후보지|신고서|관리업체|하도급|보험/

export const designRules = (rows: readonly AdminRuleVersion[]): AdminRuleVersion[] =>
  rows.filter(r => { const name = nameKey(r.name); return DESIGN_ORG.test(r.org) && DESIGN_NAME.test(name) && !NOT_DESIGN.test(name) })

/** 화재안전기준은 기술기준(NFTC)과 성능기준(NFPC)이 짝이다. 하나를 열었으면 나머지는 새 고시가 아니다 */
const fireKey = (name: string): string => nameKey(name).replace(/화재안전(?:기술|성능)기준.*$/, "화재안전기준")

/** 목록에 없는 고시도 제목으로 찾는다. 열지 않은 것을 숨기지 않는다 */
function othersLeg(ctx: ReviewContext, topic: BuildingTopic, opened: readonly string[], search: string | undefined): Source {
  const title = "이 쟁점에 걸릴 수 있는 다른 고시"
  return {
    title,
    work: () => guard(title, async () => {
      const isOpened = (name: string) => opened.some(o => sameRule(name, o) || fireKey(o) === fireKey(name))
      const known = (RULE_CATALOG[topic.id] ?? []).map(r => r.name).filter(name => !isOpened(name))
      const found = search
        ? designRules(parseAdminRuleRows(await ctx.api.searchAdminRule({ query: search, display: 100, apiKey: ctx.apiKey })))
          .filter(r => !isOpened(r.name) && !known.some(k => sameRule(r.name, k) || fireKey(k) === fireKey(r.name)))
        : []
      if (known.length === 0 && found.length === 0) return []
      return {
        title, status: "note",
        text: [
          ...(known.length ? [`이 쟁점의 고시 가운데 물음의 말에 걸리지 않아 열지 않은 것: ${known.join(" / ")}`] : []),
          ...(found.length ? [`제목에 '${search}'이(가) 든 그 밖의 현행 고시: ${found.slice(0, FOUND_MAX).map(r => `${r.name}(${r.org}, 일련번호 ${r.serial})`).join(" / ")}${found.length > FOUND_MAX ? ` 외 ${found.length - FOUND_MAX}건` : ""}`] : []),
          "물음과 관련된 것이 있으면 execute_tool(tool_name=\"search_admin_rule\", params={query})로 찾아 get_admin_rule 로 연다",
        ].join("\n"),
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
