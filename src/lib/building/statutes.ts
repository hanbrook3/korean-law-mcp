/** 쟁점의 법률·시행령·시행규칙 조문 원문 */
import { getBatchArticles } from "../../tools/batch-articles.js"
import { fetchLawVersions, versionInForce } from "../law-lineage.js"
import { findLaws, nameKey } from "../law-search.js"
import { formatDateDot } from "../schemas.js"
import { bodyOf, clip, guard, type Leg, type ReviewContext } from "./leg.js"
import { BUILDING_LAWS, type ArticleRef, type BuildingLawKey, type LawTier } from "./types.js"

const ARTICLE_MAX = 4_500

interface LawVersion { ids: { lawId?: string; mst?: string; efYd?: string }; efYd: string }

async function resolveVersion(ctx: ReviewContext, name: string): Promise<LawVersion | string> {
  const law = (await findLaws(ctx.api, name, ctx.apiKey, 10)).find(l => nameKey(l.lawName) === nameKey(name))
  if (!law) return "법제처 검색에서 같은 이름의 법령을 찾지 못했다. 이름이 바뀌었는지 확인한다"
  if (!ctx.date) return { ids: { lawId: law.lawId }, efYd: law.effectiveDate ?? "" }
  const { versions } = await fetchLawVersions(ctx.api, name, ctx.apiKey, law.lawId, ctx.date)
  const v = versionInForce(versions, ctx.date)
  if (!v) return `기준일 ${formatDateDot(ctx.date)}에 시행 중이던 판을 찾지 못했다`
  return { ids: { mst: v.mst, efYd: v.efYd }, efYd: v.efYd }
}

async function articleLeg(ctx: ReviewContext, name: string, v: LawVersion, jo: string, title: string): Promise<Leg> {
  const head = `${name} ${jo} (시행 ${v.efYd ? formatDateDot(v.efYd) : "일자 확인필요"})`
  const r = await getBatchArticles(ctx.api, { ...v.ids, articles: [jo], apiKey: ctx.apiKey })
  const raw = bodyOf(r)
  if (r.isError) {
    if (raw.includes("요청한 조문을 찾을 수 없습니다")) {
      return { title: head, status: "check", text: `이 판에 ${jo}가 없다. '${title}' 조문이 다른 조로 옮겨졌거나 삭제됐는지 목차로 확인한다` }
    }
    return { title: head, status: "failed", text: raw }
  }
  const body = clip(raw.slice(raw.indexOf("\n") + 1), ARTICLE_MAX, `${name} ${jo}`)
  if (nameKey(body).includes(nameKey(title))) return { title: head, status: "ok", text: body }
  return { title: head, status: "check", text: `제목이 '${title}'에서 바뀌었거나 삭제된 조문이다. 내용이 다른 조로 옮겨졌는지 확인한다\n${body}` }
}

/** 법령마다 전문을 한 번만 받는다. 첫 조가 캐시를 채우고 나머지 조는 그 캐시에서 읽는다 */
export function statuteLegs(ctx: ReviewContext, refs: readonly ArticleRef[]): Array<{ tier: LawTier; title: string; work: () => Promise<Leg[]> }> {
  const byLaw = new Map<BuildingLawKey, ArticleRef[]>()
  for (const ref of refs) byLaw.set(ref[0], [...(byLaw.get(ref[0]) ?? []), ref])
  return [...byLaw].map(([key, list]) => {
    const [name, tier] = BUILDING_LAWS[key]
    const title = `${name} ${list.map(r => r[1]).join("·")}`
    return {
      tier, title,
      work: () => guard(title, async () => {
        const v = await resolveVersion(ctx, name)
        if (typeof v === "string") return { title, status: "check", text: v }
        const legs: Leg[] = []
        for (const [, jo, articleTitle] of list) {
          const leg = await articleLeg(ctx, name, v, jo, articleTitle)
          legs.push(leg)
          // 전문을 못 받았으면 같은 법령을 조마다 다시 두드리지 않는다
          if (leg.status === "failed") return [...legs.slice(0, -1), { ...leg, title }]
        }
        return legs
      }),
    }
  })
}
