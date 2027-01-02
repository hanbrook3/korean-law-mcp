/** 2026-12-27 전수 점검에서 나온 잘못 가운데 자료를 받지 않고도 다시 볼 수 있는 것. 실제 자료는 building-audit 명령으로 본다 */
import { describe, expect, it } from "vitest"
import type { AdminRuleVersion } from "../../admin-rule-history.js"
import { toDoc } from "../../qna/store.js"
import type { QnaRecord } from "../../qna/types.js"
import { designRules } from "../admin-rules.js"
import { ALL_TOPICS, matchTopics } from "../match.js"
import { qnaFocus } from "../qna-focus.js"
import { pickRelevant } from "../relevance.js"
import { isNotHousing, resolveTopic } from "../resolve.js"
import { pickParts, type Part } from "../rule-excerpt.js"
import { AUDIT_QUESTIONS } from "./questions.js"

const topic = (id: string) => ALL_TOPICS.find(t => t.id === id)!
const rec = (over: Partial<QnaRecord>) => toDoc({ id: "meCgmExpc-1", source: "", tier: "ministry", agency: "", docNo: "", date: "2020-01-02", title: "", question: "", answer: "답", ...over })

describe("점검 질문", () => {
  it("모든 쟁점에 질문이 있다", () => {
    expect(ALL_TOPICS.map(t => t.id).filter(id => !AUDIT_QUESTIONS.some(q => q.topic === id))).toEqual([])
  })
  it.each([["맹지에 건축", "road"], ["거실 반자 높이", "ventilation"], ["거실 창문 면적 채광", "ventilation"], ["샌드위치 패널 사용", "finishes"], ["상가 용도를 학원으로 변경", "use_change"],
    ["최소 대지면적 분할", "setback"], ["태양광 의무", "energy"], ["옥상 헬리포트", "stairs_corridor"], ["어린이놀이터 의무 설치", "housing_standards"]])("돌려 물어도 알아본다: %s", (query, id) => {
    expect(matchTopics(query)[0]?.id).toBe(id)
  })
  it.each(AUDIT_QUESTIONS.map(q => [q.topic, q.query] as const))("%s ← %s", (id, query) => {
    expect(matchTopics(query).map(t => t.id)).toContain(id)
  })
})

describe("무관한 것이 연결되지 않는다", () => {
  it("쟁점을 가려 둔 회신은 말이 들어도 그 쟁점이 아니면 뺀다", () => {
    const focus = qnaFocus(topic("environment_impact"), "소규모 환경영향평가 대상 면적")
    expect(focus(rec({ title: "환경영향평가 기술자 교육 관련 사항", topics: [] }))).toBe(0)
    expect(focus(rec({ title: "소규모 환경영향평가 대상면적 기준", topics: ["environment_impact"] }))).toBeGreaterThan(0)
  })
  it("대행자 제재·온천·영업정지 사건을 뺀다", () => {
    const items = ["[1] 교통영향평가대행자업무정지처분취소청구", "[2] 교통영향평가 심의요청 반려처분 취소청구", "[3] 온천 굴착허가 취소", "[4] 교통영향평가업 영업정지"]
    expect(pickRelevant(items, topic("traffic_impact"), "case")).toEqual([items[1]])
  })
  it("주택이 아닌 건물을 물으면 주택 기준 조문을 뺀다", () => {
    expect(isNotHousing("근린생활시설 계단 폭")).toBe(true)
    expect(isNotHousing("아파트 상가 계단 폭")).toBe(false)
    const laws = resolveTopic(topic("stairs_corridor"), "근린생활시설 계단 폭").topic.articles.map(([law]) => law)
    const housing = resolveTopic(topic("stairs_corridor"), "아파트 계단 폭").topic.articles.map(([law]) => law)
    expect(housing.length).toBeGreaterThan(laws.length)
  })
  it("설계 기준이 아닌 고시는 '다른 고시'에 적지 않는다", () => {
    const row = (name: string, org = "국토교통부") => ({ name, org }) as unknown as AdminRuleVersion
    const names = ["건축물의 구조기준 설계기준", "건축물 기준시가 산정", "교통영향평가 대행자 수수료 기준", "인사혁신 운영규정"]
    expect(designRules(names.map(n => row(n))).map(r => r.name)).toEqual([names[0]])
    expect(designRules([row(names[0], "관세청")])).toEqual([])
  })
})

describe("물은 조항이 잘리지 않는다", () => {
  it("첫 줄이 '제출대상 건축물의…'로 시작하는 조보다 제목이 제출대상인 조를 먼저 싣는다", () => {
    const part = (text: string): Part => ({ label: text.slice(0, 60), text, own: text.replace(/\s/g, ""), above: "", general: false })
    const filler = "수전 설비를 효율적으로 고른다. ".repeat(20)
    const parts = [part(`제11조(전기부문의 권장사항) 에너지절약계획서 제출대상 건축물의 건축주는 고른다. ${filler}`), part(`제3조(에너지절약계획서 제출 예외대상 등) 첨부할 필요가 없는 건축물은 다음과 같다. ${filler}`)]
    const r = pickParts(parts, { asked: ["에너지절약계획서", "제출"], usual: [] }, 500)!
    expect([...r.shown.keys()].map(p => p.label.slice(0, 3))).toEqual(["제3조"])
  })
})
