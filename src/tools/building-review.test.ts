import { beforeEach, describe, expect, it, vi } from "vitest"
import type { LawApiClient } from "../lib/api-client.js"
import { ALL_TOPICS } from "../lib/building/match.js"
import { BUILDING_LAWS } from "../lib/building/types.js"
import { lawCache } from "../lib/cache.js"
import { reviewBuildingCode } from "./building-review.js"

vi.mock("./annex.js", () => ({ getAnnexes: vi.fn(async () => ({ content: [{ type: "text", text: "별표 본문 0.7대" }] })) }))

const names = Object.values(BUILDING_LAWS).map(([name]) => name)
const lawRow = (name: string) => `<law><법령명한글>${name}</법령명한글><법령ID>${names.indexOf(name as never) + 1}</법령ID><법령일련번호>9${names.indexOf(name as never)}</법령일련번호><현행연혁코드>현행</현행연혁코드><시행일자>20261112</시행일자></law>`

/** 쟁점 목록에 적힌 조문을 그대로 돌려주는 법령 본문 */
function lawJson(lawId: string, retitle?: (jo: string, title: string) => string | null) {
  const name = names[Number(lawId) - 1]
  const refs = new Map<string, string>()
  for (const t of ALL_TOPICS) for (const [key, jo, title] of t.articles) if (BUILDING_LAWS[key][0] === name) refs.set(jo, title)
  const units = [...refs].flatMap(([jo, title]) => {
    const m = jo.match(/제(\d+)조(?:의(\d+))?/)!
    const shown = retitle ? retitle(jo, title) : title
    return shown === null ? [] : [{ 조문여부: "조문", 조문번호: m[1], 조문가지번호: m[2] ?? "", 조문제목: shown, 조문내용: `${jo}(${shown}) 원문 그대로의 문장이다.` }]
  })
  return JSON.stringify({ 법령: { 기본정보: { 법령명_한글: name }, 조문: { 조문단위: units } } })
}

const ordinRow = (seq: string, name: string, org: string) => `<law><자치법규일련번호>${seq}</자치법규일련번호><자치법규명>${name}</자치법규명><지자체기관명>${org}</지자체기관명><시행일자>20261124</시행일자></law>`
const ORDINANCES = [
  ordinRow("1", "김포시 녹색건축 조례", "경기도 김포시"), ordinRow("2", "김포시 건축조례", "경기도 김포시"),
  ordinRow("3", "김포시 주차장 조례", "경기도 김포시"), ordinRow("4", "김포시 도시계획 조례", "경기도 김포시"),
  ordinRow("5", "고성군 건축 조례", "강원특별자치도 고성군"), ordinRow("6", "고성군 건축 조례", "경상남도 고성군"),
  ordinRow("7", "서울특별시 강남구 주차장 설치 및 관리 조례", "서울특별시 강남구"), ordinRow("8", "서울특별시 주차장 설치 및 관리 조례", "서울특별시"),
]

function client(over: Partial<Record<string, unknown>> = {}) {
  let calls = 0
  const api: Record<string, unknown> = {
    searchLaw: vi.fn(async (q: string) => `<LawSearch>${names.filter(n => n.includes(q)).map(lawRow).join("")}</LawSearch>`),
    getLawText: vi.fn(async (p: { lawId?: string }) => lawJson(p.lawId!)),
    searchOrdinance: vi.fn(async () => `<OrdinSearch><totalCnt>${ORDINANCES.length}</totalCnt><page>1</page>${ORDINANCES.join("")}</OrdinSearch>`),
    getOrdinance: vi.fn(async (seq: string) => JSON.stringify({ LawService: {
      조문: { 조: [{ 조제목: "목적", 조내용: "제1조(목적)" }, { 조제목: "일조 등의 확보를 위한 건축물의 높이제한", 조내용: `제33조(일조) 조례 ${seq} 원문` }, { 조제목: "부설주차장의 설치기준", 조내용: `제16조(부설주차장) 조례 ${seq} 원문` }] },
      별표: { 별표단위: [{ 별표제목: "[별표 3] 부설주차장의 설치대상물 종류 및 설치기준" }] },
    } })),
    searchAdminRule: vi.fn(async () => "<AdmRulSearch></AdmRulSearch>"),
    fetchApi: vi.fn(async () => "<Expc><totalCnt>0</totalCnt><page>1</page></Expc>"),
    ...over,
  }
  for (const [k, fn] of Object.entries(api)) api[k] = (...a: unknown[]) => { calls++; return (fn as (...x: unknown[]) => unknown)(...a) }
  return { api: api as unknown as LawApiClient, count: () => calls }
}
const run = async (api: LawApiClient, input: Parameters<typeof reviewBuildingCode>[1]) => (await reviewBuildingCode(api, input)).content[0].text as string

