/** 건축HUB 건축물대장(15134735)·건축인허가(15136267)·주택인허가(15136560) */
import { facts, has, listPortal, ymd, type Row } from "./client.js"

const LEDGER = "BldRgstHubService", PERMIT = "ArchPmsHubService", HOUSING = "HsPmsHubService"
const MAX_PAGES = 15
const HUB_NOTE = "읽는 법:\n- 적혀 있지 않은 항목은 자료가 비었거나 0 으로 온 것이다. 없다는 뜻으로 쓰지 않는다.\n- 월 단위로 갱신되는 자료라 최근 허가·변경은 빠질 수 있다. 확정은 세움터 대장·허가서로 한다."

export interface BuildingQuery { code: string; from?: string; to?: string; text?: string; detail?: boolean; limit: number }

/** 필지고유번호 19자리(또는 법정동 10자리). 11번째 자리는 1=대지, 2=산인데 이 서비스는 0=대지, 1=산 */
export function parcelParams(code: string): Record<string, string> {
  const base = { sigunguCd: code.slice(0, 5), bjdongCd: code.slice(5, 10) }
  return code.length === 19 ? { ...base, platGbCd: code[10] === "2" ? "1" : "0", bun: code.slice(11, 15), ji: code.slice(15) } : base
}

const parking = (r: Row): string => facts([["옥내자주식", r.indrAutoUtcnt, "대"], ["옥외자주식", r.oudrAutoUtcnt, "대"], ["옥내기계식", r.indrMechUtcnt, "대"], ["옥외기계식", r.oudrMechUtcnt, "대"], ["인근자주식", r.neigAutoUtcnt, "대"], ["인근기계식", r.neigMechUtcnt, "대"], ["면제", r.exmptUtcnt, "대"]])
const size = (r: Row): string => facts([["대지", r.platArea, "㎡"], ["건축면적", r.archArea, "㎡"], ["연면적", r.totArea, "㎡"], ["용적률산정연면적", r.vlRatEstmTotArea, "㎡"], ["건폐율", r.bcRat, "%"], ["용적률", r.vlRat, "%"]])
const homes = (r: Row): string => facts([["세대", r.hhldCnt], ["가구", r.fmlyCnt], ["호", r.hoCnt]])
const floors = (r: Row): string => facts([["지상", r.grndFlrCnt, "층"], ["지하", r.ugrndFlrCnt, "층"], ["높이", r.heit, "m"]])
const lifts = (r: Row): string => facts([["승용승강기", r.rideUseElvtCnt, "대"], ["비상용승강기", r.emgenUseElvtCnt, "대"]])
const use = (r: Row): string => [r.mainPurpsCdNm ?? "", has(r.etcPurps) && r.etcPurps !== r.mainPurpsCdNm ? `(${r.etcPurps.trim()})` : ""].join("").trim()
const name = (r: Row): string => [r.bldNm, r.dongNm].filter(v => has(v) && v.trim() !== ".").join(" ").trim()
const line = (label: string, ...parts: string[]): string[] => { const t = parts.filter(Boolean).join(" / "); return t ? [`  ${label}: ${t}`] : [] }
const floorLine = (r: Row): string => `  ${r.flrGbCdNm} ${r.flrNo}층: ${facts([["", r.area ?? r.flrArea, "㎡"]]).trim()} ${use(r)}`.trimEnd()
const by = (rows: Row[], field: string, id: string | undefined): Row[] => rows.filter(r => r[field] === id)
const partialNote = (label: string, p: { rows: Row[]; total: number; partial: boolean }): string[] => p.partial ? [`※ ${label} ${p.total}건 가운데 앞의 ${p.rows.length}건만 받았다`] : []

