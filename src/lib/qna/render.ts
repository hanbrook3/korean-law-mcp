import { clip } from "../building/leg.js"
import { citedArticles, staleNotes } from "./stale.js"
import { TIER_LABEL, type QnaRecord } from "./types.js"

const Q_MAX = 700
const A_MAX = 1_500
const LAWS_MAX = 300

/** 책의 줄바꿈은 낱말 가운데서도 끊긴다. 글자를 잃지 않게 그대로 둔다 */
export function renderQna(r: QnaRecord, full = false): string {
  const cut = (text: string, max: number) => full ? text.trim() : clip(text, max, `execute_tool(tool_name="search_building_qna", params={id:"${r.id}"})`)
  const cited = citedArticles(r)
  return [
    `[${r.id}] ${r.title || r.question.replace(/\n/g, " ").slice(0, 80)}`,
    `  구분: ${TIER_LABEL[r.tier]}`,
    `  회신: ${r.agency}${r.docNo ? ` ${r.docNo}` : ""} / ${r.date ? r.date.replace(/-/g, ".") : `회신일 확인필요(${r.published ?? "발간 시기 모름"})`}`,
    `  출처: ${r.source}${r.page ? ` PDF ${r.page}쪽` : ""}`,
    ...(r.question ? [`  질의: ${cut(r.question, Q_MAX)}`] : []),
    r.answer.trim() ? `  회신내용: ${cut(r.answer, A_MAX)}` : `  회신내용: ${r.tier === "collection" ? "글을 옮기지 못했다" : "원문에 따로 적혀 있지 않다"}(확인필요)`,
    ...(full && r.reason ? [`  이유: ${r.reason}`] : []),
    ...(r.laws ? [`  원문에 적힌 관련법령: ${cut(r.laws, LAWS_MAX)}`] : []),
    ...(cited.length ? [`  회신 당시 적힌 조문: ${cited.join(", ")}`] : []),
    ...[...staleNotes(r).filter(n => n !== "회신일 확인필요"), ...(r.note ? [r.note] : [])].map(n => `  ⚠️ ${n}`),
  ].join("\n")
}

export const QNA_RULE = "모아 둔 자료의 글이다. 회신 당시 법령에 따른 답이므로 지금 조문 원문과 맞는지 확인한 뒤에만 인용하고, 법령 원문과 섞지 않는다. 질의회신집은 참고자료로만 쓴다"
