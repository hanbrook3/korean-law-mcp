/** 토지이용규제정보(15058410)·토지이용규제법령정보(15057174) — 용도지역에서 그 용도가 되는지와 걸린 조항을 찾는 출발점 */
import { callPortal, rowsOf, tagOf, tagsOf } from "./client.js"

/** 2026-12-27 실제 응답의 이름으로 확인한 코드 */
const ZONES: Record<string, string> = {
  제1종전용주거지역: "UQA111", 제2종전용주거지역: "UQA112", 제1종일반주거지역: "UQA121", 제2종일반주거지역: "UQA122", 제3종일반주거지역: "UQA123", 준주거지역: "UQA130",
  중심상업지역: "UQA210", 일반상업지역: "UQA220", 근린상업지역: "UQA230", 유통상업지역: "UQA240", 전용공업지역: "UQA310", 일반공업지역: "UQA320", 준공업지역: "UQA330",
  보전녹지지역: "UQA410", 생산녹지지역: "UQA420", 자연녹지지역: "UQA430", 계획관리지역: "UQB100", 생산관리지역: "UQB200", 보전관리지역: "UQB300", 농림지역: "UQC001", 자연환경보전지역: "UQD001",
  경관지구: "UQF100", 자연경관지구: "UQF110", 특화경관지구: "UQF120", 시가지경관지구: "UQF130", 고도지구: "UQH100", 최고고도지구: "UQH110", 방화지구: "UQI100", 방재지구: "UQJ100",
  보호지구: "UQK100", 역사문화환경보호지구: "UQK110", 중요시설물보호지구: "UQK120", 생태계보호지구: "UQK130", 취락지구: "UQM100", 자연취락지구: "UQM110", 개발진흥지구: "UQN100", 주거개발진흥지구: "UQN110",
  특정용도제한지구: "UQO100", 시가화조정구역: "UQQ200", 지구단위계획구역: "UQQ300", 개발제한구역: "UDV100",
}
export const ZONE_NAMES = Object.keys(ZONES)

/** 이름("제2종 일반주거지역")이나 코드(UQA122) */
export function zoneCode(input: string): string | undefined {
  const name = input.replace(/\s/g, "")
  if (/^[A-Z]{3}\d{3}$/i.test(name)) return name.toUpperCase()
  return ZONES[name] ?? ZONES[name.replace(/^([123])종/, "제$1종")]
}

const NONE = "검색결과 없음"
export const LAND_USE_RULE = [
  "읽는 법:",
  "- 이 자료는 대상과 조항을 찾는 데만 쓴다. 판정은 법제처의 현행 시행령 별표와 도시·군계획조례 별표 원문으로 한다.",
  "- \"금지\"에 단서가 달리면 단서에 든 경우는 금지에서 빠질 수 있다(예: 일반상업지역의 아파트는 주거 외 용도와 복합된 것이 단서로 빠진다). 단서를 읽지 않고 불가로 답하지 않는다.",
  "- 지구단위계획의 용도 제한은 들어 있지 않다. 결정도서를 따로 본다.",
].join("\n")

interface Verdict { zone: string; found: boolean; text: string }

export function parseLandUse(xml: string): Verdict[] {
  const conds = new Map(tagsOf(xml, "QnodeCond").map(c => [tagOf(c, "RNUM"), tagOf(c, "QNODE_DESC")]))
  return tagsOf(xml, "item").map(item => {
    const zone = `${tagOf(item, "UNAME")}(${tagOf(item, "UCODE")})`
    const lines = tagsOf(item, "actRegList").flatMap(act => {
      const verdict = tagOf(act, "REG_NM")
      const uses = tagsOf(act, "luInfoList").filter(u => tagOf(u, "NODE_DESC") !== NONE)
      if (!verdict || uses.length === 0) return []
      const notes = tagsOf(act, "RNUM").map(r => conds.get(r.trim())).filter(Boolean)
      return [
        ...uses.map(u => {
          const refs = [1, 2, 3].map(n => tagOf(u, `LU_REF_LAW_NM${n}`)).filter(Boolean).join(", ")
          return `- ${tagOf(u, "NODE_DESC")} ${tagOf(act, "ACT_NM")}: ${verdict}${notes.length ? " (단서 있음)" : ""}${refs ? ` [${refs}]` : ""}`
        }),
        ...notes.map(n => `  단서: ${n}`),
      ]
    })
    return { zone, found: lines.length > 0, text: [`■ ${zone}`, ...(lines.length ? lines : [`- 이 이름으로 등록된 결과가 없다. 금지나 허용이라는 뜻이 아니다`])].join("\n") }
  })
}

export async function landUse(key: string, areaCd: string, codes: string[], use: string): Promise<string> {
  const found = parseLandUse(await callPortal(key, "arLandUseInfoService/DTarLandUseInfo", { areaCd, ucodeList: codes.join(","), landUseNm: use }))
  const parts = [`토지이용규제정보: 시·군·구 ${areaCd}, '${use}'`, ...found.map(f => f.text)]
  if (found.some(f => !f.found)) {
    const names = rowsOf(await callPortal(key, "arLandUseInfoService/DTsearchLunCd", { landUseNm: use, pageNum: "1", numOfRows: "20" })).map(r => r.LUN_NM).filter(Boolean)
    parts.push(`이름 안내: '제1종 근린생활시설'·'업무시설'·'공동주택' 같은 묶음 이름은 결과가 없는 일이 많다. '일반음식점'·'오피스텔'·'아파트'처럼 세부 용도로 다시 찾는다.${names.length ? ` 등록된 비슷한 이름: ${names.join(" / ")}` : ""}`)
  }
  return [...parts, LAND_USE_RULE].join("\n\n")
}

/** 응답은 법령 이름을 주지 않는다. 내용으로 확인한 둘만 이름을 붙인다 */
function lawOf(code: string): string {
  if (!/^0{5}/.test(code)) return `자치법규(지역코드 ${code.slice(0, 5)}, 이름은 법제처에서 확인)`
  const id = Number(code.slice(5, 14))
  return id === 9294 ? "국토의 계획 및 이용에 관한 법률" : id === 9419 ? "국토의 계획 및 이용에 관한 법률 시행령" : `그 밖의 법령(코드 ${id}, 이름은 법제처에서 확인)`
}

export async function landUseLaws(key: string, areaCd: string, codes: string[]): Promise<string> {
  const rows = rowsOf(await callPortal(key, "LuLawInfoService/DTluLawInfo", { areaCd, ucodeList: codes.join(",") }))
  const groups = new Map<string, Set<string>>()
  for (const r of rows) {
    const head = `${r.UNAME}(${r.UCODE}) — ${lawOf(r.LAW_FULL_CD ?? "")}`
    const text = (r.LAW_CONTENTS ?? "").replace(/\s+/g, " ").trim()
    if (text) groups.set(head, (groups.get(head) ?? new Set()).add(text))
  }
  if (groups.size === 0) return `[NOT_FOUND] 토지이용규제법령정보에 시·군·구 ${areaCd}, ${codes.join(", ")} 로 등록된 조항이 없다. 적용 법령이 없다는 뜻이 아니다`
  return [
    `토지이용규제법령정보: 시·군·구 ${areaCd}`,
    ...[...groups].map(([head, lines]) => `■ ${head}\n${[...lines].map(l => `- ${l}`).join("\n")}`),
    "읽는 법:\n- 그 지역에 걸린 조항의 목록이다. 문구가 현행과 다를 수 있으니 조문 번호로 법제처 현행 원문을 연다. 여기에 없다고 적용되지 않는 것은 아니다.",
  ].join("\n\n")
}
