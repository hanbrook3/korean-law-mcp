import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { LawApiClient } from "../api-client.js"
import { adminRuleLegs } from "../building/admin-rules.js"
import { ALL_TOPICS } from "../building/match.js"
import { cleanKds, coverage } from "./clean.js"
import type { KcscEntry } from "./kcsc.js"
import { refreshKds, type KdsSource } from "./refresh.js"
import { kdsLeg } from "../building/rule-kds.js"
import { familyOf, KDS_FAMILIES, kdsNote, loadKds, readIndex } from "./store.js"

const RAW = `KDS 14 31 25\n강구조 연결 설계기준\n\n목차\n1. 일반사항 1\n1.1 목적 1\n\n## 1. 일반사항\n\n**1.1 목적**\n\n(1) 이 기준은 연결부를 정한다.\n\n4. 설계\n\n4.1.1 고장력볼트\n\n(4) 중심간 거리는 공칭직경의 2.5배를 최소거리로 한다.\n\n| 구분 | 값 |\n2.5 배 | 값\n\n2024년 집필위원 명단\n홍길동`
const part = (code: string, name: string, body: string) => `# ${code} ${name}\n\n1. 일반사항 [${code}]\n\n4. 설계 [${code}]\n\n4.1 고장력볼트 [${code}]\n\n(1) ${body}`
const steel: KcscEntry = { code: "KDS 14 31 25", name: "강구조 연결 설계기준 (하중저항계수설계법)", ymd: "2024-05-03", id: 5309 }

