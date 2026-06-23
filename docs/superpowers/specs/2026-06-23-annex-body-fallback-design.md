# 본문 내장 별표 폴백 (annex body fallback) — 설계 스펙

> 작성일: 2026-06-23 · 대상 레포: korean-law-mcp (v4.4.1) · 상태: 설계 승인됨, 구현 대기

## 1. 배경 / 문제

`get_annexes`는 별표/서식을 법제처 **licbyl(별표서식 파일 DB)** 에서만 조회한다. 그러나 일부 법령(예: 건축법 시행령)의 별표는 licbyl에 파일로 등록돼 있지 않다. 선행 버그 수정(`validateRequestedLawLevel`)으로 잘못된 형제 법령 데이터 반환은 차단했으나, 요청한 별표의 **실제 내용**은 여전히 가져오지 못한다.

**확정된 사실(실 API 관찰, 2026-06-23):**
- 별표 본문은 licbyl이 아니라 **법령 상세 API**에 있다: `lawService.do?target=eflaw&MST=<mst>&type=JSON` → `법령.별표.별표단위[]`.
- 건축법 시행령(MST 273503)은 별표단위 16건을 반환하며, 1번이 "용도별 건축물의 종류(제3조의5 관련)"(별표번호 `0001`)이다.
- `별표단위` 필드: `별표번호`, `별표가지번호`, `별표구분`(별표/서식), `별표제목문자열`, `별표내용`(텍스트 배열, 비어있을 수 있음), `별표서식파일링크`(HWP), `별표서식PDF파일링크`, `별표서식이미지파일링크`.
- `별표내용`에 별표 전문(全文)이 텍스트로 들어있다(고정폭 공백 패딩 포함 → 정리 필요).
- 현재 `get_law_text`는 `법령.조문`만 파싱하고 `법령.별표`를 무시한다.

## 2. 목표 / 비목표

**목표 (수용 기준)**
- `get_annexes({ lawName: "건축법 시행령 별표1" })` → "용도별 건축물의 종류" 표 내용이 실제로 반환된다.
- `get_annexes({ lawName: "건축법 시행령" })` → 본문 별표 목록을 표시한다.
- `별표내용`이 빈 이미지전용 별표 → 별표서식파일링크(HWP) 다운로드·파싱.
- 관세법 시행령 등 **licbyl 정상 경로는 회귀 없음**(폴백 미호출).

**비목표**
- licbyl 정상 경로의 동작 변경(접근 2: 본문 1차 소스화)은 하지 않는다.
- 별표 "1의2"(가지번호) 정밀 매칭은 v1 범위 밖(주번호 기준; 현 selector 파서 한계). 한계로 문서화.
- 별도 신규 도구 추가는 하지 않는다(`get_annexes` 내부 폴백).

## 3. 접근

**접근 1 — `get_annexes` 내부 본문 폴백.** licbyl 우선, 못 주면 법령 상세 API의 별표 섹션에서 추출. 정상 경로 무영향, AC 충족, 기존 search→MST 인프라 재사용.

## 4. 컴포넌트

### 4.1 신규 파일 `src/lib/annex-body-source.ts` (순수 데이터 계층, 200줄 미만)

```
interface BodyAnnexUnit {
  번호: string      // 별표번호에서 leading-zero 제거한 정수 문자열
  가지: string      // 별표가지번호
  구분: string      // 별표구분 (별표/서식)
  제목: string      // 별표제목문자열
  내용: string      // 별표내용 join + cleanHtml + 공백 정리 ("" 가능)
  파일링크?: string // 별표서식파일링크 (HWP)
  PDF링크?: string  // 별표서식PDF파일링크
}

resolveLawIds(apiClient, lawName): Promise<{ mst?, lawId? } | null>
  - lawSearch.do target=law type=JSON query=lawName
  - LawSearch.law[] 정규화 → 법령명한글 정확 일치 && 현행연혁코드==="현행" 선택
  - 없으면 null

fetchBodyAnnexUnits(apiClient, ids): Promise<BodyAnnexUnit[]>
  - apiClient.getLawText({ mst|lawId }) (target=eflaw, type=JSON, jo 미지정)
  - 법령.별표.별표단위 정규화(단일객체→배열) → BodyAnnexUnit[] 매핑

matchBodyAnnex(units, annexNumber, knd?): BodyAnnexUnit | undefined
  - parseInt(번호)===annexNumber 후보 수집
  - 충돌 시 구분으로 분기: knd 1/3=별표, 2/4=서식, 미지정/5=별표 우선
```

