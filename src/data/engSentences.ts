// 🧠 영어 서술형 대비 문장 묶음 — 자료만 둔다(화면·채점은 lib/sentences.ts)
//
// 명수쌤 2026-11-29: «영어: Ybm(박준언) 본문 3,4과랑 모의고사 고1 2025년 10월 29부터 40번까지 유정무학생 시험범위야~
//   본문3,4과의 중요구문이나 문법사항이 적용된 모의고사 문장 찾아서 리스트만들어서 넣어줘!»
//
// 🔴 문장·해석은 지어내지 않는다 — 원문 그대로 옮긴다.
//    영어 = 이그잼포유 «2025년 고1 10월 경기도교육청 학력평가 백지노트»(정답 반영 원문)
//    해석 = 같은 회차 «지문분석(통합본)»의 문장별 해석
//    문법 포인트·본문 예문 = 이그잼포유 «공통영어2 YBM(박준언) 3·4과 고등내신 Grammar Build Up · 내용정리 플러스 · 본문»
//    (드라이브 02_영어/exam4you/ — 뽑는 스크립트는 .claude/작업현황/써밋온_영어서술형암기.md)
// keys  = 그 문장에서 3·4과 문법이 쓰인 자리(원문의 연속된 낱말) — 빈칸 단계에서 가린다
// traps = 빈칸 단계에서 섞는 «틀린 보기»(문법 함정) — 정답이 아니다
// forNames = 이 이름의 학생에게는 선생님이 따로 안 내줘도 저절로 뜬다(운영 명부를 고치지 않고 배정)

import type { SentSet } from '../lib/sentences'

