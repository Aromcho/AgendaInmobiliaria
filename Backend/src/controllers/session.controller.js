import jwt from 'jsonwebtoken';
import { createHash, verifyHash } from '../utils/hash.util.js';
import User from '../models/User.model.js';
import { SSO_COOKIE, setSsoCookie, setSsoLoggedOut, ssoLoggedOut, userFromSso } from '../utils/sso.util.js';

function isHttps(req) {
  return req.secure || req.headers['x-forwarded-proto'] === 'https';
}

function tokenPayload(user) {
  return {
    id: user._id.toString(),
    email: user.email,
    role: user.role,
    name: user.name,
  };
}

export async function login(req, res, next) {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required' });
    }

    const user = await User.findOne({ email, active: true });
    if (!user) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    const valid = await verifyHash(password, user.password);
    if (!valid) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    const token = issueSession(req, res, user);
    setSsoCookie(req, res, user); // X1: el CRM queda abierto con la misma sesión

    return res.json({ online: true, token, user: tokenPayload(user) });
  } catch (error) {
    return next(error);
  }
}

// Cookie de sesión propia de la Agenda (la de siempre)
export function issueSession(req, res, user) {
  const token = jwt.sign(tokenPayload(user), process.env.SECRET_JWT, { expiresIn: '30d' });
  const secure = isHttps(req);
  res.cookie('jwt', token, {
    httpOnly: true,
    sameSite: secure ? 'none' : 'lax',
    secure,
    maxAge: 30 * 24 * 60 * 60 * 1000,
  });
  return token;
}

export function sessionPayload(user) {
  return tokenPayload(user);
}

function clearSession(req, res) {
  const secure = isHttps(req);
  res.clearCookie('jwt', { httpOnly: true, sameSite: secure ? 'none' : 'lax', secure });
}

export async function online(req, res, next) {
  try {
    // X1: si se cerró sesión en el CRM, también se cierra acá
    if (ssoLoggedOut(req)) {
      if (req.cookies?.jwt) clearSession(req, res);
      return res.json({ online: false });
    }
    const token = req.cookies?.jwt;
    let user = null;
    if (token) {
      try {
        const decoded = jwt.verify(token, process.env.SECRET_JWT);
        user = await User.findById(decoded.id).lean();
      } catch { user = null; }
    }
    if (user) {
      // Sesiones abiertas antes de X1: se les agrega la cookie compartida sin pedir login de nuevo
      if (!req.cookies?.[SSO_COOKIE]) setSsoCookie(req, res, user);
      return res.json({ online: true, user: tokenPayload(user) });
    }
    // Sin sesión propia: se abre sola si ya hay sesión en el CRM (mismo email)
    const ssoUser = await userFromSso(req);
    if (!ssoUser) return res.json({ online: false });
    issueSession(req, res, ssoUser);
    return res.json({ online: true, user: tokenPayload(ssoUser) });
  } catch (error) {
    return res.json({ online: false });
  }
}

export async function logout(req, res) {
  clearSession(req, res);
  setSsoLoggedOut(req, res); // X1: cierra también el CRM
  return res.json({ message: 'Logged out' });
}

export async function register(req, res, next) {
  try {
    const { email, password, name, phoneNumber, photo } = req.body;
    const role = ['USER', 'ADMIN', 'SUPER_ADMIN'].includes(req.body.role) ? req.body.role : 'USER';
    if (!email || !password || !name) {
      return res.status(400).json({ message: 'Missing required fields' });
    }

    const exists = await User.findOne({ email });
    if (exists) {
      return res.status(409).json({ message: 'User already exists' });
    }

    const hashed = await createHash(password);
    const user = await User.create({ email, password: hashed, name, role, phoneNumber, photo });
    return res.status(201).json(tokenPayload(user));
  } catch (error) {
    return next(error);
  }
}
