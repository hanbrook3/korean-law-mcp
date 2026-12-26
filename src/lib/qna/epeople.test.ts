import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { fetchReply, listReplies, readPortalKey, wantedReply } from "./epeople.js"

const KEY = `${"a".repeat(80)}+/12==`
const answer = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }))
const item = (over: object) => ({ resultCode: "S00", resultData: { qnaTitl: "다락 높이", qstnCntnCl: "다락의 층고는", ansCntnCl: "1. 안녕&lt;br /&gt;2. &apos;건축법&apos;", regDate: "20261120", deptName: "서울특별시 건축기획과", ...over } })
let dir: string

beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), "epeople-")) })
afterEach(async () => { vi.unstubAllGlobals(); await rm(dir, { recursive: true, force: true }) })

describe("국민신문고 답변 받기", () => {
  it("설명이 섞인 파일에서 인증키를 읽고, 없으면 까닭을 알린다", async () => {
    await writeFile(join(dir, "k.txt"), `인코딩된 인증키 : ${encodeURIComponent(KEY)}\n원본 : ${KEY}`)
    expect(await readPortalKey(join(dir, "k.txt"))).toBe(KEY)
    await expect(readPortalKey(join(dir, "none.txt"))).rejects.toThrow("읽지 못했다")
  })
  it("설계에 걸리는 제목만 고른다", () => {
    expect(["다락층 높이산정방법", "가설건축물 존치기간", "의료기기 판매업", "위반건축물 단속 요청", "건축물 취득세 문의"].filter(wantedReply)).toEqual(["다락층 높이산정방법", "가설건축물 존치기간"])
  })
  it("여러 낱말의 목록에서 같은 답변은 한 번만 센다", async () => {
    vi.stubGlobal("fetch", answer({ resultCode: "S00", resultCount: "2", resultList: [{ faqNo: 7, title: "건축허가 대상" }, { faqNo: 8, title: "의료기기 판매업" }] }))
    expect(await listReplies(KEY)).toEqual(["7"])
  })
  it("맞는 글이 없는 낱말(E03)이 있어도 나머지 낱말은 받는다", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => new Response(JSON.stringify(new URL(url).searchParams.get("keyword") === "소방시설"
      ? { resultCode: "S00", resultCount: "1", resultList: [{ faqNo: 9, title: "소방시설 적용기준" }] } : { resultCode: "E03", resultMessage: "조회된 데이터가 없습니다.", resultCount: "0" }))))
    expect(await listReplies(KEY)).toEqual(["9"])
  })
  it("줄을 살려 옮기고, 민원인의 연락처가 있으면 싣지 않는다", async () => {
    vi.stubGlobal("fetch", answer(item({})))
    expect(await fetchReply(KEY, "7")).toMatchObject({ id: "epeople-7", tier: "public_reply", date: "2026-11-20", answer: "1. 안녕\n2. '건축법'", agency: "서울특별시 건축기획과" })
    vi.stubGlobal("fetch", answer(item({ qstnCntnCl: "010-1234-5678 로 연락" })))
    expect(await fetchReply(KEY, "8")).toBeNull()
  })
  it("거절당해도 오류 글에 키가 남지 않는다", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => { throw new Error(`${url} 실패`) }))
    const e = await listReplies(KEY).catch(x => x as Error) as Error
    expect(e).toBeInstanceOf(Error)
    expect(e.message).not.toContain(KEY)
    expect(e.message).not.toContain(encodeURIComponent(KEY))
  })
})
