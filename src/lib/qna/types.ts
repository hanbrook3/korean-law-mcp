/** 모아 둔 질의회신·해석례·판례 한 건. 원문 글은 고치지 않고 싣는다. 판례는 question 에 판시사항, answer 에 판결요지를 둔다 */

/** 근거로서의 무게. 위에서부터 세다 */
export type QnaTier = "moleg" | "ministry" | "ministry_reply" | "collection" | "public_reply" | "court"

export interface QnaRecord {
  id: string
  /** 실린 곳: 법제처 자료 이름이나 책 이름 */
  source: string
  tier: QnaTier
  agency: string
  /** 안건번호·문서번호 */
  docNo: string
  /** 회신일 YYYY-MM-DD. 모르면 빈 글 */
  date: string
  /** 책 발간 시기. 회신일을 모를 때 쓴다 */
  published?: string
  section?: string
  title: string
  question: string
  answer: string
  reason?: string
  /** 원문의 관련법령 칸. 회신일이 없을 때 근거 조문을 찾는 단서다 */
  laws?: string
  /** 판례의 참조판례 칸 */
  refs?: string
  /** 책의 쪽 */
  page?: number
  /** 판례가 실제로 다룬 쟁점 id. 미리 가려 둔 것에만 있고, 빈 목록은 다룬 쟁점이 없다는 뜻이다 */
  topics?: string[]
  /** 옮기면서 생긴 흠 */
  note?: string
}

export const TIER_LABEL: Record<QnaTier, string> = {
  moleg: "법제처 법령해석례",
  ministry: "중앙부처 1차 해석",
  ministry_reply: "부처 민원 회신(그 질의에만 한정)",
  collection: "질의회신집(참고자료, 법령 아님)",
  public_reply: "국민신문고 공개 답변(그 기관이 그 민원에 한 안내, 법제처 해석례 아님)",
  court: "법원 판례",
}
export const TIER_WEIGHT: Record<QnaTier, number> = { moleg: 1.3, ministry: 1.2, ministry_reply: 1.1, collection: 1, public_reply: 0.7, court: 1 }
