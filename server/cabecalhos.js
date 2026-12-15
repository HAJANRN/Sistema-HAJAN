// Cabeçalhos de segurança. A CSP é só de RELATÓRIO nesta fase: mede o que quebraria, sem bloquear nada.
export const CSP_RELATORIO = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "worker-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

const HSTS = 'max-age=15552000; includeSubDomains';

// HSTS só na nuvem (HTTPS); a rede do escritório é HTTP puro e não pode recebê-lo.
export function cabecalhosDeSeguranca({ nuvem }) {
  return (_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    res.setHeader('Content-Security-Policy-Report-Only', CSP_RELATORIO);
    if (nuvem) res.setHeader('Strict-Transport-Security', HSTS);
    next();
  };
}
