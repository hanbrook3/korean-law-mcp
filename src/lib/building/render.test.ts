import { describe, expect, it } from "vitest"
import { MAX_RESPONSE_SIZE } from "../schemas.js"
import type { Leg } from "./leg.js"
import { ALL_TOPICS } from "./match.js"
import { renderReview } from "./render.js"

const legs = (sizes: number[]): Leg[] => sizes.map((n, i) => ({ title: `갈래 ${i}`, status: "ok", text: "가나다라마 바사\n".repeat(n / 9) }))
const render = (sizes: number[]) => renderReview("머리글", ALL_TOPICS[0], [{ heading: "5. 시행령", legs: legs(sizes) }])

describe("전체 길이 맞추기", () => {
  it.each([30, 45])("넘치는 자료 %i갈래를 한도 안에서 거의 꽉 채운다", count => {
    const out = render(Array.from({ length: count }, () => 4_500))
    expect(out.length).toBeLessThanOrEqual(MAX_RESPONSE_SIZE)
    expect(out.length).toBeGreaterThan(MAX_RESPONSE_SIZE * 0.86)
  })
  it("다 들어가는 자료는 자르지 않는다", () => {
    expect(render(Array.from({ length: 35 }, () => 1_080)).match(/여기까지/)).toBeNull()
  })
})
