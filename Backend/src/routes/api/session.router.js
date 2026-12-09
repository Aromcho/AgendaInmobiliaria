import express from 'express';
import { login, online, logout, register } from '../../controllers/session.controller.js';
import isAuth from '../../middelwares/isAuth.mid.js';
import isSuperAdmin from '../../middelwares/isSuperAdmin.mid.js';
import { ssoVerify, userFromSso } from '../../utils/sso.util.js';

const router = express.Router();

router.get('/sso-verify', ssoVerify); // X1: el CRM valida acá la cookie compartida que emitió la Agenda
// X1: diagnóstico (con sesión): a qué usuario de la Agenda lleva la cookie compartida
router.get('/sso-check', isAuth, async (req, res) => {
  const u = await userFromSso(req).catch(() => null);
  res.json({ self: req.user?.email || '', ssoUser: u?.email || null });
});
router.post('/login', login);
router.get('/online', online);
router.delete('/logout', logout);
// Antes era pública y tomaba el rol del body: cualquiera podía crearse un SUPER_ADMIN.
router.post('/register', isAuth, isSuperAdmin, register);

export default router;
