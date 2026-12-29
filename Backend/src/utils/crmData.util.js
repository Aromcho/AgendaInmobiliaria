import mongoose from 'mongoose';
import { parseMoney } from './money.util.js';

// Lecturas de la base del CRM (mismo servidor de Mongo) para A2 y X2: fichas vivas de propiedades,
// coincidencias con la búsqueda de cada cliente y las consultas de la misma persona en el CRM.
// Solo lectura: la Agenda nunca escribe en la base del CRM.
const CRM_DB = process.env.CRM_DB_NAME || 'crm_inmobiliaria';
const CRM_PUBLIC = (process.env.CRM_PUBLIC_URL || 'https://apicrm.silviafernandezpropiedades.com.ar').replace(/\/+$/, '');
const CRM_APP = (process.env.CRM_APP_URL || 'https://crm.silviafernandezpropiedades.com.ar').replace(/\/+$/, '');
const SITE = (process.env.PROPERTY_SITE_URL || 'https://www.silviafernandezpropiedades.com.ar').replace(/\/+$/, '');
const CATALOG_MS = 5 * 60 * 1000;

const crmDb = () => mongoose.connection.useDb(CRM_DB, { useCache: true });
export const crmPropertyUrl = (id) => `${CRM_APP}/propiedades/${id}`;
export const crmPersonUrl = (key) => `${CRM_APP}/?tab=leads&person=${encodeURIComponent(key)}`;

// ---------- Personas (misma regla que Backend/src/utils/contactKey.js del CRM) ----------
export function normalizePhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  return digits.length >= 8 ? digits.slice(-10) : '';
}
// Claves con las que el CRM puede tener guardada a esta persona (teléfono y/o email)
export function contactKeysOf(client) {
  const keys = [];
  const phone = normalizePhone(client?.telefono ?? client?.phone);
  if (phone) keys.push(`t:${phone}`);
  const email = String(client?.email || '').trim().toLowerCase();
  if (email) keys.push(`e:${email}`);
  if (client?.crmKey && !keys.includes(client.crmKey)) keys.push(client.crmKey);
  return keys;
}

// ---------- Fichas de propiedades ----------
const CARD_PROJECTION = {
  id: 1, address: 1, publication_title: 1, status: 1, created_at: 1, room_amount: 1, suite_amount: 1,
  'type.name': 1, 'location.name': 1, operations: 1, photos: { $slice: 1 },
};
const clean = (s) => String(s || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const OP_KEY = (op) => (/temporal|temporario/i.test(op) ? 'Alquiler temporal' : /alquiler/i.test(op) ? 'Alquiler' : /venta/i.test(op) ? 'Venta' : op || '');

export function propertyCard(p) {
  const photo = p.photos?.[0];
  const raw = photo?.local_thumb || photo?.local_image || photo?.thumb_url || photo?.image_url || '';
  const ops = (p.operations || []).map((o) => {
    const pr = (o.prices || []).find((x) => x && x.price);
    return { type: OP_KEY(o.operation_type), price: pr ? Number(pr.price) : null, currency: pr ? (pr.currency || 'USD') : '' };
  });
  const main = ops.find((o) => o.price) || ops[0] || null;
  return {
    id: String(p.id),
    title: clean(p.address) || clean(p.publication_title) || `Propiedad #${p.id}`,
    zone: p.location?.name || '',
    type: p.type?.name || '',
    operation: main?.type || '',
    price: main?.price ?? null,
    currency: main?.currency || '',
    ops,
    status: p.status || '',
    rooms: p.room_amount ?? null,
    bedrooms: p.suite_amount ?? null,
    image: raw ? (raw.startsWith('http') ? raw : `${CRM_PUBLIC}${raw}`) : '',
    url: `${SITE}/propiedad/${p.id}`,
    crmUrl: crmPropertyUrl(p.id),
    createdAt: p.created_at || null,
  };
}

// Catálogo de lo que está a la venta / en alquiler (para las coincidencias), con caché de 5 minutos
let catalog = { at: 0, items: [] };
export async function availableCatalog() {
  if (Date.now() - catalog.at < CATALOG_MS) return catalog.items;
  const docs = await crmDb().collection('properties')
    .find({ status: { $in: ['disponible', 'reservada'] }, id: { $ne: null } }, { projection: CARD_PROJECTION })
    .toArray();
  catalog = { at: Date.now(), items: docs.map(propertyCard) };
  return catalog.items;
}

// Fichas actuales (foto, precio y estado de hoy) de las propiedades pedidas, incluidas vendidas
export async function cardsByIds(ids) {
  const nums = [...new Set((ids || []).map((x) => Number(x)).filter((n) => Number.isFinite(n) && n > 0))];
  if (!nums.length) return {};
  const docs = await crmDb().collection('properties').find({ id: { $in: nums } }, { projection: CARD_PROJECTION }).toArray();
  return Object.fromEntries(docs.map((d) => [String(d.id), propertyCard(d)]));
}

// ID de la propiedad del CRM a partir de lo que se cargó en «¿Qué le ofrecí?» (ID o link de la web)
export function crmIdFromRef(ref) {
  const s = String(ref || '').trim();
  if (/^\d{5,10}$/.test(s)) return s;
  if (/silviafernandezpropiedades\.com\.ar/i.test(s)) {
    const m = s.match(/\/propiedad(?:es)?\/(\d{5,10})/i) || s.match(/(\d{6,10})/);
    return m ? m[1] : '';
  }
  return '';
}

// ---------- Búsqueda guardada → coincidencias ----------
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '').trim();