### 4.2 통합 (`src/tools/annex.ts`, 얇게)

`validateRequestedLawLevel`가 `ok:false`일 때(현재 즉시 `notFoundResponse`) → 본문 폴백 함수 호출 분기 추가. licbyl 1차 결과가 빈 경우(`annexList.length===0`, 현재 §130 notFound)에도 동일 폴백 시도.

본문 폴백 오케스트레이션(annex.ts 또는 작은 helper):
- 별표 선택값 있음 + matchBodyAnnex 성공:
  - `내용` 있음 → 헤더(`법령명 - 제목`) + 내용, `truncateResponse` 반환
  - `내용` 없음 → `파일링크`(HWP) 다운로드 → 기존 `parseAnnexFile` 재사용(이미지 PDF면 링크 안내)
- 별표 선택값 없음 → 본문 별표 목록 포맷
- 본문 별표 0건 / MST 미해결 → 기존 정직한 notFound(형제 안내) 유지

## 5. 데이터 흐름

```
licbyl 조회 → validateRequestedLawLevel
  ├─ ok:true  → 기존 경로 (회귀 없음)
  └─ ok:false / licbyl 빈 결과 → 본문 폴백
        resolveLawIds → MST → fetchBodyAnnexUnits
          ├─ 선택값 有 → matchBodyAnnex
          │     ├─ 내용 有 → 텍스트 반환   ★건축법 시행령 별표1
          │     └─ 내용 無 → HWP 다운로드·파싱 → (이미지PDF면 링크)
          ├─ 선택값 無 → 본문 별표 목록
          └─ 없음 → 기존 notFound
```

## 6. 에러 처리 / 엣지

- MST 미해결, 본문 별표 0건 → notFound 폴백("거짓 데이터 생성 금지" 원칙 유지).
- 네트워크/파싱 실패 → 기존 `formatToolError`/링크 안내 패턴.
- CLAUDE.md 준수: `truncateResponse`(#5), `cleanHtml` 재사용(#7), `console.log` 금지(#8), `String()` 방어(#9), 단일객체 정규화(#6).
- annex.ts 비대화 방지: 신규 로직은 `annex-body-source.ts`로 분리, annex.ts엔 얇은 통합만.

## 7. 테스트 (TDD)

**모킹 단위 (`test/test-annex-body-source.cjs`)**
- `matchBodyAnnex`: 번호 매칭, 구분(별표/서식) 분기, 미존재.
- `resolveLawIds`: 정확·현행 선택, 부분일치 제외, 미존재 null.
- `별표내용` 정리: 배열 join + HTML 제거 + 공백 정리.

**모킹 통합 (`test/test-annex-body-fallback.cjs`)**
- mock apiClient에 `getLawText`+`searchLaw`/`fetchApi` 추가.
- 건축법 시행령 별표1 → "용도별 건축물의 종류" 텍스트 반환.
- 건축법 시행령(선택값 無) → 본문 별표 목록.
- 관세법 시행령 → licbyl 경로 유지(본문 폴백 미호출, 회귀 없음).

**라이브 (사람 확인 후, 재빌드·재시작)**
- `get_annexes({lawName:"건축법 시행령 별표1"})` → 실제 표 내용.
- `get_annexes({lawName:"관세법 시행령"})` → 별표 7건 정상(회귀 없음).

## 8. 작업 원칙

- 근본 원인/사실 기반(추정 금지), 빌드·테스트·실 API 검증 후 완료 선언.
- 외부 호출(실 API)·배포·git push는 사람 확인 후.
- 선행 버그 수정과 별개 논리 변경 → 별도 커밋/브랜치(커밋 시점은 사용자 결정).
