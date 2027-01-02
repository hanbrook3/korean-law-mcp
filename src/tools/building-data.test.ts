import { mkdtemp, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { LawApiClient } from "../lib/api-client.js"
import { parcelParams } from "../lib/public-data/buildings.js"
import { zoneCode } from "../lib/public-data/land-use.js"
import { months } from "../lib/public-data/trades.js"
import { searchBuildingData, SearchBuildingDataSchema } from "./building-data.js"

const KEY = "abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGH+/=="
const PNU = "1111018400102100010"
const wrap = (items: string, total: number) => `<response><header><resultCode>00</resultCode><resultMsg>OK</resultMsg></header><body><items>${items}</items><totalCount>${total}</totalCount></body></response>`
const item = (r: Record<string, string>) => `<item>${Object.entries(r).map(([k, v]) => `<${k}>${v}</${k}>`).join("")}</item>`
const calls: URL[] = []
const serve = (answer: (url: URL) => Response | string) => vi.stubGlobal("fetch", vi.fn(async (u: string | URL) => {
  const url = new URL(String(u)); calls.push(url)
  const a = answer(url)
  return typeof a === "string" ? new Response(a, { headers: { "content-type": "application/xml;charset=utf-8" } }) : a
}))
const ask = async (input: Record<string, unknown>) => {
  const r = await searchBuildingData({} as LawApiClient, SearchBuildingDataSchema.parse(input))
  return { text: (r.content[0] as { text: string }).text, isError: !!r.isError }
}

beforeEach(async () => {
  calls.length = 0
  const file = join(await mkdtemp(join(tmpdir(), "portal-")), "key.txt")
  await writeFile(file, `인증키 : ${KEY}`)
  vi.stubEnv("PUBLIC_DATA_KEY_FILE", file)
})
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

describe("search_building_data", () => {
  it("금지에 붙은 단서를 함께 싣는다", async () => {
    serve(() => wrap(`<item><UNAME>일반상업지역</UNAME><UCODE>UQA220</UCODE><actRegList><ACT_NM>건축</ACT_NM><REG_NM>금지</REG_NM><QNODE_CONDS><RNUM>R1</RNUM></QNODE_CONDS><luInfoList><NODE_DESC>아파트</NODE_DESC><LU_REF_LAW_NM1>건축법 시행령 별표 1 제2호가목</LU_REF_LAW_NM1></luInfoList></actRegList></item><QnodeCond><QNODE_DESC>복합된 것은 제외한다</QNODE_DESC><RNUM>R1</RNUM></QnodeCond>`, 1))
    const r = await ask({ kind: "land_use", code: PNU, zones: ["일반상업지역"], use: "아파트" })
    expect(r.text).toContain("아파트 건축: 금지 (단서 있음)")
    expect(r.text).toContain("단서: 복합된 것은 제외한다")
    expect(calls[0].searchParams.get("areaCd")).toBe("11110")
  })

  it("EUC-KR 응답을 읽고, 결과 없음을 금지로 쓰지 않고 비슷한 이름을 알린다", async () => {
    // "아파트" 의 EUC-KR 바이트
    const apt = Buffer.from([0xbe, 0xc6, 0xc6, 0xc4, 0xc6, 0xae])
    serve(url => url.pathname.endsWith("DTsearchLunCd")
      ? new Response(Buffer.concat([Buffer.from("<response><header><resultCode>0</resultCode></header><body><items><item><LUN_NM>"), apt, Buffer.from("</LUN_NM></item></items></body></response>")]), { headers: { "content-type": "application/xml;charset=euc-kr" } })
      : wrap("<item><UNAME>x</UNAME><UCODE>UQA121</UCODE><actRegList><luInfoList><NODE_DESC>검색결과 없음</NODE_DESC></luInfoList></actRegList></item>", 1))
    const r = await ask({ kind: "land_use", code: "11110", zones: ["UQA121"], use: "공동주택" })
    expect(r.text).toContain("금지나 허용이라는 뜻이 아니다")
    expect(r.text).toContain("등록된 비슷한 이름: 아파트")
  })

  it("인허가는 자료 생성일이 아니라 허가일로 거르고, 쪽 번호를 늘 보낸다", async () => {
    serve(() => wrap(item({ platPlc: "가", archPmsDay: "20141212", crtnDay: "20250805" }) + item({ platPlc: "나", archPmsDay: "20250902", crtnDay: "20250902" }), 2))
    const r = await ask({ kind: "building_permit", code: "1168010300", from: "20250101", to: "20251231" })
    expect(r.text).toContain("■ 나")
    expect(r.text).not.toContain("■ 가")
    expect(calls[0].searchParams.get("pageNo")).toBe("1")
    expect(calls[0].searchParams.has("startDate")).toBe(false)
  })

  it("다 받지 못한 채 0건이면 없다고 하지 않는다", async () => {
    serve(() => wrap(item({ platPlc: "가", archPmsDay: "20141212" }).repeat(100), 9999))
    expect((await ask({ kind: "building_permit", code: "1168010300", from: "20250101" })).text).toContain("[UNCONFIRMED]")
    expect(calls).toHaveLength(15)
  })

  it("해제된 거래를 표시한다", async () => {
    serve(() => wrap(item({ aptNm: "가나", umdNm: "개포동", excluUseAr: "84.5", dealAmount: "169,000", dealYear: "2026", dealMonth: "9", dealDay: "3", cdealType: "O", cdealDay: "26.09.20" }), 1))
    const r = await ask({ kind: "apt_trade", code: "11680", from: "202609" })
    expect(r.text).toContain("2026-09-03")
    expect(r.text).toContain("㎡당 2,000만원")
    expect(r.text).toContain("[해제된 거래 26.09.20]")
  })

  it("거절 글에 키가 남지 않고 활용신청을 알린다", async () => {
    serve(() => new Response("no", { status: 403 }))
    const r = await ask({ kind: "building_register", code: PNU })
    expect(r.isError).toBe(true)
    expect(r.text).toContain("활용신청")
    vi.stubGlobal("fetch", vi.fn(async (u: string) => { throw new Error(`failed ${u}`) }))
    const f = await ask({ kind: "land_use_laws", code: "11110", zones: ["UQA121"] })
    expect(f.text).not.toContain(KEY)
    expect(f.text).not.toContain(encodeURIComponent(KEY))
  }, 20_000)

  it("동시에 셋까지만 부르고, 깨진 응답은 한 번 더 부른다", async () => {
    let now = 0, most = 0, broken = true
    vi.stubGlobal("fetch", vi.fn(async () => {
      most = Math.max(most, ++now)
      await new Promise(r => setTimeout(r, 5))
      now--
      if (broken) { broken = false; return new Response("busy") }
      return new Response(wrap(item({ platPlc: "가", mainPurpsCdNm: "단독주택" }), 1))
    }))
    const r = await Promise.all([1, 2, 3].map(() => ask({ kind: "building_register", code: PNU, detail: true })))
    expect(r.every(x => !x.isError)).toBe(true)
    expect(most).toBe(3)
  })

  it("입력을 풀이한다", async () => {
    expect(parcelParams("1111018400202100010")).toMatchObject({ platGbCd: "1", bun: "0210", ji: "0010" })
    expect(zoneCode("제2종 일반주거지역")).toBe("UQA122")
    expect(zoneCode("2종일반주거지역")).toBe("UQA122")
    expect(months("202511", "202602")).toEqual(["202511", "202512", "202601", "202602"])
    expect(months("202501", "202601")).toBeNull()
    expect((await ask({ kind: "building_register", code: "11110" })).text).toContain("[INVALID_PARAMETER]")
  })
})
