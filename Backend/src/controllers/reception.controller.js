import Reception from '../models/Reception.model.js';
import { notifyManagers, notifyUser, RECEPTION_STATUS_COLORS } from '../utils/notification.util.js';
import { SSO_COOKIE } from '../utils/sso.util.js';
import { parseMoney, parseSurfaces } from '../utils/money.util.js';

export async function getReception(_req, res, next) {
  try {
    const reception = await Reception.find().sort({ num: -1 }).lean();
    return res.json(reception);
  } catch (error) {
    return next(error);
  }
}

// Campos que no se cambian desde el formulario: el número lo pone el servidor y el vínculo con el
// CRM solo lo escribe «Crear en el CRM»
const LOCKED_FIELDS = ['num', 'crmPropertyId', 'crmCreatedAt', 'crmCreatedBy', '_id', 'createdBy', 'createdByName'];
function withoutLocked(body = {}) {
  const out = { ...body };
  LOCKED_FIELDS.forEach((k) => delete out[k]);
  return out;
}

// Hay números repetidos de antes (46, 47, 83): por eso se busca por _id cuando viene, y por número si no
function byId(id) {
  const s = String(id || '');
  return /^[a-f0-9]{24}$/i.test(s) ? { _id: s } : { num: Number(s) };
}

// A3: el número de captación lo asigna el servidor (antes lo calculaba el navegador y se repetía)
async function nextReceptionNum() {
  const last = await Reception.findOne().sort({ num: -1 }).select('num').lean();
  return (last?.num || 0) + 1;
}

export async function createReception(req, res, next) {
  try {
    const userName = req.user?.name || '';
    const userId = req.user?.id || req.user?.email || '';
    const initials = userName ? userName.trim().split(' ').map((w) => w[0]).join('').toUpperCase().slice(0, 2) : 'A';
    let item = null;
    for (let attempt = 0; attempt < 3 && !item; attempt++) {
      const num = await nextReceptionNum();
      // Si otra persona guardó al mismo tiempo, se toma el número siguiente
      if (await Reception.exists({ num })) continue;
      item = await Reception.create({
        responsable: userName,
        respInit: initials,
        respColor: '#15784f',
        ...withoutLocked(req.body),
        num,
        createdBy: userId,
        createdByName: userName,
      });
    }
    if (!item) return res.status(409).json({ message: 'No se pudo asignar el número de captación, probá de nuevo.' });

    await notifyManagers({
      type: 'reception',
      title: 'Nueva propiedad recibida',
      message: item.propiedad || `Captación #${item.num}`,
      tab: 'recepcion',
      refId: item.num?.toString() || '',
      color: RECEPTION_STATUS_COLORS[item.status] || RECEPTION_STATUS_COLORS.celeste,
    }, userId);

    return res.status(201).json(item);
  } catch (error) {
    return next(error);
  }
}

export async function updateReception(req, res, next) {
  try {
    const existing = await Reception.findOne(byId(req.params.id)).lean();
    if (!existing) return res.status(404).json({ message: 'Reception item not found' });

    const item = await Reception.findOneAndUpdate({ _id: existing._id }, withoutLocked(req.body), { new: true });

    const requesterId = req.user?.id || req.user?.email || '';
    if (req.body.status !== undefined && req.body.status !== existing.status && existing.createdBy && existing.createdBy !== requesterId) {
      await notifyUser({
        userId: existing.createdBy,
        type: 'reception',
        title: 'Actualizaron tu propiedad',
        message: item.propiedad || `Captación #${item.num}`,
        tab: 'recepcion',
        refId: item.num?.toString() || '',
        color: RECEPTION_STATUS_COLORS[item.status] || RECEPTION_STATUS_COLORS.celeste,
      });
    }

    return res.json(item);
  } catch (error) {
    return next(error);
  }
}

// ---------- A3: «Crear en el CRM» ----------
// Genera la propiedad en el CRM, en tasación, con los datos de la captación, y deja el vínculo.
// La llamada al CRM va con la sesión compartida de quien aprieta el botón (X1): el CRM registra que
// la cargó esa persona y usa sus permisos. Sin usuario en el CRM con el mismo email, no se puede.
const CRM_API = process.env.CRM_API_URL || 'https://apicrm.silviafernandezpropiedades.com.ar/api';
const CRM_TYPES = ['Casa', 'Departamento', 'PH', 'Terreno', 'Local', 'Oficina', 'Complejo'];
const CRM_OPERATIONS = ['Venta', 'Alquiler', 'Alquiler temporal'];
const CRM_ZONES = { 'mar azul': 'Mar Azul', 'mar de las pampas': 'Mar de las Pampas', 'las gaviotas': 'Las Gaviotas', 'villa gesell': 'Villa Gesell', 'colonia marina': 'Colonia Marina' };