export function budgetOf(client) {
  if (client?.presupuestoMonto) return { amount: Number(client.presupuestoMonto), currency: client.presupuestoMoneda || 'USD' };
  const parsed = parseMoney(client?.presupuesto);
  return parsed && !parsed.suspicious && parsed.amount > 0 ? { amount: parsed.amount, currency: parsed.currency } : null;
}

export function hasSearch(client) {
  if (client?.sinCoincidencias) return false; // sacadas a mano para este cliente
  const b = client?.busqueda || {};
  return !!(b.operacion || (b.tipos || []).length || (b.zonas || []).length || b.dormitorios);
}

// Coincide si cumple todo lo que el asesor marcó; el presupuesto es el tope (con 5% de margen) y las
// propiedades sin precio publicado («consultar») también se muestran.
export function matchesFor(client, items, excludeIds = []) {
  if (!hasSearch(client)) return [];
  const b = client.busqueda || {};
  const tipos = (b.tipos || []).map(norm);
  const zonas = (b.zonas || []).map(norm);
  const budget = budgetOf(client);
  const skip = new Set(excludeIds.map(String));
  return items.filter((p) => {
    if (skip.has(p.id) || p.status !== 'disponible') return false;
    const op = b.operacion ? p.ops.find((o) => o.type === b.operacion) : (p.ops[0] || null);
    if (b.operacion && !op) return false;
    if (tipos.length && !tipos.includes(norm(p.type))) return false;
    if (zonas.length && !zonas.includes(norm(p.zone))) return false;
    if (b.dormitorios && !(Number(p.bedrooms) >= Number(b.dormitorios))) return false;
    if (budget && op?.price) {
      if (op.currency && op.currency !== budget.currency) return false;
      if (op.price > budget.amount * 1.05) return false;
    }
    return true;
  }).sort((a, c) => new Date(c.createdAt || 0) - new Date(a.createdAt || 0));
}

// ---------- Consultas del CRM (X2) ----------
// Resumen por persona para las tarjetas: cuántas consultas tiene en el CRM y la última
export async function leadSummaries(keysByClient) {
  const allKeys = [...new Set(Object.values(keysByClient).flat())];
  if (!allKeys.length) return {};
  const rows = await crmDb().collection('leads').aggregate([
    { $match: { contactKey: { $in: allKeys } } },
    { $group: { _id: '$contactKey', count: { $sum: 1 }, lastAt: { $max: '$createdAt' } } },
  ]).toArray();
  const byKey = Object.fromEntries(rows.map((r) => [r._id, r]));
  const out = {};
  Object.entries(keysByClient).forEach(([id, keys]) => {
    const hits = keys.map((k) => byKey[k]).filter(Boolean);
    if (!hits.length) return;
    out[id] = {
      key: hits[0]._id,
      count: hits.reduce((n, h) => n + h.count, 0),
      lastAt: hits.map((h) => h.lastAt).sort().pop() || null,
    };
  });
  return out;
}

