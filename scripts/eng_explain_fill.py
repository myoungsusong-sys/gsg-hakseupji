#!/usr/bin/env python3
"""🧾 영어 해설 칸 채우기 — 이미 있는 해설(solution) 문장을 보기별로 나눠 choiceReasons·keyTerm 에 옮긴다 (2026-12-05)

AI 를 쓰지 않는다(새 글을 짓지 않음). 해설 문장마다 그 문장이 가리키는 보기 번호(①~⑤)를 찾아 그 보기의 사유로 붙인다.
모든 보기가 사유를 하나 이상 받을 때만 채우고, 하나라도 비면 그 문항은 건드리지 않는다(«사유 준비 중» 같은 반쪽 칸을 만들지 않음).
keyTerm 은 해설 속 첫 영어 인용('…')이 3~120자면 그 한 줄. steps 는 수학·과학만 보이므로 영어엔 넣지 않는다.
이미 choiceReasons·keyTerm 이 있는 문항은 그 칸을 덮지 않는다.

  python3 scripts/eng_explain_fill.py 미리보기 public/gen-eng-*.json      # 채울 수만 센다(파일 안 바꿈)
  python3 scripts/eng_explain_fill.py 적용 public/gen-eng-*.json          # 파일에 쓴다(들여쓰기·키 순서 원래대로)
  python3 scripts/eng_explain_fill.py 시험                                # 내장 예시 3개
"""
import json, re, sys

CIRCLE = '①②③④⑤⑥⑦⑧⑨⑩'
SENT = re.compile(r'(?<=[다요음함됨임치])\.\s+|(?<=다\.\))\s+|(?<=[.!?)])\s+(?=[①-⑩])')
THEREFORE = re.compile(r'^(따라서|그러므로|그래서|결국|즉)\b')
CONCL = re.compile(r'맞|정답|적절|알맞')
LISTNO = re.compile(r'^\d{1,2}[.)]\s*')
QUOTE = re.compile(r"['‘\"“]([A-Za-z](?:[^'’\"”]|['’](?=[A-Za-z])){2,119})['’\"”]")   # it's 같은 줄임 따옴표는 인용 끝이 아니다
MAXLEN = 160
TRANSL = re.compile(r'(?:^|\s)오답\s*(?:$|[①-⑩])', re.M)

def split_sents(s):
    out = []
    for line in re.split(r'\s*\n+\s*', s):
        line = line.strip()
        if not line: continue
        if re.match(r'^(\d{1,2}[.)]\s*)?[①-⑩]', line) and len(set(re.findall('[①-⑩]', line))) == 1: parts = [LISTNO.sub('', line)]   # 보기 하나로 시작하는 줄은 한 덩어리
        else: parts = SENT.split(line)
        for x in parts:
            x = x.strip()
            if x: out.append(x if x.endswith(('.', '?', '!', ')')) else x + '.')
    return out

PART = {'은': '이 보기는', '는': '이 보기는', '이': '이 보기가', '가': '이 보기가', '의': '이 보기의'}
def head(s, c):
    if not s.startswith(c): return s
    r = s[1:]
    if r[:1].isspace(): return r.lstrip()
    if r[:1] in PART: return PART[r[:1]] + r[1:]
    return s

def norm(x):
    return re.sub(r'[\s.,!?\'"‘’“”()·]', '', str(x))

def is_echo(t, choice):
    a, b = norm(t), norm(choice)
    return bool(b) and len(b) >= 4 and b in a and len(a) <= len(b) + 3

def prev_merged(s, prev):
    return bool(prev) and s.startswith(prev)

