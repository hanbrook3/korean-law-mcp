/**
 * MST 만 준 조회가 시행 전 문구를 현행처럼 내보내던 결함.
 * 실측(2027-01-02): 건축법 시행령 MST 293829(시행 2027-01-01) 제61조를 target=law 로 받으면 먼저 공포됐지만
 * 2027-04-07 시행인 문구가 섞여 온다. 같은 MST 에 efYd=20270101 을 붙인 eflaw 는 그날의 문구를 준다.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { LawApiClient } from "./api-client.js"
import { lawCache } from "./cache.js"
import { versionNote } from "./mst-version.js"
import { getLawText } from "../tools/law-text.js"
import { getArticleDetail } from "../tools/article-detail.js"

const body = (text: string, ef = "20270101") => JSON.stringify({ 법령: {
  기본정보: { 법령명_한글: "건축법 시행령", 시행일자: ef, 공포일자: "20261230", 법령ID: "002118" },
  조문: { 조문단위: { 조문여부: "조문", 조문번호: "61", 조문제목: "마감재료", 조문내용: `제61조(마감재료) ${text}` } },
} })
const res = (b: string) => new Response(b, { status: 200, headers: { "content-type": "application/json" } })
function stub(reply: (url: string) => Response) {
  const urls: string[] = []
  vi.stubGlobal("fetch", vi.fn(async (u: string) => { urls.push(String(u)); return reply(String(u)) }))
  return urls
}
const client = () => new LawApiClient({ apiKey: "test" })

describe("MST 만 준 조회는 그 공포본의 시행일로 다시 받는다", () => {
  beforeEach(() => lawCache.clear())
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

  it("시행 전 문구가 아니라 시행일 당시 문구를 준다", async () => {
    const urls = stub(u => res(u.includes("target=law&") ? body("시행 전 문구") : body("지금 문구")))
    const t = (await getLawText(client(), { mst: "293829", jo: "제61조" })).content[0].text
    expect(t).toContain("지금 문구")
    expect(t).not.toContain("시행 전 문구")
    expect(urls[1]).toMatch(/target=eflaw.*MST=293829.*JO=006100.*efYd=20270101/)
  })

  it("같은 MST 를 다시 부르면 시행일을 알고 있어 한 번에 받는다", async () => {
    const urls = stub(u => res(u.includes("target=law&") ? body("시행 전 문구") : body("지금 문구")))
    const c = client()
    await c.getLawText({ mst: "293829", jo: "006100" })
    await c.getLawText({ mst: "293829", jo: "005200" })
    expect(urls).toHaveLength(3)
    expect(urls[2]).toContain("target=eflaw")
  })

  it("시행일 판이 없으면 공포본 글을 주되 시행 전 문구일 수 있다고 알린다", async () => {
    stub(u => res(u.includes("target=law&") ? body("공포본 문구") : "{}"))
    const c = client()
    const t = (await getLawText(c, { mst: "293829", jo: "제61조" })).content[0].text
    expect(t).toContain("공포본 문구")
    expect(t).toContain("시행 전 문구가 섞였을 수 있음")
    expect((await getArticleDetail(c, { mst: "293829", jo: "제61조" })).content[0].text).toContain("시행 전 문구가 섞였을 수 있음")
  })

  it("시행일 판 조회가 장애로 실패하면 공포본 글로 대신하지 않고 오류로 낸다", async () => {
    vi.useFakeTimers()
    stub(u => u.includes("target=law&") ? res(body("시행 전 문구")) : new Response("", { status: 500 }))
    const p = client().getLawText({ mst: "293829" })
    const check = expect(p).rejects.toThrow(/법제처 서버 오류/)
    await vi.advanceTimersByTimeAsync(20_000)
    await check
  })

  it("머리 정보만 볼 때는 한 번만 부른다", async () => {
    const urls = stub(() => res(body("문구")))
    await client().getLawText({ mst: "293829", jo: "000100", headOnly: true })
    expect(urls).toHaveLength(1)
  })
})

describe("versionNote", () => {
  it("아직 시행되지 않은 판이면 시행일과 오늘 판 보는 법을 적는다", () => {
    const n = versionNote({ 기본정보: { 시행일자: "20270407", 법령ID: "002118" } }, "20270102")
    expect(n).toContain("시행 예정")
    expect(n).toContain("2027.04.07")
    expect(n).toContain('lawId="002118"')
  })
  it("시행 중인 판이면 아무것도 적지 않는다", () => {
    expect(versionNote({ 기본정보: { 시행일자: "20270101" } }, "20270102")).toBe("")
  })
})
