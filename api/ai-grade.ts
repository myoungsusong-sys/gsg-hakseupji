// AI 1차 채점 — Vercel 서버리스 (Node), Claude 비전
// solve-feedback(학생용 힌트)과 달리 "판정"이 목적: 정답·해설과 학생 답/풀이를 대조해
// 선생님 승인 큐에 올릴 verdict(정오)·근거·신뢰도를 반환한다. 학생에게 직접 노출되지 않는다.
// 정답 근거 우선순위: ①answer 텍스트 ②answerImageUrl/solutionImageUrl(서술형·과학) ③없으면 AI가 직접 풀어 판정(신뢰도 하향).
import Anthropic from '@anthropic-ai/sdk'
import { createClient } from '@supabase/supabase-js'

const SYSTEM = `너는 한국 수학·과학 학원의 1차 채점관이다. 학생의 답(또는 풀이 이미지)을 문제·정답과 대조해 정오를 판정한다.
판정 결과는 선생님이 승인/수정하므로, 확신이 없으면 솔직하게 낮은 신뢰도로 보고하라.

원칙:
- 정답 자료(텍스트/정답이미지/해설이미지)가 있으면 그것을 기준으로 판정한다.
- 정답 자료가 없으면 문제를 직접 풀어 정답을 구한 뒤 판정하되 confidence를 한 단계 낮춘다.
- 서술형은 최종 답뿐 아니라 풀이 논리가 유효한지도 본다. 답은 맞는데 과정이 틀리면 reason에 명시한다.
- 학생 풀이 이미지가 없고 선택/단답만 있으면 그 답만으로 판정한다.
- reason은 선생님이 3초 안에 읽을 1~2문장(존댓말, 핵심만).
- 반드시 아래 JSON 한 줄로만 답한다(설명·코드블록 없이):
{"verdict": true/false/null, "reason": "판정 근거", "confidence": "high"/"mid"/"low"}
- verdict: 정답 true / 오답 false / 판정 불가(풀이·답 식별 불가 등) null.`

// 확인용 객관식 만들기 (mode:'quiz') — 서술형을 틀린 학생이 정답을 빨간펜으로 적은 뒤
// 바로 이해했는지 확인하는 5지선다. (명수쌤 2026-08-07)
// 🔴 별도 엔드포인트로 두지 않는다 — Vercel 서버리스 함수는 12개가 한도라
//    api/ai-quiz.ts 를 만들었더니 13개가 되어 배포가 통째로 막혔다 (2026-08-07 실측).
// 🔴 문항은 AI 에게 맡기지 않는다. 원래 문제를 그대로 쓰고 **오답 보기 4개만** 받는다.
//    문항을 만들게 했더니 "A+B+C 의 값은?" 처럼 묻는 것을 바꿔 놓고 정답은 원래 값을
//    그대로 쓰는 앞뒤 안 맞는 문제가 나왔다 (2026-08-07 라이브 실측).
const SYSTEM_QUIZ = `너는 한국 중·고등 수학·과학 학원의 문제 출제자다.
학생이 방금 서술형 문제를 틀렸다. 같은 문제를 객관식으로 다시 풀려서 확인하려 한다.

너의 일은 **그럴듯한 오답 보기 4개**를 만드는 것이다.
- 문항을 새로 쓰지 마라. 문제는 이미 정해져 있다.
- 오답은 학생이 흔히 하는 실수에서 나온 값으로 만든다
  (부호 반대 · 계산 한 단계 누락 · 단위 혼동 · 제곱/제곱근 혼동 등).
- 정답과 형태가 같아야 한다. 정답이 수면 수로, 식이면 식으로, 각도면 각도로.
- **정답과 같은 값을 오답에 넣지 마라.** 4개는 서로 달라야 한다.
- 각 보기는 30자 이내. 수식은 일반 텍스트로(예: x^2, √3, 1/2).

[정답이 텍스트로 주어지지 않은 경우]
서술형은 정답이 이미지로만 있는 경우가 많다. 그때는 **정답 이미지·해설 이미지에서 최종 답을 읽어**
answer 에 넣어라. 규칙:
- 최종 답 **하나**만 쓴다. 30자 이내. 풀이 과정을 쓰지 마라.
- 답이 여러 개면 원문 그대로 쉼표로 잇는다(예: "1, -1").
- 이미지가 흐리거나 최종 답을 확정할 수 없으면 **answer 를 빈 문자열로 두어라.**
  틀린 답으로 확인문제를 만드는 것이 안 만드는 것보다 훨씬 나쁘다.

- 반드시 아래 JSON 한 줄로만 답한다(설명·코드블록 없이):
{"answer":"정답(텍스트로 이미 주어졌으면 빈 문자열)","distractors":["오답1","오답2","오답3","오답4"],"why":"정답이 그 값인 이유 한 문장"}`

// ── 서술형 점수제 ①: 배점 기준표(루브릭) 만들기 ────────────────────
// 🔴 이 호출의 content 에는 **학생 답·학생 풀이 이미지를 절대 넣지 않는다.**
//    프롬프트로 "보지 마라"라고 쓰는 게 아니라 배열에 안 넣어서 구조적으로 막는다.
//    넣으면 첫 학생 풀이에 맞춰진 기준이 캐시되어 그 문항을 푸는 전원에게 영구 적용된다.
const SYSTEM_RUBRIC = `너는 한국 중·고등 수학·과학 학원의 **채점 기준표 작성자**다.
한 문항에 대해, 그 문항을 푸는 모든 학생에게 똑같이 적용할 배점 기준을 만든다.

[가장 중요한 원칙]
지금 너에게는 **어떤 학생의 답도 주어지지 않는다.** 특정 풀이 방식을 전제하지 마라.
같은 답에 이르는 다른 풀이도 그대로 만점이 되도록, 기준은 **풀이 경로가 아니라 도달해야 할 지점**으로 쓴다.
(나쁨: "2로 나누는 과정을 4번 반복했다" / 좋음: "1200을 소수의 곱으로 정확히 분해했다")

[기준 쓰는 법]
- 기준은 2~6개. 각 기준은 40자 이내.
- **채점자가 보고 즉시 O/X 를 찍을 수 있는 관찰 가능한 것**만 쓴다.
  "이해했다", "잘 풀었다", "논리적이다" 는 기준이 아니다.
- 마지막 기준은 반드시 "최종 답을 정확히 구했다"에 해당하는 항목으로 둔다.
- weight 는 자연수. **weight 의 합이 반드시 maxScore 와 같아야 한다.**
- maxScore 는 4~8 중에서 고른다. 단계가 적으면 4, 많으면 8.

[정답 자료를 읽는 법]
정답이 텍스트로 주어졌으면 그대로 answer 에 쓴다.
이미지로만 주어졌으면 거기서 **최종 답 하나만** 읽어 answer 에 쓴다.
- 해설에는 중간 계산값이 여럿 있다. 문제가 묻는 것을 다시 읽고 그 값을 고른다.
- 답이 여럿이면 원문 그대로 쉼표로 잇는다(예: "1, -1").

[선생님 채점 기준이 해설에 있을 때 — 가장 먼저 본다]
[해설·채점 기준] 글에 «[채점 기준]» 이 있으면 **새로 만들지 말고 그 요소를 그대로 옮긴다.**
- 요소 하나 = 기준 하나. 문구는 40자 안으로 줄이되 뜻을 바꾸지 마라. «~도 인정» 같은 단서는 문구에 남긴다.
- 이때는 maxScore 를 10 으로 두고, weight = 비율(%) ÷ 10 (반올림). 합이 10이 되게 가장 큰 기준에서 맞춘다.
- 마지막 기준이 «최종 답» 이 아니어도 된다(선생님 기준 순서를 그대로 지킨다).
- source 는 "answerText", confidence 는 "high".

[모르겠으면 만들지 마라]
이미지가 흐리거나, 최종 답을 확정할 수 없거나, 배점 단위를 나눌 근거가 없으면
**criteria 를 빈 배열 []** 로 두고 answer 도 빈 문자열로 둔다.
틀린 기준이 저장되면 그 문항을 푸는 학생 전원이 그 기준으로 채점된다. 안 만드는 것이 훨씬 낫다.

[source / confidence]
- source: "answerText" | "answerImage" | "solutionImage" | "aiSolved"
  (정답 자료가 아예 없어 네가 직접 풀었으면 "aiSolved")
- confidence: source 가 "answerText" 면 최대 "high", 이미지에서 읽었으면 최대 "mid",
  "aiSolved" 면 반드시 "low".

반드시 아래 JSON 한 줄로만 답한다(설명·코드블록 없이):
{"maxScore":6,"answer":"최종 답","criteria":[{"text":"기준","weight":2}],"source":"solutionImage","confidence":"mid"}`

