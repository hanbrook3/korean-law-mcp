/** search_building_data — 공공데이터포털의 토지이용규제·건축HUB·실거래가 조회. 법제처 한도를 쓰지 않는다 */
import { z } from "zod"
import type { LawApiClient } from "../lib/api-client.js"
import { formatToolError } from "../lib/errors.js"
import { ledger, permits } from "../lib/public-data/buildings.js"
import { portalKeyFile } from "../lib/public-data/client.js"
import { landUse, landUseLaws, ZONE_NAMES, zoneCode } from "../lib/public-data/land-use.js"
import { MAX_MONTHS, months, trades } from "../lib/public-data/trades.js"
import { readPortalKey } from "../lib/qna/epeople.js"
import { truncateResponse } from "../lib/schemas.js"
import type { ToolResponse } from "../lib/types.js"

export const SearchBuildingDataSchema = z.object({
  kind: z.enum(["land_use", "land_use_laws", "building_register", "building_permit", "housing_permit", "land_trade", "apt_trade", "presale_trade"])
    .describe("land_use=용도지역에서 그 용도가 되는지, land_use_laws=용도지역에 걸린 법령·조례 조항, building_register=건축물대장, building_permit=건축인허가, housing_permit=주택인허가(사업계획승인), land_trade=토지 매매, apt_trade=아파트 매매, presale_trade=분양권 전매 실거래가"),
  code: z.string().regex(/^(?:\d{5}|\d{10}|\d{19})$/).describe("지역 코드. 필지고유번호(PNU) 19자리, 법정동코드 10자리, 시·군·구코드 5자리. building_register 는 19자리, 인허가는 19자리(그 지번) 또는 10자리(그 동 전체), 나머지는 앞 5자리만 쓴다"),
  zones: z.array(z.string().max(30)).min(1).max(5).optional().describe("land_use·land_use_laws 에 필요. 용도지역·지구·구역 이름 또는 코드 (예: ['제2종일반주거지역'], ['UQA122'])"),
  use: z.string().max(60).optional().describe("land_use 에 필요. 세부 용도 이름 (예: '아파트', '일반음식점', '오피스텔')"),
  from: z.string().regex(/^\d{4}(?:0[1-9]|1[0-2])(?:\d{2})?$/).optional().describe("인허가: 허가일 시작(YYYYMMDD). 실거래가: 계약월 시작(YYYYMM, 필수)"),
  to: z.string().regex(/^\d{4}(?:0[1-9]|1[0-2])(?:\d{2})?$/).optional().describe(`끝 날짜나 달. 실거래가는 비우면 from 한 달, 최대 ${MAX_MONTHS}개월`),
  text: z.string().max(60).optional().describe("결과 거르기. 인허가는 용도·지역·건물명, 실거래가는 동·단지명"),
  detail: z.boolean().default(false).describe("대장·지번별 인허가에서 층별개요와 대수선·부대시설까지 싣는다"),
  limit: z.number().int().min(1).max(100).default(20).describe("실을 건수 (기본 20)"),
})

type Input = z.infer<typeof SearchBuildingDataSchema>
const text = (body: string, isError = false): ToolResponse => ({ content: [{ type: "text", text: truncateResponse(body) }], ...(isError ? { isError } : {}) })
class InputError extends Error {}

async function run(key: string, i: Input): Promise<string> {
  const area = i.code.slice(0, 5)
  if (i.kind === "land_use" || i.kind === "land_use_laws") {
    if (!i.zones) throw new InputError("zones 에 용도지역 이름을 넣는다")
    const codes = i.zones.map(z => {
      const code = zoneCode(z)
      if (!code) throw new InputError(`'${z}' 의 코드를 모른다. 코드(예: UQA122)를 넣거나 다음 이름을 쓴다: ${ZONE_NAMES.join(", ")}`)
      return code
    })
    if (i.kind === "land_use_laws") return landUseLaws(key, area, codes)
    if (!i.use?.trim()) throw new InputError("use 에 세부 용도 이름을 넣는다 (예: '아파트')")
    return landUse(key, area, codes, i.use.trim())
  }
  if (i.kind === "building_register" || i.kind === "building_permit" || i.kind === "housing_permit") {
    if (i.code.length === 5 || (i.kind === "building_register" && i.code.length !== 19)) throw new InputError("건축물대장은 PNU 19자리, 인허가는 PNU 19자리나 법정동코드 10자리가 필요하다")
    if ([i.from, i.to].some(d => d && d.length !== 8)) throw new InputError("허가일은 YYYYMMDD 로 넣는다")
    const q = { code: i.code, from: i.from, to: i.to, text: i.text?.trim(), detail: i.detail, limit: i.limit }
    return i.kind === "building_register" ? ledger(key, q) : permits(key, i.kind === "building_permit" ? "permit" : "housing", q)
  }
  const list = i.from && months(i.from.slice(0, 6), (i.to ?? i.from).slice(0, 6))
  if (!list) throw new InputError(`실거래가는 from 에 계약월(YYYYMM)을 넣고, 기간은 ${MAX_MONTHS}개월까지다`)
  return trades(key, i.kind, area, list, i.text?.trim(), i.limit)
}

export async function searchBuildingData(_api: LawApiClient, input: Input): Promise<ToolResponse> {
  try {
    const keyFile = await portalKeyFile()
    if (!keyFile) return text("[NOT_CONFIGURED] 이 서버에는 공공데이터포털 인증키 파일(PUBLIC_DATA_KEY_FILE)이 설정되지 않았다", true)
    const body = await run(await readPortalKey(keyFile), input)
    return text(`${body}\n\n출처: 국토교통부, 공공데이터포털`, /^\[(?:NOT_FOUND|UNCONFIRMED)\]/.test(body))
  } catch (error) {
    if (error instanceof InputError) return text(`[INVALID_PARAMETER] ${error.message}`, true)
    return formatToolError(error, "search_building_data")
  }
}
