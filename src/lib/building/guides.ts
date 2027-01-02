/**
 * 협회·공공기관이 펴낸 설계 안내서에서 법령에 없는 실무 사항만 간추린다. 법령이 아니므로 다른 갈래와 섞지 않는다.
 * 원문은 저작권이 있어 옮기지 않고, 뜻을 줄여 적은 것과 쪽수만 둔다.
 */
import type { Leg, Source } from "./leg.js"

interface Guide {
  title: string
  topics: readonly string[]
  publisher: string
  issued: string
  /** 법령 사이의 자리 */
  standing: string
  /** 지금 법령과 어긋나는 곳. 2026-12-23 법제처 현행과 견줬다 */
  outdated: readonly string[]
  tips: ReadonlyArray<readonly [topics: string, text: string]>
}

const A = "accessibility"
const P = "accessible_parking"
const H = "accessible_housing"

export const GUIDES: readonly Guide[] = [
  {
    title: "2024 경기도 장애인 등의 편의시설 설치 매뉴얼",
    topics: [A, P, H],
    publisher: "경기도장애인편의증진기술지원센터(경기도지체장애인협회)",
    issued: "2024년 1월 개정판(2024. 1. 16. 시행령 기준)",
    standing: "협회 실무 안내서. 법령이 아니나 편의시설 적합성 확인 때 현장에서 묻는 사항이 적혀 있어 협의 자료로 쓴다",
    outdated: [
      "대상시설 면적(시행령 별표 1): 2024. 9. 19. 개정 전 기준이다. 의원·치과의원·한의원·산후조리원·지역아동센터·안마시술소는 면적 하한이 없어졌고 동물병원·학원·독서실 등이 새로 들었다. 면적은 시행령 별표 1 원문으로만 판정한다",
      "시행령 별표 2: 2026. 11. 10. 개정(경로당·노인의료복지시설의 영유아용 거치대 예외)이 빠져 있다",
      "출입구 문턱을 2cm 이하로 할 수 있는 단서, 대변기 칸 출입문 통과유효폭, 승강기 되열림장치·조도 기준이 매뉴얼에 없다. 치수는 시행규칙 별표 1 원문으로 본다",
      "계단·승강기 손잡이와 벽의 간격이 매뉴얼은 5cm 이상, 시행규칙은 5cm 내외다. 시행규칙을 따른다",
    ],
    tips: [
      [P, "장애인주차구획 너비는 이어진 구획이면 선 중심에서, 따로 떨어진 한 면이면 선 두께를 넣어 잰다(44쪽)"],
      [P, "평행주차형은 너비 1.2m 보행통로에 붙여 둔다(44쪽). 바닥에 잔디블록·쇄석·트렌치를 피한다(44쪽)"],
      [P, "기계식주차장의 대기 공간을 장애인주차구획으로 쓰지 않는다(45쪽). 지하 주차장은 입구부터 구획까지 안내를 잇는다(47쪽)"],
      [P, "시·군별 장애인주차 비율 표(139쪽)는 발간 뒤 바뀌었을 수 있으니 주차장 조례 원문으로 본다"],
      [A, "접근로를 가로지르는 트렌치는 너비 1.2m 이상을 덮는다(40쪽). 외부계단에도 점형블록과 손잡이를 둔다(48쪽)"],
      [A, "주출입구 점형블록은 문이 닫힌 마감선에서 300mm 떨어뜨린다(52쪽). 점형블록은 잘라 쓰지 않고 선형블록만 자른다(82쪽)"],
      [`${A} ${H}`, "복도 유효폭 1.2m 는 손잡이를 단 뒤의 폭으로 본다(54쪽). 승강기는 13인승 이상을 권한다(64쪽)"],
      [A, "실 이름 점자표지판은 점자 높이를 1.5m 에 맞춘다(51쪽). 점자안내판 앞 0.3m 에 점형블록을 둔다(86쪽)"],
    ],
  },
  {
    title: "장애인 편의시설 상세표준도 수정2판",
    topics: [A, P, H, "bf_certification"],
    publisher: "보건복지부·한국장애인개발원",
    issued: "2021. 12. 31.(초판 2016. 12. 31.)",
    standing: "편의증진법 제14조제2항에 따라 보건복지부장관이 보급하는 도면. 같은 항은 건축물에 대한 상세표준도를 건축법 제23조제4항의 표준설계도서로 본다고 정한다",
    outdated: ["2021년 도면이다. 그 뒤 개정된 시행규칙 별표 1과 치수가 같은지 견준 뒤 쓴다. 도면이 그림이라 치수를 글로 옮기지 못했다(확인필요)"],
    tips: [],
  },
]

function guideLeg(g: Guide, topicId: string): Leg {
  const tips = g.tips.filter(([topics]) => topics.split(" ").includes(topicId)).map(([, text]) => `- ${text}`)
  return {
    title: g.title, status: "check",
    text: [
      `펴낸 곳: ${g.publisher} / 펴낸 때: ${g.issued}`, `성격: ${g.standing}`,
      `지금 법령과 다른 곳:\n${g.outdated.map(o => `- ${o}`).join("\n")}`,
      ...(tips.length ? [`법령에 없는 실무 사항(간추림, 원문 인용 아님):\n${tips.join("\n")}`] : []),
    ].join("\n"),
  }
}

export const guideSources = (topicId: string): Source[] =>
  GUIDES.filter(g => g.topics.includes(topicId)).map(g => ({ title: g.title, work: async () => [guideLeg(g, topicId)] }))