def reasons_for(p):
    ch = p.get('choices') or []
    n = len(ch)
    if not (4 <= n <= 5): return None
    if str(p.get('answer', '')).strip() not in CIRCLE[:n]: return None
    sol = str(p.get('solution') or '')
    if '왜 이 답' in sol: sol = sol.split('왜 이 답')[0]
    if TRANSL.search(sol): return None   # «오답» 밑 보기 번역 목록은 사유가 아니다(e4u 형식)
    got = [[] for _ in range(n)]
    prev = ''; tail = None; recent = []   # recent: 바로 앞에 이어진 번호 없는 문장들
    for s in split_sents(sol):
        nums = sorted({CIRCLE.index(c) for c in s if c in CIRCLE[:10]})
        if not nums:
            if tail is not None:   # «②가 정답이다.» 뒤 번호 없는 설명 문장은 그 보기에 붙인다
                got[tail][-1] += ' ' + s; tail = None
            prev = s; recent.append(s); continue
        tail = None
        ai = CIRCLE.find(str(p.get('answer', '')).strip())
        if nums == [ai] and THEREFORE.match(s) and recent:   # «따라서 ②가 알맞다» 는 앞 근거 문장(최대 2개)과 묶는다 — 12/05 GPT 4차
            s = ' '.join(recent[-2:] + [s]); prev = ''
        recent = []
        if len(nums) > 1 or max(nums) >= n: continue   # 12/05 GPT 3차: 여러 보기를 한 문장이 같이 말하면 짝이 어긋나기 쉬워 안 쓴다
        if len(s) < 25 and prev and len(nums) == 1 and CONCL.search(s): s = prev + ' ' + s   # «따라서 ②가 맞다» 같은 결론 줄은 앞 근거 문장과 묶는다
        if len(s) > MAXLEN: return None
        if len(s) < 25 and len(nums) == 1 and CONCL.search(s) and not prev_merged(s, prev): tail = nums[0]
        if len(nums) == 1 and is_echo(head(s, CIRCLE[nums[0]]), ch[nums[0]]): tail = nums[0]   # «① 보기 문장 그대로.» 뒤 번호 없는 이유 문장을 붙인다 — 12/05 GPT 5차
        for i in nums:
            t = head(s, CIRCLE[i]) if len(nums) == 1 else s   # 앱이 번호를 붙이므로 겹치는 머리 번호는 뺀다
            if t not in got[i]: got[i].append(t)
    if any(not g for g in got): return None
    if any(is_echo(' '.join(g), ch[i]) for i, g in enumerate(got)): return None   # 이유 없이 보기 문장만 남으면 건너뛴다
    ai = CIRCLE.find(str(p.get('answer', '')).strip())
    if len(re.sub(r'\s', '', ' '.join(got[ai]))) < 20: return None   # 정답 줄이 «정답이다» 같은 결론뿐이면 건너뛴다
    out = [' '.join(g[:2]) for g in got]
    if any(len(x) > MAXLEN * 2 for x in out): return None
    return out

def key_for(p, reasons=None):
    """정답 보기 사유 안의 첫 영어 인용만 근거로 쓴다(다른 보기 설명 속 인용을 집지 않게)"""
    rs = reasons if reasons is not None else (p.get('choiceReasons') or [])
    i = CIRCLE.find(str(p.get('answer', '')).strip())
    if i < 0 or i >= len(rs): return None
    m = QUOTE.search(rs[i])
    return m.group(1).strip() if m else None

FORMATS = [dict(separators=(',', ':')), dict(indent=0), dict(indent=1), dict(indent=2), dict(indent=None)]
def same_format(raw):
    """원래 파일을 글자 그대로 다시 만드는 json.dumps 꼴을 찾는다(diff 가 새 칸만 남게)"""
    ps = json.loads(raw)
    for fmt in FORMATS:
        if json.dumps(ps, ensure_ascii=False, **fmt) == raw.rstrip('\n'): return fmt
    return None

def run(files, write):
    tot = {'문항': 0, '객관식': 0, '사유': 0, '근거': 0}
    for f in files:
        raw = open(f, encoding='utf-8').read()
        ps = json.loads(raw)
        if not isinstance(ps, list): continue
        nr = nk = 0
        for p in ps:
            tot['문항'] += 1
            if p.get('choices'): tot['객관식'] += 1
            if p.get('noAnswer'): continue
            r = reasons_for(p) if not p.get('choiceReasons') else None
            if r:
                p['choiceReasons'] = r; nr += 1
                if not p.get('keyTerm'):
                    k = key_for(p, r)
                    if k: p['keyTerm'] = k; nk += 1
        tot['사유'] += nr; tot['근거'] += nk
        if nr: print(f"{f.split('/')[-1]}: 사유 {nr} · 근거 {nk}")
        if write and nr:
            fmt = same_format(raw)
            if fmt is None: print(f"  ✗ {f.split('/')[-1]}: 원래 꼴을 못 되살려 안 씀"); continue
            txt = json.dumps(ps, ensure_ascii=False, **fmt)
            open(f, 'w', encoding='utf-8').write(txt + ('\n' if raw.endswith('\n') else ''))
    print('합계 ' + ' · '.join(f'{k} {v}' for k, v in tot.items()))

