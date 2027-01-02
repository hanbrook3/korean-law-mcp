import { describe, expect, it } from "vitest"
import { judgeLimit } from "../lib/building/limits.js"
import type { LawApiClient } from "../lib/api-client.js"
import { checkBuildingLimits, CheckBuildingLimitsSchema } from "./building-limits.js"

const min = (plan: number, limit: number, unit = "㎡") => judgeLimit({ item: "조경면적", plan, limit, rule: "min", unit })
const max = (plan: number, limit: number, unit = "%") => judgeLimit({ item: "용적률", plan, limit, rule: "max", unit })

describe("한도에 바짝 붙은 값", () => {
  it("0.01㎡와 0.005㎡ 남는 값은 재확인이다", () => {
    expect(min(200.01, 200)).toMatchObject({ verdict: "재확인", margin: 0.01 })
    expect(min(200.48, 200.475)).toMatchObject({ verdict: "재확인", margin: 0.005 })
  })
  it("넉넉하면 준수, 모자라면 아무리 작아도 미달·초과다", () => {
    expect(min(210, 200).verdict).toBe("준수")
    expect(min(200.47, 200.475)).toMatchObject({ verdict: "미달", margin: -0.005 })
    expect(max(240, 250).verdict).toBe("준수")
    expect(max(250.001, 250).verdict).toBe("초과")
    expect(max(249.99, 250).verdict).toBe("재확인")
  })
  it("한도와 같은 값은 재확인, 세는 수는 같아도 준수다", () => {
    expect(min(200, 200).verdict).toBe("재확인")
    expect(min(8, 8, "대").verdict).toBe("준수")
    expect(min(7, 8, "대").verdict).toBe("미달")
    expect(min(8.004, 8, "대").verdict).toBe("재확인")
  })
  it("도구는 남는 값과 다시 볼 것을 적는다", async () => {
    const input = CheckBuildingLimitsSchema.parse({ checks: [
      { item: "조경면적", plan: 200.48, limit: 200.475, rule: "min", unit: "㎡" }, { item: "건폐율", plan: 50, limit: 60, rule: "max", unit: "%", basis: "조례 제47조" }] })
    const text = (await checkBuildingLimits({} as LawApiClient, input)).content[0].text
    expect(text).toMatch(/조경면적 \| 200\.48㎡ \| 200\.475㎡ 이상 \| 0\.005㎡ \| ⚠️ 재확인/)
    expect(text).toMatch(/건폐율 \| 50% \| 60% 이하 \| 10% \| ✅ 준수 \| 조례 제47조/)
    expect(text).toContain("허용오차")
  })
})
