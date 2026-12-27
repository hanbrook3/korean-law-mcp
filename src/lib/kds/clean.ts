/**
 * 건설기준 한글 파일을 푼 글 다듬기. 표지·차례와 집필위원 명단을 빼고 조항 제목 줄 뒤에 "[KDS 14 31 25]"를 붙인다.
 * rule-excerpt.ts 가 이 표시로만 조항을 나누므로 번호로 시작하는 표의 줄을 조항으로 읽지 않는다
 */
const HEAD = /^(\d+(?:\.\d+)*)\.? (?=\S)([^|]{1,110})$/

/** 본문의 처음이나 끝을 찾지 못하면 던진다. 잘린 글을 기준으로 싣지 않으려는 것이다 */
export function cleanKds(code: string, name: string, raw: string): string {
  const end = raw.match(/^(?:\d{4}년 )?집필위원.*$/m)
  if (!end) throw new Error("본문이 끝나는 자리를 찾지 못했다")
  const text = raw.slice(0, end.index)
    .replace(/!\[image\]\([^)]*\)/g, "").replace(/<br>/g, " ").replace(/<\/?u>/g, "")
    .replace(/^\*{2,3}(\d+)\*{2,}\. /gm, "**$1. ")
    .replace(/^(?:#+ |\*\*)?(\d+(?:\.\d+)*\.? .*?)(?:\*\*)?[ \t]*$/gm, (all, line: string) => line.length < 80 ? line.replace(/\*\*/g, "") : all)
    .replace(/^(?:#+ |\*\*)?(\d{1,2}) ?\. ?(?=[가-힣])(.{1,40}?)(?:\*\*)?[ \t]*$/gm, "$1. $2")
  // 본문에 "1. 일반사항" 줄이 없는 기준이 있다(KDS 42 50 10). 쪽 번호 없는 "1.1 목적"이 본문의 첫 줄이다
  const start = text.search(/^1\s?\. ?(?:일반|총칙)(?!.*(?:\d|~)$)/m)
  const from = start >= 0 ? start : text.search(/^1\.1 목적$/m)
  if (from < 0) throw new Error("본문이 시작하는 자리를 찾지 못했다")
  let top = 0
  const lines = text.slice(from).split("\n").map(line => {
    const m = line.match(HEAD)
    if (!m || /(?:다|[.:：;])\s*$/.test(m[2])) return line
    // 큰 번호는 차례대로만 는다. 부록의 "1. …" 목록과 표의 줄을 조항으로 읽지 않는다
    const num = Number(m[1].split(".")[0])
    const next = m[1].includes(".") ? num === top || num === top + 1 : num === top + 1 && /^\d+\. /.test(line)
    if (!next) return line
    top = num
    return `${line.trimEnd()} [${code}]`
  })
  return `# ${code} ${name}\n\n${lines.join("\n").replace(/\n{3,}/g, "\n\n").trim()}`
}

const plain = (s: string): string => s.replace(/\$[^$]*\$/g, "").replace(/[^0-9A-Za-z가-힣.%]+/g, "")
const ENTITIES: Record<string, string> = { "&nbsp;": " ", "&lt;": "<", "&gt;": ">", "&amp;": "&", "&quot;": "\"" }

/** 센터 화면의 본문 줄 가운데 다듬은 글에 그대로 있는 비율. 수식 그림이 든 줄은 견줄 수 없어 뺀다 */
export function coverage(html: readonly string[], text: string): { ratio: number; lines: number } {
  const body = plain(text.replace(/ \[KDS \d\d \d\d \d\d\]$/gm, "").replace(/<\/?\w+>/g, ""))
  const lines = html.flatMap(h => h.split(/<\/p>|<br ?\/?>|<\/td>/i)).filter(p => !/<img/i.test(p))
    .map(p => plain(p.replace(/<[^>]+>/g, "").replace(/&\w+;/g, e => ENTITIES[e] ?? " "))).filter(p => p.length >= 6)
  return { ratio: lines.length ? lines.filter(l => body.includes(l)).length / lines.length : 0, lines: lines.length }
}
