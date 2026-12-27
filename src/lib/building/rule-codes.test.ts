import { describe, expect, it } from "vitest"
import type { AdminRuleDoc } from "../admin-rule-doc.js"
import { ruleExcerpt } from "./rule-excerpt.js"

const docOf = (articlesText: string) => ({ articlesText, hasContent: true, attachments: [], annexes: [] }) as unknown as AdminRuleDoc
const pad = (code: string, from: number) => Array.from({ length: 12 }, (_, i) => `4.${from + i} 그 밖의 사항 ${i} [${code}]\n\n(1) 다른 내용을 정한다.`).join("\n\n")
const BODY = `# KDS 41 20 00 건축물 콘크리트구조 설계기준

1. 일반사항 [KDS 41 20 00]

(1) 피복두께와 처짐을 포함한다.

4. 설계 [KDS 41 20 00]

4.3 최소 피복 두께 [KDS 41 20 00]

4.3.1 현장치기콘크리트 [KDS 41 20 00]

(1) 철근의 최소 피복 두께는 다음과 같다.

| 구분 | 두께 |
| --- | --- |
4 | 벽체 | 20 mm

4.4 정착 [KDS 41 20 00]

(1) 철근의 정착은 피복 두께에 따른다.

${pad("KDS 41 20 00", 5)}

# KDS 41 50 20 목구조 부재설계

4. 설계 [KDS 41 50 20]

4.1 처짐 [KDS 41 50 20]

(1) 부재의 처짐은 경간의 1/300 이하로 한다.

${pad("KDS 41 50 20", 5)}

# KDS 41 80 20 유리구조 설계기준

4. 설계 [KDS 41 80 20]

4.3 처짐 제한 [KDS 41 80 20]

(1) 유리판의 처짐 제한은 다음과 같다.

${pad("KDS 41 80 20", 5)}`

const first = (asked: string[]) => [...ruleExcerpt(docOf(BODY), { asked, usual: [] }, 5_000)!.shown.keys()].map(p => p.label)

describe("고시 하나에 기준이 여럿 든 글", () => {
  it("윗 조항은 같은 기준 안에서 찾는다", () => {
    const parts = [...ruleExcerpt(docOf(BODY), { asked: ["피복두께"], usual: [] }, 5_000)!.shown.keys()]
    expect(parts.find(p => p.label.startsWith("4.3.1"))!.above).toContain("최소피복두께")
    expect(parts.find(p => p.label.startsWith("4.3.1"))!.above).not.toContain("처짐")
  })
  it("윗 조항 제목이 물은 말이면 본문에 스친 조항보다 앞에 싣고, 표의 줄을 조항으로 읽지 않는다", () => {
    const labels = first(["철근", "피복두께"])
    expect(labels.findIndex(l => l.startsWith("4.3.1"))).toBeLessThan(labels.findIndex(l => l.startsWith("4.4 ")))
    expect(labels.some(l => l.startsWith("4 |"))).toBe(false)
  })
  it("묻지 않은 특수 구조의 기준은 뒤로 미룬다", () => {
    expect(first(["목구조", "처짐", "제한"])[0]).toContain("KDS 41 50 20")
    expect(first(["유리구조", "처짐", "제한"])[0]).toContain("KDS 41 80 20")
  })
})
