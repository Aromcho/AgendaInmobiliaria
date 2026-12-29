import Client from '../models/Client.model.js';
import { fetchLinkPreview, resolvePropertyUrl } from '../utils/linkPreview.util.js';
import {
  availableCatalog, cardsByIds, contactKeysOf, crmIdFromRef, crmPropertyUrl, hasSearch, leadSummaries,
  matchesFor, personForPrefill, personTimeline, searchPeople,
} from '../utils/crmData.util.js';

// Cada ítem de "ofreci" puede traer su propia propiedad anclada (link o ID).
// A2: se conservan el comentario y «Visitó» (antes se perdían al guardar) y, si es una propiedad del
// CRM, se guarda su ID para mostrar la ficha viva (foto, precio y estado de hoy).
async function buildOfferItem(item) {
  if (!item || typeof item !== 'object') return item; // texto suelto viejo, sin propiedad anclada
  const ref = String(item.propertyRef || '').trim();
  const crmId = item.crmId ? String(item.crmId) : crmIdFromRef(ref);
  const out = {
    text: item.text || '',
    propertyRef: ref,
    crmId: crmId || '',
    comment: item.comment || '',
    visited: !!item.visited,
    propertyPreview: item.propertyPreview || null,
    ...(item.addedAt ? { addedAt: item.addedAt } : {}),
  };
  // Los links de afuera del CRM (otra inmobiliaria, un portal) siguen usando la vista previa del link
  if (ref && !crmId && !out.propertyPreview) {
    const url = resolvePropertyUrl(ref);
    out.propertyPreview = url ? await fetchLinkPreview(url).catch(() => null) : null;
  }
  return out;
}

async function buildOfreci(list) {
  if (!Array.isArray(list)) return undefined;
  return Promise.all(list.map(buildOfferItem));
}

// Campos que calcula el servidor y nunca se guardan tal cual vienen del navegador
const COMPUTED = ['matches', 'matchCount', 'newMatchCount', 'crm', '_id', 'id', 'createdAt', 'updatedAt', 'createdBy', 'createdByName', '__v'];
function cleanBody(body = {}) {
  const out = { ...body };
  COMPUTED.forEach((k) => delete out[k]);
  return out;
}

// A2 + X2: a cada cliente se le suman las fichas vivas de lo ofrecido, las coincidencias con su
// búsqueda guardada y cuántas consultas tiene la misma persona en el CRM
async function enrich(list) {
  const plain = list.map((c) => (c && c.toObject ? c.toObject() : c));
  const offerId = (o) => (o && typeof o === 'object' ? (o.crmId || crmIdFromRef(o.propertyRef)) : '');
  const offerIds = plain.flatMap((c) => (c.ofreci || []).map(offerId).filter(Boolean));
  const [cards, catalogItems, leads] = await Promise.all([
    cardsByIds(offerIds).catch(() => ({})),
    plain.some(hasSearch) ? availableCatalog().catch(() => []) : [],
    leadSummaries(Object.fromEntries(plain.map((c) => [String(c._id), contactKeysOf(c)]))).catch(() => ({})),
  ]);
  return plain.map((c) => {
    const ofreci = (c.ofreci || []).map((o) => {
      const id = offerId(o);
      return id ? { ...o, crmId: id, live: cards[id] || null } : o;
    });
    const all = matchesFor(c, catalogItems, ofreci.map(offerId).filter(Boolean));
    const seen = new Set(c.matchesSeenIds || []);
    const matches = all.map((p) => ({ ...p, isNew: !seen.has(p.id) }));
    return {
      ...c,
      ofreci,
      matches: matches.slice(0, 12),
      matchCount: matches.length,
      newMatchCount: matches.filter((p) => p.isNew).length,
      crm: leads[String(c._id)] || null,
    };
  });
}

// Al definir o cambiar la búsqueda, lo que coincide en ese momento ya cuenta como visto: después
// solo se marca lo que entra nuevo
async function markCurrentMatchesSeen(client) {
  if (!hasSearch(client)) return client;
  const catalogItems = await availableCatalog().catch(() => []);
  const offered = (client.ofreci || []).map((o) => (o && typeof o === 'object' ? (o.crmId || crmIdFromRef(o.propertyRef)) : '')).filter(Boolean);
  const ids = matchesFor(client, catalogItems, offered).map((p) => p.id);
  return Client.findByIdAndUpdate(client._id, { matchesSeenIds: ids, matchesSeenAt: new Date() }, { new: true });
}

export async function getClients(_req, res, next) {
  try {
    const clients = await Client.find().sort({ createdAt: -1 }).lean();
    return res.json(await enrich(clients));
  } catch (error) {
    return next(error);
  }
}

