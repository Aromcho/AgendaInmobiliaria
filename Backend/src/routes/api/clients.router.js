import express from 'express';
import {
  clientsByContact, createClient, crmPersonPrefill, deleteClient, getClientCrm, getClients, markMatchesSeen,
  searchCrmPeople, updateClient,
} from '../../controllers/clients.controller.js';
import isAuth from '../../middelwares/isAuth.mid.js';

const router = express.Router();

router.get('/', isAuth, getClients);
// X2: la misma persona en el CRM y en la Agenda
router.get('/crm-search', isAuth, searchCrmPeople);
router.get('/crm-person', isAuth, crmPersonPrefill);
router.get('/by-contact', isAuth, clientsByContact);
router.get('/:id/crm', isAuth, getClientCrm);
// A2: «Listo, las vi» en las coincidencias
router.post('/:id/matches-seen', isAuth, markMatchesSeen);
router.post('/', isAuth, createClient);
router.put('/:id', isAuth, updateClient);
router.delete('/:id', isAuth, deleteClient);

export default router;