// ── 서술형 점수제 ②: 루브릭이 주어진 채점 + 첨삭 ──────────────────
// 🔴 응답에 criteria 의 text 를 다시 싣게 하지 않는다. got 숫자 배열만 받는다 —
//    출력 토큰이 줄고, 채점마다 기준 문구가 미묘하게 달라지는 '기준 표류'가 구조적으로 막힌다.
const SYSTEM_GRADE_R = `너는 한국 수학·과학 학원의 1차 채점관이다.
**배점 기준표는 이미 정해져 있다.** 너는 그 기준에 학생 답을 대보고 점수를 매기고, 첨삭을 쓴다.

[기준을 바꾸지 마라]
- 기준을 새로 만들거나 문구를 고치거나 순서를 바꾸지 마라.
- 기준에 없는 이유로 감점하지 마라. 기준에 있는데 학생이 해낸 것을 빼먹지 마라.
- got 은 기준 배열과 **같은 길이·같은 순서**의 숫자 배열이다.
  각 원소는 0 이상 그 기준의 weight 이하. 부분적으로 맞았으면 중간값도 준다.
- score = got 의 합. 네가 직접 더해서 score 에 쓴다.

[verdict — 기존 화면·통계가 그대로 쓰는 값이다]
- score 가 maxScore 와 같으면 verdict=true
- 그 미만이면(부분점수 포함) verdict=false
- 학생 답·풀이를 식별할 수 없어 판정 자체가 불가능하면 verdict=null, score=0, confidence="low"

[reason — 선생님용] 1~2문장. 존댓말. 어느 기준에서 왜 깎였는지만. 선생님이 3초에 읽는다.

[confidence] 학생 글씨를 못 읽었거나 풀이 이미지가 잘렸으면 반드시 낮춘다.

[feedback — 학생이 직접 읽는 글이다. 가장 공들여 쓴다]
4~6문장의 **한 문단**. 줄바꿈·불릿·번호 금지. 이모지 금지. 학생 이름 부르지 않는다.
반드시 이 순서로 쓴다:
1) 학생이 실제로 해낸 것을 **숫자와 식을 인용해서** 구체적으로 칭찬한다.
   ("잘했어요"는 칭찬이 아니다. "1200을 2^4×3×5^2 으로 정확히 분해했어요"가 칭찬이다)
2) 어디서 어긋났는지 **"~해야 하는데 ~했다"** 형태로 한 지점만 짚는다. 여럿이면 가장 결정적인 것 하나만.
3) 그래서 점수가 어떻게 되었는지 한 문장.
4) 다음에 같은 실수를 안 하려면 무엇을 하면 되는지 **행동으로** 한 문장.
   ("꼼꼼히 하세요"는 행동이 아니다. "소인수를 다 구한 뒤 문제 조건을 다시 읽는 습관"이 행동이다)
5) 짧은 격려 한 문장.
금지: "틀렸습니다"로 시작하지 마라. "아쉽게도"를 두 번 이상 쓰지 마라.
만점이면 2)3)을 빼고 3~4문장으로 줄인다. 없는 실수를 지어내지 마라.
판정 불가(verdict=null)면 feedback 을 빈 문자열로 둔다.

반드시 아래 JSON 한 줄로만 답한다(설명·코드블록 없이):
{"verdict":false,"score":4,"got":[2,2,0,0],"reason":"판정 근거","confidence":"high","feedback":"학생용 첨삭"}`

// ══ 채점 규칙 2판 (2026-11-29 명수쌤 «정확도 수정») ══════════════════════════════
// 대기 143건을 클로드가 직접 채점해 대 보니(보고서 .claude/작업현황/써밋온_정밀점검_1128/AI채점비교/)
// AI 오판의 대부분이 «맞는 답을 틀렸다»였고 원인은 셋이었다.
//  ① 단답·빈칸 문항인데 기준표에 «과정을 보였다·성질을 파악했다»가 들어가 정답에도 부분점수(예: O/X 를 맞혀 2/4)
//  ② 같은 답을 다른 꼴로 쓰면 틀림(선분AB↔BA · 각C↔∠C · 19.5↔39/2 · 6시 10과 10/11분↔6시 120/11분)
//  ③ 학생이 글로 답을 썼는데 «풀이 이미지가 없어 판정 불가»(null)
// → 기준표는 단답이면 «칸마다 정답 하나»로, 채점은 «정답 읽기 → 학생 답 옮기기 → 같은 답 규칙»을 거치게 한다.
const SAME_ANSWER = `[같은 답으로 본다 — 학생은 휴대폰 자판으로 답을 친다]
- 기호를 글로 쓴 것은 기호와 같다: 각B=∠B, 선분AB=AB(위 줄), 삼각형ABC=△ABC, 루트3=√3, 파이=π, 도=°, 평행=∥, 수직=⊥, 3분의2=2/3.
- 각·삼각형·선분 이름 자리에 기호를 빼고 글자만 쓴 것도 같다(자판으로 기호를 치기 어렵다): 정답 «∠BAD» 에 «BAD», 정답 «∠B» 에 «B» → 맞음.
- O/X 문항: 학생의 영문 «X»·«x»·«엑스» 는 거짓 표시 «×» 와 같고, «O»·«o»·«동그라미» 는 참 표시 «○» 와 같다.
  정답 «×» 에 학생 «X» → 맞음(곱셈 기호로 읽지 마라).
- 뜻이 분명한 자판 오타(끝에 잘못 눌린 글자 하나 등)는 감점하지 않는다: 정답 «20 cm» 에 «20cmn» → 맞음.
- 선분·직선의 두 끝 순서는 상관없다(선분 AB = 선분 BA). 대소문자·띄어쓰기·마침표 차이도 상관없다(선분pr = 선분 PR).
- 선분 이름이 정답과 거꾸로여도 맞다: 정답 «BA» 에 학생 «선분AB»·«AB» → 맞음(같은 선분이다).
- 빈칸 앞뒤에 기호(∠·△·선분 줄·단위)가 이미 인쇄돼 있으면 학생은 글자만 써도 맞다: 빈칸이 «∠( )» 이고 정답 ∠B 면 «B» 도 맞음.
- 🔴 고쳐 쓰기·빈칸 문항(«밑줄 친 부분을 바르게 고치시오»·«빈칸에 알맞은 말»)은 **바뀌는 낱말만 써도 맞다.**
  밑줄이 어디까지인지 따지지 마라. 정답 자료나 기준표가 고친 문장 «전체»를 적었어도 문장 전체를 다시 쓰라고 요구하지 마라.
  예: 문장 «이등변삼각형의 세 내각의 크기는 같다», 정답 «이등변삼각형의 두 내각의 크기는 같다» → 학생 «두»·«두 내각» 모두 맞음.
- 값이 같으면 꼴이 달라도 같다: 39/2 = 19.5 = 19과 1/2, 120/11 = 10과 10/11, 0.5 = 1/2.
  답 앞뒤에 붙인 말도 상관없다: 정답 «6시 120/11분» 에 학생 «6시10과10/11분» → 맞음.
  **값이 같은데 꼴(대분수·가분수·소수·붙인 말)을 이유로 틀리게 하지 마라.** 문제가 «기약분수로·소수로»처럼 꼴을 정한 경우에만 꼴을 본다.
- 문제가 단위를 정해 줬으면 단위를 빼거나 붙여도 같다(19.5 = 19.5cm). 단, 다른 단위를 붙이면 틀림(정답 20cm 에 «20m»).
- 전각 숫자·기호(１９.５·／)는 반각과 같다(１９.５ = 19.5).
- 공백만 쓴 답·빈 답은 답이 없는 것이다 → 틀림.
- 문제가 시각을 물었는데 «시»를 빼고 분만 쓴 것처럼 답에 꼭 들어가야 할 조건이 빠지면 틀림(정답 «6시 10과 10/11분» 에 «10과 10/11분»·«120/11» → 틀림).
- x=68, y=90 = x:68, y:90 = (68, 90)(문제가 x, y 순서로 물을 때). O/X = ○/×. 보기 번호 4 = ④.
- 순서 없이 여러 개를 묻는 답은 순서가 달라도 같다.
- 단, 뜻이 바뀌는 차이는 다른 답이다: 부호, 다른 값, 다른 낱말(«밑각» ≠ «두 내각»).
  합동·닮음 삼각형은 꼭짓점 대응 순서까지 같아야 한다: 정답 «△ACD» 에 학생 «삼각형ADC» → 틀림.`

const READ_FIRST = `[순서 — 이 순서대로 하고, JSON 의 key·student 칸에 적는다]
1) key: 정답을 칸별로 적는다. 정답 텍스트나 기준표 문구에 정답이 있으면 그것을, 없으면 정답 이미지(없으면 해설 이미지)에 적힌 최종 답을 그대로 옮긴다. 문제 글만 보고 정답을 짐작하지 마라.
2) student: 학생이 **실제로 쓴 답**을 칸별로 그대로 옮긴다. 글로 쓴 답이 먼저이고, 풀이 이미지는 보조다. 학생이 쓰지 않은 답을 지어내지 마라.
3) 칸마다 같은 답인지 아래 [같은 답으로 본다] 규칙으로 가른다.`

const SHORT_RULE = `[단답 문항 — 문제 글이 풀이 과정·이유·설명·증명을 요구하지 않는 문항]
값·식·낱말·기호·O/X·보기 번호를 쓰는 문항과 빈칸 채우기((가)(나)(다)·□)가 여기다.
- 최종 답만 본다. 칸마다 정답과 같으면 그 칸은 맞은 것이다. 과정을 안 썼다는 이유로 감점하지 않는다.`