def selftest():
    a = {'choices': list('abcde'), 'answer': '③', 'solution': "'They can choose a key.'에서 조성을 고를 수 있으므로 ③이 일치한다. ①은 스타일을 정한다는 내용과 어긋난다. ②는 수정할 수 있다는 내용과 어긋난다. ④의 곡 길이는 글에 나오지 않는다. ⑤는 조성을 고른다는 내용과 어긋난다."}
    r = reasons_for(a); assert r and r[2].startswith("'They") and r[0].startswith('이 보기는 스타일'), r
    assert reasons_for(dict(a, solution=a['solution'] + '\n오답\n① 번역\n② 번역')) is None
    assert key_for(a, r) == 'They can choose a key.'
    f = dict(a, choices=['x'] * 5, answer='③', solution="③ (O): '앉다'라는 뜻의 주어 동작을 나타내는 자동사 sit이 필요하다. (seat은 명사로 쓰인다.) ① (X): sleeped → slept 과거형이다. ② (X): is → were 복수다. ④ (X): 과거형은 cut이다. (cut-cut-cut) ⑤ (X): 'My pleasure grows.'에서 본동사가 필요하다.")
    rf = reasons_for(f); assert rf[0] == '(X): sleeped → slept 과거형이다.' and rf[4].startswith('(X)') and rf[2] == "(O): '앉다'라는 뜻의 주어 동작을 나타내는 자동사 sit이 필요하다.", rf
    assert key_for(f, rf) is None
    b = dict(a, solution='정답은 ③이다. ①은 틀렸다.'); assert reasons_for(b) is None
    c = dict(a, choices=['x'] * 5, answer='②', solution='①, ②, ③ 모두 맞다. ④와 ⑤는 아니다.')
    assert reasons_for(c) is None, reasons_for(c)
    d = dict(a, choices=['x'] * 4, answer='②', solution='우주선에 깨끗한 물을 충분히 싣기 어려웠다. 따라서 ②가 맞다. ①은 틀렸다. ③은 없다. ④는 반대다.')
    assert reasons_for(d)[1] == '우주선에 깨끗한 물을 충분히 싣기 어려웠다. 따라서 ②가 맞다.', reasons_for(d)
    assert reasons_for(dict(d, solution='따라서 ②가 맞다. ①은 틀렸다. ③은 없다. ④는 반대다.')) is None
    e = dict(d, solution='1. ① 소개한다. 일치.\n2. ② 친구들은 숲(woods)에서 가장 행복한 동물들이라 했다. 불일치.\n3. ③ 꿀. 일치.\n4. ④ 벌집. 일치.')
    assert reasons_for(e)[1] == '친구들은 숲(woods)에서 가장 행복한 동물들이라 했다. 불일치.' and reasons_for(e)[0] == '소개한다. 일치.', reasons_for(e)
    assert reasons_for(dict(a, solution=a['solution'] + ' 오답 ② 번역 ③ 번역')) is None
    g = dict(a, choices=['x'] * 4, answer='②', solution="②가 정답이다. 'brings people closer'에서 closer는 목적어 people 의 상태를 말하는 보어다. ① reduced → reducing 동명사. ③ 분사다. ④ 부사다.")
    rg = reasons_for(g); assert rg[1] == "이 보기가 정답이다. 'brings people closer'에서 closer는 목적어 people 의 상태를 말하는 보어다.", rg
    h = dict(a, choices=['x'] * 4, answer='①', solution="①은 체육(P.E.) 시간에 한다는 'I think it's cool.'에서 알 수 있다. ②는 없다. ③은 없다. ④는 없다.")
    rh = reasons_for(h); assert rh[0].endswith('알 수 있다.') and key_for(h, rh) == "I think it's cool.", (rh, key_for(h, rh))
    i_ = dict(a, choices=['x'] * 5, answer='②', solution="소비자의 61%가 인플루언서를 믿고 38%만 광고를 믿는다. 구매 결정에 중요하다. 따라서 ②가 제목으로 알맞다. ① 반대다. ③ 방법은 다루지 않는다. ④ 가격은 없다. ⑤ 후기가 아니다.")
    ri = reasons_for(i_); assert ri[1] == '소비자의 61%가 인플루언서를 믿고 38%만 광고를 믿는다. 구매 결정에 중요하다. 따라서 ②가 제목으로 알맞다.', ri
    j_ = dict(a, choices=['가격이 비싸다', '선택이 좁으면 쉽다', '추천을 피하라', '많이 비교하라', '친구와 가면 어렵다'], answer='②', solution='② 선택이 좁으면 쉽다. 지문의 fewer choices can be better 를 통해 선택지를 줄이면 쉽게 결정함을 강조하므로 정답이다. ① 가격이 비싸다. 가격 언급은 없다. ③ 추천을 피하라. 추천으로 해결했다. ④ 많이 비교하라. 정반대다. ⑤ 친구와 가면 어렵다. 친구 내용은 없다.')
    rj = reasons_for(j_); assert rj and rj[0] == '가격이 비싸다. 가격 언급은 없다.' and rj[1].startswith('선택이 좁으면 쉽다. 지문의'), rj
    assert reasons_for(dict(j_, solution='② 선택이 좁으면 쉽다. ① 가격이 비싸다. ③ 추천을 피하라. ④ 많이 비교하라. ⑤ 친구와 가면 어렵다.')) is None
    print('전부 통과 15'); return 0

if __name__ == '__main__':
    a = sys.argv[1:]
    if not a or a[0] not in ('미리보기', '적용', '시험'): print(__doc__); sys.exit(2)
    if a[0] == '시험': sys.exit(selftest())
    run(a[1:], a[0] == '적용')
