// GET /api/health -> 비밀값은 노출하지 않고 서버 연결 설정 여부만 반환한다.
const { send, checkAccess } = require("../lib/guard");

module.exports = function handler(req, res) {
  if (req.method !== "GET") return send(res, 405, { code: "method_not_allowed" });
  const denied = checkAccess(req);
  if (denied) return send(res, denied.status, { code: denied.code });
  return send(res, 200, {
    ok: true,
    services: {
      ai: !!process.env.ANTHROPIC_API_KEY,
      supabase: !!(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_KEY),
      telegram: !!(process.env.TELEGRAM_BOT_TOKEN || process.env.TELEGRAM_EDITOR_BOT_TOKEN),
      telegramConnections: !!(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_KEY),
      coverImage: !!process.env.OPENAI_API_KEY,
    },
    inviteRequired: !!process.env.DOCDALL_INVITE,
  });
};