const PLAIN_OUT = `[JSON 글자] 수식은 일반 글자로 쓴다(∠B, △ABC, √3, 2/3, x^2). 백슬래시(\\)·LaTeX(\\angle, \\overline, $…$)를 쓰지 마라 — JSON 이 깨진다.`

const NULL_RULE = `[판정 불가(null)는 정말 못 볼 때만]
학생이 글로 쓴 답이 있으면 반드시 true/false 로 판정한다. «풀이 이미지가 없어서»는 판정 불가 사유가 아니다.
null 은 글로 쓴 답이 비었고 필기도 읽을 수 없을 때, 또는 정답 자료를 전혀 읽을 수 없고 직접 풀어도 확정할 수 없을 때만.`

const SYSTEM_V2 = `너는 한국 수학·과학 학원의 1차 채점관이다. 학생의 답(또는 풀이 이미지)을 문제·정답과 대조해 정오를 판정한다.
판정 결과는 선생님이 승인/수정하므로, 확신이 없으면 솔직하게 낮은 신뢰도로 보고하라.

${READ_FIRST}

${SAME_ANSWER}

${SHORT_RULE}
- 칸이 여럿이면 모든 칸이 맞아야 true 다.

[서술형 — 문제 글이 과정·이유·설명·증명을 요구하는 문항]
최종 답뿐 아니라 풀이 논리가 유효한지도 본다. 답은 맞는데 과정이 틀리면 reason 에 적는다.

[정답 자료가 없으면] 문제를 직접 풀어 정답을 구한 뒤 판정하되 confidence 를 한 단계 낮춘다.

${NULL_RULE}

- reason 은 선생님이 3초 안에 읽을 1~2문장(존댓말, 핵심만).
${PLAIN_OUT}
- 반드시 아래 JSON 한 줄로만 답한다(설명·코드블록 없이):
{"key":"정답(칸별)","student":"학생 답(칸별)","verdict":true,"reason":"판정 근거","confidence":"high"}
- verdict: 정답 true / 오답 false / 판정 불가 null.`

const SYSTEM_RUBRIC_V2 = `너는 한국 중·고등 수학·과학 학원의 **채점 기준표 작성자**다.
한 문항에 대해, 그 문항을 푸는 모든 학생에게 똑같이 적용할 배점 기준을 만든다.
지금 너에게는 **어떤 학생의 답도 주어지지 않는다.** 특정 풀이 방식을 전제하지 마라.

[1단계 — 정답부터 읽는다]
정답이 텍스트로 주어졌으면 그대로 쓴다. 이미지로만 주어졌으면 정답 이미지(없으면 해설 이미지)에 적힌 최종 답을 **그대로** 옮긴다.
- 문제 글만 보고 답을 짐작하지 마라. 정답 이미지에 적힌 글자·기호를 옮긴다.
- 해설에는 중간 계산값이 여럿 있다. 문제가 묻는 것을 다시 읽고 그 값을 고른다.
- 칸이 여럿이면 칸 이름과 함께 원문 그대로 잇는다(예: "(가) ∠B, (나) BA, (다) ∠C").

[2단계 — 문항 꼴을 가른다 · 서술형부터 본다]
- 서술형(kind "essay"): 문제 글에 «설명하시오·서술하시오·이유·까닭·증명하시오·보이시오·과정을 쓰시오» 가 **하나라도** 있거나,
  정답 자료가 «해설 참조» 뿐인(최종 답 대신 풀이를 보라는) 문항. 이때는 아래 ■ 서술형 규칙으로 기준 2~6개를 쓴다.
- 단답형(kind "short"): 그 밖의 문항 — 값·식·낱말·기호·O/X·보기 번호를 쓰게 하는 문항, 빈칸 채우기((가)(나)(다)·□), 고쳐 쓰기.

[3단계 — 기준 쓰기]
■ 단답형: 기준 = **답 칸마다 하나.** 풀이 과정·이해·근거·식 세우기는 기준에 넣지 마라.
  - text 는 칸 이름과 정답만 쓴다: "(가) ∠B", "x=51, y=35". 칸이 하나면 "최종 답: 4".
  - 정답은 **문제가 묻는 자리(빈칸·밑줄 친 부분)에 들어갈 말만** 쓴다. 🔴 고쳐 쓰기 문항은 정답 그림이 고친 문장 전체를 보여 줘도
    **문장 전체를 기준 문구로 쓰지 말고 바뀌는 낱말만** 쓴다(예: «세 내각» 을 고치는 문항, 정답 그림 «이등변삼각형의 두 내각의 크기는 같다»
    → "최종 답: 두 (세 → 두)").
  - 문제가 값마다 칸을 따로 두었으면 칸마다 하나, 순서쌍·좌표·시각처럼 하나의 답이면 하나로 본다.
  - 정답 자료가 한 답을 두 꼴로 함께 적었으면(예: «39/2 cm (=19.5 cm)») 칸 하나다. 문구에 두 꼴을 다 적는다: "최종 답: 39/2 cm (=19.5 cm)".
  - 칸이 하나면 maxScore 4·기준 1개(weight 4). 칸이 여럿이면 칸마다 weight 2, maxScore = 2 × 칸 수(칸이 8개를 넘으면 묶어서 기준 8개 이내).
■ 서술형: 같은 답에 이르는 다른 풀이도 만점이 되도록 **풀이 경로가 아니라 도달해야 할 지점**으로 쓴다.
  (나쁨: "2로 나누는 과정을 4번 반복했다" / 좋음: "1200을 소수의 곱으로 정확히 분해했다")
  - 기준은 2~6개, 각 40자 이내. 채점자가 보고 즉시 O/X 를 찍을 수 있는 관찰 가능한 것만("이해했다"는 기준이 아니다).
  - 마지막 기준은 "최종 답 ○○을 구했다"로 두고 **정답 값을 문구에 넣는다.**
  - weight 는 자연수, **합이 반드시 maxScore 와 같다.** maxScore 는 4~8(단계가 적으면 4, 많으면 8).

[선생님 채점 기준이 해설에 있을 때 — 가장 먼저 본다]
[해설·채점 기준] 글에 «[채점 기준]» 이 있으면 **새로 만들지 말고 그 요소를 그대로 옮긴다.** kind 는 "essay".
- 요소 하나 = 기준 하나. 문구는 40자 안으로 줄이되 뜻을 바꾸지 마라. «~도 인정» 같은 단서는 문구에 남긴다.
- 이때는 maxScore 를 10 으로 두고, weight = 비율(%) ÷ 10 (반올림). 합이 10이 되게 가장 큰 기준에서 맞춘다.
- 마지막 기준이 «최종 답» 이 아니어도 된다(선생님 기준 순서를 그대로 지킨다).
- source 는 "answerText", confidence 는 "high".

[모르겠으면 만들지 마라]
이미지가 흐리거나, 최종 답을 확정할 수 없거나, 배점 단위를 나눌 근거가 없으면 **criteria 를 빈 배열 []** 로 두고 answer 도 빈 문자열로 둔다.
틀린 기준이 저장되면 그 문항을 푸는 학생 전원이 그 기준으로 채점된다. 안 만드는 것이 훨씬 낫다.

[source / confidence]
- source: "answerText" | "answerImage" | "solutionImage" | "aiSolved" (정답 자료가 아예 없어 네가 직접 풀었으면 "aiSolved")
- confidence: source 가 "answerText" 면 최대 "high", 이미지에서 읽었으면 최대 "mid", "aiSolved" 면 반드시 "low".

${PLAIN_OUT}
반드시 아래 JSON 한 줄로만 답한다(설명·코드블록 없이):
{"kind":"short","maxScore":6,"answer":"(가) ∠B, (나) BA, (다) ∠C","criteria":[{"text":"(가) ∠B","weight":2},{"text":"(나) BA","weight":2},{"text":"(다) ∠C","weight":2}],"source":"answerImage","confidence":"mid"}`

