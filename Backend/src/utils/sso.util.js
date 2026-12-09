import jwt from 'jsonwebtoken';
import User from '../models/User.model.js';

// X1: una sola sesión para la Agenda y el CRM (mismo esquema que Backend/src/utils/sso.js del CRM).
// Cada app sigue con su cookie «jwt» y su lista de usuarios; la cookie «sf_sso» vale para todo
// *.silviafernandezpropiedades.com.ar y la firma la app que la emitió. Si la Agenda no tiene sesión
// propia, le pregunta al CRM si esa cookie es válida (sso-verify) y abre la sesión del usuario de la
// Agenda con el mismo email. Cerrar sesión en una app deja «sf_sso» en «logout» y cierra las dos.
export const SSO_COOKIE = 'sf_sso';
export const SSO_LOGOUT = 'logout';
const ISSUER = 'agenda';
const SSO_DOMAIN = process.env.SSO_COOKIE_DOMAIN || '.silviafernandezpropiedades.com.ar';
const PEER_VERIFY_URL = process.env.SSO_PEER_VERIFY_URL || 'https://apicrm.silviafernandezpropiedades.com.ar/api/sessions/sso-verify';
const MAX_AGE = 30 * 24 * 60 * 60 * 1000;

function isHttps(req) {
  return req.secure || req.headers['x-forwarded-proto'] === 'https';
}

function ssoCookieOptions(req) {
  const secure = isHttps(req);
  const fromSite = /silviafernandezpropiedades\.com\.ar/i.test(req.headers.origin || req.headers.referer || req.headers.host || '');
  return { httpOnly: true, secure, sameSite: 'lax', path: '/', ...(fromSite ? { domain: SSO_DOMAIN } : {}) };
}

export function setSsoCookie(req, res, user) {
  if (!user?.email) return;
  const token = jwt.sign({ email: String(user.email).toLowerCase(), name: user.name, iss: ISSUER }, process.env.SECRET_JWT, { expiresIn: '30d' });
  res.cookie(SSO_COOKIE, token, { ...ssoCookieOptions(req), maxAge: MAX_AGE });
}

export function setSsoLoggedOut(req, res) {
  res.cookie(SSO_COOKIE, SSO_LOGOUT, { ...ssoCookieOptions(req), maxAge: MAX_AGE });
}

export function ssoLoggedOut(req) {
  return req.cookies?.[SSO_COOKIE] === SSO_LOGOUT;
}

function verifyOwn(token) {
  const decoded = jwt.verify(token, process.env.SECRET_JWT);
  if (decoded?.iss !== ISSUER || !decoded.email) throw new Error('No es de esta app');
  return decoded;
}

// GET /api/sessions/sso-verify: el CRM pregunta si una cookie sf_sso emitida por la Agenda es válida
export function ssoVerify(req, res) {
  try {
    const decoded = verifyOwn(req.cookies?.[SSO_COOKIE]);
    return res.json({ email: decoded.email, name: decoded.name || '' });
  } catch {
    return res.status(401).json({ message: 'Sesión no válida' });
  }
}

const peerCache = new Map(); // token -> { email, at }
async function verifyWithPeer(token) {
  const hit = peerCache.get(token);
  if (hit && Date.now() - hit.at < 5 * 60 * 1000) return hit.email;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4000);
  try {
    const r = await fetch(PEER_VERIFY_URL, { headers: { cookie: `${SSO_COOKIE}=${token}` }, signal: ctrl.signal });
    if (!r.ok) return null;
    const data = await r.json();
    if (!data?.email) return null;
    if (peerCache.size > 500) peerCache.clear();
    peerCache.set(token, { email: String(data.email).toLowerCase(), at: Date.now() });
    return String(data.email).toLowerCase();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const escapeRx = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Usuario de la Agenda que corresponde a la cookie sf_sso (emitida por la Agenda o por el CRM)
export async function userFromSso(req) {
  const token = req.cookies?.[SSO_COOKIE];
  if (!token || token === SSO_LOGOUT) return null;
  let email = null;
  try {
    email = verifyOwn(token).email;
  } catch {
    email = await verifyWithPeer(token);
  }
  if (!email) return null;
  return User.findOne({ email: { $regex: `^${escapeRx(email)}$`, $options: 'i' }, active: true }).lean();
}
