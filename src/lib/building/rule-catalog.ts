/**
 * 쟁점마다 걸릴 수 있는 고시·공고. 이름은 2026-12-24 법제처 현행 행정규칙 목록과 대조했다.
 * 모두 열면 한 번의 조회 한도를 넘으므로, 물음에 words 가 있는 것만 열고 나머지는 이름을 알린다
 */
import type { AdminRuleRef } from "./types.js"

export interface CatalogRule extends AdminRuleRef {
  /** 물음에 이 가운데 하나가 있으면 연다 */
  words: readonly string[]
}

const rule = (name: string, keyword: string, ...words: string[]): CatalogRule => ({ name, keyword, words })
const nftc = (name: string, keyword: string, ...words: string[]) => rule(`${name}의 화재안전기술기준`, keyword, ...words)

const AREA = "건축물 면적, 높이 등 세부 산정기준"
const PRESSURE = nftc("특별피난계단의 계단실 및 부속실 제연설비", "부속실", "부속실", "급기가압", "차압")
const SMOKE = nftc("제연설비", "제연구역", "제연")
const TALL = nftc("고층건축물", "고층건축물", "고층", "초고층", "피난안전구역")
const ESCAPE = nftc("피난기구", "피난기구", "피난기구", "완강기", "하향식", "대피실", "피난사다리")
const INTERIOR = rule("실내건축의 구조·시공방법 등에 관한 기준", "난간", "실내건축", "난간", "출입문", "칸막이", "미끄럼")
const CONDENSATION = rule("공동주택 결로 방지를 위한 설계기준", "온도차이비율", "결로", "온도차이비율", "tdr")
const HEALTHY = rule("건강친화형 주택 건설기준", "환기", "건강친화", "플러시아웃", "새집증후군", "오염물질", "환기")
const LONG_LIFE = rule("장수명 주택 건설·인증기준", "등급", "장수명")
const DRAWINGS = rule("건축물의 설계도서 작성기준", "설계도서", "설계도서", "실시설계", "도면작성", "우선순위")
const DONATION = rule("주택건설사업 기반시설 기부채납 운영기준", "기부채납", "기부채납", "기반시설")
const DEMOLITION = rule("건축물 해체계획서의 작성 및 감리업무 등에 관한 기준", "해체", "해체", "철거")
const DEFECT = rule("공동주택 하자의 조사, 보수비용 산정 및 하자판정기준", "하자", "하자", "균열", "누수")

