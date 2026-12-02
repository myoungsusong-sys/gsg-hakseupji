import MathText from './MathText'
import type { Problem } from '../types'

/** 보기가 «①»~«⑤» 기호뿐인가 — 보기 내용이 본문 그림(`[[그림:…]]`) 안에 이미 들어 있는 문항(자료형·내신 기출).
 *  이런 문항에 보기 줄을 또 찍으면 «① ①  ② ②…» 가 두 번 나오고 문항마다 한 줄씩 지면을 먹는다
 *  (2026-11-07 학습지 출력 잘림 조사 때 발견). 고르는 화면(버튼)은 그대로 쓰고, 읽기·인쇄에서만 뺀다. */
export function bareChoices(choices: string[] | undefined): boolean {
  return !!choices && choices.length > 0 && choices.every(c => /^\s*[①②③④⑤⑥]?\s*$/.test(c))
}

// 문제 본문 렌더 — 이미지 기반(기출)이면 이미지, 아니면 텍스트+보기(KaTeX)
export default function ProblemContent({ p, textClass, imgClass, hideChoices }: {
  p: Problem; textClass?: string; imgClass?: string
  /** 보기를 화면이 **직접 그릴 때**(클릭해서 고르는 화면) 켠다 — 안 그러면 보기가 두 번 나온다 */
  hideChoices?: boolean
}) {
  if (p.imageUrl) {
    // 매쓰플랫 문제 이미지는 폭 930px(@2x) 규격 — 원본의 50%(465px)로 캡해야
    // 모든 문항의 글자 크기가 균일하고 원본 비율이 된다 (좁은 컨테이너에선 100%)
    // 12/02 점검: 그림이 안 열리면 깨진 그림 표시 대신 알림 글을 보인다(학생이 빈 화면에서 찍고 틀리던 것)
    return <img src={p.imageUrl} alt={p.body || '기출 문항'} className={imgClass ?? 'w-full max-w-[465px]'}
      onError={e => { const el = e.currentTarget; if (el.dataset.bad) return; el.dataset.bad = '1'; el.alt = '문제 그림을 불러오지 못했어요. 새로고침해도 안 보이면 선생님께 알려 주세요.' }} />
  }
  return (
    <>
      <MathText text={p.body} className={textClass ?? 'text-[15px] leading-relaxed'} />
      {p.choices && !hideChoices && !bareChoices(p.choices) && (
        <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-sm text-ink2">
          {p.choices.map((c, ci) => (
            <span key={ci}>{'①②③④⑤'[ci]} <MathText text={c} /></span>
          ))}
        </div>
      )}
    </>
  )
}
