import type { Student } from '../types'

// ── 학생앱 역할 판별 ─────────────────────────────────────────────
// 학생별 Supabase 계정 이메일 규약: s-<loginId>@student.gsg.app
//   loginId = 학생 레코드의 loginId(있으면) 또는 출결번호(attendNo)
// 세션 이메일이 이 도메인이면 학생 모드 → #/student/* 만 접근 가능.

export const STUDENT_EMAIL_DOMAIN = 'student.gsg.app'
export const TEACHER_EMAIL_DOMAIN = 'teacher.gsg.app'

// 강사 계정 이메일 규약: t-<loginId>@teacher.gsg.app (원장 계정은 별개 — 실제 이메일)
export function teacherEmailOf(loginId: string): string {
  return `t-${loginId.trim().toLowerCase()}@${TEACHER_EMAIL_DOMAIN}`
}
export function isTeacherAccountEmail(email: string | null | undefined): boolean {
  return !!email && email.trim().toLowerCase().endsWith(`@${TEACHER_EMAIL_DOMAIN}`)
}

// ── 선생님 화면 문지기 (12/03 보안 1단계) ─────────────────────────
// 선생님 화면은 강사 계정(t-…@teacher.gsg.app, 원장이 서버로만 발급)과 원장 메일만 들어간다.
// 원장 메일 목록은 api/diagnose.ts CHAT_ALLOWED 와 같은 값에서 시작했다. 명수쌤이 Supabase 사용자
// 목록과 맞춰 본 뒤 STAFF_GATE_ON 을 true 로 켠다(목록에 빠진 원장이 잠기지 않게 그 전까지는 끔).
export const OWNER_EMAILS: readonly string[] = ['annals@hanmail.net', 'azzico77@naver.com', 'azzico@naver.com']
export const STAFF_GATE_ON = true   // 12/03 명수쌤 «셋뿐, 켜»
export function isStaffEmail(email: string | null | undefined): boolean {
  const e = (email ?? '').trim().toLowerCase()
  return !!e && (isTeacherAccountEmail(e) || OWNER_EMAILS.includes(e))
}

export function studentEmailOf(loginId: string): string {
  return `s-${loginId.trim().toLowerCase()}@${STUDENT_EMAIL_DOMAIN}`
}

export function isStudentEmail(email: string | null | undefined): boolean {
  return !!email && email.trim().toLowerCase().endsWith(`@${STUDENT_EMAIL_DOMAIN}`)
}

// 이메일에서 loginId 부분 추출 — 's-1234@student.gsg.app' → '1234'
export function loginIdOfEmail(email: string): string {
  const m = email.trim().toLowerCase().match(/^s-(.+)@/)
  return m ? m[1] : ''
}

// 세션 이메일 → 학생 레코드 매칭: ①authEmail 직접 지정 ②loginId ③출결번호
export function matchStudentByEmail(students: Student[], email: string): Student | undefined {
  const e = email.trim().toLowerCase()
  const byAuth = students.find(s => (s.authEmail ?? '').trim().toLowerCase() === e)
  if (byAuth) return byAuth
  const lid = loginIdOfEmail(e)
  if (!lid) return undefined
  return students.find(s =>
    (s.loginId ?? '').trim().toLowerCase() === lid || (s.attendNo ?? '').trim() === lid)
}

// 학원관리앱 [🧮 채점하러 가기]로 넘어온 학생 id(?mgmt=…). 주소에서 지운 뒤에도 이 탭에 남겨
// "이 자리 주인"과 로그인된 계정이 같은지 확인하는 데 쓴다.
export const MGMT_KEY = 'gsg-mgmt-entry'

// ── 로컬 모드(supabase 없음) 학생 세션 — 개발·검증용 ──────────────
// 학생 이름+출결번호 일치 시 입장. localStorage에 학생 id만 기록.
const LOCAL_KEY = 'gsg-student-session'

export function getLocalStudentId(): string | null {
  try { return localStorage.getItem(LOCAL_KEY) } catch { return null }
}
export function setLocalStudentId(id: string): void {
  localStorage.setItem(LOCAL_KEY, id)
}
export function clearLocalStudentId(): void {
  localStorage.removeItem(LOCAL_KEY)
}

/**
 * 로그인 이메일로 강사 기록을 찾는다.
 *
 * 🔴 두 가지 형태를 **둘 다** 받아야 한다 (2026-08-21):
 *   ① 원장이 발급한 아이디 계정  t-<loginId>@teacher.gsg.app
 *   ② 강사가 본인 이메일로 직접 가입한 계정 → Teacher.loginEmail 에 적어 둔 값
 * ②를 빠뜨리면 그 강사가 올린 보고·요청이 전부 익명이 되어 누가 했는지 알 수 없다.
 */
export function teacherByEmail<T extends { loginId?: string; loginEmail?: string }>(
  list: T[], email: string | null | undefined,
): T | undefined {
  const e = (email ?? '').trim().toLowerCase()
  if (!e) return undefined
  return list.find(t =>
    (t.loginId && teacherEmailOf(t.loginId) === e) ||
    (t.loginEmail && t.loginEmail.trim().toLowerCase() === e))
}
