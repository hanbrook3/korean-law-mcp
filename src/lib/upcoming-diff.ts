/**
 * 시행예정본 대조의 조문 밖 부분: 부칙의 시행일 조항과 별표.
 * 조문만 견주면 별표만 바뀌는 개정이 "바뀌는 조 0개"로 끝난다(도시교통정비 촉진법 시행령 제36683호, 2027-01-02 실측).
 */
import { cleanHtml } from "./article-parser.js"
import { toArray } from "./xml-parser.js"

const MAX_LINES = 12

/** 중첩 배열·문자열 → 줄 */
const linesOf = (v: unknown): string[] =>
  v == null ? [] : Array.isArray(v) ? v.flatMap(linesOf) : String(v).split(/\n/).map(s => cleanHtml(s).trim()).filter(Boolean)

const digits = (v: unknown) => String(v ?? "").replace(/\D/g, "").replace(/^0+/, "")

/** 그 공포번호 부칙의 시행일 조항(단서·각 호 포함) 원문. 없으면 빈 글 */
export function effectiveClause(lawJson: any, promNo: string): string {
  const no = digits(promNo)
  if (!no) return ""
  const unit = toArray<any>(lawJson?.법령?.부칙?.부칙단위).find(u => digits(u?.부칙공포번호) === no)
  const lines = linesOf(unit?.부칙내용).filter(l => !/^부\s*칙(?:\s*<|\s*$)/.test(l))
  const start = lines.findIndex(l => /시행일\s*\)|시행한다/.test(l))
  if (start < 0) return ""
  const rest = lines.slice(start + 1)
  const end = rest.findIndex(l => /^제\s*\d+\s*조|^[②-⑳]/.test(l))
  return [lines[start], ...(end < 0 ? rest : rest.slice(0, end))].join("\n")
}

interface Annex { label: string; lines: string[] }

/** 견줄 때 쓰는 꼴: 개정일 표시와 빈칸을 뺀다(표의 칸 맞춤 빈칸은 내용이 아니다) */
const bare = (l: string) => l.replace(/<(?:개정|신설|전문개정|타법개정)[^>]*>/g, "").replace(/\s+/g, "")

function annexes(lawJson: any): Map<string, Annex> {
  const out = new Map<string, Annex>()
  for (const u of toArray<any>(lawJson?.법령?.별표?.별표단위)) {
    const kind = String(u?.별표구분 ?? "별표").trim(), no = Number(u?.별표번호) || 0, br = Number(u?.별표가지번호) || 0
    const num = no ? `${no}${br ? `의${br}` : ""}` : ""
    const title = cleanHtml(String(u?.별표제목 ?? "")).replace(/\s+/g, " ")
    const head = kind === "서식" ? `별지 ${no ? `제${no}호${br ? `의${br}` : ""}` : ""}서식` : `${kind}${num ? ` ${num}` : ""}`
    out.set(`${kind}|${no}|${br}`, { label: `${head}${title ? `(${title})` : ""}`, lines: linesOf(u?.별표내용) })
  }
  return out
}

/** 별표·서식 대조. unreadable 은 글이 없어(그림 등) 견주지 못한 것 */
export function annexChanges(before: any, after: any): { changes: string[]; unreadable: string[] } {
  const a = annexes(before), b = annexes(after)
  const changes: string[] = [], unreadable: string[] = []
  for (const key of new Set([...a.keys(), ...b.keys()])) {
    const x = a.get(key), y = b.get(key)
    if (!x) { changes.push(`${y!.label} 신설`); continue }
    if (!y) { changes.push(`${x.label} 삭제`); continue }
    if (!x.lines.length || !y.lines.length) { unreadable.push(y.label); continue }
    const was = new Set(x.lines.map(bare)), now = new Set(y.lines.map(bare))
    const diff = [
      ...x.lines.filter(l => !now.has(bare(l))).map(l => `- ${l}`),
      ...y.lines.filter(l => !was.has(bare(l))).map(l => `+ ${l}`),
    ]
    const renamed = bare(x.label) !== bare(y.label)
    // 줄 모음이 같아도 순서나 횟수가 다르면 바뀐 것이다
    const moved = !diff.length && x.lines.map(bare).join("") !== y.lines.map(bare).join("")
    if (!diff.length && !renamed && !moved) continue
    const head = renamed ? `${x.label} → ${y.label}` : y.label
    const removed = diff.filter(l => l[0] === "-"), added = diff.filter(l => l[0] === "+")
    const half = MAX_LINES / 2
    const shown = diff.length <= MAX_LINES ? diff : [...removed.slice(0, Math.max(half, MAX_LINES - added.length)), ...added.slice(0, Math.max(half, MAX_LINES - removed.length))]
    changes.push([head, ...shown, ...(diff.length > shown.length ? [`… 외 ${diff.length - shown.length}줄`] : []), ...(moved ? ["(줄의 순서나 나뉜 자리만 다름)"] : [])].join("\n"))
  }
  return { changes, unreadable }
}
