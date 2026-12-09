import express from 'express';
import { createInCrm, createReception, crmAccess, deleteReception, getReception, updateReception } from '../../controllers/reception.controller.js';
import isAuth from '../../middelwares/isAuth.mid.js';

const router = express.Router();

router.get('/', isAuth, getReception);
router.get('/crm-access', isAuth, crmAccess); // A3: ¿el CRM reconoce a este usuario?
router.post('/', isAuth, createReception);
router.post('/:id/crm', isAuth, createInCrm); // A3: «Crear en el CRM»
router.put('/:id', isAuth, updateReception);
router.delete('/:id', isAuth, deleteReception);

export default router;