export async function ledger(key: string, q: BuildingQuery): Promise<string> {
  const p = parcelParams(q.code)
  const [recap, title, zones, flr] = await Promise.all([
    listPortal(key, `${LEDGER}/getBrRecapTitleInfo`, p), listPortal(key, `${LEDGER}/getBrTitleInfo`, p, 100, 5), listPortal(key, `${LEDGER}/getBrJijiguInfo`, p),
    q.detail ? listPortal(key, `${LEDGER}/getBrFlrOulnInfo`, p, 100, 5) : undefined,
  ])
  if (recap.total + title.total === 0) return "[NOT_FOUND] 이 지번으로 등록된 건축물대장이 없다. 여러 필지에 걸친 건물은 대표 지번에만 실리므로 옆 지번(대표 지번)으로도 찾는다. 건물이 없다는 뜻이 아니다"
  const zoneNames = [...new Set(zones.rows.map(z => `${z.jijiguCdNm?.trim() || z.etcJijigu?.trim()}${z.reprYn === "1" ? "(대표)" : ""}`))].join(", ")
  const block = (r: Row, head: string) => [
    `■ ${head}${name(r) ? ` ${name(r)}` : ""} — ${use(r) || "용도 미기재"}`,
    ...line("규모", size(r), floors(r)), ...line("세대", homes(r)), ...line("구조", r.strctCdNm?.trim() ?? "", has(r.rserthqkAblty) ? `내진능력 ${r.rserthqkAblty}` : ""),
    ...line("주차", facts([["총", r.totPkngCnt, "대"]]), parking(r)), ...line("승강기", lifts(r)),
    ...line("일자", facts([["허가", ymd(r.pmsDay)], ["착공", ymd(r.stcnsDay)], ["사용승인", ymd(r.useAprDay)]])),
    ...(flr ? by(flr.rows, "mgmBldrgstPk", r.mgmBldrgstPk).map(floorLine) : []),
  ].join("\n")
  const shown = title.rows.slice(0, q.limit)
  const first = recap.rows[0] ?? title.rows[0]
  return [
    `건축물대장: ${first.platPlc}${has(first.newPlatPlc) ? ` (${first.newPlatPlc})` : ""}`,
    zoneNames ? `대장에 적힌 지역·지구·구역: ${zoneNames} (대장을 만들거나 바꾼 때의 값이라 지금과 다를 수 있다. 토지이용계획으로 확인한다)` : "",
    ...recap.rows.map(r => block(r, "총괄표제부")), ...shown.map(r => block(r, `표제부 ${r.mainAtchGbCdNm ?? ""}`.trim())),
    ...(title.total > shown.length ? [`※ 표제부 ${title.total}동 가운데 ${shown.length}동만 실었다`] : []), ...(flr ? partialNote("층별개요", flr) : []),
    HUB_NOTE,
  ].filter(Boolean).join("\n\n")
}

interface Kind { label: string; service: string; prefix: string; pk: string; date: string }
const PERMITS: Record<"permit" | "housing", Kind> = {
  permit: { label: "건축인허가", service: PERMIT, prefix: "getAp", pk: "mgmPmsrgstPk", date: "archPmsDay" },
  housing: { label: "주택인허가", service: HOUSING, prefix: "getHp", pk: "mgmHsrgstPk", date: "apprvDay" },
}

const permitHead = (r: Row, date: string): string[] => [
  `■ ${r.platPlc?.trim()}${name(r) ? ` ${name(r)}` : ""} — ${[r.archGbCdNm, use(r) || r.purpsCdNm].map(v => v?.trim()).filter(Boolean).join(" ") || "구분·용도 미기재"}`,
  ...line("지역", [r.jiyukCdNm, r.jiguCdNm, r.guyukCdNm].map(v => v?.trim()).filter(Boolean).join(", ")),
  ...line("규모", size(r)), ...line("세대", homes(r), facts([["총세대", r.totHhldCnt], ["총주차", r.totPkngCnt, "대"]])),
  // 주택인허가 안내 화면은 useInsptDay·useInsptSchedDay 의 설명이 서로 바뀌어 있다. 항목 이름을 따른다
  ...line("일자", facts([["허가·승인", ymd(r[date])], ["착공예정", ymd(r.stcnsSchedDay)], ["착공", ymd(r.realStcnsDay ?? r.stcnsDay)], ["사용승인·사용검사", ymd(r.useAprDay ?? r.useInsptDay)]])),
]

