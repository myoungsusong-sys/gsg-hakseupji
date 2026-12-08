#!/usr/bin/env python3
"""🔍 생성 문항 «정답 교차확인» (2026-11-24 유튜브 조사 반영 2편)

생성한 문항(gen-*.json)을 **정답·해설을 뺀 채** AI 에게 따로 풀게 하고, 나온 답을 정답표와 비교해
다르면 «해설 다시 볼 문항» 목록으로 뽑는다. 학생 정보·원본(시중·기출) 문항은 넣지 않는다 — 생성 문항만.

  python3 scripts/answer_crosscheck.py 내보내기 <gen.json ...> --out <작업폴더>      # 정답 뺀 묶음(20문항씩) 만들기
  python3 scripts/answer_crosscheck.py 풀기 <작업폴더> [--engine gpt|gemini]          # 묶음마다 AI 에게 묻기(헤드리스 크롬 CDP)
  python3 scripts/answer_crosscheck.py 비교 <작업폴더> <gen.json ...>                 # 정답표와 대조 → 불일치.md / 불일치.json

· 풀기는 mini1 의 블라인드 도구(~/작업/씨앗1118/도구/묻기3.py, 구독 웹 GPT·제미나이 — 크레딧 안 씀)를 부른다.
  다른 일감과 브라우저가 겹치지 않게 프로필 사본을 다른 포트로 띄우고 CDP_PORT 로 넘긴다
  (예: 헤드리스크롬.sh 9557 ~/작업/hak1124_검증/프로필 → CDP_PORT=9557).
  다른 AI(사람이 붙여 넣은 답 등)를 쓰려면 <작업폴더>/답_<번호>.txt 에 맨 끝 JSON 한 줄 {"id":"답",...} 만 두면 된다.
· 그림이 있는 문항([[그림:…]]·imageUrl)은 글만으로 풀 수 없어 독립 풀이에서 빼고 «그림 문항» 목록으로 따로 적는다.
· 판정: 객관식 = 번호 같음 / 단답 = 띄어쓰기·단위·기호를 걷고 같음(한쪽이 다른 쪽을 품으면 같음) /
  풀이형(정답이 길다) = AI 가 낸 «최종 답»의 숫자가 모두 정답 글에 있고, 글 답이면 핵심 낱말 절반 이상이 겹침.
"""
import json, os, re, subprocess, sys, time

GEN_ID = re.compile(r'^(set2-|gen-|ai-)')     # 생성 문항 id 머리 — 원본 문항(mf·zb·기출 등)은 받지 않는다
BATCH = 20
CIRC = '①②③④⑤⑥⑦⑧⑨'
ASK = os.path.expanduser('~/작업/씨앗1118/도구/묻기3.py')


def load(paths):
    out = []
    for p in paths:
        arr = json.load(open(p, encoding='utf-8'))
        arr = arr if isinstance(arr, list) else arr.get('problems', [])
        for q in arr:
            if not GEN_ID.match(str(q.get('id', ''))) and not q.get('custom'):
                continue          # 생성 문항만
            out.append(q)
    return out


def has_fig(q):
    return bool(q.get('imageUrl')) or '[[그림' in str(q.get('body', ''))


def blind(q):
    """정답·해설·출처를 뺀 문항 — AI 에게 이것만 보낸다"""
    b = re.sub(r'\s+\n', '\n', str(q.get('body', ''))).strip()
    d = {'id': q['id'], 'kind': q.get('kind'), 'body': b}
    if q.get('choices'):
        d['choices'] = [f'{CIRC[i]} {c}' for i, c in enumerate(q['choices'])]
    return d


PROMPT = """다음은 중·고등학교 시험 대비 문항 {n}개다. 정답은 주어지지 않는다. 각 문항을 직접 풀어라.
- 객관식은 보기 번호(①~⑤)만, 빈칸·단답은 들어갈 말이나 값만, O/X 문항은 O 또는 X 만 쓴다.
- 풀이·서술형은 풀이 과정을 쓰지 말고 «최종 답»만 짧게 쓴다(소문항이 있으면 "(1) … (2) …").
- 모르는 문항도 가장 그럴듯한 답을 쓴다. 문항을 건너뛰지 마라.
답 맨 끝에 반드시 JSON 한 줄로만: {{"문항id": "답", ...}}  (그림 %d장%s)

{items}"""


