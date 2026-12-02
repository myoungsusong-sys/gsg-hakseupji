# 써밋온 문항 자료 전수 검사 — 12/02. 쓰기: python3 자료검사.py [저장소]  → 요약 출력 + 자료검사_결과.json
import json,glob,re,sys,collections,os
R=sys.argv[1] if len(sys.argv)>1 else os.path.expanduser('~/dev/summiton-g')
pub=set()
for l in os.popen(f'cd "{R}" && git ls-tree -r --name-only HEAD public'): pub.add(l.strip()[len('public'):])
FIG=re.compile(r'\[\[그림:([^\]]+)\]\]')
C=collections.Counter(); ex=collections.defaultdict(list); seen={}
def bad(k,f,p,why=''):
    C[k]+=1
    if len(ex[k])<400: ex[k].append([os.path.basename(f),p.get('id'),why[:120]])
def refs(s):
    return FIG.findall(s or '')
n=0
for f in sorted(glob.glob(R+'/public/gen-*.json')):
    try: d=json.load(open(f))
    except Exception as e: C['파일 깨짐']+=1; ex['파일 깨짐'].append([f,str(e)]); continue
    for p in d:
        n+=1; i=p.get('id')
        if i in seen and seen[i]!=f: bad('id 겹침(다른 파일)',f,p,seen[i])
        elif i in seen: bad('id 겹침(같은 파일)',f,p)
        seen[i]=f
        body=p.get('body') or ''; ans=str(p.get('answer') or ''); sol=p.get('solution') or ''; ch=p.get('choices')
        img=p.get('imageUrl')
        if not body.strip() and not img: bad('본문 없음',f,p)
        if not ans.strip() and not p.get('noAnswer') and not p.get('selfGrade'): bad('정답 없음(표시도 없음)',f,p)
        if not sol.strip() and not p.get('noAnswer'): bad('해설 없음',f,p)
        if not p.get('typeId'): bad('유형 없음',f,p)
        for s in [body,ans,sol]+list(ch or []):
            for r in refs(s):
                u=r.split('|')[0].strip()
                if not u.startswith('http') and not u.startswith('data:') and (u if u.startswith('/') else '/'+u) not in pub: bad('그림 파일 없음',f,p,u)
        if img and not img.startswith('http') and not img.startswith('data:') and (img if img.startswith('/') else '/'+img) not in pub: bad('문제 그림(imageUrl) 파일 없음',f,p,img)
        for s,nm in [(body,'본문'),(sol,'해설')]:
            if s.replace('\\$','').count('$')%2: bad(f'{nm} 수식 표시($) 짝 안 맞음',f,p)
        if '[[그림' in body+sol and FIG.sub('',body+sol).count('[[그림'): bad('그림 표시 깨짐',f,p)
        if ch is not None:
            if len(ch)<2: bad('선지 2개 미만',f,p,str(len(ch)))
            if any(not str(c).strip() for c in ch): bad('빈 선지',f,p)
            if len(set(map(str,ch)))<len(ch): bad('같은 선지 둘',f,p)
            a=ans.strip()
            ok=False
            nums=re.findall(r'[①②③④⑤⑥⑦]',a)
            if nums and re.sub(r'[①②③④⑤⑥⑦,\s]','',a)=='' : ok=all('①②③④⑤⑥⑦'.index(x)<len(ch) for x in nums)
            elif re.fullmatch(r'[1-7](\s*,\s*[1-7])*',a): ok=all(int(x)<=len(ch) for x in re.findall(r'\d',a))
            elif a in [str(c).strip() for c in ch]: ok=True
            if not ok and a and not p.get('noAnswer'): bad('객관식 정답이 선지 번호가 아님',f,p,a)
        else:
            if not p.get('selfGrade') and not p.get('noAnswer') and ans.strip():
                a=ans.strip()
                if len(a)>40: bad('주관식 정답이 김(40자 넘음·기계 채점 어려움)',f,p,a)
                if '\n' in a: bad('주관식 정답 여러 줄',f,p,a)
                if '[[그림' in a: bad('주관식 정답이 그림',f,p,a)
print('전체 문항',n,'· 파일',len(glob.glob(R+'/public/gen-*.json')))
for k,v in C.most_common(): print(f'{v:7d}  {k}')
json.dump({'n':n,'count':C,'ex':ex},open(os.path.expanduser('~/dev/summiton-g-점검/자료검사_결과.json'),'w'),ensure_ascii=False,indent=0)