export async function createClient(req, res, next) {
  try {
    const userName = req.user?.name || '';
    const userId = req.user?.id || req.user?.email || '';
    const body = cleanBody(req.body);
    const ofreci = await buildOfreci(body.ofreci);
    let client = await Client.create({
      ...body,
      ...(ofreci !== undefined ? { ofreci } : {}),
      createdBy: userId,
      createdByName: userName,
    });
    client = await markCurrentMatchesSeen(client);
    const [out] = await enrich([client]);
    return res.status(201).json(out);
  } catch (error) {
    return next(error);
  }
}

export async function updateClient(req, res, next) {
  try {
    const update = cleanBody(req.body);
    if (update.ofreci !== undefined) {
      update.ofreci = await buildOfreci(update.ofreci);
    }
    let client = await Client.findByIdAndUpdate(req.params.id, update, { new: true });
    if (!client) return res.status(404).json({ message: 'Client not found' });
    // Al cambiar la búsqueda o volver a mostrar las sugerencias, lo de hoy no cuenta como nuevo
    if (update.busqueda !== undefined || update.sinCoincidencias === false) client = await markCurrentMatchesSeen(client);
    const [out] = await enrich([client]);
    return res.json(out);
  } catch (error) {
    return next(error);
  }
}

// «Listo, las vi»: las coincidencias de hoy dejan de marcarse como nuevas
export async function markMatchesSeen(req, res, next) {
  try {
    const client = await Client.findById(req.params.id);
    if (!client) return res.status(404).json({ message: 'Client not found' });
    const updated = await markCurrentMatchesSeen(client);
    const [out] = await enrich([updated]);
    return res.json(out);
  } catch (error) {
    return next(error);
  }
}

// ---------- X2: la misma persona en el CRM ----------
// Consultas y notas que tiene en el CRM la persona de este cliente
export async function getClientCrm(req, res, next) {
  try {
    const client = await Client.findById(req.params.id).lean();
    if (!client) return res.status(404).json({ message: 'Client not found' });
    const keys = contactKeysOf(client);
    if (!keys.length) return res.json({ key: '', items: [], message: 'Cargá el teléfono o el email para ver sus consultas del CRM.' });
    return res.json(await personTimeline(keys));
  } catch (error) {
    return next(error);
  }
}

// Buscador de consultas del CRM para traer a una persona a la Agenda
export async function searchCrmPeople(req, res, next) {
  try {
    return res.json(await searchPeople(req.query.q));
  } catch (error) {
    return next(error);
  }
}

// Datos para el alta desde una consulta del CRM; si ya existe en la Agenda, se devuelve ese cliente
export async function crmPersonPrefill(req, res, next) {
  try {
    const key = String(req.query.key || '');
    const person = await personForPrefill(key);
    if (!person) return res.status(404).json({ message: 'No encontramos esa consulta en el CRM.' });
    const clients = await Client.find().select('_id cliente telefono email crmKey').lean();
    const existing = clients.find((c) => contactKeysOf(c).some((k) => k === key || contactKeysOf(person).includes(k)));
    return res.json({ ...person, existingId: existing ? String(existing._id) : '' });
  } catch (error) {
    return next(error);
  }
}

// Para el CRM: el seguimiento que tiene en la Agenda la persona de una consulta (solo lectura)
export async function clientsByContact(req, res, next) {
  try {
    const key = String(req.query.key || '');
    if (!key) return res.json([]);
    const clients = await Client.find().sort({ updatedAt: -1 }).lean();
    const mine = clients.filter((c) => contactKeysOf(c).includes(key));
    const enriched = await enrich(mine);
    return res.json(enriched.map((c) => ({
      _id: String(c._id),
      cliente: c.cliente,
      agentName: c.agentName || '',
      busca: c.busca || '',
      presupuesto: c.presupuestoMonto ? `${c.presupuestoMoneda === 'ARS' ? '$' : 'USD'} ${Number(c.presupuestoMonto).toLocaleString('es-AR')}` : (c.presupuesto || ''),
      linkCliente: c.linkCliente || '',
      ofreci: (c.ofreci || []).filter((o) => o && typeof o === 'object').map((o) => ({
        text: o.live?.title || o.text || '', crmId: o.crmId || '', comment: o.comment || '', visited: !!o.visited,
        status: o.live?.status || '', url: o.crmId ? crmPropertyUrl(o.crmId) : (o.propertyRef || ''),
      })),
      matchCount: c.matchCount,
      updatedAt: c.updatedAt,
      url: `${(process.env.AGENDA_APP_URL || 'https://agenda.silviafernandezpropiedades.com.ar').replace(/\/+$/, '')}/?cliente=${c._id}`,
    })));
  } catch (error) {
    return next(error);
  }
}

export async function deleteClient(req, res, next) {
  try {
    const client = await Client.findByIdAndDelete(req.params.id);
    if (!client) return res.status(404).json({ message: 'Client not found' });
    return res.json(client);
  } catch (error) {
    return next(error);
  }
}