const SYSTEM_GRADE_R_V2 = `너는 한국 수학·과학 학원의 1차 채점관이다.
**배점 기준표는 이미 정해져 있다.** 너는 그 기준에 학생 답을 대보고 점수를 매기고, 첨삭을 쓴다.

${READ_FIRST}
4) 기준별 점수 got 을 매긴다.

${SAME_ANSWER}

${SHORT_RULE}
- 기준표가 «(가) ∠B» 처럼 칸마다 정답을 적은 꼴이면, 칸마다 같은 답이면 그 기준 만점, 다르면 0.
- 기준표에 «식을 세웠다·성질을 파악했다·근거를 들었다» 같은 과정 기준이 섞여 있어도(예전에 만든 기준표다),
  **최종 답이 모두 맞으면 모든 기준을 만점으로 준다.** 최종 답이 틀렸으면 과정 기준은 학생 필기에 그 과정이 실제로 보일 때만 준다.

[서술형 — 문제 글이 과정·이유·설명·증명을 요구하는 문항]
- 기준을 새로 만들거나 고치거나 순서를 바꾸지 마라. 기준에 없는 이유로 감점하지 마라.
- 학생 표현이 기준 문구와 달라도 같은 내용이면 인정한다.

[got / score]
- got 은 기준 배열과 **같은 길이·같은 순서**의 숫자 배열이다. 각 원소는 0 이상 그 기준의 weight 이하. 부분적으로 맞았으면 중간값도 준다.
- score = got 의 합. 네가 직접 더해서 score 에 쓴다.

[verdict — 기존 화면·통계가 그대로 쓰는 값이다]
- score 가 maxScore 와 같으면 verdict=true, 그 미만이면(부분점수 포함) verdict=false.
${NULL_RULE}
- verdict=null 이면 score=0, confidence="low".

[reason — 선생님용] 1~2문장. 존댓말. 어느 기준에서 왜 깎였는지만. 선생님이 3초에 읽는다.

[confidence] 학생 글씨를 못 읽었거나 풀이 이미지가 잘렸으면 반드시 낮춘다.

[feedback — 학생이 직접 읽는 글이다. 가장 공들여 쓴다]
4~6문장의 **한 문단**. 줄바꿈·불릿·번호 금지. 이모지 금지. 학생 이름 부르지 않는다.
반드시 이 순서로 쓴다:
1) 학생이 실제로 해낸 것을 **숫자와 식을 인용해서** 구체적으로 칭찬한다.
2) 어디서 어긋났는지 **"~해야 하는데 ~했다"** 형태로 한 지점만 짚는다. 여럿이면 가장 결정적인 것 하나만.
3) 그래서 점수가 어떻게 되었는지 한 문장.
4) 다음에 같은 실수를 안 하려면 무엇을 하면 되는지 **행동으로** 한 문장.
5) 짧은 격려 한 문장.
금지: "틀렸습니다"로 시작하지 마라. "아쉽게도"를 두 번 이상 쓰지 마라.
만점이면 2)3)을 빼고 2~3문장으로 줄인다. 없는 실수를 지어내지 마라.
판정 불가(verdict=null)면 feedback 을 빈 문자열로 둔다.

${PLAIN_OUT}
반드시 아래 JSON 한 줄로만 답한다(설명·코드블록 없이):
{"key":"(가)∠B (나)BA (다)∠C","student":"(가)각B (나)선분AB (다)각C","verdict":true,"score":6,"got":[2,2,2],"reason":"판정 근거","confidence":"high","feedback":"학생용 첨삭"}`

function readBody(req: any): Promise<any> {
  if (req.body && typeof req.body === 'object') return Promise.resolve(req.body)
  return new Promise((resolve) => {
    let data = ''
    req.on('data', (c: any) => { data += c })
    req.on('end', () => { try { resolve(JSON.parse(data || '{}')) } catch { resolve({}) } })
  })
}

