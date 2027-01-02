/** check_building_limits — 계획값과 한도를 견주어 준수·재확인·미달·초과를 적는다. 한도 값은 묻는 쪽이 원문에서 확인해 넣는다 */
import { z } from "zod"
import type { LawApiClient } from "../lib/api-client.js"
import { CLOSE_RATIO, judgeLimit, type Verdict } from "../lib/building/limits.js"
import { truncateResponse } from "../lib/schemas.js"
import type { ToolResponse } from "../lib/types.js"

export const CheckBuildingLimitsSchema = z.object({
  checks: z.array(z.object({
    item: z.string().max(80).describe("항목 (예: '조경면적')"),
    plan: z.number().finite().describe("계획값. 반올림하지 않은 값"),
    limit: z.number().finite().describe("한도. 법령·조례 원문에서 확인한 값이나 그것으로 계산한 값"),
    rule: z.enum(["max", "min"]).describe("max=한도 이하여야 함(건폐율·용적률·높이), min=한도 이상이어야 함(조경·주차·이격거리)"),
    unit: z.string().max(10).optional().describe("단위 (예: '㎡', '%', 'm', '대')"),
    basis: z.string().max(200).optional().describe("근거 조문"),
  })).min(1).max(50).describe("견줄 항목"),
})

const MARK: Record<Verdict, string> = { 준수: "✅ 준수", 재확인: "⚠️ 재확인", 미달: "❌ 미달", 초과: "❌ 초과" }

export async function checkBuildingLimits(_api: LawApiClient, input: z.infer<typeof CheckBuildingLimitsSchema>): Promise<ToolResponse> {
  const rows = input.checks.map(judgeLimit)
  const lines = rows.map(r => {
    const u = r.unit ?? ""
    return `${r.item} | ${r.plan}${u} | ${r.limit}${u} ${r.rule === "max" ? "이하" : "이상"} | ${r.margin}${u} | ${MARK[r.verdict]} | ${r.basis ?? "근거 미입력"}`
  })
  const notes = [
    `한도와 같거나 한도의 ${CLOSE_RATIO * 100}% 안으로 붙은 값을 재확인으로 적었다. 법령의 기준이 아니라 이 도구의 표시 기준이다`,
    ...(rows.some(r => r.verdict === "재확인") ? ["재확인 항목은 반올림하지 않은 값으로 다시 계산하고, 면적·길이를 잰 기준선과 대지면적(측량 성과·도로 후퇴)이 맞는지 본 뒤 확정한다"] : []),
    ...(rows.some(r => r.verdict !== "준수") ? ["건축법 제26조·시행규칙 별표 5의 허용오차는 대지 측량이나 건축 과정에서 부득이하게 생긴 오차에 대한 것이다. 설계 단계에서 모자라는 값을 맞추는 데 쓰지 않는다"] : []),
  ]
  return { content: [{ type: "text", text: truncateResponse(["항목 | 계획 | 한도 | 남는 값 | 판정 | 근거", ...lines, "", ...notes.map(n => `- ${n}`)].join("\n")) }] }
}
