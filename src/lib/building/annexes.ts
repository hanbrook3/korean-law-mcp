/** 기준표가 든 법령 별표를 연다. 긴 표는 쟁점의 말이 든 줄을 추린다 */
import { getAnnexes } from "../../tools/annex.js"
import { tablesToText } from "./annex-table.js"
import { bodyOf, clip, guard, type Leg, type ReviewContext, type Source } from "./leg.js"
import type { BuildingTopic, LawTier } from "./types.js"
import { focusExcerpt, mentions } from "./words.js"

const ANNEX_MAX = 6_000
/** "주차장법 시행령 별표 1", 번호 없는 별표는 "공중화장실 등에 관한 법률 시행령 별표" */
export const ANNEX_REF_RE = /^(.+) 별표(?: (\d+(?:의\d+)?))?$/

const tierOf = (name: string): LawTier => /규칙$/.test(name) ? "시행규칙" : /(?:시행령|규정)$/.test(name) ? "시행령" : "법률"

async function annexLeg(ctx: ReviewContext, title: string, words: readonly string[], uses: readonly string[]): Promise<Leg> {
  const [, lawName, annexNo] = title.match(ANNEX_REF_RE)!
  const pick = annexNo ? { annexNo } : { bylSeq: "000000" }
  const how = `get_annexes(${Object.entries({ lawName, ...pick, ...(ctx.date ? { date: ctx.date } : {}) }).map(([k, v]) => `${k}="${v}"`).join(", ")})`
  const r = await getAnnexes(ctx.api, { lawName, ...pick, knd: "1", ...(ctx.date ? { date: ctx.date } : {}), apiKey: ctx.apiKey })
  const text = tablesToText(bodyOf(r))
  if (r.isError) return { title, status: "check", text: `별표 본문을 받지 못했다. 다시 연다: ${how}\n${clip(text, 300, how)}` }
  if (text.length <= ANNEX_MAX || mentions(text, [...words, ...uses]) === 0) return { title, status: "ok", text: clip(text, ANNEX_MAX, how) }
  const picked = focusExcerpt(text, words, uses, ANNEX_MAX)
  return { title: `${title} (쟁점이 나온 줄 발췌)`, status: "ok", text: `${picked.text}\n✂️ 원문 ${text.length.toLocaleString("en-US")}자에서 추렸다${uses.length ? `(${uses.join("·")} 먼저)` : ""}.${picked.cut.length ? ` 일부 줄만 실은 부분: ${picked.cut.join(" / ")}.` : ""}${picked.omitted.length ? ` 싣지 않은 부분: ${picked.omitted.join(" / ")}.` : ""} 비고와 단서는 전문에서 본다: ${how}` }
}

/** 같은 법령의 별표는 차례로 연다. 첫 별표가 받은 법령 본문을 다음 별표가 캐시에서 쓴다 */
export function lawAnnexLegs(ctx: ReviewContext, topic: BuildingTopic, words: readonly string[], uses: readonly string[]): Array<Source & { tier: LawTier }> {
  const byLaw = new Map<string, string[]>()
  for (const ref of topic.annexes ?? []) {
    const law = ref.match(ANNEX_REF_RE)![1]
    byLaw.set(law, [...(byLaw.get(law) ?? []), ref])
  }
  return [...byLaw].map(([law, refs]) => ({
    tier: tierOf(law), title: refs.join(", "),
    work: async () => {
      const legs: Leg[] = []
      for (const ref of refs) legs.push(...await guard(ref, () => annexLeg(ctx, ref, words, [...(topic.annexFocus ?? []), ...uses])))
      return legs
    },
  }))
}
