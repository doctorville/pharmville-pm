// ─────────────────────────────────────────────────────────────
// 팜빌 협업 관리 · 환경 설정
// anon(publishable) 키는 공개되어도 되는 키입니다. 데이터 보호는 sql/*.sql 의 RLS가 담당합니다.
// service_role(secret) 키는 절대 넣지 마세요.
// ─────────────────────────────────────────────────────────────
window.PV_CONFIG = {
  // 기존 팜빌 PM이 쓰던 Supabase DB 그대로 사용
  supabaseUrl: "https://keamsvxqrtdfnibutcwr.supabase.co",
  supabaseAnonKey: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtlYW1zdnhxcnRkZm5pYnV0Y3dyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQyMDEzMzIsImV4cCI6MjEwOTc3NzMzMn0.G6t1zs0DVDWOZ6Gcs6T9zAqz4Zo6pDiUPhfwc-ECwUE",

  // 닥터빌 대시보드(https://doctorville.github.io/doctorville_dash/) DB — 팜빌 회원정보·활동성·포인트 지표
  dashNhostSubdomain: "ofujfkotwuqgiqiiygpq",
  dashNhostRegion: "ap-southeast-1",

  // 결과물 업로드: doctorville123@gmail.com 계정으로 배포한 Apps Script 웹 앱 /exec 주소 (apps-script/drive_upload.gs)
  driveUploadUrl: "https://script.google.com/macros/s/AKfycbw8NVMqtVijBslYi-NFL231W9ex_0zxf6xbixECi1KgxLiFW1bTGmdTy18aZjZDg2jJXQ/exec",
  driveFolder: "팜빌협력관리",

  // 기본 목표 연도
  defaultYear: 2027,
  title: "팜빌 협업 관리"
};
