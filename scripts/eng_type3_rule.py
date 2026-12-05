#!/usr/bin/env python3
"""🔤 영어 3유형(빈칸 추론·문장 삽입·함축 의미) 생성 규칙 — 2026-12-01 유튜브 조사 반영

새로 만드는 영어 문항부터 적용한다(앞서 만든 문항은 고치지 않는다 — 앱이 빈칸 유형 해설 첫 줄에 점검 줄을 붙여 준다).

  python3 scripts/eng_type3_rule.py 지시문                 # 생성 지시문에 붙일 글(유형 값 표 + 해설 쓰는 법)
  python3 scripts/eng_type3_rule.py 검사 <gen-eng-*.json…>  # 3유형 문항 수 · «왜 이 답» 줄 빠진 문항
      --새것 <id 머리말>   그 머리말로 시작하는 id(이번에 만든 문항)만 «왜 이 답» 줄을 요구한다. 빠지면 종료코드 1

유형 값(typeId) — 과정 머리(eng-m1 … eng-h3) 뒤에 붙는다. src/lib/engType3.ts·scripts/test-1201/engType3.test.ts 와 같다.
"""
import json, re, sys

TYPES = {
    '빈칸 추론': ['u0m3s0t0', 'u0m3s0t1', 'u0m3s0t2'],   # 단어 · 구·절 · 빈칸 두 개
    '문장 삽입': ['u0m2s1t0'],                           # 주어진 문장이 들어갈 위치
    '함축 의미': ['u0m3s1t0', 'u0m3s1t1'],               # 밑줄 친 부분이 뜻하는 것 · 함축적 의미
}
WHY = re.compile(r'^\s*(?:💡\s*)?왜\s*이\s*답\s*\??\s*[:：—-]\s*\S', re.M)
PROMPT = """[영어 3유형 규칙 — 빈칸 추론·문장 삽입·함축 의미는 섞지 말고 유형 값을 따로 준다]
- 빈칸 추론: typeId 꼬리 u0m3s0t0(단어) · u0m3s0t1(구·절) · u0m3s0t2(빈칸 두 개)
- 문장 삽입: typeId 꼬리 u0m2s1t0
- 함축 의미: typeId 꼬리 u0m3s1t1(함축적 의미) · u0m3s1t0(밑줄 친 부분이 뜻하는 것)
- 한 문항에 유형 값은 하나만. 빈칸에 연결어를 넣는 문항(u0m2s3t0)·요약문 빈칸(u0m0s4t0)은 빈칸 추론이 아니다.
[해설 쓰는 법 — 학원에서 선생님이 말하듯 짧게]
- 해설 본문: 답의 근거가 되는 문장을 짚고 왜 그런지 2~3문장. «~이므로 ~가 적절하다» 식 번역투 대신 «~라서 ~가 맞습니다».
- 해설 맨 끝 줄에 반드시 한 줄: «왜 이 답: (정답 번호)는 ~라서 맞고, (헷갈리는 번호)는 (그 낱말 뜻)이라 (어디가) 다릅니다.»
  예) 왜 이 답: ③ hinder 는 «막다»라서 맞고, ⑤ delay 는 «늦추다»라 아예 못 하게 한다는 뜻이 아닙니다.
- 빈칸 추론은 빈칸 앞에 부정어(cannot, not, never, hardly, few, little, without 등)가 있으면 답의 방향이 뒤집힌다는 점을 해설 본문에 한 번 짚는다.
  (첫 줄 «빈칸 앞에 부정어(cannot 등)가 있나 확인» 점검 줄은 앱이 붙이므로 해설에 다시 쓰지 않는다.)
[해설 칸 — 객관식 영어 문항은 solution 과 함께 아래 칸도 채운다(src/types.ts·src/lib/studyAid.ts, 12/02 반영)]
- choiceReasons: 보기 순서대로 한 줄씩(보기 수와 같은 길이). 정답 보기는 «왜 맞는지», 나머지는 «어디가 글과 다른지»를 근거 낱말과 함께. 줄 앞에 ①② 번호를 쓰지 않는다(앱이 붙인다). 한 줄 160자 안.
  예) ["건강 관리 로봇이라 했으니 건강 상태를 확인한다는 말이 맞습니다.", "숙제를 돕는다는 말은 글에 없습니다.", …]
- keyTerm: 정답 근거가 되는 영어 낱말·구·문장 한 줄(지문에서 그대로, 120자 안). 예) "help everyone stay healthy and safe"
- steps: 영어에는 넣지 않는다(수학·과학만 화면에 보임).
- 칸을 다 못 채우면 그 칸은 아예 빼고 낸다(«준비 중» 같은 빈말 금지). 이미 만든 문항은 scripts/eng_explain_fill.py 로 해설 문장을 보기별로 옮겨 채운다(AI 안 씀).
"""

def kind_of(type_id: str):
    m = re.match(r'^eng-[mh]\d-(u\dm\ds\dt\d)$', str(type_id or ''))
    if not m: return None
    for k, tails in TYPES.items():
        if m.group(1) in tails: return k
    return None

def main(argv):
    if len(argv) < 2 or argv[1] not in ('지시문', '검사'):
        print(__doc__); return 2
    if argv[1] == '지시문':
        print(PROMPT); return 0
    files, new_prefix, a = [], None, argv[2:]
    while a:
        x = a.pop(0)
        if x == '--새것': new_prefix = a.pop(0)
        else: files.append(x)
    bad = 0
    for f in files:
        ps = json.load(open(f, encoding='utf-8'))
        n = {k: 0 for k in TYPES}; why = 0; miss = []
        cr = kt = crbad = 0
        for p in ps:
            if p.get('choiceReasons'):
                cr += 1
                if len(p['choiceReasons']) != len(p.get('choices') or []): crbad += 1
            if str(p.get('keyTerm') or '').strip(): kt += 1
            k = kind_of(p.get('typeId'))
            if not k: continue
            n[k] += 1
            has = bool(WHY.search(str(p.get('solution') or '')))
            why += has
            if not has and new_prefix is not None and str(p.get('id', '')).startswith(new_prefix): miss.append(p.get('id'))
        print(f"{f.split('/')[-1]}: {len(ps)}문항 · " + ' · '.join(f'{k} {v}' for k, v in n.items()) + f" · «왜 이 답» 줄 {why} · 해설 칸 보기별 사유 {cr} · 근거 {kt}")
        if crbad:
            bad += crbad; print(f"  ✗ 보기별 사유 줄 수가 보기 수와 다름 {crbad}")
        if miss:
            bad += len(miss); print(f"  ✗ 새 문항 가운데 «왜 이 답» 줄 없음 {len(miss)}: {', '.join(map(str, miss[:8]))}{' …' if len(miss) > 8 else ''}")
    if new_prefix is not None or bad: print('불통과' if bad else '통과')
    return 1 if bad else 0

if __name__ == '__main__':
    sys.exit(main(sys.argv))
