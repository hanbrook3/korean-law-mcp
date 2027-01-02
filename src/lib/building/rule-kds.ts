/** 건설기준(KDS)은 자료 폴더에 둔 국가건설기준센터 원문에서 고른다 */
import { kdsNote, loadKds, type KdsFamily } from "../kds/store.js"
import type { Leg, ReviewContext } from "./leg.js"
import { dropRules } from "./annex-table.js"
import { keyOf, omittedNote, ruleExcerpt, type RuleTerms } from "./rule-excerpt.js"

const HOW = "조항 이름을 물음에 넣어 다시 묻거나 국가건설기준센터(kcsc.re.kr)의 원문을 본다"

/** 자료 폴더에 글이 없으면 undefined. 부르는 쪽이 법제처 고시로 이어 간다 */
export async function kdsLeg(ctx: ReviewContext, family: KdsFamily, name: string, terms: RuleTerms, max: number): Promise<Leg | undefined> {
  const kept = await loadKds(family)
  if (!kept) return undefined
  // 기준 수십 개를 이은 글이라, 묻지도 않은 말(목록에 걸리라고 둔 "용접", "가새골조")을 함께 찾으면 그 조항들이 자리를 차지한다
  const asks = keyOf(terms.asked.join(" "))
  const usual = terms.usual.filter((w, i) => i === 0 || asks.includes(keyOf(w)))
  const picked = ruleExcerpt({ articlesText: kept.text }, { asked: terms.asked, usual }, max)
  const note = kdsNote(kept.index, picked ? [...picked.shown.keys()].flatMap(p => p.code ? [p.code.name] : []) : [], kept.missing)
  const head = [note.text, ...(family.outside ? [`근거: ${family.outside}`] : []), ...(ctx.date ? ["⚠️ 현행 기준이다. 기준일에 시행 중이던 기준은 따로 확인한다"] : [])].join("\n")
  if (!picked) return { title: name, status: "check", text: `${head}\n물음의 말이 든 조항이 없다. ${HOW}` }
  return {
    title: `${name} — ${picked.matched.slice(0, 5).map(w => `'${w}'`).join(", ") || "관련 조항"}`,
    status: ctx.date || note.stale ? "check" : "ok",
    text: `${head}\n${dropRules(picked.text)}${omittedNote(picked.omitted, HOW)}`,
  }
}
