/** 회신 뒤 법령이 바뀌었을 수 있음을 알린다. 옛 회신은 조 번호부터 지금과 다를 수 있다 */
import { lawChangeNotes } from "./law-changes.js"
import { overturnedNotes } from "./overturned.js"
import type { QnaRecord } from "./types.js"

/** 낱말이 스쳤을 뿐인 자료(학교 일조, 다른 법의 제86조)에는 붙이지 않게 법령 이름이나 그 기준의 말로 가린다. 조 번호가 통째로 바뀌었거나 기준이 옮겨진 때. date 앞의 회신에 붙는다 */
const CHANGES: ReadonlyArray<{ date: string; re: RegExp; note: string }> = [
  { date: "2008-03-21", re: /건축법/, note: "건축법 전부개정(2008. 3. 21. 법률 제8974호) 전의 회신이라 조 번호가 지금과 다르다" },
  { date: "2016-08-12", re: /주택법/, note: "주택법 전부개정(2016. 8. 12. 시행) 전의 회신이라 주택법 조 번호가 지금과 다르다" },
  { date: "2022-12-01", re: /소방시설법|소방시설[^.」]{0,30}(?:법률|시행령|시행규칙)/, note: "소방시설법이 소방시설법과 화재예방법으로 나뉘기(2022. 12. 1. 시행) 전의 회신이다" },
  { date: "2024-09-19", re: /편의증진|장애인[^.]{0,30}편의시설/, note: "편의증진법 시행령 별표 1(대상시설) 개정(2024. 9. 19.) 전의 회신이다" },
  { date: "2026-11-12", re: /건축법[」｣]?\s*(?:시행령|영)[」｣]?\s*제86조|(?:^|[^가-힣])영\s*제86조|정북|일조\s*등의?\s*확보|일조[^.]{0,15}(?:높이|사선)\s*제한|일조권\s*(?:적용|을 위한|등 현행)/, note: "정북일조 거리 기준이 건축법 시행령 제86조제1항에서 건축법 제61조제1항으로 옮겨지기(2026. 11. 12. 시행) 전의 회신이다" },
]

/** 회신일을 모르면 발간 연도의 첫날로 본다 */
export const dateKey = (r: QnaRecord): string => r.date || (/^\d{4}/.test(r.published ?? "") ? `${r.published!.slice(0, 4)}-01-01` : "")

export function staleNotes(r: QnaRecord): string[] {
  const at = dateKey(r)
  const text = `${r.title} ${r.question} ${r.answer} ${r.laws ?? ""}`
  const notes = [...(r.tier === "court" ? overturnedNotes(r.docNo) : []), ...CHANGES.filter(c => (!at || at < c.date) && c.re.test(text)).map(c => c.note), ...lawChangeNotes(text, at)]
  return r.date ? notes : ["회신일 확인필요", ...notes]
}

/** 글에 적힌 근거 조문. 지금 조문과 견줄 자리를 알려 준다 */
export function citedArticles(r: QnaRecord): string[] {
  const text = `${r.question} ${r.answer}`.replace(/\n/g, "")
  const found = text.match(/[「｢][^」｣]{2,40}[」｣]\s*(?:제\d+조(?:의\d+)?(?:\s*제\d+항)?|별표\s*\d+(?:의\d+)?)/g) ?? []
  return [...new Set(found.map(f => f.replace(/\s+/g, " ")))].slice(0, 6)
}
