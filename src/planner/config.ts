/**
 * 기기 연결에 쓰는 Firebase Realtime Database 주소입니다 (비밀 값이 아닙니다).
 * 비어 있으면 연결 메뉴가 숨겨지고 기기 한 대에서만 동작합니다.
 * 데이터베이스에는 반드시 저장소의 database.rules.json 규칙을 넣어야 합니다.
 */
const DATABASE_URL = 'https://try-something-6bd29-default-rtdb.asia-southeast1.firebasedatabase.app'

export const databaseUrl: string = (import.meta.env.VITE_FAMILY_DB_URL ?? DATABASE_URL).replace(/\/$/, '')
