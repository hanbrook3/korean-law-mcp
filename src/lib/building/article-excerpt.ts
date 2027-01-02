/**
 * 긴 조문에서 물음에 맞는 호를 먼저 싣는다.
 * 앞에서부터 자르면 건축법 시행령 제119조처럼 뒤쪽에 있는 호(제9호 층수)가 통째로 빠진다
 */
import { nameKey } from "../law-search.js"
import { excerpt } from "./words.js"

interface Piece { text: string; label: string; head: string; para: number }

const PARA_RE = /^[①-⑳㉑-㉟]/
const ITEM_RE = /^(\d+(?:의\d+)?)\.\s/
const HEAD_MAX = 40
/** 이보다 좁은 자리에는 추려 싣지 않는다 */
const MIN_PIECE = 300
/** 표제에 든 말은 본문에 스친 말보다 훨씬 무겁다 */
const HEAD_WEIGHT = 10

const headOf = (line: string): string => {
  const bare = line.replace(ITEM_RE, "").replace(PARA_RE, "").trim()
  const colon = bare.indexOf(":")
  return (colon > 0 && colon <= HEAD_MAX ? bare.slice(0, colon) : bare.slice(0, HEAD_MAX)).trim()
}

/** 조문을 [앞머리, 항, 호]로 나눈다. 목과 세목은 제 호에 붙여 둔다 */
function piecesOf(text: string): { intro: string; paras: string[]; pieces: Piece[] } {
  const intro: string[] = []
  const paras: string[] = []
  const pieces: Piece[] = []
  let push = (line: string): void => { intro.push(line) }
  for (const line of text.split("\n")) {
    const item = line.match(ITEM_RE)
    if (PARA_RE.test(line)) {
      const para = paras.push(line) - 1
      push = l => { paras[para] += `\n${l}` }
    } else if (item) {
      const para = paras.length - 1
      const piece: Piece = { text: line, label: `${para >= 0 ? paras[para][0] : ""}제${item[1].replace("의", "호의")}${item[1].includes("의") ? "" : "호"} ${headOf(line)}`, head: headOf(line), para }
      pieces.push(piece)
      push = l => { piece.text += `\n${l}` }
    } else push(line)
  }
  return { intro: intro.join("\n"), paras, pieces }
}

/** 호가 없는 항은 그 자체를 한 조각으로 본다. 호가 있는 항의 첫 줄은 그 호를 실을 때 따라붙는다 */
function withPlainParas(paras: readonly string[], pieces: readonly Piece[]): Piece[] {
  return paras.flatMap((text, para) => {
    const own = pieces.filter(p => p.para === para)
    return own.length > 0 ? own : [{ text, label: `${text[0]} ${headOf(text)}`, head: "", para: -2 - para }]
  })
}

/** 물음의 말이 하나도 걸리지 않거나 호로 나뉘지 않은 조문이면 null */
export function articleExcerpt(text: string, core: readonly string[], asked: readonly string[], max: number): string | null {
  const { intro, paras, pieces } = piecesOf(text.trim())
  const all = paras.length > 0 ? [...pieces.filter(p => p.para === -1), ...withPlainParas(paras, pieces)] : pieces
  if (all.length < 3) return null
  const weights = new Map([...asked.map(w => [nameKey(w), 1] as const), ...core.map(w => [nameKey(w), 2] as const)])
  // 모든 조각에 나오는 말은 가르는 힘이 없다
  const words = [...weights].filter(([w]) => w && !all.every(p => nameKey(p.text).includes(w)))
  const scoreOf = (p: Piece): number => words.reduce((sum, [w, n]) =>
    sum + n * (nameKey(p.head).includes(w) ? HEAD_WEIGHT : nameKey(p.text).includes(w) ? 1 : 0), 0)
  const order = all.map((piece, i) => ({ piece, i, score: scoreOf(piece) })).sort((a, b) => b.score - a.score || a.i - b.i)
  if (order[0].score === 0) return null
  const chosen = new Map<number, string>()
  const opened = new Set<number>()
  let left = max - intro.length
  for (const { piece, i, score } of order) {
    const lead = piece.para >= 0 && !opened.has(piece.para) ? paras[piece.para].length : 0
    const room = left - lead
    const whole = piece.text.length <= room
    if (!whole && (score === 0 || room < MIN_PIECE)) continue
    const shown = whole ? piece.text : `${excerpt(piece.text, words.map(([w]) => w), room - 60)}\n✂️ 이 호는 물음의 말이 든 줄만 추렸다`
    chosen.set(i, shown)
    if (piece.para >= 0) opened.add(piece.para)
    left = room - shown.length
  }
  const done = new Set<number>()
  const body = all.flatMap((piece, i) => {
    const shown = chosen.get(i)
    if (shown === undefined) return []
    const lead = piece.para >= 0 && !done.has(piece.para) ? [paras[piece.para]] : []
    done.add(piece.para)
    return [...lead, shown]
  })
  const omitted = all.filter((_, i) => !chosen.has(i)).map(p => p.label)
  const note = omitted.length > 0 ? `✂️ 원문 ${text.trim().length.toLocaleString("en-US")}자 가운데 물음에 맞는 항·호를 먼저 실었다. 싣지 않은 것: ${omitted.join(" / ")}` : ""
  return [intro, ...body, note].filter(Boolean).join("\n")
}
