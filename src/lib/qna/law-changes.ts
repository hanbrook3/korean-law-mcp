/** 회신·판결이 기댄 조항이 뒤에 삭제됐거나 법령이 폐지·전부개정됐는지 견준다 */
import { nameKey } from "../law-search.js"
import { GONE_LAWS, LAW_EVENTS, RENAMED_LAWS } from "./law-changes-data.js"

const NOTES_MAX = 4
/** 낫표 없이 적어도 다른 말과 헷갈리지 않는 이름 */
const BARE = "건축법|주택법|주차장법|국토의\\s*계획\\s*및\\s*이용에\\s*관한\\s*법률|도시계획법|주택건설촉진법|주택건설기준\\s*등에\\s*관한\\s*(?:규정|규칙)"
const CITE_RE = new RegExp(
  `(?:[「｢]\\s*(?:구\\s*)?([^」｣]{2,45})[」｣]|(?<![가-힣])(?:구\\s*)?((?:${BARE})(?:\\s*시행령|\\s*시행규칙)?)|(?<![가-힣])((?:같은|동)\\s*법(?:\\s*시행령|\\s*시행규칙)?))` +
  `(?:\\s*(제\\s*\\d+\\s*조(?:의\\s*\\d+)?)(?:\\s*(제\\s*\\d+\\s*항))?)?`, "g")

const gone = new Map(GONE_LAWS.map(l => [nameKey(l[0]), l]))
const renamed = new Map(RENAMED_LAWS.map(l => [nameKey(l[0]), l]))
const events = new Map(LAW_EVENTS.map(([name, whole, list]) => {
  const at = new Map<string, string>()
  for (const part of list.split(" ").filter(Boolean)) {
    const [date, units] = [part.slice(0, part.indexOf(":")), part.slice(part.indexOf(":") + 1)]
    units.split(",").forEach(u => at.set(u, date))
  }
  return [nameKey(name), { name, whole, at }]
}))

const flat = (s: string | undefined): string => (s ?? "").replace(/\s+/g, "")
const day = (iso: string): string => iso.split("-").map(Number).join(". ") + "."
const base = (law: string): string => law.replace(/\s*시행(?:령|규칙)$/, "")

export interface LawCite { law: string; article: string; paragraph: string }

/** 글에 적힌 법령과 조항. "같은 법"은 바로 앞에 나온 법으로 읽는다 */
export function lawCites(text: string): LawCite[] {
  const cites: LawCite[] = []
  let last = ""
  for (const m of text.replace(/\n/g, "").matchAll(CITE_RE)) {
    const same = m[3]
    const law = same ? last && base(last) + (same.match(/시행(?:령|규칙)$/) ? ` ${same.match(/시행(?:령|규칙)$/)![0]}` : "") : (m[1] ?? m[2]).trim()
    if (!law) continue
    last = law
    cites.push({ law, article: flat(m[4]), paragraph: flat(m[5]) })
  }
  return cites
}

/** 무거운 것부터: 삭제된 조항, 폐지된 법령, 전부개정, 이름 변경. at 은 회신·선고일(YYYY-MM-DD) */
export function lawChangeNotes(text: string, at: string): string[] {
  if (!at) return []
  const ranked: Array<[number, string]> = []
  for (const { law, article, paragraph } of lawCites(text)) {
    const key = nameKey(law)
    const dead = gone.get(key)
    if (dead) {
      ranked.push([1, `「${dead[0]}」은 지금 시행되지 않는 법령이다(${dead[2] ? `${day(dead[1])} 폐지` : `마지막 시행본 ${day(dead[1])}`})`])
      continue
    }
    const moved = renamed.get(key)
    if (moved && at < moved[2]) ranked.push([3, `「${moved[0]}」은 지금 「${moved[1]}」이다. 조 번호와 내용을 지금 법령에서 다시 본다`])
    const now = events.get(moved ? nameKey(moved[1]) : key)
    if (!now) continue
    // 전부개정 전의 조 번호는 지금 조문과 다른 조항을 가리킨다
    if (now.whole && at < now.whole) {
      if (!moved) ranked.push([2, `「${now.name}」 전부개정(${day(now.whole)} 시행) 전의 자료라 조 번호가 지금과 다를 수 있다`])
      continue
    }
    if (moved && at < moved[2]) continue
    for (const unit of article ? [article, ...(paragraph ? [article + paragraph] : [])] : []) {
      const date = now.at.get(unit)
      if (date === "-") ranked.push([0, `이 자료가 인용한 조항이 지금 법령에 없다: 「${now.name}」 ${unit}. 옛 조 번호이거나 원문이 잘못 적은 번호일 수 있다`])
      else if (date && at < date) ranked.push([0, `이 자료가 인용한 조항이 뒤에 삭제됐다: 「${now.name}」 ${unit}(${day(date)} 개정). 그 조항에 기댄 결론은 지금 기준으로 쓰지 않는다`])
    }
  }
  return [...new Set(ranked.sort((a, b) => a[0] - b[0]).map(r => r[1]))].slice(0, NOTES_MAX)
}
