import jwt from 'jsonwebtoken';
import { ssoLoggedOut, userFromSso } from '../utils/sso.util.js';
import { issueSession, sessionPayload } from '../controllers/session.controller.js';

export default async function isAuth(req, res, next) {
  // X1: si se cerró sesión en el CRM, también vale acá
  if (ssoLoggedOut(req)) return res.status(401).json({ message: 'Unauthorized' });
  const token = req.cookies?.jwt;
  if (token) {
    try {
      req.user = jwt.verify(token, process.env.SECRET_JWT);
      return next();
    } catch { /* vencida o inválida: se prueba la sesión compartida */ }
  }
  // X1: sin sesión propia, se abre con la del CRM (mismo email)
  try {
    const user = await userFromSso(req);
    if (user) {
      issueSession(req, res, user);
      req.user = sessionPayload(user);
      return next();
    }
  } catch { /* sigue como no autenticado */ }
  return res.status(401).json({ message: token ? 'Invalid token' : 'Unauthorized' });
}