def cmd_export(paths, outdir):
    os.makedirs(outdir, exist_ok=True)
    qs = load(paths)
    fig = [q['id'] for q in qs if has_fig(q)]
    txt = [q for q in qs if not has_fig(q)]
    n = 0
    for i in range(0, len(txt), BATCH):
        part = [blind(q) for q in txt[i:i + BATCH]]
        items = '\n\n'.join(json.dumps(x, ensure_ascii=False) for x in part)
        body = PROMPT.format(n=len(part), items=items.replace('%', '%%'))
        open(os.path.join(outdir, f'묶음_{n:03d}.txt'), 'w', encoding='utf-8').write(body)
        n += 1
    json.dump({'files': paths, 'total': len(qs), 'text': len(txt), 'fig': fig, 'batches': n},
              open(os.path.join(outdir, '목록.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    # 🔴 정답·해설이 묶음에 새지 않았는지 스스로 확인한다(묶음 글에 "answer"·"solution" 칸이 있으면 멈춤)
    for k in range(n):
        t = open(os.path.join(outdir, f'묶음_{k:03d}.txt'), encoding='utf-8').read()
        if '"answer"' in t or '"solution"' in t:
            raise SystemExit(f'묶음 {k} 에 정답 칸이 들어감 — 중단')
    print(f'생성 문항 {len(qs)} · 글 문항 {len(txt)} → 묶음 {n}개 · 그림 문항 {len(fig)}(독립 풀이 제외)')


def parse_json_tail(t):
    ms = list(re.finditer(r'\{[^{}]*\}', t or '', re.S))
    for m in reversed(ms):
        try:
            d = json.loads(m.group(0))
            if isinstance(d, dict) and d:
                return {str(k): str(v) for k, v in d.items()}
        except Exception:
            continue
    return {}


def cmd_solve(outdir, engine='gpt'):
    meta = json.load(open(os.path.join(outdir, '목록.json'), encoding='utf-8'))
    for k in range(meta['batches']):
        ans = os.path.join(outdir, f'답_{k:03d}.txt')
        if os.path.exists(ans) and parse_json_tail(open(ans, encoding='utf-8').read()):
            continue                  # 이미 받은 묶음은 건너뛴다(이어 돌리기)
        for tries in range(3):
            t0 = time.time()
            r = subprocess.run(['python3', ASK, engine, ans, os.path.join(outdir, f'묶음_{k:03d}.txt')],
                               env={**os.environ, '묻기제한': os.environ.get('묻기제한', '480')},
                               capture_output=True, text=True)
            got = parse_json_tail(open(ans, encoding='utf-8').read()) if os.path.exists(ans) else {}
            print(f'묶음 {k + 1}/{meta["batches"]} · {engine} · {int(time.time() - t0)}초 · 답 {len(got)}개', flush=True)
            if got:
                break


# ── 비교 ───────────────────────────────────────────────────────────────

def nz(s):
    s = str(s or '')
    s = re.sub(r'\$|\\(text|mathrm|left|right|,)|[{}]', '', s)
    s = s.replace('\\times', '×').replace('\\div', '÷').replace('\\pi', 'π').replace('\\circ', '°').replace('^\\circ', '°')
    s = s.replace('−', '-').replace('－', '-').replace('＋', '+')
    s = re.sub(r'\s*(와|과|및)\s*', ',', s) if re.fullmatch(r'[A-Za-z∠]{1,4}\s*(와|과|및)\s*[A-Za-z∠]{1,4}', s.strip()) else s
    s = re.sub(r'\s+', '', s).lower()
    s = re.sub(r'(?<=\d)(cm|㎝|m|kg|g|개|명|번|도|°|%|원|초|분|시간)$', '', s)   # 수 뒤의 단위만 뗀다(«시간» 같은 낱말 답은 그대로)
    m = re.fullmatch(r'∠([a-z])([a-z])([a-z])', s)
    if m and m.group(1) > m.group(3):
        s = '∠' + m.group(3) + m.group(2) + m.group(1)                            # ∠DAB = ∠BAD
    return s.strip('.。')


def nums(s):
    return re.findall(r'-?\d+(?:\.\d+)?(?:/\d+)?', str(s or '').replace(',', ''))


def choice_no(s):
    s = str(s or '')
    picks = sorted({CIRC.index(c) + 1 for c in s if c in CIRC})
    if not picks:
        picks = sorted({int(x) for x in re.findall(r'\b([1-9])\b', s)})
    return picks


def words(s):
    ws = re.findall(r'[가-힣A-Za-z]{2,}', str(s or ''))
    return {re.sub(r'(은|는|이|가|을|를|의|에|로|와|과|도|이다|한다|된다|에서|으로)$', '', w) for w in ws}


def kor_num(s):
    """«0.66억»·«6,600만»·«약 46억 년» → 수. 없으면 None"""
    m = re.search(r'(-?\d+(?:\.\d+)?)\s*(억|만|천)?', str(s or '').replace(',', ''))
    if not m:
        return None
    v = float(m.group(1)) * {'억': 1e8, '만': 1e4, '천': 1e3}.get(m.group(2) or '', 1)
    return v


def drop_batchim(s):
    """«크다»·«큰» 같은 꼴 바뀜 — 끝 «다»를 떼고 마지막 글자의 받침을 지운다(두 글자 이하 단답에만 씀)"""
    s = re.sub(r'다$', '', s)
    if not s:
        return s
    c = ord(s[-1])
    if 0xAC00 <= c <= 0xD7A3:
        c = 0xAC00 + ((c - 0xAC00) // 28) * 28
    return s[:-1] + chr(c)


def same(q, ai):
    key = str(q.get('answer', '')).strip()
    # «A, B, C, D 중 두 가지» — AI 가 고른 것이 모두 목록 안이면 같음
    m = re.match(r'^(.*?)\s*중\s*(\S+)\s*가지', key)
    if m and not (q.get('choices') or q.get('kind') == '객관식'):
        pool = {nz(x) for x in re.split(r'[,·/]', m.group(1)) if nz(x)}
        got = [nz(x) for x in re.split(r'[,·/]', str(ai)) if nz(x)]
        return bool(got) and all(g in pool for g in got), '단답(고르기)'
    if q.get('choices') or q.get('kind') == '객관식':
        return choice_no(key) == choice_no(ai), '번호'
    a, b = nz(key), nz(ai)
    if not b:
        return False, '답 없음'
    if a == b or (len(a) <= 25 and (a in b or b in a) and min(len(a), len(b)) >= 1):
        return True, '단답'
    if len(key) <= 25:
        na, nb = nums(key), nums(ai)
        if na and na == nb:
            return True, '단답(수)'
        ka, kb = kor_num(key), kor_num(ai)
        if ka is not None and kb is not None and abs(ka - kb) <= 1e-9 * max(1, abs(ka)) and na:
            return True, '단답(수·단위)'
        if len(a) <= 3 and len(b) <= 3 and drop_batchim(a) == drop_batchim(b):
            return True, '단답(꼴 바뀜)'
        return False, '단답'
    # 풀이형 — AI 최종 답의 수가 정답 글에 모두 있으면 같음, 수가 없으면 낱말 겹침
    nb = nums(ai)
    if nb:
        ka = set(nums(key))
        return all(x in ka for x in nb), '풀이형(수)'
    wa, wb = words(key), words(ai)
    if not wb:
        return False, '풀이형(글)'
    return len(wa & wb) / max(1, len(wb)) >= 0.5, '풀이형(글)'


def cmd_compare(outdir, paths):
    meta = json.load(open(os.path.join(outdir, '목록.json'), encoding='utf-8'))
    qs = {q['id']: q for q in load(paths)}
    ai = {}
    for k in range(meta['batches']):
        f = os.path.join(outdir, f'답_{k:03d}.txt')
        if os.path.exists(f):
            ai.update(parse_json_tail(open(f, encoding='utf-8').read()))
    rows, miss, ok = [], [], 0
    for qid, q in qs.items():
        if has_fig(q):
            continue
        if qid not in ai:
            miss.append(qid); continue
        s, how = same(q, ai[qid])
        if s:
            ok += 1
        else:
            sol = str(q.get('solution', '')).split('\n')[0][:160]
            rows.append({'id': qid, 'how': how, 'body': str(q.get('body', ''))[:160].replace('\n', ' '),
                         'key': str(q.get('answer', ''))[:200].replace('\n', ' '), 'ai': ai[qid][:200], 'sol': sol})
    res = {'when': time.strftime('%Y-%m-%d %H:%M'), 'files': [os.path.basename(p) for p in paths],
           'generated': len(qs), 'fig_skipped': len(meta['fig']), 'compared': ok + len(rows), 'match': ok,
           'mismatch': len(rows), 'no_answer': miss, 'rows': rows}
    json.dump(res, open(os.path.join(outdir, '불일치.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    L = [f'# 정답 교차확인 — {", ".join(res["files"])}', '',
         f'- {res["when"]} · 생성 문항 {res["generated"]} · 그림 문항 {res["fig_skipped"]}(독립 풀이 제외) · 비교 {res["compared"]} · 일치 {ok} · **불일치 {len(rows)}** · AI 답 없음 {len(miss)}', '',
         '| # | 문항 | 판정 | 정답표 | AI 독립 풀이 | 해설 첫 줄 | 해설 재확인 |', '|---|---|---|---|---|---|---|']
    for i, r in enumerate(rows, 1):
        L.append(f'| {i} | `{r["id"]}` {r["body"][:70]} | {r["how"]} | {r["key"][:80]} | {r["ai"][:80]} | {r["sol"][:70]} | ☐ |')
    open(os.path.join(outdir, '불일치.md'), 'w', encoding='utf-8').write('\n'.join(L) + '\n')
    print(f'비교 {res["compared"]} · 일치 {ok} · 불일치 {len(rows)} · AI 답 없음 {len(miss)} · 그림 제외 {res["fig_skipped"]}')


if __name__ == '__main__':
    a = sys.argv[1:]
    if not a:
        print(__doc__); sys.exit(1)
    if a[0] == '내보내기':
        i = a.index('--out'); cmd_export(a[1:i], a[i + 1])
    elif a[0] == '풀기':
        eng = a[a.index('--engine') + 1] if '--engine' in a else 'gpt'
        cmd_solve(a[1], eng)
    elif a[0] == '비교':
        cmd_compare(a[1], a[2:])
    else:
        print(__doc__); sys.exit(1)
