import mongoose from 'mongoose';
import Property from '../models/Property.model.js';

// X3: las propiedades del CRM para elegirlas en la Agenda (eventos, visitas) en vez de escribirlas.
// Se leen directo de la base del CRM (mismo servidor de Mongo, igual que las reservas de A4).
const CRM_DB = process.env.CRM_DB_NAME || 'crm_inmobiliaria';
const CRM_CACHE_MS = 5 * 60 * 1000;
let crmCache = { at: 0, items: [] };

const OP_LABEL = (op) => (/temporal|temporario/i.test(op) ? 'Alquiler temporario' : /alquiler/i.test(op) ? 'Alquiler' : /venta/i.test(op) ? 'Venta' : op);

export async function getCrmProperties(_req, res, next) {
  try {
    if (Date.now() - crmCache.at > CRM_CACHE_MS) {
      const db = mongoose.connection.useDb(CRM_DB, { useCache: true });
      const docs = await db.collection('properties').find(
        { status: { $nin: ['vendida'] } },
        { projection: { id: 1, address: 1, publication_title: 1, 'type.name': 1, 'location.name': 1, status: 1, 'operations.operation_type': 1 } },
      ).toArray();
      crmCache = {
        at: Date.now(),
        items: docs
          .filter((p) => p.id != null)
          .map((p) => {
            const ops = [...new Set((p.operations || []).map((o) => OP_LABEL(o.operation_type || '')).filter(Boolean))];
            return {
              id: String(p.id),
              name: String(p.address || p.publication_title || `Propiedad #${p.id}`).trim(),
              kind: [p.type?.name, ops.join(' y ')].filter(Boolean).join(' · ') || 'Propiedad',
              loc: [p.location?.name, `#${p.id}`].filter(Boolean).join(' · '),
              status: p.status || '',
            };
          })
          .sort((a, b) => a.name.localeCompare(b.name, 'es')),
      };
    }
    return res.json(crmCache.items);
  } catch (error) {
    return next(error);
  }
}

export async function getProperties(_req, res, next) {
  try {
    const properties = await Property.find().sort({ createdAt: -1 }).lean();
    return res.json(properties);
  } catch (error) {
    return next(error);
  }
}

export async function createProperty(req, res, next) {
  try {
    const property = await Property.create(req.body);
    return res.status(201).json(property);
  } catch (error) {
    return next(error);
  }
}

export async function updateProperty(req, res, next) {
  try {
    const property = await Property.findByIdAndUpdate(req.params.id, req.body, { new: true });
    if (!property) return res.status(404).json({ message: 'Property not found' });
    return res.json(property);
  } catch (error) {
    return next(error);
  }
}

export async function deleteProperty(req, res, next) {
  try {
    const property = await Property.findByIdAndDelete(req.params.id);
    if (!property) return res.status(404).json({ message: 'Property not found' });
    return res.json(property);
  } catch (error) {
    return next(error);
  }
}
