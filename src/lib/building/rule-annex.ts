/** 고시 별표에서 물음에 맞는 부분을 고른다. 치수와 기준값은 본문이 아니라 별표에 있는 고시가 많다 */
import type { AdminRuleDoc } from "../admin-rule-doc.js"
import { dropRules } from "./annex-table.js"
import { headOf, keyOf, pickParts, type Part, type RuleTerms } from "./rule-excerpt.js"

/** 이보다 짧은 별표는 나누지 않는다. 기준표와 그 지역 구분·주석이 따로 떨어지면 값을 잘못 읽는다 */
const WHOLE_MAX = 1_800
/** 자리가 남는다고 덜 맞는 별표까지 실으면 전체 한도에 밀려 법령 별표가 잘린다 */
const FLOOR = 0.6
const FORM = /신청서|결과서|확인서|통지서|증명서|서식|대장/
const HEAD_RE = /\n(?=\s{0,3}(?:\d{1,2}(?:\.\d{1,2})*\.?|[가-하]\.)\s)/

const isForm = (a: { title: string; content: string }): boolean => FORM.test(a.title) || /별지\s*제?\s*\d+/.test(a.content.slice(0, 200))

export interface AnnexExcerpt { titles: string[]; text: string; omitted: number }

/** 물음의 말이 절반 이상 든 부분만 후보로 본다. "공동주택" 한 마디로 무관한 별표를 싣지 않는다 */
export function annexExcerpt(doc: AdminRuleDoc, terms: RuleTerms, max: number, shown?: string): AnnexExcerpt | null {
  const asked = [...new Set(terms.asked.map(keyOf))].filter(Boolean)
  if (asked.length === 0) return null
  const parts = (doc.annexes ?? [])
    .filter(a => a.content.trim() && !isForm(a) && !(shown && new RegExp(shown).test(a.title || a.content.slice(0, 100))))
    .flatMap((a): Array<Part & { title: string }> => {
      const text = dropRules(a.content).trim()
      const title = a.title || headOf(text)
      return (text.length <= WHOLE_MAX ? [text] : text.split(HEAD_RE)).map(t =>
        ({ title, label: headOf(t), text: t.trim(), own: keyOf(t), above: keyOf(title), general: /정의|적용\s*범위|인용\s*규격/.test(headOf(t)) }))
    })
  const enough = parts.filter(p => asked.filter(w => p.own.includes(w) || p.above.includes(w)).length >= Math.ceil(asked.length / 2) && asked.some(w => p.own.includes(w)))
  const picked = pickParts(enough, terms, max, FLOOR)
  if (!picked) return null
  const used = enough.filter(p => picked.shown.has(p))
  const titles = [...new Set(used.map(p => p.title))]
  return {
    titles, omitted: parts.length - used.length,
    text: titles.map(title => `[${title}]\n${used.filter(p => p.title === title).map(p => picked.shown.get(p)).join("\n…\n")}`).join("\n\n"),
  }
}