export async function permits(key: string, which: "permit" | "housing", q: BuildingQuery): Promise<string> {
  const k = PERMITS[which]
  const p = parcelParams(q.code)
  const one = q.code.length === 19
  const get = (op: string) => listPortal(key, `${k.service}/${k.prefix}${op}`, p, 100, op === "BasisOulnInfo" ? MAX_PAGES : 5)
  const base = await get("BasisOulnInfo")
  // 업스트림의 startDate·endDate 는 허가일이 아니라 자료 생성일이라 받은 뒤 허가일로 거른다
  const inRange = (r: Row) => (!q.from || (r[k.date] ?? "") >= q.from) && (!q.to || has(r[k.date]) && r[k.date] <= q.to)
  const inText = (r: Row) => !q.text || Object.values(r).join(" ").includes(q.text)
  const hits = base.rows.filter(r => inRange(r) && inText(r)).sort((a, b) => (b[k.date] ?? "").localeCompare(a[k.date] ?? ""))
  const seen = `받은 ${base.rows.length}건(전체 ${base.total}건)`
  if (hits.length === 0) return base.partial
    ? `[UNCONFIRMED] ${k.label}: ${seen} 가운데 맞는 것이 없다. 다 보지 못했으므로 없다고 답하지 않는다`
    : `[NOT_FOUND] ${k.label}: ${seen} 가운데 맞는 것이 없다.${which === "permit" ? " 사업계획승인을 받은 공동주택은 housing_permit 으로 찾는다" : " 건축허가를 받은 건물은 building_permit 으로 찾는다"}`
  const shown = hits.slice(0, q.limit)
  const [dong, lot, flr, extra] = one ? await Promise.all([
    get("DongOulnInfo"), get("PklotInfo"), q.detail ? get("FlrOulnInfo") : undefined, q.detail ? get(which === "permit" ? "ImprprInfo" : "SbsdFcInfo") : undefined,
  ]) : []
  const blocks = shown.map(r => {
    const mine = (rows: Row[] | undefined) => by(rows ?? [], k.pk, r[k.pk])
    return [
      ...permitHead(r, k.date),
      ...mine(dong?.rows).slice(0, q.limit).flatMap(d => [
        ...line(`동 ${name(d) || d.mainAtchGbCdNm || ""}`.trim(), use(d), facts([["연면적", d.totArea, "㎡"]]), floors(d), homes(d), lifts(d), d.strctCdNm?.trim() ?? "",
          facts([["층고", d.flrhFrom, "m"], ["반자높이", d.ceilHeit, "m"], ["계단유효폭", d.stairValidWidth], ["복도너비", d.hwayWidth]])),
        ...(d.mgmDongOulnPk ? by(flr?.rows ?? [], "mgmDongOulnPk", d.mgmDongOulnPk).map(floorLine) : []),
      ]),
      ...mine(lot?.rows).flatMap(l => line("주차장", parking(l))),
      ...[...new Set(mine(extra?.rows).map(e => which === "permit"
        ? line("대수선", [e.imprprGbCdNm, e.imprprChangGbCdNm].map(v => v?.trim()).filter(Boolean).join(" "))[0]
        : line("부대시설", `${e.sbsdfcKindCdNm?.trim() ?? ""} ${e.etcFcKind?.trim() ?? ""}`.trim(), e.instalCurst?.trim() ?? "")[0]).filter(Boolean))],
    ].join("\n")
  })
  return [
    `${k.label}: ${seen} 가운데 맞는 것 ${hits.length}건, 최근 것부터 ${shown.length}건`,
    ...partialNote(k.label, base), ...[["동별개요", dong], ["층별개요", flr], ["주차장", lot], ["세부", extra]].flatMap(([n, v]) => v ? partialNote(n as string, v as Awaited<ReturnType<typeof get>>) : []),
    ...blocks, `${HUB_NOTE}\n- 다른 대지의 허가 사례는 참고일 뿐 적법 판정의 근거가 아니다. 허가 뒤 법령이 바뀌었을 수 있다.`,
  ].join("\n\n")
}