export const SENT_SETS: SentSet[] = [
  {
    "id": "ybm-pje-c2-l34-m2510",
    "title": "공통영어2 YBM(박준언) 3·4과 문법 × 2025년 10월 고1 모의고사 29~40번",
    "short": "3·4과 문법 × 10월 모의 29~40",
    "desc": "본문 3·4과 중요 구문·문법(관계부사·상관접속사·분사구문·5형식·도치 / It~that 강조·접속사+분사·make+O+형용사·for+의미상 주어)이 쓰인 모의고사 29~40번 문장. 가정법 과거완료(4과)는 29~40번에 쓰인 문장이 없어 빠졌어요.",
    "grade": "고1",
    "book": "YBM(박준언)",
    "forNames": [
      "유정무"
    ],
    "sources": [
      "이그잼포유 2025년 고1 10월 경기도교육청 학력평가 지문분석·백지노트",
      "이그잼포유 공통영어2 YBM(박준언) 3·4과 본문·고등내신 Grammar Build Up·내용정리 플러스"
    ],
    "points": [
      {
        "id": "relAdv",
        "lesson": "3과",
        "short": "관계부사",
        "name": "관계부사 where·when·why·how (= 전치사+관계대명사)",
        "textEx": [
          "This is the reason why resilient people tend to create good support networks.",
          "These include an eyepiece, a tube through which the viewer looks, and a lens for magnification."
        ]
      },
      {
        "id": "corr",
        "lesson": "3과",
        "short": "상관접속사",
        "name": "상관접속사 not A but B · not only A but also B · B as well as A · both A and B",
        "textEx": [
          "Both people succeeded not “despite” adversity but thanks to it.",
          "So, building resilience is the key not only to overcoming adversity but also to living a happy life."
        ]
      },
      {
        "id": "rel",
        "lesson": "3과",
        "short": "계속적 용법",
        "name": "관계사의 계속적 용법 (, which / , who)",
        "textEx": [
          "To cope, we all need the ability to overcome difficulties, which is known as resilience."
        ]
      },
      {
        "id": "part",
        "lesson": "3과",
        "short": "분사구문",
        "name": "분사구문 (with+명사+분사 포함)",
        "textEx": [
          "Take a break and be in the present moment, neither regretting the past nor worrying about the future.",
          "Its usefulness is further enhanced by its compatibility with phone cameras, allowing users to take pictures and record images of the specimen."
        ]
      },
      {
        "id": "five",
        "lesson": "3과",
        "short": "5형식",
        "name": "5형식 allow·help·make + 목적어 + to부정사/동사원형",
        "textEx": [
          "Allow yourself to ask for help from people whom you can trust, such as friends, family members, or counselors.",
          "Also, other people’s success makes them feel defeated and lose confidence."
        ]
      },
      {
        "id": "inv",
        "lesson": "3과",
        "short": "도치",
        "name": "도치 (Here/There + 동사 + 주어 · 부정어구 + 조동사 + 주어)",
        "textEx": [
          "Here are three basic strategies to build up this “resilience muscle.”"
        ]
      },
      {
        "id": "cleft",
        "lesson": "4과",
        "short": "강조구문",
        "name": "It is[was] ~ that 강조구문",
        "textEx": [
          "It was the Foldscope that Manu Prakash and Jim Cybulski presented as a solution to the problem.",
          "It was not until he met Jim Cybulski that his idea of an affordable and accessible microscope began to take shape."
        ]
      },
      {
        "id": "conjPart",
        "lesson": "4과",
        "short": "접속사+분사",
        "name": "접속사 + 분사 (While researching ~ / as perceived ~)",
        "textEx": [
          "While researching methods for identifying infectious diseases in Thailand in 2011, Prakash came across an expensive microscope that was meant for malaria testing but was unused."
        ]
      },
      {
        "id": "makeAdj",
        "lesson": "4과",
        "short": "make+O+형용사",
        "name": "make + 목적어 + 형용사(과거분사)",
        "textEx": [
          "“The idea has been to make science accessible to everybody,” said Prakash."
        ]
      },
      {
        "id": "forTo",
        "lesson": "4과",
        "short": "for+의미상 주어",
        "name": "for + 의미상 주어 + to부정사",
        "textEx": [
          "For a microscope to function properly, it must meet certain minimum requirements."
        ]
      }
    ],
    "items": [
      {
        "id": "m2510-29-5",
        "src": "2025년 10월 고1 29번 · 5번째 문장",
        "en": "If we have eaten certain foods in certain ways for millennia, we should assume until it is proven otherwise that there is probably a good reason why.",
        "ko": "만약 우리가 수천 년 동안 특정한 방식들로 특정한 음식들을 먹어 왔다면, 우리는 그것이 다르게 증명될 때까지는 아마도 그렇게 하는 타당한 이유가 있을 것이라고 추측해야 한다.",
        "points": [
          "relAdv",
          "inv"
        ],
        "keys": [
          "there is probably a good reason why"
        ],
        "traps": [
          "which"
        ],
        "note": "a good reason why — 3과 «the reason why» 관계부사. why 뒤에 (we have eaten …)이 생략됐어요. there is + 주어 도치도 함께."
      },
      {
        "id": "m2510-29-8",
        "src": "2025년 10월 고1 29번 · 8번째 문장",
        "en": "Witnessing how poorly traditional societies are faring as they undergo a nutrition transition should make those who have already completed it question whether their diets have moved too far.",
        "ko": "전통 사회들이 영양 전환을 겪으면서 얼마나 형편없이 살아가고 있는지를 목격하는 것은 이미 그것(전환)을 완료한 이들로 하여금 자신들의 식단이 너무 멀리 간 것은 아닌지 의문을 제기하도록 만들어야 할 것이다.",
        "points": [
          "five"
        ],
        "keys": [
          "should make those who have already completed it question"
        ],
        "traps": [
          "to",
          "questioning"
        ],
        "note": "사역동사 make + 목적어(those …) + 동사원형(question) — 3과 «makes them feel defeated»와 같은 5형식. 주어는 동명사구 Witnessing ~ (단수)."
      },
      {
        "id": "m2510-30-5",
        "src": "2025년 10월 고1 30번 · 5번째 문장",
        "en": "They have grown up in a world where information is freely available, and they expect complete transparency from the brands they support.",
        "ko": "그들은 정보를 자유롭게 이용할 수 있는 세상에서 자라 왔고, 자신이 지지하는 브랜드로부터 완전한 투명성을 기대한다.",
        "points": [
          "relAdv"
        ],
        "keys": [
          "a world where information is freely available"
        ],
        "traps": [
          "which"
        ],
        "note": "장소 선행사 a world + 관계부사 where + 완전한 절 — 3과 관계부사. = a world in which ~"
      },
      {
        "id": "m2510-30-6",
        "src": "2025년 10월 고1 30번 · 6번째 문장",
        "en": "Banks, for example, must clearly communicate fees, terms, and conditions, as well as how they handle customers’ data.",
        "ko": "예를 들어, 은행은 그들이 고객의 데이터를 처리하는 방식뿐 아니라 수수료, 약관, 조항을 투명하게 전달해야 한다.",
        "points": [
          "corr",
          "relAdv"
        ],
        "keys": [
          "as well as how they handle customers’ data"
        ],
        "traps": [
          "what"
        ],
        "note": "B as well as A (A뿐 아니라 B도) — 3과 상관접속사. how ~ = the way they handle ~ (관계부사 how)."
      },
      {
        "id": "m2510-31-4",
        "src": "2025년 10월 고1 31번 · 4번째 문장",
        "en": "He accurately determined that 100 grams of spinach contained 35 milligrams of iron but he was analyzing dried spinach, which held ten times more iron than the same amount of fresh leafy greens.",
        "ko": "그가 시금치 100그램이 철분 35밀리그램을 함유하고 있다는 사실을 정확하게 밝혀냈지만, 그는 말린 시금치를 분석하고 있었고, 그것은 같은 양의 말리지 않은 푸른잎채소(시금치)보다 열 배 많은 철분을 갖고 있었다.",
        "points": [
          "rel"
        ],
        "keys": [
          "dried spinach, which held ten times more iron"
        ],
        "traps": [
          "that"
        ],
        "note": "콤마 뒤 계속적 용법 which (= and it) — 3과 «, which is known as resilience». 계속적 용법에는 that을 못 써요."
      },
      {
        "id": "m2510-32-3",
        "src": "2025년 10월 고1 32번 · 3번째 문장",
        "en": "It shows—and this is the same in every species tested—a characteristic pattern of errors, with discrimination becoming less accurate as the quantities get bigger.",
        "ko": "그것은 수량이 더 커질수록 판별이 덜 정확해지는 특징적인 오류 패턴을 보여 주는데, 이것은 실험된 모든 종에서 동일하다.",
        "points": [
          "part"
        ],
        "keys": [
          "with discrimination becoming less accurate"
        ],
        "traps": [
          "became"
        ],
        "note": "with + 명사 + 현재분사 (~하면서) — 3과 분사구문. discrimination이 «되는» 주체라 becoming."
      },
      {
        "id": "m2510-32-6",
        "src": "2025년 10월 고1 32번 · 6번째 문장",
        "en": "It is a common observation that when testing the accuracy of animals’ number sense, the size of the numbers matters.",
        "ko": "동물의 수 감각의 정확성을 측정할 때, 숫자의 크기가 중요하다는 것은 공통된 관찰이다.",
        "points": [
          "conjPart",
          "cleft"
        ],
        "keys": [
          "when testing the accuracy of animals’ number sense"
        ],
        "traps": [
          "tested"
        ],
        "note": "접속사 when을 남긴 분사구문 — 4과 «While researching ~»과 같은 꼴. ※ 여기 It is ~ that은 가주어·진주어(강조구문 아님) — 구별 연습!"
      },
      {
        "id": "m2510-33-2",
        "src": "2025년 10월 고1 33번 · 2번째 문장",
        "en": "How we think about our circumstances shapes the emotions we experience; then those emotions echo back to influence how we think.",
        "ko": "우리가 우리의 상황에 대해 ‘생각하는’ 방식은 우리가 경험하는 감정을 형성한다. 그 다음에 그 감정들은 반향되어 우리가 생각하는 방식에 영향을 미친다.",
        "points": [
          "relAdv"
        ],
        "keys": [
          "How we think about our circumstances shapes the emotions we experience"
        ],
        "traps": [
          "What"
        ],
        "note": "How we think ~ = The way we think ~ (관계부사 how) — 3과. how와 the way는 함께 못 써요. 주어(How절)는 단수 → shapes."
      },
      {
        "id": "m2510-33-3",
        "src": "2025년 10월 고1 33번 · 3번째 문장",
        "en": "For instance, if you walk into a test thinking you are bad at taking tests, your anxiety will be increased.",
        "ko": "예를 들어, 만약 여러분이 시험 보는 것을 잘 못한다고 생각하며 시험을 보러 걸어 들어간다면, 여러분의 불안은 증가할 것이다.",
        "points": [
          "part"
        ],
        "keys": [
          "thinking you are bad at taking tests"
        ],
        "traps": [
          "thought"
        ],
        "note": "동시동작 분사구문 (~라고 생각하며) — 3과 분사구문. 주어 you가 «생각하는» 주체라 thinking."
      },
      {
        "id": "m2510-33-6",
        "src": "2025년 10월 고1 33번 · 6번째 문장",
        "en": "This bi-directionality of cognition and emotion allows us to adjust difficult emotions by changing the way we think.",
        "ko": "인지와 감정의 이러한 양방향성은 우리가 생각하는 방식을 바꿈으로써 어려운 감정들을 조정하는 것을 가능하게 한다.",
        "points": [
          "five",
          "relAdv"
        ],
        "keys": [
          "allows us to adjust difficult emotions by changing the way we think"
        ],
        "traps": [
          "adjusting",
          "how"
        ],
        "note": "allow + 목적어 + to부정사 — 3과 «Allow yourself to ask …». the way we think (how 생략)."
      },
      {
        "id": "m2510-34-3",
        "src": "2025년 10월 고1 34번 · 3번째 문장",
        "en": "The CA does not rank animals by likeness to humans or seek special privileges for those considered most “like us,” as do some other popular theoretical approaches.",
        "ko": "CA는 다른 널리 퍼진 이론적 접근들이 그러하듯, 동물들을 인간과의 유사성에 따라 순위를 매기거나 가장 ‘우리와 비슷한’ 존재로 여겨지는 동물에게 각별한 특권을 부여하려 하지 않는다.",
        "points": [
          "inv"
        ],
        "keys": [
          "as do some other popular theoretical approaches"
        ],
        "traps": [
          "does"
        ],
        "note": "as + 대동사 do + 주어 도치 (~가 그러하듯) — 3과 도치. 주어가 복수(approaches)라 do."
      },
      {
        "id": "m2510-34-8",
        "src": "2025년 10월 고1 34번 · 8번째 문장",
        "en": "We should extend ourselves and learn, not lazily picture animals as lesser humans, seeking a life sort of like our own.",
        "ko": "우리는 스스로를 확장하고 배워야 하며, 동물들을 열등한 인간으로, 우리와 같은 식의 삶을 추구한다고 성의 없이 상상해서는 안 된다.",
        "points": [
          "corr",
          "part"
        ],
        "keys": [
          "learn, not lazily picture animals as lesser humans, seeking"
        ],
        "traps": [
          "sought"
        ],
        "note": "A, not B (B가 아니라 A) — 3과 «focus on what you can change, not what you can’t». seeking ~ 은 분사구문."
      },
      {
        "id": "m2510-35-3",
        "src": "2025년 10월 고1 35번 · 3번째 문장",
        "en": "This may be because sharing memories online allows individuals to rehearse and make sense of what happened, thus facilitating long-term memory retention.",
        "ko": "이것은 온라인에서 기억을 공유하는 것이 개인이 일어난 일을 되풀이하고 이해하도록 해서 장기 기억 유지를 촉진하기 때문일 수 있다.",
        "points": [
          "five",
          "part"
        ],
        "keys": [
          "allows individuals to rehearse and make sense of what happened, thus facilitating"
        ],
        "traps": [
          "rehearsing",
          "facilitated"
        ],
        "note": "allow + 목적어 + to부정사(rehearse and make) — 3과 5형식. thus facilitating ~ 결과 분사구문. 주어는 동명사구(단수) → allows."
      },
      {
        "id": "m2510-35-4",
        "src": "2025년 10월 고1 35번 · 4번째 문장",
        "en": "Online feedback such as comments and likes as well as technological features such as algorithms and periodic reminders can further serve as memory cues for the posted event details.",
        "ko": "알고리즘과 주기적인 알림과 같은 기술적 기능들뿐만 아니라, 댓글과 좋아요와 같은 온라인 피드백도 게시된 사건의 세부 사항에 대한 기억 단서로 한층 더 작용할 수 있다.",
        "points": [
          "corr"
        ],
        "keys": [
          "Online feedback such as comments and likes as well as technological features"
        ],
        "traps": [
          "so"
        ],
        "note": "B as well as A — 3과 상관접속사. 동사는 앞의 B(Online feedback)에 맞춰요."
      },
      {
        "id": "m2510-36-2",
        "src": "2025년 10월 고1 36번 · 2번째 문장",
        "en": "However, closer inspection to any, even the most ordinary experiences, reveals the remarkable multisensory world in which we live.",
        "ko": "그러나 어떤, 심지어는 가장 평범한 경험조차 더 자세히 살펴보는 것은 우리가 살고 있는 놀라운 다중 감각 세계를 보여 준다.",
        "points": [
          "relAdv"
        ],
        "keys": [
          "the remarkable multisensory world in which we live"
        ],
        "traps": [
          "where",
          "that"
        ],
        "note": "전치사 + 관계대명사 in which (= where) + 완전한 절 — 3과 관계부사 / 4과 «a tube through which the viewer looks». in 뒤에는 where·that 을 못 써요."
      },
      {
        "id": "m2510-36-7",
        "src": "2025년 10월 고1 36번 · 7번째 문장",
        "en": "Even the sounds that come both from the atmospheres in which we eat and our interactions with the food (such as chewing) and the tools we use to eat influence our eating experience.",
        "ko": "심지어 우리가 식사하는 상황과, 음식(씹기)이나 우리가 식사에 사용하는 도구와의 상호 작용 둘 다에서 나오는 소리들도 우리의 식사 경험에 영향을 미친다.",
        "points": [
          "corr",
          "relAdv"
        ],
        "keys": [
          "both from the atmospheres in which we eat and our interactions with the food"
        ],
        "traps": [
          "either",
          "where"
        ],
        "note": "both A and B — 3과 상관접속사 «Both people …». in which we eat (= where). 주어 the sounds(복수) → influence."
      },
      {
        "id": "m2510-37-3",
        "src": "2025년 10월 고1 37번 · 3번째 문장",
        "en": "It is only in later development that we understood that individual words directly connect to one another.",
        "ko": "우리가 개별 단어들이 직접적으로 서로 연결되어 있다는 것을 이해하게 되는 것은 나중의 발달 단계가 되어서이다.",
        "points": [
          "cleft"
        ],
        "keys": [
          "It is only in later development that"
        ],
        "traps": [
          "when"
        ],
        "note": "It is ~ that 강조구문 (부사구 강조) — 4과 «It was not until he met Jim Cybulski that …»과 같은 꼴."
      },
      {
        "id": "m2510-37-7",
        "src": "2025년 10월 고1 37번 · 7번째 문장",
        "en": "The same applies to the logical connection between ‘Yes’ and ‘No’ as perceived by parents.",
        "ko": "같은 원리가 부모가 인식하는 ‘예’와 ‘아니요’ 사이의 논리적 관계에도 적용된다.",
        "points": [
          "conjPart"
        ],
        "keys": [
          "as perceived by parents"
        ],
        "traps": [
          "perceiving"
        ],
        "note": "접속사 as + 과거분사 (부모가 인식하는 대로) — 4과 접속사+분사. 연결이 «인식되는» 것이라 과거분사."
      },
      {
        "id": "m2510-37-10",
        "src": "2025년 10월 고1 37번 · 10번째 문장",
        "en": "Only later did we recognize the connection and understand that we should continue eating, but not with our hands but with a fork or a spoon.",
        "ko": "나중에서야 우리는 그 연관성을 인식했고, 우리가 손이 아니라 포크나 숟가락으로 계속 먹어야 한다는 것을 이해하게 되었다.",
        "points": [
          "inv",
          "corr",
          "cleft"
        ],
        "keys": [
          "Only later did we recognize",
          "not with our hands but with a fork or a spoon"
        ],
        "traps": [
          "recognized",
          "and"
        ],
        "note": "Only later + did + 주어 + 동사원형 도치 — 3과 도치 (= It was only later that we recognized ~ 강조구문). not A but B — 3과 상관접속사."
      },
      {
        "id": "m2510-38-9",
        "src": "2025년 10월 고1 38번 · 9번째 문장",
        "en": "We still think and act in ways that are in harmony with others around us, but it is through patterns that are more shaped by nurture, not just nature.",
        "ko": "우리는 여전히 우리 주변의 다른 사람들과 조화를 이루는 방식으로 생각하고 행동하지만, 그것은 단지 본성만이 아니라 양육에 의해 더 많이 형성되는 패턴들을 통해서이다.",
        "points": [
          "corr"
        ],
        "keys": [
          "more shaped by nurture, not just nature"
        ],
        "traps": [
          "shaping"
        ],
        "note": "A, not just B (= not only B but also A) — 3과 상관접속사."
      },
      {
        "id": "m2510-39-5",
        "src": "2025년 10월 고1 39번 · 5번째 문장",
        "en": "But with more permanent things, companies must invent reasons for their customers to continue to consume them.",
        "ko": "그러나 보다 영구적인 물건의 경우, 기업들은 고객이 그것들을 계속 소비할 이유를 만들어 내야 한다.",
        "points": [
          "forTo"
        ],
        "keys": [
          "reasons for their customers to continue to consume them"
        ],
        "traps": [
          "of"
        ],
        "note": "for + 의미상 주어(their customers) + to부정사 — 4과 «For a microscope to function properly, …»."
      },
      {
        "id": "m2510-39-6",
        "src": "2025년 10월 고1 39번 · 6번째 문장",
        "en": "One approach is to make the stuff that people already have outdated by convincing them that it is no longer fashionable.",
        "ko": "한 가지 접근법은 사람들이 이미 가지고 있는 물건이 더 이상 유행하지 않는다고 설득하여 그것을 구식이 되게 하는 것이다.",
        "points": [
          "makeAdj"
        ],
        "keys": [
          "to make the stuff that people already have outdated"
        ],
        "traps": [
          "outdating"
        ],
        "note": "make + 목적어 + 형용사(outdated) — 4과 «to make science accessible to everybody». 목적어가 길어도 꼴은 같아요."
      },
      {
        "id": "m2510-39-8",
        "src": "2025년 10월 고1 39번 · 8번째 문장",
        "en": "Fashion today extends to far more things than clothes: automobiles, mobile phones, computers—the list is extended indefinitely, limited only by the limits of the creative minds of the marketing divisions of companies.",
        "ko": "오늘날 유행은 옷을 넘어 자동차, 휴대 전화, 컴퓨터 등 훨씬 많은 것들로 확장된다. 그 목록은 끝없이 확장되며, 다만 기업에 속한 마케팅 부서의 창의적 사고의 한계에 의해서만 제한될 뿐이다.",
        "points": [
          "part"
        ],
        "keys": [
          "limited only by the limits of the creative minds"
        ],
        "traps": [
          "limiting"
        ],
        "note": "과거분사로 시작하는 분사구문 (~에 의해 제한되어) — 3과 분사구문. the list가 «제한되는» 것이라 limited."
      },
      {
        "id": "m2510-40-7",
        "src": "2025년 10월 고1 40번 · 7번째 문장",
        "en": "People who thought they’d gotten a head start came back to the café more often, filling in their reward card more quickly than the others.",
        "ko": "자신이 앞선 출발을 했다고 생각한 사람들은 카페에 더 자주 돌아왔고, 다른 사람들보다 더 빨리 그들의 보상 카드를 채웠다.",
        "points": [
          "part"
        ],
        "keys": [
          "filling in their reward card more quickly than the others"
        ],
        "traps": [
          "filled"
        ],
        "note": "연속동작 분사구문 — 3과 분사구문. 사람들이 «채우는» 주체라 filling."
      },
      {
        "id": "m2510-40-8",
        "src": "2025년 10월 고1 40번 · 8번째 문장",
        "en": "When the card came with two out of twelve slots already filled, it felt to customers like they were already 16 percent finished with the goal before they’d even started.",
        "ko": "열두 칸 중 두 칸이 이미 채워진 채로 카드가 손에 들어왔을 때, 그것은 고객들에게 시작도 하기 전에 이미 목표의 16퍼센트를 끝낸 것처럼 느껴졌다.",
        "points": [
          "part"
        ],
        "keys": [
          "with two out of twelve slots already filled"
        ],
        "traps": [
          "filling"
        ],
        "note": "with + 명사 + 과거분사 (~이 채워진 채로) — 3과 분사구문. 칸이 «채워지는» 것이라 filled."
      },
      {
        "id": "m2510-40-9",
        "src": "2025년 10월 고1 40번 · 9번째 문장",
        "en": "Believing they were closer to the reward, they were more motivated to reach the finish line.",
        "ko": "자신들이 보상에 더 가까워졌다고 믿었기 때문에, 그들은 결승선에 도달하는 데 더 큰 동기를 부여받았다.",
        "points": [
          "part"
        ],
        "keys": [
          "Believing they were closer to the reward"
        ],
        "traps": [
          "Believed"
        ],
        "note": "이유를 나타내는 분사구문 (~라고 믿었기 때문에) — 3과 분사구문. 주어 they가 «믿는» 주체."
      }
    ]
  }
]