// batch-articles 의 전용 캐시는 법령ID·판을 키로 쓴다. 본문을 바꾸는 시험은 기준일 없는 다른 법령을 쓴다
beforeEach(() => lawCache.clear())

describe("review_building_code", () => {
  it("조례가 법령보다 먼저 나오고 원문과 시행일이 실린다", async () => {
    const text = await run(client().api, { query: "정북일조", region: "경기도 김포시" })
    const order = ["1. 지구단위계획 |", "2. 지자체 조례 |", "5. 시행령 |", "6. 법률 |", "7. 해석례"].map(s => text.indexOf(`▶ ${s}`))
    expect(order.every(i => i > 0)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
    expect(text).toContain("김포시 건축조례 (경기도 김포시, 시행 2026.11.24")
    expect(text).toContain("조례 2 원문")
    expect(text).not.toContain("녹색건축 조례")
    expect(text).toContain("원문 그대로의 문장이다")
  })
  it("시·도만 알아봤으면 시·군·구 조례를 못 봤다고 적는다", async () => {
    const text = await run(client().api, { query: "부설주차장", region: "서울 강남" })
    expect(text).toMatch(/시·군·구를 알아보지 못함: ⚠️ 확인필요/)
    expect(text).toContain("'강남'")
    expect(await run(client().api, { query: "부설주차장", region: "서울 강남구" })).not.toContain("시·군·구를 알아보지 못함")
  })
  it("한도에 바짝 붙은 값을 재확인으로 적으라고 알린다", async () => {
    expect(await run(client().api, { query: "조경면적", region: "서울 강남구" })).toMatch(/재확인[^\n]*check_building_limits/)
  })
  it("조례 부칙의 유효기간을 싣는다", async () => {
    const getOrdinance = async () => JSON.stringify({ LawService: {
      조문: { 조: [{ 조제목: "용적률의 완화", 조내용: "제51조(용적률의 완화) 완화한다" }] },
      부칙: { 부칙공포번호: "9644", 부칙공포일자: "20250519", 부칙내용: "제2조(유효기간) 제51조 규정은 2099년 5월 18일까지 적용한다." } } })
    expect(await run(client({ getOrdinance }).api, { query: "용적률", region: "경기도 김포시" })).toContain("2099년 5월 18일까지")
  })
  it("0건과 실패를 나눠 적는다", async () => {
    const zero = await run(client().api, { query: "정북일조", region: "경기도 김포시" })
    expect(zero).toMatch(/법제처 법령해석례: ○ 검색 0건/)
    const down = await run(client({ fetchApi: async () => { throw new Error("연결 끊김") } }).api, { query: "정북일조" })
    expect(down).toMatch(/법제처 법령해석례: ❌ 조회 실패/)
    expect(down).not.toMatch(/\[해석례·질의회신·판례\][^\n]*○ 검색 0건/)
  })
  it("제목이 맞는 해석례는 본문을 열어 싣고, 엉뚱한 것만 나오면 확인필요로 적는다", async () => {
    const expc = (title: string, no: string) => async (p: { target: string; endpoint: string }) => p.target === "expc" && p.endpoint === "lawService.do"
      ? JSON.stringify({ ExpcService: { 안건명: title, 안건번호: no, 회신일자: "20111020", 질의요지: "정북 방향 일조 기준을 적용하는지?", 회답: "적용합니다." } })
      : p.target === "expc" ? `<Expc><totalCnt>1</totalCnt><page>1</page><expc id="1"><법령해석례일련번호>7</법령해석례일련번호><안건명>${title}</안건명><안건번호>${no}</안건번호></expc></Expc>`
      : "<Expc><totalCnt>0</totalCnt><page>1</page></Expc>"
    const good = await run(client({ fetchApi: expc("정북방향 높이 제한(「건축법」 제61조 관련)", "11-0475") }).api, { query: "정북일조" })
    expect(good).toMatch(/법제처 법령해석례 — 검색어 '일조 높이 제한': 📄 본문 확인·요지 확보/)
    expect(good).toContain("적용합니다.")
    const far = await run(client({ fetchApi: expc("숲길 조성(「산림보호법」 제21조 관련)", "11-0999") }).api, { query: "정북일조" })
    expect(far).toMatch(/법제처 법령해석례: ○ 찾아봤으나/)
    expect(far).not.toContain("숲길 조성")
  })
  it("광주시라고만 하면 조례를 고르지 않고 되묻는다", async () => {
    const text = await run(client().api, { query: "정북일조", region: "광주시" })
    expect(text).toContain("광주광역시, 경기도 광주시")
  })
  it("위치가 없으면 조례를 확인필요로 둔다", async () => {
    expect(await run(client().api, { query: "정북일조" })).toMatch(/지자체 조례: ⚠️ 확인필요/)
  })
  it("이름이 같은 지자체는 고르지 않고 되묻는다", async () => {
    const text = await run(client().api, { query: "정북일조", region: "고성군" })
    expect(text).toContain("강원특별자치도 고성군, 경상남도 고성군")
    expect(text).not.toContain("조례 5 원문")
  })
  it("자치구 주차장은 구와 시 조례를 함께 보고 별표를 연다", async () => {
    const text = await run(client().api, { query: "부설주차장", region: "서울특별시 강남구" })
    expect(text).toContain("조례 7 원문")
    expect(text).toContain("조례 8 원문")
    expect(text).toContain("별표 본문 0.7대")
  })
  it("조문이 옮겨지거나 없어지면 원문 확보로 적지 않는다", async () => {
    vi.resetModules() // 법령 전문 캐시를 비운다
    const fresh = (await import("./building-review.js")).reviewBuildingCode
    const { api } = client({ getLawText: async (p: { lawId: string }) => lawJson(p.lawId, (jo, title) => jo === "제20조" ? null : jo === "제15조의2" ? "삭제" : title) })
    const text = (await fresh(api, { query: "가설건축물" })).content[0].text as string
    expect(text).toMatch(/건축법 제20조 \(시행 [^)]*\): ⚠️ 확인필요/)
    expect(text).toMatch(/건축법 시행령 제15조의2 \(시행 [^)]*\): ⚠️ 확인필요/)
    expect(text).toMatch(/건축법 시행령 제15조 \(시행 [^)]*\): ✅ 원문 확보/)
  })
  it("기준일을 주면 그날 시행 중이던 판을 연다", async () => {
    const getLawText = vi.fn(async () => lawJson(String(names.indexOf("건축법") + 1)))
    const searchOrdinance = vi.fn(async (_: unknown) => `<OrdinSearch><totalCnt>1</totalCnt><page>1</page>${ORDINANCES[1]}</OrdinSearch>`)
    const fetchApi = async (p: { target: string; extraParams: Record<string, string> }) => {
      if (p.target !== "eflaw") return "<Expc><totalCnt>0</totalCnt><page>1</page></Expc>"
      const id = p.extraParams.LID
      const row = (mst: string, ef: string) => `<law><법령명한글>${names[Number(id) - 1]}</법령명한글><법령ID>${id}</법령ID><법령일련번호>${mst}</법령일련번호><시행일자>${ef}</시행일자><공포일자>${ef}</공포일자><공포번호>1</공포번호><제개정구분명>일부개정</제개정구분명></law>`
      return `<LawSearch><totalCnt>2</totalCnt>${row(`${id}01`, "20261112")}${row(`${id}02`, "20240101")}</LawSearch>`
    }
    const text = await run(client({ getLawText, fetchApi, searchOrdinance }).api, { query: "정북일조", region: "경기도 김포시", date: "20250601" })
    expect(getLawText.mock.calls.map(c => (c as unknown[])[0])).toContainEqual(expect.objectContaining({ mst: "102", efYd: "20240101" }))
    expect(searchOrdinance.mock.calls[0][0]).toMatchObject({ nw: "2", efYd: "19000101~20250601" })
    expect(text).toContain("적용 기준일: 2025.06.01")
  })
  it("조례를 따로 정하지 않은 쟁점도 건축 조례를 훑고, 없으면 없다고 적는다", async () => {
    expect(await run(client().api, { query: "지하층", region: "경기도 김포시" })).toMatch(/김포시 건축조례 [^\n]*: ○ 해당 조례·조문 없음/)
  })
  it("시·군만 적어도 시·도를 알아내 시·도 조례까지 찾는다", async () => {
    const text = await run(client().api, { query: "BF인증", region: "김포시" })
    expect(text).toContain("경기도 김포시 BF인증 조례: ○ 해당 조례·조문 없음")
    expect(text).toMatch(/\] 경기도 BF인증 조례: ○/)
  })
  it("목록이 시행 전 개정본만 주면 오늘 시행 중인 판을 읽는다", async () => {
    const row = (seq: string, ef: string) => ordinRow(seq, "김포시 건축조례", "경기도 김포시").replace("20261124", ef)
    const searchOrdinance = async (p: { nw?: string }) => `<OrdinSearch><totalCnt>1</totalCnt><page>1</page>${p.nw ? row("70", "20240101") : row("71", "29990101")}</OrdinSearch>`
    const text = await run(client({ searchOrdinance }).api, { query: "정북일조", region: "경기도 김포시" })
    expect(text).toContain("조례 70 원문")
    expect(text).not.toContain("조례 71 원문")
    expect(text).toMatch(/시행 예정 개정: ℹ️/)
  })
  it("별표가 한 파일에 묶인 조례에서도 주차 기준을 꺼낸다", async () => {
    const { getAnnexes } = await import("./annex.js")
    vi.mocked(getAnnexes).mockImplementation(async (_, a) => ({ content: [{ type: "text", text: a.bylSeq === "000100" ? "조례 - 별표\n〔별표 1〕\n요금표\n〔별표2〕\n부설주차장설치의 대상시설물 종류 및 설치기준\n134㎡당 1대" : "다른 별표" }] }))
    const getOrdinance = async () => JSON.stringify({ LawService: { 조문: { 조: { 조제목: "부설주차장의 설치기준", 조내용: "설치기준은 별표 2와 같다" } }, 별표: { 별표단위: { 별표제목: "별표" } } } })
    const text = await run(client({ getOrdinance }).api, { query: "부설주차장", region: "경기도 김포시" })
    expect(text).toContain("134㎡당 1대")
    expect(text).not.toContain("요금표")
  })
  it("첨부파일뿐인 고시는 원문 확보로 적지 않는다", async () => {
    const c = client({
      searchAdminRule: async () => "<AdmRulSearch><admrul><행정규칙일련번호>99001</행정규칙일련번호><행정규칙명>보도 설치 및 관리 지침</행정규칙명></admrul></AdmRulSearch>",
      getAdminRule: async () => "<AdmRulService><행정규칙명>보도 설치 및 관리 지침</행정규칙명><첨부파일링크>/x</첨부파일링크><첨부파일명>지침.pdf</첨부파일명></AdmRulService>",
    })
    expect(await run(c.api, { query: "교통약자 이동편의시설" })).toMatch(/보도 설치 및 관리 지침: ⚠️ 확인필요/)
  })
  it("함께 볼 쟁점을 알려 준다", async () => {
    expect(await run(client().api, { query: "부설주차장" })).toContain('topic="accessible_parking"')
  })
  it("자료가 길어도 갈래가 통째로 사라지지 않는다", async () => {
    const long = async () => JSON.stringify({ LawService: { 조문: { 조: Array.from({ length: 5 }, (_, i) => ({ 조제목: `편의시설 ${i}`, 조내용: "가나다라 ".repeat(4_000) })) } } })
    const rows = async () => `<OrdinSearch><totalCnt>1</totalCnt><page>1</page>${ordinRow("9", "김포시 장애인 편의시설 설치 조례", "경기도 김포시")}</OrdinSearch>`
    const { getAnnexes } = await import("./annex.js")
    vi.mocked(getAnnexes).mockResolvedValue({ content: [{ type: "text", text: "편의시설 기준\n".repeat(2_000) }] })
    const text = await run(client({ getOrdinance: long, searchOrdinance: rows }).api, { query: "장애인 편의시설", region: "경기도 김포시" })
    expect(text.length).toBeLessThanOrEqual(50_000)
    expect(text).toContain("▶ 7. 해석례·질의회신·판례 | 행정심판 재결례")
    // 잘라 실은 것을 원문 확보로 적지 않는다
    expect(text).toMatch(/김포시 장애인 편의시설 설치 조례 [^\n]*: ✂️ 원문 일부/)
    expect(text).toMatch(/시행령 별표 2[^\n]*: ✂️ 원문 일부/)
  })
  it("모르는 질문에는 쟁점 목록을 주고 조회하지 않는다", async () => {
    const c = client()
    const r = await reviewBuildingCode(c.api, { query: "상속세" })
    expect(r.isError).toBe(true)
    expect(c.count()).toBe(0)
  })
  it.each(ALL_TOPICS.map(t => [t.id]))("%s: 요청 한 건의 업스트림 한도(48) 안", async topic => {
    const c = client()
    await reviewBuildingCode(c.api, { query: "x", topic, region: "서울특별시 강남구" })
    expect(c.count()).toBeLessThanOrEqual(40)
  })
})
