const nodeCrypto = require("node:crypto");

const ALLOWED_BRIDGE_HOSTS = new Set(["127.0.0.1:16945", "localhost:16945"]);

function isValidBridgeHost(hostHeader) {
  const normalized = String(hostHeader || "").trim().toLowerCase();
  return ALLOWED_BRIDGE_HOSTS.has(normalized);
}

function generateBridgeToken() {
  return nodeCrypto.randomBytes(32).toString("base64url");
}

function verifyBridgeToken(provided, expected) {
  const a = Buffer.from(String(provided || ""), "utf8");
  const b = Buffer.from(String(expected || ""), "utf8");
  if (!a.length || a.length !== b.length) return false;
  return nodeCrypto.timingSafeEqual(a, b);
}

function isAllowedBridgeOrigin(origin) {
  if (!origin) return true;
  return (
    origin.startsWith("chrome-extension://") ||
    origin.startsWith("moz-extension://") ||
    origin.startsWith("safari-web-extension://") ||
    origin === "https://your-firebase-project.web.app" ||
    origin === "https://pm.example.com" ||
    origin.startsWith("http://127.0.0.1") ||
    origin.startsWith("http://localhost")
  );
}

function validateBridgeRequest({ host, origin, pathname, tokenHeader, expectedToken }) {
  if (!isValidBridgeHost(host)) return { ok: false, status: 403, error: "invalid_host" };
  if (!isAllowedBridgeOrigin(origin)) return { ok: false, status: 403, error: "forbidden_origin" };
  if (pathname === "/status") return { ok: true, status: 200 };
  if (!verifyBridgeToken(tokenHeader, expectedToken)) {
    return { ok: false, status: 401, error: "invalid_token" };
  }
  return { ok: true, status: 200 };
}

module.exports = {
  isValidBridgeHost,
  generateBridgeToken,
  verifyBridgeToken,
  isAllowedBridgeOrigin,
  validateBridgeRequest,
};