async function crmFetch(path, { method = 'GET', body, cookie }) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const r = await fetch(`${CRM_API}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', cookie },
      body: body ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
    const text = await r.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = null; }
    return { ok: r.ok, status: r.status, data };
  } finally {
    clearTimeout(timer);
  }
}

// Antes de mostrar el formulario se confirma que el CRM reconoce a quien está usando la Agenda
export async function crmAccess(req, res, next) {
  try {
    const sso = req.cookies?.[SSO_COOKIE];
    if (!sso || sso === 'logout') return res.json({ ok: false, message: 'Volvé a iniciar sesión para crear la propiedad en el CRM.' });
    const r = await crmFetch('/sessions/sso-check', { cookie: `${SSO_COOKIE}=${sso}` });
    if (!r.ok) return res.json({ ok: false, message: 'Tu usuario no tiene acceso al CRM. Pedile a un administrador que te cree el usuario con este mismo email.' });
    return res.json({ ok: true, email: r.data?.self || '' });
  } catch (error) {
    return next(error);
  }
}

export async function createInCrm(req, res, next) {
  try {
    const item = await Reception.findOne(byId(req.params.id)).lean();
    if (!item) return res.status(404).json({ message: 'No se encontró la captación.' });
    if (item.crmPropertyId) {
      return res.status(409).json({ message: `Ya está en el CRM (#${item.crmPropertyId}).`, crmPropertyId: item.crmPropertyId });
    }
    const sso = req.cookies?.[SSO_COOKIE];
    if (!sso || sso === 'logout') return res.status(401).json({ message: 'Volvé a iniciar sesión para crear la propiedad en el CRM.' });
    const cookie = `${SSO_COOKIE}=${sso}`;

    const type_name = CRM_TYPES.includes(req.body?.type_name) ? req.body.type_name : 'Casa';
    const operation_type = CRM_OPERATIONS.includes(req.body?.operation_type) ? req.body.operation_type : 'Venta';
    const zone = CRM_ZONES[String(req.body?.location_name || '').trim().toLowerCase()] || '';
    const parsed = item.valorMonto != null ? { amount: item.valorMonto, currency: item.valorMoneda || 'USD', suspicious: false } : parseMoney(item.valor);
    // Un valor que parece mal escrito no se pasa como precio: queda en las notas para revisarlo
    const price = parsed && !parsed.suspicious && parsed.amount > 0 ? parsed.amount : undefined;
    const surfaces = parseSurfaces(item.superficie);

    const created = await crmFetch('/properties', {
      method: 'POST',
      cookie,
      body: {
        status: 'en_tasacion',
        address: item.propiedad,
        type_name,
        operation_type,
        currency: parsed?.currency || 'USD',
        price,
        location_name: zone || undefined,
        full_location: zone ? `Argentina | Costa Atlantica | ${zone === 'Colonia Marina' ? 'Villa Gesell' : zone}` : undefined,
        total_surface: surfaces.cubierta ? String(surfaces.cubierta) : undefined,
      },
    });
    if (created.status === 401) {
      return res.status(403).json({ message: 'Tu usuario no tiene acceso al CRM (o la sesión venció). Iniciá sesión en el CRM con el mismo email y probá de nuevo.' });
    }
    if (!created.ok || !created.data?.id) {
      return res.status(502).json({ message: created.data?.message || 'El CRM no pudo crear la propiedad.' });
    }
    const crmId = String(created.data.id);

    // En tasación y con los datos de la captación en «Notas del equipo» (no viajan a los portales)
    if (created.data.status !== 'en_tasacion') {
      await crmFetch(`/properties/${crmId}/status`, { method: 'PATCH', cookie, body: { status: 'en_tasacion' } });
    }
    const noteLines = [
      `Captación N°${item.num} de la Agenda${item.responsable ? ` · Responsable: ${item.responsable}` : ''}`,
      item.owner ? `Propietario: ${item.owner}${item.phone ? ` · ${item.phone}` : ''}` : '',
      item.valor ? `Valor de la captación: ${item.valor}${price ? '' : ' (revisar: no se cargó como precio)'}` : '',
      item.superficie ? `Superficie: ${item.superficie}` : '',
      item.notas ? `Notas: ${item.notas}` : '',
    ].filter(Boolean);
    await crmFetch(`/properties/${crmId}`, { method: 'PUT', cookie, body: { notes: noteLines.join('\n') } });

    const updated = await Reception.findOneAndUpdate(
      { _id: item._id },
      {
        crmPropertyId: crmId,
        crmCreatedAt: new Date(),
        crmCreatedBy: req.user?.name || '',
        ...(item.idPublicacion ? {} : { idPublicacion: crmId }),
      },
      { new: true },
    ).lean();
    return res.status(201).json(updated);
  } catch (error) {
    return next(error);
  }
}

export async function deleteReception(req, res, next) {
  try {
    const item = await Reception.findOneAndDelete(byId(req.params.id));
    if (!item) return res.status(404).json({ message: 'Reception item not found' });
    return res.json(item);
  } catch (error) {
    return next(error);
  }
}
