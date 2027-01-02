/** 받은 갈래가 질문에 맞는지 기계로 가려낼 수 있는 것을 가려낸다 */
import type { ReviewSection } from "../collect.js"
import type { AuditQuestion } from "./questions.js"

export interface AuditProblem { kind: "failed" | "missing" | "unrelated" | "moved" | "overflow"; what: string }

const SOURCE_HEADING = /조례|시행규칙|고시|시행령|법률/

/** 해석례·판례는 "[번호] 제목" 줄로 시작한다 */
const itemsOf = (text: string): string[] => text.split("\n").filter(l => /^\[[\w-]+\] /.test(l))

export function auditProblems(question: AuditQuestion, sections: readonly ReviewSection[]): AuditProblem[] {
  const legs = sections.flatMap(s => s.legs.map(leg => ({ heading: s.heading, leg })))
  const source = legs.filter(l => SOURCE_HEADING.test(l.heading)).map(l => `${l.leg.title}\n${l.leg.text}`).join("\n")
  const names = legs.filter(l => l.leg.status !== "check").flatMap(l => [`[${l.heading}] ${l.leg.title}`, ...itemsOf(l.leg.text)])
  return [
    ...legs.filter(l => l.leg.status === "failed").map(l => ({ kind: "failed" as const, what: `${l.leg.title}: ${l.leg.text.slice(0, 120)}` })),
    ...legs.filter(l => l.leg.status === "check" && /옮겨졌|삭제됐|바뀌었거나/.test(l.leg.text.slice(0, 120))).map(l => ({ kind: "moved" as const, what: l.leg.title })),
    ...question.need.filter(re => !new RegExp(re).test(source)).map(what => ({ kind: "missing" as const, what })),
    ...(question.avoid ?? []).flatMap(re => names.filter(n => new RegExp(re).test(n)).map(what => ({ kind: "unrelated" as const, what }))),
  ]
}