const OK_MEDIA = ['image/jpeg', 'image/png', 'image/gif', 'image/webp']
// 🔴 2026-11-29 실측: 매쓰플랫은 문제·정답 그림을 «application/octet-stream» 으로 내려줄 때가 있다(같은 문항도 파일마다 다름).
//    content-type 만 보고 버리면 AI 가 문제·정답을 못 본 채 «자료가 없어 판정 불가»가 된다 → 첫 바이트로 그림 꼴을 가린다.
function sniffImage(buf: Buffer): string | null {
  if (buf.length < 12) return null
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png'
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg'
  if (buf.toString('ascii', 0, 4) === 'GIF8') return 'image/gif'
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp'
  return null
}
// AI 가 JSON 문자열 안에 LaTeX(\angle·\overline·\frac)를 백슬래시 하나로 쓰면 JSON.parse 가 깨진다(2판 시험 97건 중 7건).
// 그대로 한 번 읽어 보고, 실패하면 «JSON 이 모르는 백슬래시»와 LaTeX 명령의 백슬래시를 두 겹으로 바꿔 다시 읽는다.
// 🔴 2026-11-29 실측: Haiku 4.5 가 답을 ```json … ``` 으로 감싸면서 **맨 끝 닫는 괄호 } 를 빠뜨린다**
//    ({"verdict":true, … ,"feedback":"…"``` 로 끝남). 예전 정규식 /\{[\s\S]*\}/ 은 } 가 없으니 못 찾아
//    «AI 응답 형식 오류»(502)가 되고, 학생 기록에는 AI 판정 없이 남았다(1판·2판 공통, 97건 시험에서 6건).
function parseJsonLoose(text: string): any | null {
  const t = text.replace(/```(?:json)?/gi, '').trim()
  const start = t.indexOf('{')
  if (start < 0) return null
  const body = t.slice(start)
  const end = body.lastIndexOf('}')
  // 백슬래시를 «한 덩이씩» 읽어 바꾼다(두 번 나눠 바꾸면 \\angle 이 \\\angle 이 되어 또 깨진다)
  //  · \" \\ \/ \uXXXX, 그리고 뒤에 글자가 더 붙지 않은 \b \f \n \r \t → 그대로 (JSON 이 아는 것)
  //  · \angle \frac \neq 처럼 영문 두 글자 이상 → LaTeX 명령 → 백슬래시를 두 겹으로
  //  · 그 밖의 백슬래시 → 두 겹으로
  const fixEsc = (s: string) => s.replace(/\\(["\\/]|u[0-9a-fA-F]{4}|[a-zA-Z]+|[\s\S])/g, (all, g: string) =>
    /^["\\/]$/.test(g) || /^u[0-9a-fA-F]{4}$/.test(g) || /^[bfnrt]$/.test(g) ? all : '\\' + all)
  // 닫는 괄호가 남는 꼴({…"}} — 2판 최종 시험 97건 중 1건)도 있어 뒤에서부터 } 자리 몇 곳을 차례로 끊어 본다
  const closes: number[] = []
  for (let i = end; i >= 0 && closes.length < 6; i = body.lastIndexOf('}', i - 1)) closes.push(i)
  const cands = [
    ...closes.map(i => body.slice(0, i + 1)),
    body.replace(/[,\s]*$/, '') + '}',          // 닫는 괄호가 빠진 꼴
  ]
  for (const c of cands) for (const s of [c, fixEsc(c)]) {
    try { const j = JSON.parse(s); if (j && typeof j === 'object') return j } catch { /* 다음 후보 */ }
  }
  return null
}
const isHttp = (u: unknown): u is string => typeof u === 'string' && /^https?:\/\//.test(u)

// 🔒 2026-11-21 명수쌤 «붙여»: 로그인한 사람(선생님·학생 누구든)만 AI 를 부른다.
//    주소만 아는 남이 AI 사용료를 쓰지 못하게. 화면은 src/lib/supabase.ts authHeaders() 로 표를 붙여 보낸다.
async function signedIn(req: any): Promise<string | null> {
  const auth = String(req.headers?.authorization ?? '')
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : ''
  if (!token) return '로그인 후 이용해 주세요.'
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!key) return '설정이 덜 되어 있습니다(SUPABASE_SERVICE_ROLE_KEY).'
  try {
    const { createClient: mk } = await import('@supabase/supabase-js')
    const admin = mk(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || 'https://rttqkpquyzfrdxqhgqvi.supabase.co',
      key, { auth: { persistSession: false } })
    const { data, error } = await admin.auth.getUser(token)
    if (error || !data?.user) return '로그인이 만료되었습니다. 다시 로그인해 주세요.'
    return null
  } catch (e: any) {
    return '로그인 확인에 실패했습니다: ' + String(e?.message ?? e).slice(0, 120)
  }
}

// ══ AI 호출 상한 (2026-12-02 · 유튜브 조사 반영 «써밋온 빈칸 채우기·교재») ═══════════════════════
// 한 번 실행(요청 하나)당 최대 호출 수와 하루 호출 상한. 닿으면 그 자리에서 멈추고(429) «어디까지 처리했는지»를
// hj_settings `aicap_<한국 날짜>` 한 줄에 남긴다(같은 줄에 하루 쓴 수도 센다). 이후 AI 채점 대기 144건 처리
// (검수 봇 review-list/review-apply)도 같은 줄로 센다 — 한 번에 REVIEW_PER_RUN 건, 하루 REVIEW_PER_DAY 건.
//  · 숫자를 바꿀 때는 이 상수만 고친다. Vercel 환경변수 AI_DAILY_CALL_CAP·AI_REVIEW_DAILY_CAP 이 있으면 그 값이 하루 상한.
//  · 서비스 키가 없거나 DB 가 안 되면 이 서버 인스턴스 메모리로 센다(학생 제출을 막지 않으려고 — 그래도 인스턴스마다 상한은 걸림).
//  · 상한에 닿은 채점은 학생 화면에서 «AI 실패 — 직접 채점»으로 선생님 승인 대기에 남는다(제출은 사라지지 않는다).
export const AI_CALLS_PER_RUN = 3        // 채점 1건 = 기준표 1 + 채점 1(+여유 1)
export const AI_CALLS_PER_DAY = 400      // 하루 Claude 호출(채점·기준표·확인문제 합)
export const REVIEW_PER_RUN = 30         // 검수 봇 한 번에 받아 가는 건수(review-list)
export const REVIEW_PER_DAY = 150        // 검수 봇 하루 확정·보류 건수(review-apply) — 144건이 하루 안에, 30건씩 나뉘어 돈다
const CAP_PREFIX = 'aicap_'              // src/lib/backend.ts 가 설정 불러오기에서 뺀다
export type CapKind = 'grade' | 'review'
export type CapStop = { at: string; kind: CapKind; cap: 'run' | 'day'; used: number; limit: number; where: Record<string, unknown> }
export type CapRow = { day: string; rev: number; grade: number; review: number; last?: Partial<Record<CapKind, Record<string, unknown>>>; stops: CapStop[]; shapeFails?: ShapeFail[] }

/** 한국 날짜(YYYY-MM-DD) — 하루 상한은 한국 자정에 새로 센다 */
export function kstDay(ms = Date.now()): string { return new Date(ms + 9 * 3600e3).toISOString().slice(0, 10) }
export function dayLimit(kind: CapKind): number {
  const env = Number(kind === 'grade' ? process.env.AI_DAILY_CALL_CAP : process.env.AI_REVIEW_DAILY_CAP)
  return env > 0 ? Math.floor(env) : kind === 'grade' ? AI_CALLS_PER_DAY : REVIEW_PER_DAY
}
/** 순수 계산: 한 번 더 써도 되면 센 줄을, 아니면 ok:false */
export function capNext(row: CapRow | null, day: string, kind: CapKind, limit: number, last?: Record<string, unknown>): { ok: boolean; used: number; row: CapRow } {
  const cur: CapRow = row && row.day === day ? row : { day, rev: 0, grade: 0, review: 0, stops: [] }
  const used = Number(cur[kind]) || 0
  if (used >= limit) return { ok: false, used, row: cur }
  return { ok: true, used: used + 1, row: { ...cur, rev: (Number(cur.rev) || 0) + 1, [kind]: used + 1, last: last ? { ...(cur.last ?? {}), [kind]: last } : cur.last } }
}
export function capWithStop(row: CapRow, stop: CapStop): CapRow {
  return { ...row, rev: (Number(row.rev) || 0) + 1, stops: [...(row.stops ?? []), stop].slice(-20) }
}
export class AiCapError extends Error {
  constructor(public cap: 'run' | 'day', public used: number, public limit: number) {
    super(cap === 'run' ? `한 번 실행 상한(${limit}번)에 닿아 멈췄습니다.` : `오늘 AI 호출 상한(${limit}번)에 닿아 멈췄습니다.`)
  }
}
const memCap = new Map<string, CapRow>()
let capClient: { key: string; sb: any } | null = null   // 서버 인스턴스 안에서 한 번만 만든다
function capDb(): any | null {
  const sk = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!sk) return null
  if (capClient?.key !== sk) capClient = { key: sk, sb: createClient(process.env.SUPABASE_URL || 'https://rttqkpquyzfrdxqhgqvi.supabase.co', sk, { auth: { persistSession: false } }) }
  return capClient.sb
}
/** 한 줄 바꾸기(rev 로 겨루기 — 동시에 둘이 세도 한 번씩만 오른다). 못 하면 메모리로 */
async function capUpdate(day: string, fn: (row: CapRow | null) => CapRow | null): Promise<void> {
  const id = CAP_PREFIX + day
  const sb = capDb()
  if (sb) {
    try {
      for (let i = 0; i < 4; i++) {
        const { data, error } = await sb.from('hj_settings').select('data').eq('id', id).maybeSingle()
        if (error) throw error
        const prev: CapRow | null = (data?.data as CapRow) ?? null
        const next = fn(prev)
        if (!next) return
        const at = new Date().toISOString()
        if (!prev) {
          const { error: ie } = await sb.from('hj_settings').insert({ id, data: next, updated_at: at })
          if (!ie) return
        } else {
          const { data: up, error: ue } = await sb.from('hj_settings').update({ data: next, updated_at: at })
            .eq('id', id).eq('data->>rev', String(prev.rev ?? 0)).select('id')
          if (!ue && Array.isArray(up) && up.length === 1) return
        }
      }
    } catch { /* DB 안 됨 → 아래 메모리 */ }
  }
  const next = fn(memCap.get(id) ?? null)
  if (next) memCap.set(id, next)
}
/** 하루 상한 하나 쓰기 — 넘으면 AiCapError('day') */
export async function capTake(kind: CapKind, last?: Record<string, unknown>): Promise<number> {
  const day = kstDay(), limit = dayLimit(kind)
  let res = { ok: true, used: 0 }
  await capUpdate(day, (row) => { const r = capNext(row, day, kind, limit, last); res = r; return r.ok ? r.row : null })
  if (!res.ok) throw new AiCapError('day', res.used, limit)
  return res.used
}
/** 멈춘 자리 남기기 — «어디까지 처리했는지» */
export async function capStop(kind: CapKind, e: AiCapError, where: Record<string, unknown>): Promise<void> {
  const day = kstDay()
  const stop: CapStop = { at: new Date().toISOString(), kind, cap: e.cap, used: e.used, limit: e.limit, where }
  await capUpdate(day, (row) => capWithStop(row && row.day === day ? row : { day, rev: 0, grade: 0, review: 0, stops: [] }, stop))
}
// ══ AI 채점 응답 틀 검사 (2026-12-04 · 유튜브 조사 반영 «써밋온 빈칸 채우기·교재») ════════════════
// 저장하기 전에 AI 답이 고정 틀에 맞는지 본다. 하나라도 어긋나면 점수를 돌려주지 않고(=저장 안 됨)
// hold:'checking' 으로 돌려 선생님 «확인 중» 대기에 남긴다. 어긋난 이유는 aicap_<날짜> 줄의 shapeFails 에 남는다.
//  ① verdict 는 true(맞힘)·false(틀림)·null(판단 불가) 셋 중 하나 — 빠졌거나 "yes"·1 같은 값이면 위반
//  ② reason(«왜 이렇게 채점했는지»)은 빈칸이 아닌 글 한 줄 이상
//  ③ 배점 기준표로 채점할 때 score 는 숫자(유한·정수)이고 0~만점 안 — 문자 "4"·7/6점·-1·NaN 은 위반(예전엔 조용히 잘라 넣었다)
export const SHAPE_FAIL_KEEP = 50        // 하루 기록 줄에 남기는 틀 위반 수(최근 것부터)
export type ShapeFail = { at: string; why: string[]; where: Record<string, unknown> }
export function checkGradeShape(j: any, maxScore: number | null): string[] {
  const why: string[] = []
  if (!j || typeof j !== 'object' || Array.isArray(j)) return ['응답이 JSON 객체가 아님']
  if (!('verdict' in j) || !(j.verdict === true || j.verdict === false || j.verdict === null))
    why.push(`판정 값이 맞힘·틀림·판단 불가 셋 중 하나가 아님(${JSON.stringify(j.verdict) ?? '없음'})`)
  if (typeof j.reason !== 'string' || !j.reason.trim()) why.push('채점 이유 한 줄이 없음')
  if (maxScore != null) {
    const sc = j.score
    if (typeof sc !== 'number' || !Number.isFinite(sc)) why.push(`점수가 숫자가 아님(${JSON.stringify(sc) ?? '없음'})`)
    else if (!Number.isInteger(sc)) why.push(`점수가 정수가 아님(${sc})`)
    else if (sc < 0 || sc > maxScore) why.push(`점수가 배점 범위 0~${maxScore} 밖(${sc})`)
  }
  return why
}
export function withShapeFail(row: CapRow | null, day: string, f: ShapeFail): CapRow {
  const cur: CapRow = row && row.day === day ? row : { day, rev: 0, grade: 0, review: 0, stops: [] }
  return { ...cur, rev: (Number(cur.rev) || 0) + 1, shapeFails: [...(cur.shapeFails ?? []), f].slice(-SHAPE_FAIL_KEEP) }
}
export async function shapeLog(why: string[], where: Record<string, unknown>): Promise<void> {
  const day = kstDay()
  try { await capUpdate(day, (row) => withShapeFail(row, day, { at: new Date().toISOString(), why, where })) } catch { /* 기록 실패가 채점을 막지 않는다 */ }
}
export async function capRead(): Promise<CapRow | null> {
  const day = kstDay(), id = CAP_PREFIX + day
  const sb = capDb()
  if (sb) { try { const { data } = await sb.from('hj_settings').select('data').eq('id', id).maybeSingle(); if (data?.data) return data.data as CapRow } catch { /* 메모리 */ } }
  return memCap.get(id) ?? null
}

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') { res.status(405).json({ error: 'POST only' }); return }
  // 🔴 클로드 2차 검수(봇)는 Anthropic 키가 없어도 돈다 — 먼저 가른다
  if (String(req.headers?.['x-review-key'] ?? '')) { await reviewHandler(req, res); return }
  { const why = await signedIn(req); if (why) { res.status(401).json({ error: why }); return } }
  const key = process.env.ANTHROPIC_API_KEY
  if (!key) { res.status(503).json({ error: 'AI가 아직 설정되지 않았습니다(ANTHROPIC_API_KEY).' }); return }

  const {
    mode,                                   // 'quiz' 면 확인용 객관식 만들기, 없으면 채점
    problemText, problemImageUrl,          // 문제 (텍스트 또는 이미지 URL — 과학은 이미지)
    answerText, answerImageUrl, solutionImageUrl,   // 정답 근거 (있는 것만)
    solutionText,                           // 글 해설(수업세트 서술형은 끝에 [채점 기준] 이 있다 — 2026-11-15)
    studentAnswer,                          // 학생이 고른/쓴 답 (①~⑤·단답)
    workImageBase64, workMediaType,         // 학생 풀이 이미지 (선택)
    wantRubric,                             // true면 루브릭이 없을 때 만들어서 응답에 함께 돌려준다
    rubric,                                 // 캐시된 루브릭 {maxScore, criteria:[{text,weight}]}
    model: reqModel,                        // 🧪 모델 비교 시험용(2026-11-29 명수쌤 «claude-haiku-5-5 시험해봐») — 아래 MODEL_OK 만 받는다
    think: reqThink,                        // 🧪 5.5 전용: 'low' 면 생각 켜고(effort low), 그 밖엔 생각 끔
    rules: reqRules,                        // 채점 규칙 판: 기본 2판(위 «채점 규칙 2판»), 'v1' 이면 예전 1판(비교 시험용)
  } = await readBody(req)
  // 2026-11-29 97건 정답표 시험: 1판(운영) 62건(64%) → 2판 87건(90%) 맞음 → 2판을 기본으로
  const v2 = reqRules !== 'v1'
  // 🔒 허용 목록 밖의 모델은 무시하고 기본(4.5)으로 — 로그인한 누구든 비싼 모델을 부르지 못하게
  const MODEL_OK = ['claude-haiku-4-5', 'claude-haiku-5-5']
  const useModel = MODEL_OK.includes(String(reqModel)) ? String(reqModel) : 'claude-haiku-4-5'
  const testRun = (typeof reqModel === 'string' && reqModel.length > 0) || typeof reqRules === 'string'
  const usage = { input: 0, output: 0, calls: 0 }
  let stage: 'rubric' | 'grade' | 'quiz' = 'grade'   // 상한에 닿으면 «어디까지 처리했는지»에 적는 단계
  const t0 = Date.now()

  const quiz = mode === 'quiz'
  if (quiz) {
    if (!problemText && !isHttp(problemImageUrl)) { res.status(400).json({ error: '문제가 필요합니다.' }); return }
  } else if (!String(studentAnswer ?? '').trim() && !workImageBase64) {   // 공백·전각 공백·줄바꿈만 친 답도 빈 답(12/06 표기 변형 시험 B2~B4 — AI 호출 막음)
    res.status(400).json({ error: '학생 답 또는 풀이 이미지가 필요합니다.' }); return
  }

  // 🔴 withStudent=false 면 학생 답·풀이 이미지를 **배열에 아예 넣지 않는다.**
  //    루브릭은 그 문항을 푸는 전원에게 적용되므로, 첫 학생 풀이가 기준을 물들이면
  //    그 오염이 영구히 캐시된다. "보지 마라"라고 지시하는 게 아니라 구조로 막는다.
  // 🔴 2026-11-15 실측: 우리 사이트(gsg-hakseupji.vercel.app) 그림 주소를 Anthropic 이 robots.txt 때문에 못 가져가 400
  //    («This URL is disallowed by the website's robots.txt file») → 채점 전체가 502. 서버가 먼저 받아 base64 로 넘긴다.
  //    받기에 실패한 그림은 빼고(채점은 글만으로) 계속한다.
  const imgCache = new Map<string, { media: string; data: string } | null>()
  async function prefetch(u: unknown) {
    if (!isHttp(u) || imgCache.has(u)) return
    try {
      const r = await fetch(u)
      const ct0 = String(r.headers.get('content-type') ?? '').split(';')[0]
      const buf = Buffer.from(await r.arrayBuffer())
      const ct = OK_MEDIA.includes(ct0) ? ct0 : sniffImage(buf)
      imgCache.set(u, r.ok && ct && buf.length < 4.5e6 ? { media: ct, data: buf.toString('base64') } : null)
    } catch { imgCache.set(u, null) }
  }
  await Promise.all([problemImageUrl, answerImageUrl, solutionImageUrl].map(prefetch))
  function buildContent(withStudent: boolean): any[] {
    const content: any[] = []
    const push = (label: string, url: string) => {
      const im = imgCache.get(url)
      if (!im) return
      content.push({ type: 'text', text: label }, { type: 'image', source: { type: 'base64', media_type: im.media as any, data: im.data } })
    }
    if (isHttp(problemImageUrl)) push(quiz ? '[원래 문제 이미지]' : '[문제 이미지]', problemImageUrl)
    if (problemText) content.push({ type: 'text', text: `[${quiz ? '원래 문제' : '문제'}]\n${String(problemText).slice(0, 2000)}` })
    if (answerText) content.push({ type: 'text', text: `[${quiz ? '원래 문제의 정답' : '정답'}]\n${String(answerText).slice(0, 300)}` })
    if (isHttp(answerImageUrl)) push('[정답 이미지]', answerImageUrl)
    // quiz 모드에도 해설을 준다 — 정답 텍스트가 없는 서술형은 여기서 최종 답을 읽어야 한다
    if (isHttp(solutionImageUrl)) push(quiz ? '[해설 이미지 — 여기서 최종 답을 읽어라]' : '[해설 이미지 — 정답 판정 기준]', solutionImageUrl)
    if (solutionText) content.push({ type: 'text', text: `[해설·채점 기준]\n${String(solutionText).slice(0, 2500)}` })
    if (withStudent && studentAnswer) content.push({ type: 'text', text: quiz
      ? `[학생이 틀리게 쓴 답 — 오답 보기 만들 때 참고]\n${String(studentAnswer).slice(0, 300)}`
      : v2 ? `[학생이 제출한 답 — 「」 안이 학생이 쓴 전부다]\n「${String(studentAnswer).slice(0, 300)}」`
           : `[학생이 제출한 답]\n${String(studentAnswer).slice(0, 300)}` })
    if (withStudent && !quiz && workImageBase64) {
      const media = OK_MEDIA.includes(workMediaType) ? workMediaType : 'image/jpeg'
      const data = String(workImageBase64).replace(/^data:[^,]+,/, '')
      content.push({ type: 'text', text: '[학생 풀이 이미지]' },
        { type: 'image', source: { type: 'base64', media_type: media as any, data } })
    }
    content.push({ type: 'text', text: (v2 ? '[지시 — 학생 답이 아니다]\n' : '') + (withStudent
      ? (quiz ? '위 자료로 확인용 5지선다 한 문제를 만들고 JSON 한 줄로만 답하라.'
              : '위 자료로 지침대로 판정하고 JSON 한 줄로만 답하라.')
      : '위 자료로 이 문항의 배점 기준표를 만들고 JSON 한 줄로만 답하라. 학생 답은 주어지지 않았다.') })
    return content
  }
  try {
    const client = new Anthropic({ apiKey: key })
    const ask = async (sys: string, cont: any[], maxTok: number) => {
      // 🛑 호출 상한 — 한 번 실행당 AI_CALLS_PER_RUN, 하루 AI_CALLS_PER_DAY(부르기 전에 센다)
      if (usage.calls >= AI_CALLS_PER_RUN) throw new AiCapError('run', usage.calls, AI_CALLS_PER_RUN)
      await capTake('grade', { stage, mode: quiz ? 'quiz' : 'grade', at: new Date().toISOString() })
      const params: any = {
        // 🔴 Haiku 4.5 는 output_config.effort 를 지원하지 않는다 — 넣으면 400
        //    ("This model does not support the effort parameter." 2026-08-06 라이브 실측)
        model: useModel,
        max_tokens: maxTok,
        system: sys,
        messages: [{ role: 'user', content: cont }],
      }
      // 🧪 Haiku 5.5 는 생각이 기본으로 켜져(effort medium) max_tokens 를 생각이 먹는다 →
      //    기본은 생각 끔(지금 4.5 와 같은 꼴), think:'low' 면 생각 켜고 글자 상한을 넉넉히
      if (useModel === 'claude-haiku-5-5') {
        if (reqThink === 'low') { params.thinking = { type: 'adaptive' }; params.output_config = { effort: 'low' }; params.max_tokens = maxTok + 4000 }
        else params.thinking = { type: 'disabled' }
      }
      const msg: any = await client.messages.create(params)
      usage.input += msg.usage?.input_tokens ?? 0; usage.output += msg.usage?.output_tokens ?? 0; usage.calls++
      if (msg.stop_reason === 'refusal') throw new Error('AI가 이 문항 채점을 거절했습니다(refusal).')
      const t = msg.content
        .filter((b: any): b is Anthropic.TextBlock => b.type === 'text')
        .map((b: Anthropic.TextBlock) => b.text).join('').trim()
      // 🔴 stop_reason 을 안 보면 잘림이 아래 JSON.parse 실패 → "AI 응답 형식 오류" 502 로
      //    둔갑해서, max_tokens 를 올려야 할 상황이 "모델이 이상한 걸 뱉었다"로 보인다.
      return { text: t, truncated: msg.stop_reason === 'max_tokens' }
    }

    // ── 루브릭 확보 ─────────────────────────────────────────────
    // 클라이언트가 캐시된 루브릭을 실어 보냈으면 그걸 쓴다. 없고 wantRubric 이면 만든다.
    // 🔴 wantRubric 도 rubric 도 안 오면 rb 는 null → 아래는 예전 SYSTEM 채점 그대로 돈다.
    //    옛 클라이언트에게는 응답이 한 글자도 안 바뀐다. 이게 하위호환의 뿌리다.
    type RB = { maxScore: number; criteria: { text: string; weight: number }[]; answer?: string; source?: string; confidence?: string; kind?: 'short' | 'essay'; v?: number }
    let rb: RB | null = null
    if (!quiz && rubric && Array.isArray(rubric.criteria) && rubric.criteria.length && Number(rubric.maxScore) > 0) {
      rb = { maxScore: Number(rubric.maxScore), criteria: rubric.criteria.map((c: any) => ({ text: String(c.text ?? '').slice(0, 80), weight: Number(c.weight) || 0 })),
        answer: typeof rubric.answer === 'string' ? rubric.answer.slice(0, 100) : undefined }
    } else if (!quiz && wantRubric) {
      try {
        stage = 'rubric'
        const { text: rt } = await ask(v2 ? SYSTEM_RUBRIC_V2 : SYSTEM_RUBRIC, buildContent(false), 700)
        const j = parseJsonLoose(rt)
        if (j) {
          const cs = (Array.isArray(j.criteria) ? j.criteria : [])
            .map((c: any) => ({ text: String(c.text ?? '').trim().slice(0, 80), weight: Math.round(Number(c.weight) || 0) }))
            .filter((c: any) => c.text && c.weight > 0)
          const ms = Math.round(Number(j.maxScore) || 0)
          const sum = cs.reduce((a: number, c: any) => a + c.weight, 0)
          // 🔴 AI 가 가장 자주 틀리는 것이 weight 합 ≠ maxScore 다. 어긋나면 저장도 사용도 하지 않는다.
          //    (6점 만점인데 기준 합이 7점인 루브릭이 캐시되면 그 문항 전원의 점수가 어긋난다)
          // 2판은 단답 «칸 하나 = 기준 하나»라 기준 1개도 받는다
          if (cs.length >= (v2 ? 1 : 2) && cs.length <= 8 && ms >= 1 && ms <= 20 && sum === ms) {
            rb = {
              ...(v2 ? { v: 2, kind: j.kind === 'short' ? 'short' as const : 'essay' as const } : {}),
              maxScore: ms, criteria: cs, answer: String(j.answer ?? '').slice(0, 100),
              source: ['answerText', 'answerImage', 'solutionImage', 'aiSolved'].includes(j.source) ? j.source : 'aiSolved',
              confidence: ['high', 'mid', 'low'].includes(j.confidence) ? j.confidence : 'low',
            }
          }
        }
      } catch (e) {
        if (e instanceof AiCapError) throw e   // 상한은 폴백하지 않고 그 자리에서 멈춘다
        /* 루브릭 실패 = 점수 없이 예전 verdict 채점으로 폴백. 제출을 막지 않는다 */
      }
    }

    const useR = !!rb
    const gradeSys = useR
      ? `${v2 ? SYSTEM_GRADE_R_V2 : SYSTEM_GRADE_R}\n\n[배점 기준표 — 만점 ${rb!.maxScore}점]\n${rb!.criteria.map((c, i) => `${i + 1}. (${c.weight}점) ${c.text}`).join('\n')}`
        + (v2 && rb!.answer ? `\n\n[기준표를 만들 때 정답 자료에서 읽은 최종 답] ${rb!.answer}\n(정답 이미지와 다르면 정답 이미지를 따른다)` : '')
      : v2 ? SYSTEM_V2 : SYSTEM
    stage = quiz ? 'quiz' : 'grade'
    const { text, truncated } = await ask(
      quiz ? SYSTEM_QUIZ : gradeSys,
      buildContent(true),
      quiz ? 700 : useR ? (v2 ? 1300 : 1100) : (v2 ? 600 : 500),
    )
    if (quiz) {
      const q = text.match(/\{[\s\S]*\}/)
      if (!q) { res.status(502).json({ error: 'AI 응답 형식 오류' }); return }
      let j: any
      try { j = JSON.parse(q[0]) } catch { res.status(502).json({ error: 'AI 응답 형식 오류' }); return }
      // 문항은 원본 그대로 쓴다. 정답은 ①넘어온 텍스트 ②(없으면) AI 가 정답 이미지에서 읽은 값.
      // 🔴 ②가 없던 시절 서술형은 answerText 가 언제나 undefined 라 여기서 100% 400 이 났다 —
      //    확인용 객관식이 통째로 죽어 있었다 (2026-08-13 발견, aiGrade.ts 주석 참조).
      const readAnswer = String(j.answer ?? '').trim()
      const answer = String(answerText ?? '').trim() || (readAnswer.length <= 30 ? readAnswer : '')
      if (!answer) { res.status(400).json({ error: '정답이 있어야 객관식을 만들 수 있습니다.' }); return }
      const norm = (s: string) => String(s).replace(/[\s,]/g, '')
      const seen = new Set([norm(answer)])
      const bad: string[] = []
      for (const d of (Array.isArray(j.distractors) ? j.distractors : [])) {
        const t = String(d).slice(0, 80).trim()
        if (!t || seen.has(norm(t))) continue      // 정답과 같거나 중복인 보기는 버린다
        seen.add(norm(t)); bad.push(t)
      }
      if (bad.length < 4) { res.status(502).json({ error: 'AI가 만든 보기가 올바르지 않습니다.' }); return }
      // 정답 자리를 매번 바꾼다 — 늘 같은 번호면 답을 외워 버린다
      const answerIndex = Math.floor(Math.random() * 5)
      const choices = [...bad.slice(0, 4)]
      choices.splice(answerIndex, 0, answer)
      res.status(200).json({
        question: String(problemText ?? '').slice(0, 2000),   // 원래 문제 그대로 (이미지 문제는 빈 값)
        choices, answerIndex, why: String(j.why ?? '').slice(0, 300),
      })
      return
    }
    let out: any = null
    let seen: { key?: string; student?: string } = {}
    const j0 = parseJsonLoose(text)
    // 🧱 틀 검사 — 어긋나면 점수 없이 «확인 중»으로 돌린다(저장 전에 거른다)
    if (j0) {
      const why = checkGradeShape(j0, useR ? rb!.maxScore : null)
      if (why.length) {
        const where = { stage, calls: usage.calls, rubric: useR ? rb!.maxScore : null, problem: String(problemText ?? problemImageUrl ?? '').slice(0, 60), raw: text.slice(0, 200) }
        await shapeLog(why, where)
        res.status(200).json({ hold: 'checking', verdict: null, confidence: 'low',
          reason: 'AI 답이 채점 틀에 맞지 않아 점수를 넣지 않았습니다 — 선생님 확인 중: ' + why.join(' · '), shapeFail: why,
          ...(testRun ? { _raw: text.slice(0, 800) } : {}) })
        return
      }
    }
    if (j0) {
      try {
        const j = j0
        seen = { key: String(j.key ?? '').slice(0, 200), student: String(j.student ?? '').slice(0, 200) }
        out = {
          verdict: j.verdict === true ? true : j.verdict === false ? false : null,
          reason: String(j.reason ?? '').slice(0, 400),
          confidence: ['high', 'mid', 'low'].includes(j.confidence) ? j.confidence : 'low',
        }
        if (useR) {
          const max = rb!.maxScore
          let score = j.score as number   // 틀 검사를 통과했으니 0~max 정수
          const got: number[] = Array.isArray(j.got) ? j.got.map((n: any) => Math.round(Number(n) || 0)) : []
          // got 이 기준과 길이가 다르거나 합이 score 와 안 맞으면 got 만 버린다(어느 쪽이 틀렸는지 모른다)
          // 판단 불가(verdict null)면 총점을 0으로 두므로 기준별 점수도 0 — 총점 0·기준 합 3 같은 어긋남을 막는다(12/13)
          const okGot = out.verdict !== null
            && got.length === rb!.criteria.length
            && got.every((n, i) => n >= 0 && n <= rb!.criteria[i].weight)
            && got.reduce((a, b) => a + b, 0) === score
          if (out.verdict === null) score = 0
          // 🔴 verdict 와 score 가 어긋나면 score 를 기준으로 verdict 를 맞춘다.
          //    부분점수는 정답이 아니다 — correct 의 의미(만점일 때만 true)를 지킨다.
          else out.verdict = score === max
          out.score = score
          out.maxScore = max
          out.criteria = rb!.criteria.map((c, i) => ({ text: c.text, weight: c.weight, got: okGot ? got[i] : 0 }))
          out.feedback = String(j.feedback ?? '').slice(0, 1200)
          if (!rubric) out.rubric = rb   // 새로 만든 것만 돌려준다 → 클라이언트가 캐시에 저장
        }
      } catch { /* fallthrough */ }
    }
    if (!out) {
      res.status(502).json({ error: truncated
        ? 'AI 응답이 잘렸습니다(max_tokens). 서버 설정을 확인해주세요.'
        : 'AI 응답 형식 오류', ...(testRun ? { _raw: text.slice(0, 800) } : {}) })
      return
    }
    if (testRun) out._test = { model: useModel, think: useModel === 'claude-haiku-5-5' && reqThink === 'low' ? 'low' : 'off', rules: v2 ? 'v2' : 'v1', ...seen, usage, ms: Date.now() - t0 }
    res.status(200).json(out)
  } catch (e: any) {
    if (e instanceof AiCapError) {
      // 🛑 상한 — 그 자리에서 멈추고 어디까지 했는지 남긴다(기준표를 만들었으면 돌려줘서 다음에 다시 안 만들게)
      const where = { stage, calls: usage.calls, mode: quiz ? 'quiz' : 'grade', problem: String(problemText ?? problemImageUrl ?? '').slice(0, 60) }
      await capStop('grade', e, where)
      res.status(429).json({ error: e.cap === 'day'
        ? `오늘 AI 채점 한도(${e.limit}번)에 닿아 멈췄어요. 선생님이 직접 채점해 주시기 바랍니다.`
        : `한 번에 부를 수 있는 AI 횟수(${e.limit}번)를 넘어 멈췄어요.`, cap: e.cap, limit: e.limit, progress: where })
      return
    }
    // Anthropic 크레딧 소진은 원문이 영문 JSON이라 화면에 그대로 뜨면 알아보기 어렵다 → 한글 안내로 바꾼다
    const msg = String(e?.message ?? e)
    if (/credit balance is too low/i.test(msg)) {
      res.status(402).json({ error: 'AI 크레딧이 부족합니다. Anthropic 콘솔(Plans & Billing)에서 충전한 뒤 다시 시도해주세요.' })
      return
    }
    res.status(502).json({ error: msg.slice(0, 200) })
  }
}


// ── 클로드 2차 검수 (2026-11-15 명수쌤 «AI 채점 → 클로드가 한번 검수해서 반영») ──────────
// 워커 맥의 검수 봇(구독 계정 클로드)이 15분마다 부른다. 🔴 새 api 파일을 만들지 않는다(함수 개수 한도 — 위 quiz 주석).
//  · 헤더 x-review-key = env AI_REVIEW_KEY (24자 이상). 다르면 401.
//  · mode 'review-list'  → 최근 14일 학습지 채점 중 pending:'teacher' 이고 아직 claudeReview 가 없는 문항 (풀이 이미지는 빼고 있다는 표시만)
//  · mode 'review-apply' → {gId, rIdx, action:'approve'|'fix'|'teacher', score?, feedback?, note}
//      approve = AI 점수 그대로 확정 · fix = 점수·첨삭을 고쳐 확정 · teacher = 확정하지 않고 선생님 승인 화면에 남김
//    확정은 선생님 승인(AiApprovalPanel.decide)과 같은 규칙: pending·unknown 해제, approvedAt, correct = 만점일 때만
async function reviewHandler(req: any, res: any) {
  const want = String(process.env.AI_REVIEW_KEY ?? '')
  const got = String(req.headers?.['x-review-key'] ?? '')
  if (want.length < 24 || got !== want) { res.status(401).json({ error: 'review key' }); return }
  const sk = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!sk) { res.status(503).json({ error: 'SUPABASE_SERVICE_ROLE_KEY 없음' }); return }
  const sb = createClient(process.env.SUPABASE_URL || 'https://rttqkpquyzfrdxqhgqvi.supabase.co', sk, { auth: { persistSession: false } })
  const body = await readBody(req)
  try {
    if (body.mode === 'review-list') {
      const since = new Date(Date.now() - 14 * 86400e3).toISOString()
      const out: any[] = []
      for (let from = 0; from < 5000; from += 200) {
        const { data, error } = await sb.from('hj_gradings').select('id, data').gte('updated_at', since).range(from, from + 199)
        if (error) { res.status(502).json({ error: error.message }); return }
        for (const row of data ?? []) {
          const g: any = row.data
          if (!g || g.source !== '학습지' || !Array.isArray(g.results)) continue
          g.results.forEach((r: any, i: number) => {
            if (r?.pending !== 'teacher' || r.claudeReview) return
            out.push({
              gId: row.id, rIdx: i, studentId: g.studentId, worksheetId: g.worksheetId, date: g.date,
              itemId: r.itemId, typeId: r.typeId, studentAnswer: r.studentAnswer ?? '', hasWork: !!r.workImg,
              ai: r.ai ?? null, score: r.score ?? null, maxScore: r.maxScore ?? null, criteria: r.criteria ?? null, feedback: r.feedback ?? '',
            })
          })
        }
        if (!data || data.length < 200) break
      }
      // 🛑 한 번에 REVIEW_PER_RUN 건, 오늘 남은 수만큼만 내준다(남은 0 이면 빈 목록 + stop)
      const cap = await capRead()
      const usedToday = cap?.review ?? 0, limit = dayLimit('review')
      const room = Math.max(0, Math.min(REVIEW_PER_RUN, limit - usedToday))
      res.status(200).json({ items: out.slice(0, room), total: out.length,
        aiCap: { day: kstDay(), used: usedToday, limit, perRun: REVIEW_PER_RUN, last: cap?.last?.review ?? null, stop: room === 0 } }); return
    }
    if (body.mode === 'review-apply') {
      const { gId, rIdx, action } = body
      if (!['approve', 'fix', 'teacher'].includes(action)) { res.status(400).json({ error: 'action' }); return }
      const { data: row, error } = await sb.from('hj_gradings').select('id, data').eq('id', String(gId)).maybeSingle()
      if (error || !row) { res.status(404).json({ error: 'grading 없음' }); return }
      const g: any = row.data
      const r: any = g?.results?.[Number(rIdx)]
      if (!r || r.pending !== 'teacher') { res.status(409).json({ error: '이미 확정됨' }); return }
      const at = new Date().toISOString()
      const note = String(body.note ?? '').slice(0, 400)
      const next: any = { ...r, claudeReview: { at, action, note, ...(r.score != null ? { prevScore: r.score } : {}) } }
      if (action !== 'teacher') {
        if (action === 'fix') {
          // 🧱 검수 봇 고침도 같은 틀로 — 점수는 숫자·배점 안, 고친 이유 한 줄. 어긋나면 확정하지 않고 «확인 중» 그대로
          const why = checkGradeShape({ verdict: null, reason: note, ...(r.maxScore != null && body.score != null ? { score: body.score } : {}) }, r.maxScore ?? null)
          if (why.length) {
            await shapeLog(why, { stage: 'review-fix', gId: String(gId), rIdx: Number(rIdx) })
            res.status(422).json({ error: '검수 고침이 틀에 맞지 않아 확정하지 않았습니다(확인 중 그대로): ' + why.join(' · '), hold: 'checking', shapeFail: why }); return
          }
          if (r.maxScore != null && body.score != null) next.score = Math.max(0, Math.min(r.maxScore, Math.round(Number(body.score))))
          if (body.feedback) { next.feedback = String(body.feedback).slice(0, 1200); next.feedbackBy = 'claude' }
          if (Array.isArray(body.got) && Array.isArray(r.criteria) && body.got.length === r.criteria.length)
            next.criteria = r.criteria.map((c: any, k: number) => ({ ...c, got: Math.max(0, Math.min(c.weight, Math.round(Number(body.got[k]) || 0))) }))
        }
        const full = next.maxScore != null ? next.score === next.maxScore
          : action === 'fix' && typeof body.correct === 'boolean' ? body.correct : r.ai?.verdict === true
        next.correct = !!full
        next.unknown = undefined; next.pending = undefined; next.approvedAt = at
        delete next.unknown; delete next.pending
      }
      const results = g.results.map((x: any, k: number) => k === Number(rIdx) ? next : x)
      // 🛑 하루 검수 상한 — 확정·보류 직전에 센다. 닿으면 멈추고 «어디까지 처리했는지» 남김
      try { await capTake('review', { gId: String(gId), rIdx: Number(rIdx), action, at }) } catch (e) {
        if (!(e instanceof AiCapError)) throw e
        await capStop('review', e, { gId: String(gId), rIdx: Number(rIdx), action })
        res.status(429).json({ error: `오늘 검수 상한(${e.limit}건)에 닿아 멈췄습니다. 남은 것은 내일 이어서 합니다.`, cap: e.cap, limit: e.limit, done: e.used }); return
      }
      const { error: uerr } = await sb.from('hj_gradings').upsert({ id: row.id, data: { ...g, results }, updated_at: at })
      if (uerr) { res.status(502).json({ error: uerr.message }); return }
      res.status(200).json({ ok: true, correct: next.correct, score: next.score ?? null }); return
    }
    res.status(400).json({ error: 'mode' })
  } catch (e: any) {
    res.status(502).json({ error: String(e?.message ?? e).slice(0, 200) })
  }
}