// Todas las consultas y notas de la persona en el CRM, de la más nueva a la más vieja
export async function personTimeline(keys) {
  if (!keys.length) return { key: '', items: [] };
  const db = crmDb();
  const leads = await db.collection('leads').find({ contactKey: { $in: keys } }).sort({ createdAt: -1 }).limit(50).toArray();
  if (!leads.length) return { key: '', items: [] };
  const userIds = [...new Set(leads.map((l) => l.assignedTo).filter(Boolean).map(String))];
  const users = userIds.length
    ? await db.collection('users').find({ _id: { $in: userIds.map((x) => new mongoose.Types.ObjectId(x)) } }, { projection: { name: 1 } }).toArray()
    : [];
  const names = Object.fromEntries(users.map((u) => [String(u._id), u.name]));
  const items = [];
  leads.forEach((l) => {
    items.push({
      kind: 'lead', at: l.createdAt, source: l.source || '', status: l.status || '',
      propertyId: l.propertyId ? String(l.propertyId) : '', propertyTitle: clean(l.propertyTitle),
      text: clean(l.message).slice(0, 400),
    });
    (l.contactLog || []).forEach((c) => items.push({
      kind: c.channel === 'nota' ? 'note' : 'contact', at: c.at, channel: c.channel || '', user: c.userName || '', text: clean(c.text).slice(0, 400),
    }));
  });
  items.sort((a, b) => new Date(b.at || 0) - new Date(a.at || 0));
  const first = leads[0];
  return {
    key: first.contactKey || '',
    name: first.name || '',
    phone: leads.map((l) => l.phone).find(Boolean) || '',
    email: leads.map((l) => l.email).find(Boolean) || '',
    assignedTo: names[String(leads.find((l) => l.assignedTo)?.assignedTo || '')] || '',
    count: leads.length,
    url: crmPersonUrl(first.contactKey || ''),
    items: items.slice(0, 60),
  };
}

// Buscador de personas del CRM para traer una consulta a la Agenda
export async function searchPeople(q) {
  const text = String(q || '').trim();
  if (text.length < 2) return [];
  const rx = new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  const digits = text.replace(/\D/g, '');
  const or = [{ name: rx }, { email: rx }, { propertyTitle: rx }];
  if (digits.length >= 4) or.push({ phone: new RegExp(digits.split('').join('\\D*')) });
  const rows = await crmDb().collection('leads').aggregate([
    { $match: { $or: or } },
    { $sort: { createdAt: -1 } },
    { $group: {
      _id: { $ifNull: ['$contactKey', { $toString: '$_id' }] },
      name: { $first: '$name' }, phone: { $first: '$phone' }, email: { $first: '$email' },
      count: { $sum: 1 }, lastAt: { $max: '$createdAt' },
      lastTitle: { $first: '$propertyTitle' }, lastPropertyId: { $first: '$propertyId' }, lastSource: { $first: '$source' },
    } },
    { $sort: { lastAt: -1 } },
    { $limit: 10 },
  ]).toArray();
  return rows.map((r) => ({
    key: r._id, name: r.name || '', phone: r.phone || '', email: r.email || '', count: r.count, lastAt: r.lastAt,
    lastTitle: clean(r.lastTitle), lastPropertyId: r.lastPropertyId ? String(r.lastPropertyId) : '', lastSource: r.lastSource || '',
  }));
}

// Datos de una persona del CRM para precargar el alta en la Agenda
export async function personForPrefill(key) {
  const leads = await crmDb().collection('leads').find({ contactKey: String(key || '') }).sort({ createdAt: -1 }).limit(20).toArray();
  if (!leads.length) return null;
  const titles = [...new Set(leads.map((l) => clean(l.propertyTitle)).filter(Boolean))].slice(0, 3);
  const ids = [...new Set(leads.map((l) => l.propertyId).filter(Boolean).map(String))].slice(0, 5);
  return {
    key: leads[0].contactKey,
    name: leads[0].name || '',
    phone: leads.map((l) => l.phone).find(Boolean) || '',
    email: leads.map((l) => l.email).find(Boolean) || '',
    count: leads.length,
    busca: titles.length ? `Consultó en el CRM por: ${titles.join(' · ')}` : '',
    propertyIds: ids,
  };
}
