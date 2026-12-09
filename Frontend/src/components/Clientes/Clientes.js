'use client';
import React from 'react';
import { CAL } from '@/lib/data';
import Icons from '../Icons/Icons';
import * as UI from '../UI/UI';
import { getPropertyPreview, getClientCrm, searchCrmPeople } from '@/services/api';
import { moneyOf, formatMoney } from '@/lib/money';
import './Clientes.css';
/* Seguimiento de clientes -> cartelera de leads del equipo (tarjetas + buscador + detalle editable) */

  const e = React.createElement;
  const { useState, useMemo, useEffect } = React;
  const C = CAL;
  const I = Icons;
  const { Avatar, ColorPicker, EmojiPicker, EditableField, TitleField } = UI;

  const CLIENT_EMOJIS = ['🙂', '😊', '🤝', '⭐', '🏡', '🔑', '🌟', '🐾', '☀️', '💚', '🎯', '🚀'];
  function emojiFor(seed) {
    const s = String(seed || '');
    let hash = 0;
    for (let i = 0; i < s.length; i++) hash = (hash * 31 + s.charCodeAt(i)) >>> 0;
    return CLIENT_EMOJIS[hash % CLIENT_EMOJIS.length];
  }

  // Oscurece un color hex un % dado, para el degradé del header del detalle
  function darken(hex, amt) {
    const clean = String(hex || '').replace('#', '');
    const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
    const n = parseInt(full, 16);
    if (Number.isNaN(n)) return hex;
    const r = Math.max(0, Math.round(((n >> 16) & 255) * (1 - amt)));
    const g = Math.max(0, Math.round(((n >> 8) & 255) * (1 - amt)));
    const b = Math.max(0, Math.round((n & 255) * (1 - amt)));
    return `rgb(${r}, ${g}, ${b})`;
  }

  function fmtFecha(s) {
    if (!s) return '';
    const d = C.parse(s + 'T00:00:00');
    if (Number.isNaN(d.getTime())) return s;
    return `${d.getDate()} ${C.MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}`;
  }

  // Normaliza un ítem de "¿Qué le ofrecí?": soporta tanto el objeto nuevo
  // { text, propertyRef, propertyPreview } como el texto suelto viejo
  function normalizeOffer(item) {
    if (item && typeof item === 'object') {
      return {
        text: item.text || '', propertyRef: item.propertyRef || '', propertyPreview: item.propertyPreview || null,
        comment: item.comment || '', visited: !!item.visited,
        crmId: item.crmId || '', live: item.live || null, ...(item.addedAt ? { addedAt: item.addedAt } : {}),
      };
    }
    return { text: typeof item === 'string' ? item : '', propertyRef: '', propertyPreview: null, comment: '', visited: false, crmId: '', live: null };
  }

  function toOfferList(v) {
    if (Array.isArray(v)) return v.map(normalizeOffer).filter((o) => o.text || o.propertyRef || o.crmId);
    if (typeof v === 'string' && v.trim()) return [normalizeOffer(v.trim())];
    return [];
  }

  // Si lo que se pegó es un link o un ID de propiedad, devuelve una etiqueta corta
  // ("ID 45231") para mostrar en vez del link completo, más la referencia original
  // (para poder resolver la vista previa). Si es texto libre, devuelve null.
  function extractPropertyToken(str) {
    const trimmed = String(str || '').trim();
    if (!trimmed) return null;
    if (/^\d+$/.test(trimmed)) return { label: `ID ${trimmed}`, ref: trimmed };
    if (/^https?:\/\//i.test(trimmed)) {
      const idMatch = trimmed.match(/(\d{3,})/);
      if (idMatch) return { label: `ID ${idMatch[1]}`, ref: trimmed };
      try { return { label: '🔗 ' + new URL(trimmed).hostname.replace(/^www\./, ''), ref: trimmed }; } catch { return null; }
    }
    return null;
  }

  // Reemplaza el texto pegado (si es un link/ID) por su etiqueta corta, dejando
  // intacto el texto libre que ya estaba escrito alrededor
  function applyPasteToken(text, selStart, selEnd, pasted) {
    const token = extractPropertyToken(pasted);
    if (!token) return null;
    const before = text.slice(0, selStart);
    const after = text.slice(selEnd);
    return { text: before + token.label + after, ref: token.ref };
  }

  // Detección de duplicados al cargar un cliente nuevo: mismo teléfono o mismo apellido
  // (última palabra del nombre) que uno ya existente
  function normalizePhone(p) { return String(p || '').replace(/\D/g, ''); }
  function lastNameOf(fullName) {
    const parts = String(fullName || '').trim().split(/\s+/);
    return parts.length ? parts[parts.length - 1].toLowerCase() : '';
  }
  function findDuplicateClient(items, { name, phone }) {
    const ln = lastNameOf(name);
    const ph = normalizePhone(phone);
    return (items || []).find((it) => {
      const itPhone = normalizePhone(it.telefono);
      const itLn = lastNameOf(it.cliente);
      return (ph && itPhone && ph === itPhone) || (ln && itLn && ln === itLn);
    });
  }

  function waLink(phone, cliente) {
    const digits = String(phone || '').replace(/\D/g, '');
    if (!digits) return null;
    const msg = encodeURIComponent(`¡Hola ${cliente || ''}! 👋 Te escribo de Silvia Fernández Inmobiliaria.`);
    return `https://wa.me/${digits}?text=${msg}`;
  }

  function hostOf(url) {
    try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; }
  }

  // Vista previa en vivo de la propiedad anclada (mientras se escribe/pega el link o ID)
  function usePropertyPreview(ref, active) {
    const [preview, setPreview] = useState(null);
    const [loading, setLoading] = useState(false);
    useEffect(() => {
      if (!active) { setPreview(null); setLoading(false); return; }
      const val = String(ref || '').trim();
      if (!val) { setPreview(null); setLoading(false); return; }
      let alive = true;
      setLoading(true);
      const t = setTimeout(() => {
        getPropertyPreview(val).then((data) => {
          if (!alive) return;
          setPreview(data);
          setLoading(false);
        }).catch(() => { if (alive) setLoading(false); });
      }, 600);
      return () => { alive = false; clearTimeout(t); };
    }, [ref, active]);
    return { preview, loading };
  }

  // Tarjeta clickeable con la imagen de portada de la propiedad anclada
  function PropertyPreviewCard({ preview, compact }) {
    if (!preview) return null;
    return e('a', {
      className: 'link-preview' + (compact ? ' sm' : ''),
      href: preview.url, target: '_blank', rel: 'noreferrer',
      onClick: (ev) => ev.stopPropagation(),
      onMouseDown: (ev) => ev.stopPropagation(),
    },
      preview.image
        ? e('img', { className: 'lp-img', src: preview.image, alt: '' })
        : e('span', { className: 'lp-img lp-img-empty' }, e(I.ExternalLink, { width: 18, height: 18 })),
      e('div', { className: 'lp-body' },
        e('span', { className: 'lp-title' }, preview.title || preview.url),
        e('span', { className: 'lp-domain' }, hostOf(preview.url)),
      ),
    );
  }

  // ================= A2: fichas vivas, presupuesto numérico, búsqueda guardada y coincidencias =================
  const STATUS_LABEL = { disponible: 'Disponible', reservada: 'Reservada', vendida: 'Vendida', alquilado: 'Alquilada', en_tasacion: 'En tasación', no_disponible: 'No disponible' };
  const OPERACIONES = ['Venta', 'Alquiler', 'Alquiler temporal'];

  function budgetText(item) {
    if (item.presupuestoMonto) return formatMoney(item.presupuestoMonto, item.presupuestoMoneda || 'USD');
    return item.presupuesto || '';
  }
  function offerLabel(o) { return (o.live && o.live.title) || o.text; }
  function priceText(card) {
    return card.price ? formatMoney(card.price, card.currency === 'ARS' ? 'ARS' : 'USD') : 'Consultar precio';
  }

  // Tipos y zonas salen de las propiedades del CRM (las mismas que se eligen en eventos)
  function crmOptions() {
    const tipos = new Set(); const zonas = new Set();
    (C.PROPERTIES || []).forEach((p) => {
      const t = String(p.kind || '').split(' · ')[0].trim();
      const z = String(p.loc || '').split(' · ')[0].trim();
      if (t && t !== 'Propiedad') tipos.add(t);
      if (z && !z.startsWith('#')) zonas.add(z);
    });
    const sort = (s) => [...s].sort((a, b) => a.localeCompare(b, 'es'));
    return {
      tipos: tipos.size ? sort(tipos) : ['Casa', 'Departamento', 'PH', 'Terreno', 'Local'],
      zonas: zonas.size ? sort(zonas) : ['Mar Azul', 'Mar de las Pampas', 'Las Gaviotas', 'Villa Gesell', 'Colonia Marina'],
    };
  }
  function searchSummary(b) {
    if (!b) return '';
    return [
      b.operacion,
      (b.tipos || []).join(', '),
      (b.zonas || []).join(', '),
      b.dormitorios ? `${b.dormitorios}+ dorm.` : '',
    ].filter(Boolean).join(' · ');
  }
  const hasSearch = (b) => !!(b && (b.operacion || (b.tipos || []).length || (b.zonas || []).length || b.dormitorios));

  // Mini ficha con foto, precio y estado de hoy (se leen del CRM cada vez que se abre la Agenda)
  function LiveCard({ card, isNew, children }) {
    if (!card) return null;
    const stop = (ev) => ev.stopPropagation();
    return e('div', { className: 'live-card' + (isNew ? ' is-new' : ''), onClick: stop, onMouseDown: stop },
      e('a', { className: 'lc-img', href: card.url, target: '_blank', rel: 'noreferrer', title: 'Ver en la web' },
        card.image ? e('img', { src: card.image, alt: '', loading: 'lazy' }) : e(I.Building, { width: 20, height: 20 })),
      e('div', { className: 'lc-body' },
        e('a', { className: 'lc-title', href: card.crmUrl, target: '_blank', rel: 'noreferrer', title: 'Abrir la ficha en el CRM' }, card.title),
        e('span', { className: 'lc-sub' }, [card.type, card.zone, card.bedrooms ? `${card.bedrooms} dorm.` : '', `#${card.id}`].filter(Boolean).join(' · ')),
        e('div', { className: 'lc-row' },
          e('span', { className: 'lc-price' }, priceText(card)),
          e('span', { className: 'lc-status ' + (card.status || '') }, STATUS_LABEL[card.status] || card.status || '—'),
          isNew ? e('span', { className: 'lc-new' }, 'Nueva') : null),
        children || null),
    );
  }

  // Avisos en la tarjeta: coincidencias nuevas para ofrecer y consultas de la misma persona en el CRM
  function ClientBadges({ item }) {
    const out = [];
    if (item.newMatchCount) {
      out.push(e('span', { key: 'm', className: 'cl-badge new', title: 'Entraron al CRM y coinciden con lo que busca' },
        `🔔 ${item.newMatchCount} nueva${item.newMatchCount === 1 ? '' : 's'} para ofrecer`));
    } else if (item.matchCount) {
      out.push(e('span', { key: 'm', className: 'cl-badge', title: 'Propiedades del CRM que coinciden con lo que busca' }, `🏡 ${item.matchCount} coinciden`));
    }
    if (item.crm && item.crm.count) {
      out.push(e('span', { key: 'c', className: 'cl-badge crm', title: 'Consultas de esta misma persona en el CRM' },
        `CRM · ${item.crm.count} consulta${item.crm.count === 1 ? '' : 's'}`));
    }
    return out.length ? e('div', { className: 'cl-badges' }, out) : null;
  }

  // Presupuesto: número + moneda. El texto viejo se sigue viendo hasta que se cargue como número.
  function BudgetField({ item, onSave }) {
    const legacy = !item.presupuestoMonto && item.presupuesto ? moneyOf(null, null, item.presupuesto) : null;
    const [editing, setEditing] = useState(false);
    const [amount, setAmount] = useState('');
    const [currency, setCurrency] = useState('USD');
    function start() {
      const base = item.presupuestoMonto ? { amount: item.presupuestoMonto, currency: item.presupuestoMoneda || 'USD' } : (legacy && !legacy.suspicious ? legacy : null);
      setAmount(base ? String(base.amount) : '');
      setCurrency(base?.currency || 'USD');
      setEditing(true);
    }
    function commit() {
      const n = Number(String(amount).replace(/\D/g, ''));
      if (!String(amount).trim()) { onSave({ presupuestoMonto: null, presupuestoMoneda: '', presupuesto: '' }); setEditing(false); return; }
      if (!n) return;
      onSave({ presupuestoMonto: n, presupuestoMoneda: currency, presupuesto: formatMoney(n, currency) });
      setEditing(false);
    }
    const shown = budgetText(item);
    return e('div', { className: 'detail-chip cd-chip full cl-budget-chip' },
      e('span', { className: 'dc-ico' }, e(I.Coins, { width: 15, height: 15 })),
      e('div', { className: 'dc-text' },
        e('div', { className: 'dc-label' }, 'Presupuesto (hasta)'),
        editing
          ? e('div', { className: 'cl-money-edit' },
              e('select', { value: currency, onChange: (ev) => setCurrency(ev.target.value) },
                e('option', { value: 'USD' }, 'USD'), e('option', { value: 'ARS' }, '$')),
              e('input', {
                autoFocus: true, inputMode: 'numeric', value: amount, placeholder: 'Ej. 120000',
                onChange: (ev) => setAmount(ev.target.value.replace(/[^\d.]/g, '')),
                onKeyDown: (ev) => { if (ev.key === 'Enter') commit(); if (ev.key === 'Escape') setEditing(false); },
              }),
              e('button', { type: 'button', className: 'cd-list-ok', title: 'Guardar', onClick: commit }, e(I.Check, { width: 13, height: 13 })))
          : e('div', { className: 'dc-val', onClick: start, title: 'Tocá para editar' }, shown || e('span', { className: 'dc-empty' }, 'Cargar presupuesto')),
        !editing && legacy ? e('div', { className: 'cl-hint' },
          legacy.suspicious ? `⚠️ Revisar: ${legacy.reason}. ` : '', 'Tocalo para cargarlo como número y que sirva para las coincidencias.') : null,
      ),
    );
  }

  // Búsqueda guardada: con ella se avisa cuando entra al CRM una propiedad que coincide
  function SearchField({ value, onSave }) {
    const b = value || {};
    const [editing, setEditing] = useState(false);
    const [f, setF] = useState(b);
    const opts = useMemo(crmOptions, [editing]);
    function start() { setF({ operacion: b.operacion || '', tipos: b.tipos || [], zonas: b.zonas || [], dormitorios: b.dormitorios || null }); setEditing(true); }
    const toggle = (k, v) => setF((o) => ({ ...o, [k]: (o[k] || []).includes(v) ? o[k].filter((x) => x !== v) : [...(o[k] || []), v] }));
    function save() { onSave({ busqueda: { operacion: f.operacion || '', tipos: f.tipos || [], zonas: f.zonas || [], dormitorios: f.dormitorios ? Number(f.dormitorios) : null } }); setEditing(false); }
    return e('div', { className: 'detail-chip cd-chip full cl-search-chip' },
      e('span', { className: 'dc-ico' }, '🎯'),
      e('div', { className: 'dc-text' },
        e('div', { className: 'dc-label' }, 'Búsqueda guardada'),
        !editing
          ? e('div', { className: 'dc-val', onClick: start, title: 'Tocá para editar' },
              hasSearch(b) ? searchSummary(b) : e('span', { className: 'dc-empty' }, 'Elegí operación, tipo y zona para que te avisemos cuando entre algo'))
          : e('div', { className: 'cl-search-edit' },
              e('div', { className: 'cl-se-row' },
                e('label', null, 'Operación'),
                e('div', { className: 'cl-chips' },
                  ['', ...OPERACIONES].map((op) => e('button', {
                    type: 'button', key: op || 'any', className: 'cl-chip' + ((f.operacion || '') === op ? ' on' : ''),
                    onClick: () => setF((o) => ({ ...o, operacion: op })),
                  }, op || 'Cualquiera')))),
              e('div', { className: 'cl-se-row' },
                e('label', null, 'Tipo'),
                e('div', { className: 'cl-chips' }, opts.tipos.map((t) => e('button', {
                  type: 'button', key: t, className: 'cl-chip' + ((f.tipos || []).includes(t) ? ' on' : ''), onClick: () => toggle('tipos', t),
                }, t)))),
              e('div', { className: 'cl-se-row' },
                e('label', null, 'Zona'),
                e('div', { className: 'cl-chips' }, opts.zonas.map((z) => e('button', {
                  type: 'button', key: z, className: 'cl-chip' + ((f.zonas || []).includes(z) ? ' on' : ''), onClick: () => toggle('zonas', z),
                }, z)))),
              e('div', { className: 'cl-se-row' },
                e('label', null, 'Dormitorios (mín.)'),
                e('div', { className: 'cl-chips' }, [null, 1, 2, 3, 4].map((n) => e('button', {
                  type: 'button', key: String(n), className: 'cl-chip' + ((f.dormitorios || null) === n ? ' on' : ''),
                  onClick: () => setF((o) => ({ ...o, dormitorios: n })),
                }, n ? `${n}+` : 'Cualquiera')))),
              e('div', { className: 'cl-hint' }, 'El presupuesto de arriba se usa como tope.'),
              e('div', { className: 'offer-editor-actions' },
                e('button', { type: 'button', className: 'btn ghost sm', onClick: () => setEditing(false) }, 'Cancelar'),
                e('button', { type: 'button', className: 'btn primary sm', onClick: save }, e(I.Check, { width: 13, height: 13 }), 'Guardar búsqueda'))),
      ),
    );
  }

  // Coincidencias: lo que hay hoy en el CRM y entra en su búsqueda (sin lo ya ofrecido)
  function MatchesSection({ item, onOffer, onSeen }) {
    if (!hasSearch(item.busqueda)) return null;
    const list = item.matches || [];
    return e('div', { className: 'cl-section' },
      e('div', { className: 'cl-section-head' },
        e('span', { className: 'cl-section-title' }, `🏡 Coinciden en el CRM (${item.matchCount || 0})`),
        item.newMatchCount ? e('button', { type: 'button', className: 'btn ghost sm', onClick: onSeen }, e(I.Check, { width: 13, height: 13 }), 'Listo, las vi') : null),
      list.length
        ? e('div', { className: 'cl-live-list' }, list.map((p) => e(LiveCard, { key: p.id, card: p, isNew: p.isNew },
            e('button', { type: 'button', className: 'lc-offer', onClick: () => onOffer(p) }, e(I.Plus, { width: 12, height: 12 }), 'Ofrecer'))))
        : e('div', { className: 'cl-hint' }, 'Hoy no hay propiedades disponibles que coincidan. Cuando entre una, aparece acá y en la tarjeta.'),
      (item.matchCount || 0) > list.length ? e('div', { className: 'cl-hint' }, `y ${item.matchCount - list.length} más: afiná la búsqueda para ver las mejores.`) : null,
    );
  }

  // ================= X2: la misma persona en el CRM =================
  const SOURCE_LABEL = { mercadolibre: 'MercadoLibre', zonaprop: 'ZonaProp', web: 'Web', whatsapp: 'WhatsApp', instagram: 'Instagram', argenprop: 'Argenprop', manual: 'Cargada a mano', email: 'Email', tokko: 'Tokko' };
  const fmtShort = (d) => { const x = new Date(d); return Number.isNaN(x.getTime()) ? '' : x.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit' }); };
  function CrmSection({ item }) {
    const [state, setState] = useState({ loading: true, data: null });
    const keyInfo = `${item.id}|${item.telefono || ''}|${item.email || ''}`;
    useEffect(() => {
      let alive = true;
      setState({ loading: true, data: null });
      getClientCrm(item.id).then((r) => { if (alive) setState({ loading: false, data: r.ok ? r.data : null }); });
      return () => { alive = false; };
    }, [keyInfo]);
    const d = state.data;
    return e('div', { className: 'cl-section crm' },
      e('div', { className: 'cl-section-head' },
        e('span', { className: 'cl-section-title' }, d && d.count ? `En el CRM · ${d.count} consulta${d.count === 1 ? '' : 's'}` : 'En el CRM'),
        d && d.url ? e('a', { className: 'btn ghost sm', href: d.url, target: '_blank', rel: 'noreferrer' }, e(I.ExternalLink, { width: 13, height: 13 }), 'Abrir en el CRM') : null),
      state.loading ? e('div', { className: 'cl-hint' }, 'Buscando sus consultas en el CRM…')
        : !d || !d.items || !d.items.length
          ? e('div', { className: 'cl-hint' }, (d && d.message) || 'No tiene consultas en el CRM con este teléfono o email.')
          : e('div', { className: 'cl-crm-list' },
              d.assignedTo ? e('div', { className: 'cl-hint' }, `En el CRM la atiende ${d.assignedTo}.`) : null,
              d.items.slice(0, 8).map((t, i) => e('div', { key: i, className: 'cl-crm-item ' + t.kind },
                e('span', { className: 'cl-crm-ico' }, t.kind === 'lead' ? '📩' : t.kind === 'note' ? '📝' : '📞'),
                e('div', { className: 'cl-crm-body' },
                  e('div', { className: 'cl-crm-top' },
                    e('b', null, t.kind === 'lead' ? `Consulta${t.source ? ' por ' + (SOURCE_LABEL[t.source] || t.source) : ''}` : t.kind === 'note' ? `Nota${t.user ? ' de ' + t.user : ''}` : `Contacto${t.user ? ' de ' + t.user : ''}${t.channel ? ' por ' + t.channel : ''}`),
                    e('span', null, fmtShort(t.at))),
                  t.propertyId ? e('a', { className: 'cl-crm-prop', href: `https://crm.silviafernandezpropiedades.com.ar/propiedades/${t.propertyId}`, target: '_blank', rel: 'noreferrer' },
                    t.propertyTitle || `Propiedad #${t.propertyId}`) : null,
                  t.text ? e('div', { className: 'cl-crm-text' }, t.text) : null,
                ))),
            ),
    );
  }

  // ---------- Tarjeta ----------
  function ClientCard({ item, index, onOpen, onDelete, onColor, onEmoji }) {
    // Si el id guardado ya no está en el roster vivo (cambió de ids con el tiempo),
    // se muestra igual el nombre guardado en su momento en vez de "Sin agente"
    const ag = C.agentById(item.agentId) || C.agentFallback(item.agentName);
    const emoji = item.emoji || emojiFor(item.cliente || item.id);
    const accent = item.color || '';
    const [openPicker, setOpenPicker] = useState(null); // null | "color" | "emoji"
    const wa = waLink(item.telefono, item.cliente);
    const tel = item.telefono ? 'tel:' + item.telefono.replace(/\s/g, '') : null;
    const mail = item.email ? 'mailto:' + item.email : null;
    const ofrecidos = toOfferList(item.ofreci);

    return e('div', {
      className: 'cl-card',
      style: { '--cl-delay': `${Math.min(index, 12) * 0.045}s`, '--cl-accent': accent || 'var(--mint-400)' },
      onClick: () => onOpen(item),
    },
      e('div', { className: 'cl-actions', onClick: (ev) => ev.stopPropagation() },
        e('button', { className: 'cl-act', title: 'Emoji de la tarjeta', onClick: () => setOpenPicker((o) => (o === 'emoji' ? null : 'emoji')) },
          e('span', { className: 'cl-act-emoji' }, emoji)),
        e('button', { className: 'cl-act', title: 'Color del borde', onClick: () => setOpenPicker((o) => (o === 'color' ? null : 'color')) },
          e('span', { className: 'cl-color-dot', style: { background: accent || 'transparent', borderColor: accent || 'var(--ink-3)' } })),
        e('button', { className: 'cl-act danger', title: 'Eliminar', onClick: () => onDelete(item) }, e(I.Trash, { width: 13, height: 13 })),
        openPicker === 'color' ? e(ColorPicker, { value: accent, onPick: (c) => onColor(item, c), onClose: () => setOpenPicker(null) }) : null,
        openPicker === 'emoji' ? e(EmojiPicker, { value: item.emoji || '', onPick: (em) => onEmoji(item, em), onClose: () => setOpenPicker(null) }) : null,
      ),
      e('div', { className: 'cl-head' },
        e('span', { className: 'cl-emoji' }, emoji),
        e('div', { className: 'cl-head-text' },
          e('h3', { className: 'cl-name' }, item.cliente || 'Sin nombre'),
          e('div', { className: 'cl-meta-row' },
            item.fecha ? e('span', { className: 'cl-date' }, e(I.Calendar, { width: 11, height: 11 }), fmtFecha(item.fecha)) : null,
            budgetText(item) ? e('span', { className: 'cl-budget' }, '💰', budgetText(item)) : null,
          ),
        ),
      ),
      e(ClientBadges, { item }),
      e('div', { className: 'cl-body' },
        item.busca ? e('div', { className: 'cl-line' }, e('span', { className: 'cl-line-ico' }, '🔍'), e('span', { className: 'cl-line-txt clamp' }, item.busca)) : null,
        ofrecidos.length
          ? e('div', { className: 'cl-offer-list' },
              ofrecidos.slice(0, 3).map((o, i) => e('div', { className: 'cl-line', key: i },
                e('span', { className: 'cl-line-ico' }, o.visited ? '✅' : '🏠'),
                e('span', { className: 'cl-line-txt' }, offerLabel(o),
                  o.live && o.live.status && o.live.status !== 'disponible'
                    ? e('span', { className: 'lc-status sm ' + o.live.status }, STATUS_LABEL[o.live.status] || o.live.status) : null))),
              ofrecidos.length > 3 ? e('div', { className: 'cl-line cl-more' }, `+${ofrecidos.length - 3} más`) : null,
            )
          : null,
        (!item.busca && !budgetText(item) && !ofrecidos.length) ? e('div', { className: 'cl-line cl-line-empty' }, 'Sin detalles todavía… (click para completar)') : null,
      ),
      e('div', { className: 'cl-foot' },
        ag ? e('span', { className: 'cl-agent', title: ag.name }, e(Avatar, { agent: ag, size: 24 }), e('span', null, ag.name)) : e('span', { className: 'cl-agent-none' }, 'Sin agente'),
        e('div', { className: 'cl-contact', onClick: (ev) => ev.stopPropagation() },
          e('a', {
            className: 'cl-cbtn wa' + (wa ? '' : ' off'), href: wa || undefined, target: '_blank', rel: 'noreferrer',
            title: wa ? 'Escribir por WhatsApp' : 'Sin teléfono', onClick: (ev) => { if (!wa) ev.preventDefault(); },
          }, e(I.WhatsApp, { width: 14, height: 14 })),
          e('a', {
            className: 'cl-cbtn call' + (tel ? '' : ' off'), href: tel || undefined,
            title: tel ? 'Llamar' : 'Sin teléfono', onClick: (ev) => { if (!tel) ev.preventDefault(); },
          }, e(I.Phone, { width: 13, height: 13 })),
          e('a', {
            className: 'cl-cbtn mail' + (mail ? '' : ' off'), href: mail || undefined,
            title: mail ? 'Enviar email' : 'Sin email', onClick: (ev) => { if (!mail) ev.preventDefault(); },
          }, e(I.Mail, { width: 13, height: 13 })),
        ),
      ),
    );
  }

  // ---------- Fila (vista lista) ----------
  function ClientListRow({ item, index, onOpen, onDelete, onColor, onEmoji }) {
    const ag = C.agentById(item.agentId) || C.agentFallback(item.agentName);
    const emoji = item.emoji || emojiFor(item.cliente || item.id);
    const accent = item.color || '';
    const [openPicker, setOpenPicker] = useState(null); // null | "color" | "emoji"
    const wa = waLink(item.telefono, item.cliente);
    const tel = item.telefono ? 'tel:' + item.telefono.replace(/\s/g, '') : null;
    const mail = item.email ? 'mailto:' + item.email : null;
    const ofrecidos = toOfferList(item.ofreci);
    const resumen = item.busca || (ofrecidos.length ? '🏠 ' + offerLabel(ofrecidos[0]) : '');

    return e('div', {
      className: 'cl-row',
      style: { '--cl-delay': `${Math.min(index, 12) * 0.03}s`, '--cl-accent': accent || 'var(--mint-400)' },
      onClick: () => onOpen(item),
    },
      e('span', { className: 'cl-row-emoji' }, emoji),
      e('div', { className: 'cl-row-main' },
        e('span', { className: 'cl-row-name' }, item.cliente || 'Sin nombre'),
        resumen ? e('span', { className: 'cl-row-sub' }, resumen) : null,
        e(ClientBadges, { item }),
      ),
      e('div', { className: 'cl-row-meta' },
        item.fecha ? e('span', { className: 'cl-date' }, e(I.Calendar, { width: 11, height: 11 }), fmtFecha(item.fecha)) : null,
        budgetText(item) ? e('span', { className: 'cl-budget' }, '💰', budgetText(item)) : null,
      ),
      ag ? e('span', { className: 'cl-agent cl-row-agent', title: ag.name }, e(Avatar, { agent: ag, size: 22 }), e('span', null, ag.name)) : e('span', { className: 'cl-agent-none cl-row-agent' }, 'Sin agente'),
      e('div', { className: 'cl-contact cl-row-contact', onClick: (ev) => ev.stopPropagation() },
        e('a', {
          className: 'cl-cbtn wa' + (wa ? '' : ' off'), href: wa || undefined, target: '_blank', rel: 'noreferrer',
          title: wa ? 'Escribir por WhatsApp' : 'Sin teléfono', onClick: (ev) => { if (!wa) ev.preventDefault(); },
        }, e(I.WhatsApp, { width: 13, height: 13 })),
        e('a', {
          className: 'cl-cbtn call' + (tel ? '' : ' off'), href: tel || undefined,
          title: tel ? 'Llamar' : 'Sin teléfono', onClick: (ev) => { if (!tel) ev.preventDefault(); },
        }, e(I.Phone, { width: 12, height: 12 })),
        e('a', {
          className: 'cl-cbtn mail' + (mail ? '' : ' off'), href: mail || undefined,
          title: mail ? 'Enviar email' : 'Sin email', onClick: (ev) => { if (!mail) ev.preventDefault(); },
        }, e(I.Mail, { width: 12, height: 12 })),
      ),
      e('div', { className: 'cl-actions cl-row-actions', onClick: (ev) => ev.stopPropagation() },
        e('button', { className: 'cl-act', title: 'Emoji de la tarjeta', onClick: () => setOpenPicker((o) => (o === 'emoji' ? null : 'emoji')) },
          e('span', { className: 'cl-act-emoji' }, emoji)),
        e('button', { className: 'cl-act', title: 'Color del borde', onClick: () => setOpenPicker((o) => (o === 'color' ? null : 'color')) },
          e('span', { className: 'cl-color-dot', style: { background: accent || 'transparent', borderColor: accent || 'var(--ink-3)' } })),
        e('button', { className: 'cl-act danger', title: 'Eliminar', onClick: () => onDelete(item) }, e(I.Trash, { width: 13, height: 13 })),
        openPicker === 'color' ? e(ColorPicker, { value: accent, onPick: (c) => onColor(item, c), onClose: () => setOpenPicker(null) }) : null,
        openPicker === 'emoji' ? e(EmojiPicker, { value: item.emoji || '', onPick: (em) => onEmoji(item, em), onClose: () => setOpenPicker(null) }) : null,
      ),
    );
  }

  // ---------- Tarjeta fantasma: "+ Nuevo cliente" ----------
  function ClientAddCard({ onClick }) {
    return e('button', { type: 'button', className: 'cl-add-card', onClick },
      e('span', { className: 'cl-add-plus' }, e(I.Plus, { width: 22, height: 22 })),
      e('span', { className: 'cl-add-label' }, 'Nuevo cliente'),
      e('span', { className: 'cl-add-emoji' }, '✨'),
    );
  }

  // ---------- Vista principal (grilla/lista + buscador) ----------
  function ClientesView({ items: allItems, query, agentFilter, view, onOpen, onDelete, onColor, onEmoji, onNew }) {
    const list = useMemo(() => {
      const q = query.trim().toLowerCase();
      return (allItems || []).filter((it) => {
        if (agentFilter && agentFilter !== '__all' && it.agentId !== agentFilter) return false;
        if (q) {
          const hay = [it.cliente, it.telefono, it.email, it.busca, budgetText(it), searchSummary(it.busqueda), ...toOfferList(it.ofreci).map(offerLabel)].filter(Boolean).join(' ').toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
    }, [allItems, query, agentFilter]);

    if (view === 'list') {
      return e('div', { className: 'cl-list' },
        list.length
          ? list.map((it, i) => e(ClientListRow, { key: it.id, item: it, index: i + 1, onOpen, onDelete, onColor, onEmoji }))
          : e('div', { className: 'cl-empty-inline' },
              (allItems || []).length ? '🔍 No hay clientes que coincidan con la búsqueda.' : '¡Sumá tu primer cliente y arrancá el seguimiento! 🎉'),
        e('button', { type: 'button', className: 'cl-add-row', onClick: onNew },
          e(I.Plus, { width: 15, height: 15 }), 'Nuevo cliente'),
      );
    }

    return e('div', { className: 'cl-grid' },
      e(ClientAddCard, { onClick: onNew }),
      list.length
        ? list.map((it, i) => e(ClientCard, { key: it.id, item: it, index: i + 1, onOpen, onDelete, onColor, onEmoji }))
        : e('div', { className: 'cl-empty-inline' },
            (allItems || []).length ? '🔍 No hay clientes que coincidan con la búsqueda.' : '¡Sumá tu primer cliente y arrancá el seguimiento! 🎉'),
    );
  }

  // ---------- Ítem de la lista de propiedades ofrecidas (detalle) ----------
  // Un solo campo de texto: si se pega un link o ID de propiedad, se muestra solo
  // el ID (no el link completo) y se puede seguir escribiendo a continuación.
  // La imagen/título de la propiedad anclada solo se ve acá (dentro del modal).
  function OfferedListItem({ value, onChange, onRemove }) {
    const [editing, setEditing] = useState(false);
    const [val, setVal] = useState({ text: value.text, ref: value.propertyRef });
    useEffect(() => { if (!editing) setVal({ text: value.text, ref: value.propertyRef }); }, [value, editing]);
    const { preview, loading } = usePropertyPreview(val.ref, editing);
    const shown = editing ? preview : value.propertyPreview;

    function commit() {
      setEditing(false);
      let text = val.text.trim();
      let ref = val.ref;
      if (!ref) {
        const token = extractPropertyToken(text);
        if (token) { text = token.label; ref = token.ref; }
      }
      if (!text && !ref) { onRemove(); return; }
      if (text !== value.text || ref !== value.propertyRef) {
        const same = ref === value.propertyRef;
        onChange({ ...value, text, propertyRef: ref, propertyPreview: same ? value.propertyPreview : null, crmId: same ? value.crmId : '', live: same ? value.live : null });
      }
    }
    function cancel() { setVal({ text: value.text, ref: value.propertyRef }); setEditing(false); }
    function onPaste(ev) {
      const result = applyPasteToken(val.text, ev.target.selectionStart, ev.target.selectionEnd, ev.clipboardData.getData('text'));
      if (!result) return;
      ev.preventDefault();
      setVal({ text: result.text, ref: result.ref });
    }

    const [editingComment, setEditingComment] = useState(false);
    const [commentVal, setCommentVal] = useState(value.comment || '');
    useEffect(() => { if (!editingComment) setCommentVal(value.comment || ''); }, [value.comment, editingComment]);
    function commitComment() {
      setEditingComment(false);
      const v = commentVal.trim();
      if (v !== (value.comment || '')) onChange({ ...value, comment: v });
    }

    return e('div', { className: 'cd-list-item' },
      e('span', { className: 'cd-list-ico' }, '🏠'),
      e('div', { className: 'cd-list-body' },
        editing
          ? e('div', { className: 'cd-list-edit-row' },
              e('input', {
                autoFocus: true, value: val.text, onPaste,
                onChange: (ev) => setVal((o) => ({ ...o, text: ev.target.value })),
                onKeyDown: (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); commit(); } if (ev.key === 'Escape') cancel(); },
              }),
              e('button', { type: 'button', className: 'cd-list-ok', title: 'Guardar', onClick: commit }, e(I.Check, { width: 13, height: 13 })),
              e('button', { type: 'button', className: 'cd-list-cancel', title: 'Cancelar', onClick: cancel }, e(I.Close, { width: 12, height: 12 })),
            )
          : e('span', { className: 'cd-list-text', onClick: () => setEditing(true) }, value.text),
        loading ? e('span', { className: 'lp-loading' }, 'Cargando vista previa…') : null,
        // A2: si es del CRM, ficha viva (foto, precio y estado de hoy); si no, la vista previa del link
        !editing && value.live ? e(LiveCard, { card: value.live })
          : shown ? e(PropertyPreviewCard, { preview: shown, compact: true }) : null,
        editingComment
          ? e('input', {
              className: 'cd-list-comment-input', autoFocus: true, value: commentVal,
              placeholder: 'Comentario: ¿le gustó? ¿qué dijo?',
              onChange: (ev) => setCommentVal(ev.target.value), onBlur: commitComment,
              onKeyDown: (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); commitComment(); } if (ev.key === 'Escape') { setCommentVal(value.comment || ''); setEditingComment(false); } },
            })
          : e('span', { className: 'cd-list-comment' + (value.comment ? '' : ' empty'), onClick: () => setEditingComment(true) },
              value.comment || '+ agregar comentario'),
        e('button', {
          type: 'button', className: 'cd-list-visited' + (value.visited ? ' on' : ''),
          title: value.visited ? 'Marcar como no visitada' : 'Marcar como visitada',
          onClick: () => onChange({ ...value, visited: !value.visited }),
        }, e(I.Check, { width: 12, height: 12 }), value.visited ? 'Visitó' : 'No visitó'),
      ),
      e('button', { type: 'button', className: 'cd-list-del', title: 'Quitar', onClick: onRemove }, e(I.Close, { width: 12, height: 12 })),
    );
  }

  // A2: buscador de propiedades del CRM para «¿Qué le ofrecí?» (en vez de pegar links)
  function crmOffer(p) {
    return { text: p.name || p.title, propertyRef: String(p.id), crmId: String(p.id), propertyPreview: null, comment: '', visited: false, addedAt: new Date().toISOString() };
  }
  function CrmPropertySearch({ onPick, onCancel, exclude }) {
    const [q, setQ] = useState('');
    const list = useMemo(() => {
      const t = q.trim().toLowerCase();
      if (t.length < 2) return [];
      return (C.PROPERTIES || [])
        .filter((p) => !(exclude || []).includes(String(p.id)) && `${p.name} ${p.loc} ${p.kind} ${p.id}`.toLowerCase().includes(t))
        .slice(0, 8);
    }, [q]);
    return e('div', { className: 'offer-editor' },
      e('input', {
        autoFocus: true, value: q,
        placeholder: (C.PROPERTIES || []).length ? 'Buscá en el CRM por dirección, zona o ID…' : 'Cargando propiedades del CRM…',
        onChange: (ev) => setQ(ev.target.value),
        onKeyDown: (ev) => { if (ev.key === 'Escape') onCancel(); if (ev.key === 'Enter' && list[0]) { ev.preventDefault(); onPick(list[0]); } },
      }),
      list.length
        ? e('div', { className: 'crm-pick-list' }, list.map((p) => e('button', { type: 'button', key: p.id, className: 'crm-pick', onClick: () => onPick(p) },
            e('b', null, p.name), e('span', null, `${p.kind} · ${p.loc}`))))
        : q.trim().length >= 2 ? e('div', { className: 'offer-editor-hint' }, 'No hay propiedades del CRM con ese texto.') : null,
      e('div', { className: 'offer-editor-actions' },
        e('button', { type: 'button', className: 'btn ghost sm', onClick: onCancel }, 'Cancelar')),
    );
  }

  // ---------- Lista de propiedades ofrecidas (dentro del modal de detalle) ----------
  function OfferedListField({ value, onSave }) {
    const items = toOfferList(value);
    const [adding, setAdding] = useState(false);
    const [pickingCrm, setPickingCrm] = useState(false);
    const [draft, setDraft] = useState({ text: '', ref: '' });
    const { preview: draftPreview, loading: draftLoading } = usePropertyPreview(draft.ref, adding);

    function updateAt(i, v) { onSave(items.map((it, idx) => (idx === i ? v : it))); }
    function removeAt(i) { onSave(items.filter((_, idx) => idx !== i)); }
    function onDraftPaste(ev) {
      const result = applyPasteToken(draft.text, ev.target.selectionStart, ev.target.selectionEnd, ev.clipboardData.getData('text'));
      if (!result) return;
      ev.preventDefault();
      setDraft({ text: result.text, ref: result.ref });
    }
    function cancelDraft() { setDraft({ text: '', ref: '' }); setAdding(false); }
    function addDraft() {
      let text = draft.text.trim();
      let ref = draft.ref;
      if (!ref) {
        const token = extractPropertyToken(text);
        if (token) { text = token.label; ref = token.ref; }
      }
      if (!text && !ref) { cancelDraft(); return; }
      setDraft({ text: '', ref: '' });
      setAdding(false);
      onSave([...items, { text, propertyRef: ref, propertyPreview: null }]);
    }

    const offeredIds = items.map((o) => o.crmId).filter(Boolean);
    return e('div', { className: 'detail-chip cd-chip cd-list-chip full' },
      e('span', { className: 'dc-ico' }, '🏠'),
      e('div', { className: 'dc-text' },
        e('div', { className: 'dc-label' }, '¿Qué le ofrecí?'),
        pickingCrm
          ? e(CrmPropertySearch, {
              exclude: offeredIds,
              onCancel: () => setPickingCrm(false),
              onPick: (p) => { setPickingCrm(false); onSave([...items, crmOffer(p)]); },
            })
          : !adding
            ? e('div', { className: 'offer-add-row' },
                e('button', { type: 'button', className: 'offer-add-trigger', onClick: () => setPickingCrm(true) }, e(I.Building, { width: 14, height: 14 }), 'Elegir del CRM'),
                e('button', { type: 'button', className: 'offer-add-trigger ghost', onClick: () => setAdding(true) }, e(I.Plus, { width: 14, height: 14 }), 'Link o nota'))
            : null,
        adding
          ? e('div', { className: 'offer-editor' },
              e('input', {
                autoFocus: true, value: draft.text, placeholder: 'Pegá un link, un ID de Tokko o escribí una nota libre',
                onChange: (ev) => setDraft((o) => ({ ...o, text: ev.target.value })), onPaste: onDraftPaste,
                onKeyDown: (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); addDraft(); } if (ev.key === 'Escape') cancelDraft(); },
              }),
              e('div', { className: 'offer-editor-hint' }, '💡 Si pegás un link o un ID, se muestra solo el ID y podés seguir escribiendo una nota.'),
              draftLoading ? e('span', { className: 'lp-loading' }, 'Cargando vista previa…') : null,
              draftPreview ? e(PropertyPreviewCard, { preview: draftPreview, compact: true }) : null,
              e('div', { className: 'offer-editor-actions' },
                e('button', { type: 'button', className: 'btn ghost sm', onClick: cancelDraft }, 'Cancelar'),
                e('button', { type: 'button', className: 'btn primary sm', onClick: addDraft }, e(I.Check, { width: 13, height: 13 }), 'Agregar'),
              ),
            )
          : null,
        items.length
          ? e('div', { className: 'cd-list' },
              items.map((it, i) => e(OfferedListItem, { key: i, value: it, onChange: (v) => updateAt(i, v), onRemove: () => removeAt(i) })))
          : null,
      ),
    );
  }

  // ---------- Modal de detalle (lectura linda + edición inline por campo) ----------
  function ClientDetail({ item, onClose, onSave, onDelete, onMatchesSeen }) {
    if (!item) return null;
    const ag = C.agentById(item.agentId) || C.agentFallback(item.agentName);
    const accent = item.color || '#15784f';
    const emoji = item.emoji || emojiFor(item.cliente || item.id);
    const wa = waLink(item.telefono, item.cliente);
    const tel = item.telefono ? 'tel:' + item.telefono.replace(/\s/g, '') : null;
    const mail = item.email ? 'mailto:' + item.email : null;
    const { preview: clientLinkPreview, loading: clientLinkLoading } = usePropertyPreview(item.linkCliente, !!item.linkCliente);

    return e('div', { className: 'modal-scrim', onMouseDown: onClose },
      e('div', { className: 'client-detail', onMouseDown: (ev) => ev.stopPropagation() },
        e('div', { className: 'detail-top', style: { background: `linear-gradient(135deg, ${accent}, ${darken(accent, 0.35)})` } },
          e('span', { className: 'detail-deco' }),
          e('span', { className: 'cd-top-emoji' }, emoji),
          e('button', { className: 'detail-x', onClick: onClose }, e(I.Close, { width: 18, height: 18 })),
        ),
        e('div', { className: 'detail-body' },
          e(TitleField, { value: item.cliente, onSave: (v) => onSave({ cliente: v }) }),
          e('div', { className: 'detail-grid' },
            e(EditableField, {
              type: 'select', label: 'Agente', value: item.agentId,
              options: C.AGENTS.map((a) => ({ value: a.id, label: a.name })),
              icon: ag ? e(Avatar, { agent: ag, size: 18 }) : e(I.User, { width: 15, height: 15 }),
              displayValue: ag ? ag.name : 'Sin asignar',
              onSave: (v) => onSave({ agentId: v, agentName: C.agentById(v)?.name || '' }),
            }),
            e(EditableField, {
              type: 'date', label: 'Fecha', value: item.fecha,
              icon: e(I.Calendar, { width: 15, height: 15 }),
              displayValue: item.fecha ? fmtFecha(item.fecha) : null, placeholder: 'Sin fecha',
              onSave: (v) => onSave({ fecha: v }),
            }),
          ),
          e('div', { className: 'detail-grid' },
            e(EditableField, {
              type: 'tel', label: 'Teléfono', value: item.telefono,
              icon: e(I.Phone, { width: 15, height: 15 }), placeholder: '+54 9 …',
              onSave: (v) => onSave({ telefono: v }),
            }),
            e(EditableField, {
              type: 'email', label: 'Email', value: item.email,
              icon: e(I.Mail, { width: 15, height: 15 }), placeholder: 'cliente@mail.com',
              onSave: (v) => onSave({ email: v }),
            }),
          ),
          e('div', { className: 'cd-contact-row' },
            e('a', { className: 'cl-cbtn wa lg' + (wa ? '' : ' off'), href: wa || undefined, target: '_blank', rel: 'noreferrer', onClick: (ev) => { if (!wa) ev.preventDefault(); } },
              e(I.WhatsApp, { width: 15, height: 15 }), 'WhatsApp'),
            e('a', { className: 'cl-cbtn call lg' + (tel ? '' : ' off'), href: tel || undefined, onClick: (ev) => { if (!tel) ev.preventDefault(); } },
              e(I.Phone, { width: 14, height: 14 }), 'Llamar'),
            e('a', { className: 'cl-cbtn mail lg' + (mail ? '' : ' off'), href: mail || undefined, onClick: (ev) => { if (!mail) ev.preventDefault(); } },
              e(I.Mail, { width: 14, height: 14 }), 'Email'),
          ),
          e(EditableField, {
            type: 'textarea', label: '¿Qué busca?', value: item.busca, full: true,
            icon: e('span', null, '🔍'), placeholder: 'Ej. depto 2 amb en el centro, hasta USD 80.000',
            onSave: (v) => onSave({ busca: v }),
          }),
          e(EditableField, {
            label: 'Link que nos mandó', value: item.linkCliente, full: true,
            icon: e(I.ExternalLink, { width: 15, height: 15 }), placeholder: 'Link de una propiedad que le interesó',
            onSave: (v) => onSave({ linkCliente: v }),
          }),
          clientLinkLoading ? e('span', { className: 'lp-loading' }, 'Cargando vista previa…') : null,
          clientLinkPreview ? e(PropertyPreviewCard, { preview: clientLinkPreview }) : null,
          e(BudgetField, { item, onSave }),
          e(SearchField, { value: item.busqueda, onSave }),
          e(MatchesSection, {
            item,
            onOffer: (p) => onSave({ ofreci: [...toOfferList(item.ofreci), crmOffer(p)] }),
            onSeen: () => onMatchesSeen && onMatchesSeen(item),
          }),
          e(OfferedListField, { value: item.ofreci, onSave: (v) => onSave({ ofreci: v }) }),
          // X2: lo que esta misma persona consultó y lo que anotaron en el CRM
          e(CrmSection, { item }),
        ),
        e('div', { className: 'detail-actions' },
          e('button', { className: 'btn ghost danger', onClick: () => { onDelete(item); onClose(); } }, e(I.Trash, { width: 16, height: 16 }), 'Eliminar'),
          e('div', { className: 'spacer' }),
          e('button', { className: 'btn ghost', onClick: onClose }, 'Cerrar'),
        ),
      ),
    );
  }

  // ---------- Lista de propiedades ofrecidas (dentro del formulario de alta) ----------
  // Mismo campo único: pegar un link/ID lo muestra como "ID …" (sin el link completo);
  // la imagen se ve como vista previa acá mismo (el formulario también es un modal).
  function OfferFormRows({ value, onChange }) {
    const [adding, setAdding] = useState(false);
    const [draft, setDraft] = useState({ text: '', ref: '' });
    const { preview: draftPreview, loading: draftLoading } = usePropertyPreview(draft.ref, adding);

    function onPaste(ev) {
      const result = applyPasteToken(draft.text, ev.target.selectionStart, ev.target.selectionEnd, ev.clipboardData.getData('text'));
      if (!result) return;
      ev.preventDefault();
      setDraft({ text: result.text, ref: result.ref });
    }
    function cancelDraft() { setDraft({ text: '', ref: '' }); setAdding(false); }
    function add() {
      let text = draft.text.trim();
      let ref = draft.ref;
      if (!ref) {
        const token = extractPropertyToken(text);
        if (token) { text = token.label; ref = token.ref; }
      }
      if (!text && !ref) { cancelDraft(); return; }
      onChange([...value, { text, propertyRef: ref, propertyPreview: null }]);
      setDraft({ text: '', ref: '' });
      setAdding(false);
    }
    function removeAt(i) { onChange(value.filter((_, idx) => idx !== i)); }

    return e('div', { className: 'fg-offer-wrap' },
      adding
        ? e('div', { className: 'offer-editor' },
            e('input', {
              autoFocus: true, value: draft.text, placeholder: 'Pegá un link, un ID de Tokko o escribí una nota libre',
              onChange: (ev) => setDraft((o) => ({ ...o, text: ev.target.value })), onPaste,
              onKeyDown: (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); add(); } if (ev.key === 'Escape') cancelDraft(); },
            }),
            e('div', { className: 'offer-editor-hint' }, '💡 Si pegás un link o un ID, se muestra solo el ID y podés seguir escribiendo una nota.'),
            draftLoading ? e('span', { className: 'lp-loading' }, 'Cargando vista previa…') : null,
            draftPreview ? e(PropertyPreviewCard, { preview: draftPreview, compact: true }) : null,
            e('div', { className: 'offer-editor-actions' },
              e('button', { type: 'button', className: 'btn ghost sm', onClick: cancelDraft }, 'Cancelar'),
              e('button', { type: 'button', className: 'btn primary sm', onClick: add }, e(I.Check, { width: 13, height: 13 }), 'Agregar'),
            ),
          )
        : e('button', { type: 'button', className: 'offer-add-trigger', onClick: () => setAdding(true) }, e(I.Plus, { width: 14, height: 14 }), 'Agregar propiedad ofrecida'),
      value.length
        ? e('div', { className: 'fg-offer-list' },
            value.map((it, i) => e('div', { className: 'fg-offer-row', key: i },
              e('span', { className: 'fg-offer-txt' }, it.text),
              e('button', { type: 'button', className: 'fg-offer-del', title: 'Quitar', onClick: () => removeAt(i) }, e(I.Close, { width: 12, height: 12 })))))
        : null,
    );
  }

  // ---------- Formulario de alta ----------
  // X2: traer a una persona que ya consultó en el CRM (mismo contacto en los dos lados)
  function CrmPersonSearch({ onPick }) {
    const [q, setQ] = useState('');
    const [res, setRes] = useState({ loading: false, list: [] });
    useEffect(() => {
      const t = q.trim();
      if (t.length < 3) { setRes({ loading: false, list: [] }); return undefined; }
      let alive = true;
      setRes((r) => ({ ...r, loading: true }));
      const timer = setTimeout(() => {
        searchCrmPeople(t).then((r) => { if (alive) setRes({ loading: false, list: r.ok ? (r.data || []) : [] }); });
      }, 350);
      return () => { alive = false; clearTimeout(timer); };
    }, [q]);
    return e('div', { className: 'crm-person-search' },
      e('input', { value: q, placeholder: '¿Vino por una consulta del CRM? Buscala por nombre o teléfono', onChange: (ev) => setQ(ev.target.value) }),
      res.loading ? e('div', { className: 'offer-editor-hint' }, 'Buscando en el CRM…') : null,
      res.list.length
        ? e('div', { className: 'crm-pick-list' }, res.list.map((p) => e('button', { type: 'button', key: p.key, className: 'crm-pick', onClick: () => { setQ(''); onPick(p); } },
            e('b', null, p.name || p.phone || p.email),
            e('span', null, [p.phone, p.email, `${p.count} consulta${p.count === 1 ? '' : 's'}`, p.lastTitle].filter(Boolean).join(' · ')))))
        : null,
    );
  }

  function ClientForm({ onClose, onSave, existingItems, initial }) {
    const [f, setF] = useState(() => ({
      agentId: C.AGENTS[0].id,
      fecha: C.ymd(C.TODAY),
      cliente: initial?.name || '',
      telefono: initial?.phone || '',
      email: initial?.email || '',
      busca: initial?.busca || '',
      linkCliente: '',
      presupuestoMonto: '',
      presupuestoMoneda: 'USD',
      operacion: '',
      zona: '',
      crmKey: initial?.key || '',
      // Lo que consultó queda en «¿Qué busca?»; «¿Qué le ofrecí?» arranca vacío (es lo que ofrece el asesor)
      ofreci: [],
    }));
    const set = (k) => (ev) => setF((o) => ({ ...o, [k]: ev.target.value }));
    const opts = useMemo(crmOptions, []);

    function pickPerson(p) {
      setF((o) => ({
        ...o,
        cliente: o.cliente || p.name || '',
        telefono: o.telefono || p.phone || '',
        email: o.email || p.email || '',
        busca: o.busca || (p.lastTitle ? `Consultó en el CRM por: ${p.lastTitle}` : ''),
        crmKey: p.key,
      }));
    }

    function save() {
      if (!f.cliente.trim()) return;
      const dup = findDuplicateClient(existingItems, { name: f.cliente, phone: f.telefono });
      if (dup && !window.confirm(`Ya hay un cliente cargado con ese apellido o teléfono ("${dup.cliente || 'sin nombre'}"). ¿Agregar igual?`)) return;
      const monto = f.presupuestoMonto ? Number(f.presupuestoMonto) : null;
      onSave({
        agentId: f.agentId,
        agentName: C.agentById(f.agentId)?.name || '',
        fecha: f.fecha,
        cliente: f.cliente.trim(),
        telefono: f.telefono.trim(),
        email: f.email.trim(),
        busca: f.busca.trim(),
        linkCliente: f.linkCliente.trim(),
        presupuesto: monto ? formatMoney(monto, f.presupuestoMoneda) : '',
        presupuestoMonto: monto,
        presupuestoMoneda: monto ? f.presupuestoMoneda : '',
        busqueda: { operacion: f.operacion, tipos: [], zonas: f.zona ? [f.zona] : [], dormitorios: null },
        crmKey: f.crmKey,
        ofreci: f.ofreci,
      });
    }

    return e('div', { className: 'modal-scrim', onMouseDown: onClose },
      e('div', { className: 'form', onMouseDown: (ev) => ev.stopPropagation() },
        e('div', { className: 'form-head' },
          e('h2', null, 'Nuevo cliente 🙂'),
          e('button', { className: 'detail-x dark', onClick: onClose }, e(I.Close, { width: 18, height: 18 })),
        ),
        e('div', { className: 'form-body' },
          f.crmKey
            ? e('div', { className: 'crm-linked' }, e(I.Check, { width: 13, height: 13 }), 'Viene de una consulta del CRM: sus consultas y notas se van a ver en su ficha.',
                e('button', { type: 'button', className: 'crm-unlink', onClick: () => setF((o) => ({ ...o, crmKey: '' })) }, 'Quitar'))
            : e(CrmPersonSearch, { onPick: pickPerson }),
          e('div', { className: 'fg-row' },
            e('div', { className: 'fg' }, e('label', null, 'Agente'),
              e('select', { value: f.agentId, onChange: set('agentId') },
                C.AGENTS.map((a) => e('option', { key: a.id, value: a.id }, a.name)))),
            e('div', { className: 'fg' }, e('label', null, 'Fecha'),
              e('input', { type: 'date', value: f.fecha, onChange: set('fecha') })),
          ),
          e('div', { className: 'fg' }, e('label', null, 'Cliente'),
            e('input', { value: f.cliente, autoFocus: true, placeholder: 'Nombre del cliente', onChange: set('cliente') })),
          e('div', { className: 'fg-row' },
            e('div', { className: 'fg' }, e('label', null, 'Teléfono'),
              e('input', { value: f.telefono, placeholder: '+54 9 …', onChange: set('telefono') })),
            e('div', { className: 'fg' }, e('label', null, 'Email'),
              e('input', { value: f.email, placeholder: 'cliente@mail.com', onChange: set('email') })),
          ),
          e('div', { className: 'fg' }, e('label', null, '¿Qué busca?'),
            e('textarea', { value: f.busca, rows: 2, placeholder: 'Ej. depto 2 amb en el centro, hasta USD 80.000', onChange: set('busca') })),
          e('div', { className: 'fg' }, e('label', null, 'Link que nos mandó'),
            e('input', { value: f.linkCliente, placeholder: 'Link de una propiedad que le interesó', onChange: set('linkCliente') })),
          e('div', { className: 'fg' }, e('label', null, 'Presupuesto (hasta)'),
            e('div', { className: 'cl-money-edit' },
              e('select', { value: f.presupuestoMoneda, onChange: set('presupuestoMoneda') },
                e('option', { value: 'USD' }, 'USD'), e('option', { value: 'ARS' }, '$')),
              e('input', {
                value: f.presupuestoMonto, inputMode: 'numeric', placeholder: 'Ej. 120000',
                onChange: (ev) => setF((o) => ({ ...o, presupuestoMonto: ev.target.value.replace(/\D/g, '') })),
              })),
            f.presupuestoMonto ? e('span', { className: 'rf-value-preview' }, formatMoney(Number(f.presupuestoMonto), f.presupuestoMoneda)) : null),
          // A2: búsqueda guardada básica (en la ficha se afina con tipo y dormitorios)
          e('div', { className: 'fg-row' },
            e('div', { className: 'fg' }, e('label', null, 'Operación'),
              e('select', { value: f.operacion, onChange: set('operacion') },
                e('option', { value: '' }, 'Cualquiera'), OPERACIONES.map((op) => e('option', { key: op, value: op }, op)))),
            e('div', { className: 'fg' }, e('label', null, 'Zona'),
              e('select', { value: f.zona, onChange: set('zona') },
                e('option', { value: '' }, 'Cualquiera'), opts.zonas.map((z) => e('option', { key: z, value: z }, z))))),
          e('div', { className: 'fg' }, e('label', null, '¿Qué le ofrecí?'),
            e(OfferFormRows, { value: f.ofreci, onChange: (list) => setF((o) => ({ ...o, ofreci: list })) })),
        ),
        e('div', { className: 'form-actions' },
          e('button', { className: 'btn ghost', onClick: onClose }, 'Cancelar'),
          e('button', { className: 'btn primary', onClick: save }, e(I.Check, { width: 16, height: 16 }), 'Agregar cliente'),
        ),
      ),
    );
  }

  export { ClientesView, ClientDetail, ClientForm };