export const RULE_CATALOG: Readonly<Record<string, readonly CatalogRule[]>> = {
  coverage_far: [rule(AREA, "용적률", "산정", "연면적", "건축면적"), DONATION],
  sunlight: [rule(AREA, "일조", "일조", "정북", "채광", "지표면")],
  height: [rule(AREA, "건축물의 높이", "높이")],
  basement: [rule(AREA, "지하층", "지하층", "지표면")],
  district_plan: [rule("도시·군관리계획수립지침", "지구단위계획", "도시군관리계획", "관리계획")],
  parking: [rule("기계식주차장치의 안전기준 및 검사기준 등에 관한 규정", "출입문", "기계식")],
  egress_stairs: [PRESSURE, TALL, ESCAPE],
  stairs_corridor: [INTERIOR],
  fire_compartment: [ESCAPE, SMOKE],
  finishes: [rule("건축물의 화재안전성능보강 방법 등에 관한 기준", "외벽", "성능보강", "기존건축물"), INTERIOR],
  elevator: [
    rule("승강기안전부품 안전기준 및 승강기 안전기준", "승강로", "승강로", "안전기준", "피트"),
    rule("승강기 설치검사 및 안전검사에 관한 운영규정", "설치검사", "설치검사", "안전검사"), PRESSURE,
  ],
  ventilation: [HEALTHY, CONDENSATION, SMOKE],
  energy: [
    rule("제로에너지건축물 인증 기준", "인증", "제로에너지", "zeb"), rule("녹색건축 인증 기준", "인증", "녹색건축", "gseed"),
    CONDENSATION, HEALTHY, LONG_LIFE,
  ],
  fire_facility: [
    nftc("스프링클러설비", "헤드", "스프링클러", "헤드"), nftc("간이스프링클러설비", "간이", "간이스프링클러"), nftc("화재조기진압용 스프링클러설비", "저장", "조기진압"),
    nftc("소화기구 및 자동소화장치", "소화기", "소화기", "소화기구", "자동소화장치"), nftc("옥내소화전설비", "방수구", "옥내소화전"), nftc("옥외소화전설비", "소화전", "옥외소화전"),
    nftc("물분무소화설비", "물분무", "물분무"), nftc("미분무소화설비", "미분무", "미분무"), nftc("분말소화설비", "분말", "분말소화"),
    nftc("자동화재탐지설비 및 시각경보장치", "경계구역", "자동화재탐지", "감지기", "시각경보", "경계구역"),
    nftc("비상경보설비 및 단독경보형감지기", "단독경보형", "비상경보", "단독경보형"), nftc("비상방송설비", "확성기", "비상방송"),
    nftc("누전경보기", "누전", "누전경보기"), nftc("가스누설경보기", "가스", "가스누설"),
    ESCAPE, nftc("유도등 및 유도표지", "유도등", "유도등", "유도표지"), nftc("비상조명등", "비상조명등", "비상조명"),
    nftc("상수도소화용수설비", "소화전", "소화용수"), SMOKE, PRESSURE,
    nftc("연결송수관설비", "방수구", "연결송수관"), nftc("비상콘센트설비", "비상콘센트", "비상콘센트"), nftc("무선통신보조설비", "무선통신", "무선통신"),
    nftc("소방시설용 비상전원수전설비", "비상전원", "비상전원"), TALL, nftc("공동주택", "아파트", "공동주택", "아파트", "세대"),
    nftc("건설현장", "임시소방시설", "건설현장", "임시소방", "공사중"),
    rule("소방시설의 내진설계 기준", "버팀대", "내진"),
  ],
  housing_standards: [
    CONDENSATION, rule("공동주택의 소음측정기준", "소음", "소음도", "실외소음", "소음측정"), rule("지능형 홈네트워크 설비 설치 및 기술기준", "홈네트워크", "홈네트워크", "월패드"),
    HEALTHY, LONG_LIFE, rule("리모델링이 용이한 공동주택 기준", "리모델링", "리모델링"), rule("공동주택 디자인 가이드라인", "디자인", "디자인"), DEFECT,
  ],
  use_change: [
    rule("오피스텔 건축기준", "오피스텔", "오피스텔"), rule("생활숙박시설의 오피스텔 용도변경을 위한 화재안전성 인정기준", "화재", "생활숙박"),
    rule("건축물의 용도별 오수발생량 및 정화조 처리대상인원 산정방법", "오수", "오수", "정화조"),
  ],
  design_change: [DRAWINGS, DONATION],
  permit_approval: [
    rule("건축위원회 심의 기준", "심의", "심의", "건축위원회"), rule("건축물 안전영향평가 세부기준", "안전영향평가", "안전영향평가"),
    rule("오피스텔 건축기준", "오피스텔", "오피스텔"), DRAWINGS, DONATION, DEMOLITION,
  ],
  special_district: [rule("특별건축구역 운영 가이드라인", "특례", "특별건축구역")],
  landscape_review: [rule("건축위원회 심의 기준", "심의", "건축위원회", "건축심의")],
  use_approval: [DEFECT],
  supervision: [rule("주택건설공사 감리자지정기준", "감리자", "감리자지정", "지정기준"), DEMOLITION],
  structure: [
    rule("KDS 14 20 00(콘크리트구조 설계기준), KCS 14 20 00(콘크리트공사 표준시방서)", "피복 두께", "콘크리트", "철근", "피복", "정착길이", "겹침이음", "무량판", "뚫림전단", "슬래브", "앵커", "노출등급"),
    rule("KDS 14 31 00(강구조 설계기준)", "강구조", "강구조", "철골", "고장력볼트", "볼트", "용접", "필릿용접", "그루브용접", "세장비", "좌굴", "합성보", "합성기둥", "가새골조", "모멘트골조", "주각부"),
    rule("내진설계 일반(KDS 17 10 00)", "내진", "내진등급", "내진설계"), rule("기초 내진 설계기준(KDS 11 50 25)", "기초", "기초"),
    rule("소방시설의 내진설계 기준", "버팀대", "소방", "비구조"),
  ],
  accessibility: [rule("편의시설 이행강제금 산정기준", "이행강제금", "이행강제금")],
}