describe("cleanKds", () => {
  it("차례와 집필위원을 빼고 조항 제목에만 기준 번호를 붙인다", () => {
    const text = cleanKds("KDS 14 31 25", "강구조 연결 설계기준", RAW)
    expect(text.startsWith("# KDS 14 31 25 강구조 연결 설계기준\n\n1. 일반사항 [KDS 14 31 25]\n\n1.1 목적 [KDS 14 31 25]")).toBe(true)
    expect(text).toContain("4.1.1 고장력볼트")
    expect(text).not.toContain("홍길동")
    expect(text).not.toMatch(/2\.5 배 .*\[KDS/)
  })
  it("끝을 찾지 못하면 던진다", () => expect(() => cleanKds("KDS 14 31 25", "이름", "1. 일반사항\n\n본문")).toThrow("끝나는"))
  it("화면 본문과 견준 비율을 준다. 수식 그림이 든 줄은 세지 않는다", () => {
    const html = ["<p>(4) 중심간 거리는 공칭직경의 <b>2.5배</b>를 최소거리로 한다.</p>", "<p>두께는 <img src=\"x\">로 한다</p>", "<p>거리는 3배를 최소거리로 한다.</p>"]
    expect(coverage(html, cleanKds("KDS 14 31 25", "이름", RAW))).toEqual({ ratio: 0.5, lines: 2 })
  })
})

describe("건설기준 자료 폴더", () => {
  let dir = ""
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "kds-"))
    vi.stubEnv("BUILDING_QNA_DB", join(dir, "building-qna.jsonl.gz"))
  })
  afterEach(async () => { vi.unstubAllEnvs(); await rm(dir, { recursive: true }) })

  const index = (pending = {}, checkedAt = new Date().toISOString()) => writeFile(join(dir, "kds-index.json"), JSON.stringify({ checkedAt, codes: { [steel.code]: { name: steel.name, ymd: steel.ymd, id: steel.id } }, pending }))
  const family = familyOf("KDS 14 31 00(강구조 설계기준)")!

  it("언제 견준 것인지 모르는 글은 주지 않는다", async () => {
    await writeFile(join(dir, "kds-14-31.txt"), part(steel.code, steel.name, "본문"))
    expect(await loadKds(family)).toBeUndefined()
  })

  it("강구조는 법제처를 부르지 않고 센터 원문과 개정일을 싣는다", async () => {
    await writeFile(join(dir, "kds-14-31.txt"), `${part("KDS 14 30 25", "강구조 연결 설계기준 (허용응력설계법)", "고장력볼트의 허용응력은 다음과 같다.")}\n\n${part(steel.code, steel.name, "고장력볼트의 중심간 거리는 2.5배로 한다.")}`)
    await index()
    const searchAdminRule = vi.fn(async () => "<AdmRulSearch></AdmRulSearch>")
    const ctx = { api: { searchAdminRule } as unknown as LawApiClient, reads: { left: 0 }, annexReads: { left: 0 } }
    const topic = ALL_TOPICS.find(t => t.id === "structure")!
    const source = adminRuleLegs(ctx, topic, { extras: 1, search: false }, "강구조 고장력볼트 간격").find(s => s.title.startsWith("KDS 14 31 00"))!
    const leg = [await source.work()].flat()[0]
    expect(leg.status).toBe("ok")
    expect(leg.text).toContain("KDS 14 31 25 2024-05-03")
    expect(leg.text).toContain("제2024-223호")
    expect(leg.text.indexOf("2.5배")).toBeGreaterThan(0)
    expect(searchAdminRule).not.toHaveBeenCalled()
  })

  it("묻지 않은 말로 걸린 조항이나 다른 재료의 기준보다 물은 조항을 먼저 싣는다", async () => {
    const weld = Array.from({ length: 12 }, (_, i) => `4.1.2.${i + 1} 필릿용접 ${i + 1} [${steel.code}]\n필릿용접과 볼트, 가새골조의 용접 기준이다. ${"용접 ".repeat(60)}`).join("\n\n")
    await writeFile(join(dir, "kds-14-31.txt"), part(steel.code, steel.name, `${weld}\n\n4.1.1.10 이음부 설계세칙 [${steel.code}]\n고장력볼트의 구멍중심 간의 거리는 공칭직경의 2.5배 이상으로 한다.`))
    await index()
    const leg = (await kdsLeg({} as never, family, "강구조", { asked: ["고장력볼트", "구멍", "간격", "연단거리"], usual: ["강구조", "용접", "필릿용접", "가새골조"] }, 1500))!
    expect(leg.text).toContain("2.5배")
    const wood = "KDS 41 50 30", rc = "KDS 41 30 10"
    await writeFile(join(dir, "kds-41.txt"), `${part(wood, "목구조 접합부의 설계", `4.5.5.2 연단거리 [${wood}]\n볼트 구멍의 연단거리와 간격은 목재에 따른다. ${"목재 ".repeat(250)}`)}\n\n${part(rc, "건축물 강구조 설계기준", `3.1.2 접합재료 [${rc}]\n고장력볼트 구멍은 이 기준에 따른다. ${"강재 ".repeat(250)}`)}`)
    await writeFile(join(dir, "kds-index.json"), JSON.stringify({ checkedAt: new Date().toISOString(), codes: { [wood]: { name: "목구조 접합부의 설계", ymd: "2022-10-11", id: 1 }, [rc]: { name: "건축물 강구조 설계기준", ymd: "2022-10-11", id: 2 } }, pending: {} }))
    const both = (await kdsLeg({} as never, familyOf("건축구조기준")!, "구조기준", { asked: ["고장력볼트", "구멍", "간격", "연단거리"], usual: ["중요도"] }, 1000))!
    expect(both.text).toContain("고장력볼트 구멍은 이 기준에 따른다")
    expect(both.text).not.toContain("목재에 따른다")
  })

  it("받지 못한 개정판과 오래된 대조를 알린다", async () => {
    await writeFile(join(dir, "kds-14-31.txt"), part(steel.code, steel.name, "본문"))
    await index({ [steel.code]: "2027-01-01 개정판을 받지 못해 옛 글을 실었다", "KDS 14 31 90": "싣지 못했다", "KDS 41 12 00": "다른 묶음" })
    const kept = (await loadKds(family))!
    expect(kept.missing).toEqual(["KDS 14 31 90"])
    const note = kdsNote(kept.index, [`${steel.code} 이름`], kept.missing)
    expect(note).toMatchObject({ stale: true, text: expect.stringContaining("2027-01-01 개정판") })
    expect(kdsNote({ ...kept.index, pending: {}, checkedAt: "2020-01-01T00:00:00Z" }, []).stale).toBe(true)
  })

  const source = (entries: KcscEntry[], fetch: KdsSource["fetch"]): KdsSource => ({ list: async g => entries.filter(() => g === "10101431"), fetch })

  it("번호가 바뀐 기준만 받아 갈아 끼우고 옛 글을 백업한다", async () => {
    await writeFile(join(dir, "kds-14-31.txt"), `${part("KDS 14 31 10", "부재", "그대로")}\n\n${part(steel.code, steel.name, "옛 글")}`)
    await writeFile(join(dir, "kds-index.json"), JSON.stringify({ checkedAt: "", codes: { "KDS 14 31 10": { name: "부재", ymd: "2024-05-03", id: 5306 }, [steel.code]: { name: steel.name, ymd: steel.ymd, id: 5309 } }, pending: {} }))
    const fetch = vi.fn(async (e: KcscEntry) => part(e.code, e.name, "새 글"))
    const said = await refreshKds(0, source([{ code: "KDS 14 31 10", name: "부재", ymd: "2024-05-03", id: 5306 }, { ...steel, ymd: "2027-01-01", id: 6000 }], fetch), new Date("2027-01-05"))
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(said).toContain("새로 1건(KDS 14 31 25)")
    const text = await readFile(join(dir, "kds-14-31.txt"), "utf8")
    expect(text).toContain("그대로")
    expect(text).toContain("새 글")
    expect(text).not.toContain("옛 글")
    expect(await readFile(join(dir, "kds-14-31.txt.bak-20270105"), "utf8")).toContain("옛 글")
    expect((await readIndex())!.codes[steel.code]).toEqual({ name: steel.name, ymd: "2027-01-01", id: 6000 })
  })

  it("받지 못하면 옛 글을 두고 까닭을 적고, 목록에서 빠진 기준도 지우지 않는다", async () => {
    await writeFile(join(dir, "kds-14-31.txt"), `${part("KDS 14 31 10", "부재", "빠진 기준")}\n\n${part(steel.code, steel.name, "옛 글")}`)
    await index()
    await refreshKds(0, source([{ ...steel, id: 6000 }], async () => { throw new Error("HTTP 500") }))
    expect(await readFile(join(dir, "kds-14-31.txt"), "utf8")).toContain("옛 글")
    const { pending, codes } = (await readIndex())!
    expect(pending[steel.code]).toContain("HTTP 500")
    expect(pending["KDS 14 31 10"]).toContain("목록에서 빠졌다")
    expect(codes[steel.code].id).toBe(5309)
    expect((await readdir(dir)).some(f => f.includes(".bak"))).toBe(false)
  })
})

it("묶음마다 다른 기준을 맡는다", () => {
  expect(["건축구조기준", "KDS 14 20 00(콘크리트구조 설계기준)", "내진설계 일반(KDS 17 10 00)"].map(n => familyOf(n)?.id)).toEqual(["41", "14-20", undefined])
  expect(["KDS 42 10 00", "KDS 14 30 05", "KDS 14 20 50"].map(c => KDS_FAMILIES.filter(f => f.codes.test(c)).map(f => f.id))).toEqual([["41"], ["14-31"], ["14-20"]])
})
