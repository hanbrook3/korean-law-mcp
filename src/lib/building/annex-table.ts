/** 별표 본문의 HTML 표를 읽을 수 있는 글로 푼다. 합쳐진 칸은 걸친 줄마다 다시 적어 줄 하나만 봐도 뜻이 통하게 한다 */
import { cleanHtml } from "../article-parser.js"

const MARK_RE = /^(?:의무|권장|○|●|◎)$/
/** 이보다 긴 칸은 걸친 줄마다 되풀이하지 않는다 */
const REPEAT_MAX = 60
const MATRIX_MIN = 5

interface Cell { text: string }

const span = (attrs: string, name: string, max: number): number =>
  Math.min(max, Math.max(1, Number(attrs.match(new RegExp(`${name}\\s*=\\s*["']?(\\d+)`, "i"))?.[1] ?? 1)))

/** 좁은 칸에 한 글자씩 끊어 적은 말("임<br>산<br>부", "의<br>무")은 붙인다 */
function cellText(inner: string): string {
  const parts = cleanHtml(inner.replace(/<br\s*\/?>/gi, "\n")).split(/\s+/).filter(Boolean)
  return parts.length > 1 && parts.every(p => p.length === 1) ? parts.join("") : parts.join(" ")
}

function gridOf(table: string): Cell[][] {
  const grid: Cell[][] = []
  table.split(/<tr\b[^>]*>/i).slice(1).forEach((row, r) => {
    grid[r] ??= []
    let c = 0
    for (const [, attrs, inner] of row.matchAll(/<t[dh]\b([^>]*)>([\s\S]*?)<\/t[dh]>/gi)) {
      while (grid[r][c]) c++
      const cell = { text: cellText(inner) }
      const cols = span(attrs, "colspan", 100)
      const rows = span(attrs, "rowspan", 500)
      for (let i = r; i < r + rows; i++) {
        grid[i] ??= []
        for (let j = c; j < c + cols; j++) grid[i][j] ??= cell
      }
      c += cols
    }
  })
  return grid.map(row => Array.from(row, cell => cell ?? { text: "" }))
}

const isMatrixRow = (row: readonly Cell[]): boolean =>
  row.some(c => MARK_RE.test(c.text)) && row.filter(c => !c.text || MARK_RE.test(c.text)).length >= MATRIX_MIN

/** 대상 × 시설 표의 한 줄: "아파트 → 의무: 주출입구 접근로, … / 권장: …" */
function matrixLine(row: readonly Cell[], heads: readonly Cell[][]): string {
  const label = [...new Set(row)].filter(c => c.text && !MARK_RE.test(c.text)).map(c => c.text).join(" > ")
  const groups = new Map<string, Set<string>>()
  row.forEach((cell, i) => {
    if (!MARK_RE.test(cell.text)) return
    const head = [...new Set(heads.map(h => h[i]?.text).filter(Boolean))].join(" ") || `${i + 1}번째 칸`
    groups.set(cell.text, (groups.get(cell.text) ?? new Set()).add(head))
  })
  return `${label} → ${[...groups].map(([mark, names]) => `${mark}: ${[...names].join(", ")}`).join(" / ")}`
}

function tableText(table: string): string {
  const grid = gridOf(table)
  /** 바로 위 머리글 줄들. 표 하나에 여러 표가 이어 붙어 오므로 한 칸짜리 줄(소제목)에서 끊는다 */
  const headsAbove = (r: number): Cell[][] => {
    let from = r
    while (from > 0 && new Set(grid[from - 1]).size > 1 && !isMatrixRow(grid[from - 1])) from--
    return grid.slice(from, r)
  }
  let heads: Cell[][] = []
  const shown = new Set<Cell>()
  return grid.map((row, r) => {
    if (isMatrixRow(row) && !(r > 0 && isMatrixRow(grid[r - 1]))) heads = headsAbove(r)
    if (isMatrixRow(row)) return matrixLine(row, heads)
    const cells = [...new Set(row)].filter(c => c.text && !(shown.has(c) && c.text.length > REPEAT_MAX))
    cells.forEach(c => shown.add(c))
    return cells.map(c => c.text).join(" | ")
  }).filter(Boolean).join("\n")
}

/** 안쪽 표부터 푼다. 표가 없으면 받은 그대로 돌려준다 */
export function tablesToText(text: string): string {
  let out = text
  for (;;) {
    const close = out.toLowerCase().indexOf("</table>")
    const open = close < 0 ? -1 : out.toLowerCase().lastIndexOf("<table", close)
    if (open < 0) return out
    out = `${out.slice(0, open)}\n${tableText(out.slice(open, close))}\n${out.slice(close + "</table>".length)}`
  }
}

/** 고시 별표는 선 문자로 그린 표로 온다. 선만 지워 글자 수를 줄인다 */
export const dropRules = (text: string): string =>
  text.replace(/[─-╿]+/g, " ").replace(/[ \t]{2,}/g, " ").replace(/\n(?:[ \t]*\n)+/g, "\n")
