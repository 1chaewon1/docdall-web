// 텔레그램 연결 시점의 별도 동의. 화면(동의 창)과 서버(연결 코드 발급 검사)가 같은 버전을 쓴다.
// 문구를 바꾸면 VERSION도 바꾼다 → 이미 동의한 사람도 다음 연결 때 다시 동의를 받는다.
// 화면: <script src="/telegram-consent.js"> → window.DOCDALL_TELEGRAM_CONSENT / 서버: require("../public/telegram-consent.js")
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DOCDALL_TELEGRAM_CONSENT = api;
})(typeof self !== "undefined" ? self : this, function () {
  return {
    VERSION: "2026-12-09",
    TITLE: "텔레그램 연결 동의",
    POINTS: [
      "이 책의 원고와 대화 내용이 텔레그램과 AI 처리 서버(Anthropic)로 전송될 수 있어요.",
      "연결한 책의 집필 일정과 대화 내용이 연결한 텔레그램 대화방에 표시돼요.",
      "텔레그램을 연결하지 않아도 Docdall의 기존 기능은 그대로 쓸 수 있어요.",
    ],
    AGREE: "동의하고 연결 코드 받기",
    CANCEL: "취소",
  };
});
