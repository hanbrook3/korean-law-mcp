/** 쟁점의 지자체 조례 조문과 별표 */
import { getAnnexes } from "../../tools/annex.js"
import { cleanHtml } from "../article-parser.js"
import { nameKey } from "../law-search.js"
import { formatDateDot } from "../schemas.js"
import { extractTag, parseSearchXML, toArray } from "../xml-parser.js"
import { bodyOf, clip, guard, type Leg, type ReviewContext } from "./leg.js"
import { orgMatches, type RegionLevel } from "./region.js"
import type { OrdinanceKind, OrdinanceRef } from "./types.js"

/** 이름은 지자체마다 다르다: "김포시 건축조례", "양평군 군계획 조례", "강남구 주차장 설치 및 관리 조례" */
const KIND: Record<OrdinanceKind, { word: string; name: RegExp }> = {
  도시계획: { word: "계획", name: /계획조례$/ },
  건축: { word: "건축", name: /(?<!녹색)건축조례$/ },
  주차장: { word: "주차장", name: /(?<!부설|공영|개방|민영)주차장(?:(?:의)?설치(?:및)?(?:관리|운영)?|관리(?:및운영)?)?(?:등)?(?:에관한)?조례$/ },
}
const ARTICLE_MAX = 3_500
const ANNEX_MAX = 7_000
const MAX_ARTICLES = 5

interface Row { seq: string; name: string; org: string; efYd: string }

async function searchRows(ctx: ReviewContext, level: RegionLevel, kind: OrdinanceKind): Promise<{ rows: Row[]; partial: boolean }> {
  const xml = await ctx.api.searchOrdinance({
    query: `${level[level.length - 1]} ${KIND[kind].word}`, display: 100, knd: "30001", apiKey: ctx.apiKey,
    // 기준일이 있으면 연혁에서 그날까지 시행된 판을 최신순으로 받는다
    ...(ctx.date ? { nw: "2" as const, efYd: `19000101~${ctx.date}`, sort: "efdes" } : {}),
  })
  const parsed = parseSearchXML(xml, "OrdinSearch", "law", c => ({
    seq: extractTag(c, "자치법규일련번호"), name: extractTag(c, "자치법규명"), org: extractTag(c, "지자체기관명"), efYd: extractTag(c, "시행일자"),
  }))
  const rows = parsed.items.filter(r => r.seq && orgMatches(r.org, level) && KIND[kind].name.test(nameKey(r.name)))
  return { rows, partial: parsed.totalCnt > parsed.items.length }
}

async function annexLeg(ctx: ReviewContext, row: Row, titles: string[], pattern: string): Promise<Leg | undefined> {
  const hit = titles.find(t => new RegExp(pattern).test(t) && !/서식/.test(t))
  if (!hit) return undefined
  const no = hit.match(/별표\s*(?:제\s*)?(\d+)(?:호)?(?:\s*의\s*(\d+))?/)
  const annexNo = no ? `${no[1]}${no[2] ? `의${no[2]}` : ""}` : undefined
  const title = `${row.name} ${hit}`
  const r = await getAnnexes(ctx.api, { lawName: row.name, ...(annexNo ? { annexNo } : { query: hit }), ...(ctx.date ? { date: ctx.date } : {}), apiKey: ctx.apiKey })
  if (r.isError) return { title, status: "check", text: `별표 본문을 받지 못했다. 기준 수치가 여기 있으므로 원본을 연다\n${clip(bodyOf(r), 400, title)}` }
  return { title, status: "ok", text: clip(bodyOf(r), ANNEX_MAX, `get_annexes(lawName="${row.name}"${annexNo ? `, annexNo="${annexNo}"` : ""})`) }
}

async function readOrdinance(ctx: ReviewContext, row: Row, ref: OrdinanceRef): Promise<Leg[]> {
  const head = `${row.name} (${row.org}, 시행 ${formatDateDot(row.efYd)})`
  const svc = JSON.parse(await ctx.api.getOrdinance(row.seq, undefined, ctx.apiKey))?.LawService
  if (!svc) return [{ title: head, status: "failed", text: "본문이 비어 왔다" }]
  const wanted = ref.titles.map(nameKey)
  const articles = toArray<{ 조제목?: unknown; 조내용?: unknown }>(svc.조문?.조)
    .filter(a => wanted.some(w => nameKey(String(a.조제목 ?? "")).includes(w)))
  const legs: Leg[] = articles.slice(0, MAX_ARTICLES).map(a => ({
    title: `${head} ${String(a.조제목)}`, status: "ok",
    text: clip(cleanHtml(String(a.조내용 ?? "")), ARTICLE_MAX, `${row.name} ${String(a.조제목)}`),
  }))
  if (articles.length > MAX_ARTICLES) {
    legs.push({ title: `${head} 나머지 조문`, status: "check", text: `관련 조문이 더 있다: ${articles.slice(MAX_ARTICLES).map(a => String(a.조제목)).join(", ")}` })
  }
  if (ref.annex) {
    const titles = toArray<{ 별표제목?: unknown }>(svc.별표?.별표단위).map(u => String(u?.별표제목 ?? "").trim())
    const leg = await annexLeg(ctx, row, titles, ref.annex)
    if (leg) legs.push(leg)
  }
  if (legs.length === 0) {
    legs.push({ title: head, status: "check", text: `조례는 찾았으나 제목에 '${ref.titles.join("·")}'이(가) 든 조문이 없다. 목차를 보고, 규정이 없으면 상위법 기준을 적용한다` })
  }
  return legs
}

export function ordinanceLegs(ctx: ReviewContext, levels: readonly RegionLevel[], refs: readonly OrdinanceRef[]): Array<{ title: string; work: () => Promise<Leg[]> }> {
  return refs.flatMap(ref => levels
    // 용도지역 건폐율·용적률은 광역시 조례가 정한다. 자치구에는 도시계획 조례가 없다
    .filter((_, i) => !(ref.kind === "도시계획" && levels.length > 1 && i === 0))
    .map(level => {
      const title = `${level.join(" ")} ${ref.kind} 조례`
      return {
        title,
        work: () => guard(title, async () => {
          const { rows, partial } = await searchRows(ctx, level, ref.kind)
          const orgs = [...new Set(rows.map(r => r.org))]
          if (orgs.length > 1) return { title, status: "check", text: `같은 이름의 지자체가 여럿이다: ${orgs.join(", ")}. region 에 시·도까지 적어 다시 조회한다` }
          if (rows.length === 0) {
            return { title, status: "check", text: `이 이름의 조례를 찾지 못했다${partial ? "(검색 결과가 100건을 넘어 일부만 봤다)" : ""}. 조례가 없다는 뜻이 아니다. 자치법규정보시스템에서 이름을 확인한다` }
          }
          return readOrdinance(ctx, rows[0], ref)
        }),
      }
    }))
}
