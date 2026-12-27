import { describe, expect, it } from "vitest"
import { lawChangeNotes, lawCites } from "./law-changes.js"

describe("인용한 조항의 뒤 사정", () => {
  it("뒤에 삭제된 항을 풀이한 해석례에 알림을 붙인다", () => {
    const text = "「건축법」 제60조제3항 본문의 높이제한이 적용되는지"
    expect(lawChangeNotes(text, "2012-11-23")[0]).toContain("뒤에 삭제됐다: 「건축법」 제60조제3항(2015. 5. 18. 개정)")
    expect(lawChangeNotes("「건축법」 제60조제1항에 따른 높이", "2012-11-23")).toEqual([])
    expect(lawChangeNotes(text, "2016-01-01")).toEqual([])
  })
  it("전부개정 전의 조 번호는 지금 조문과 견주지 않는다", () => {
    expect(lawChangeNotes("「도시 및 주거환경정비법」 제4조의3에 따라", "2015-01-01").join()).toMatch(/전부개정\(2018\. 2\. 9\. 시행\)/)
  })
  it("폐지되거나 이름이 바뀐 법령을 알린다", () => {
    expect(lawChangeNotes("도시계획법 제4조", "1999-05-01")[0]).toContain("2003. 1. 1. 폐지")
    expect(lawChangeNotes("「문화재보호법」 제56조", "2011-07-21").join()).toContain("지금 「문화유산의 보존 및 활용에 관한 법률」이다")
    expect(lawChangeNotes("「건축법」 제60조제3항", "")).toEqual([])
  })
  it("같은 법은 앞에 나온 법으로 읽는다", () => {
    expect(lawCites("「주차장법」 제19조 및 같은 법 시행령 제6조제1항").map(c => `${c.law} ${c.article}${c.paragraph}`)).toEqual(["주차장법 제19조", "주차장법 시행령 제6조제1항"])
    expect(lawCites("건축법시행령 제119조")[0]).toMatchObject({ law: "건축법시행령", article: "제119조" })
  })
})
