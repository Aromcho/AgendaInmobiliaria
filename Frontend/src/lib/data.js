/* ============================================================
   Gestor de Calendario — Inmobiliaria Silvia Fernández
   Configuración (tipos, estados, equipo) + helpers de fecha.
   Propiedades y eventos se cargan desde el backend.
   ============================================================ */


  // ---------- Tipos de evento (categorías) ----------
  const EVENT_TYPES = {
    reserva: {
      key: "reserva",
      label: "Reserva temporario",
      short: "Reserva",
      color: "#15784f",
      bg: "#e7f4ee",
      soft: "#d4ebe0",
      ink: "#0d5237",
    },
    visita: {
      key: "visita",
      label: "Visita / muestra",
      short: "Visita",
      color: "#2563eb",
      bg: "#e8effd",
      soft: "#d4e2fb",
      ink: "#1742a3",
    },
    tarea: {
      key: "tarea",
      label: "Agenda agente",
      short: "Agenda",
      color: "#7257c9",
      bg: "#efeafc",
      soft: "#e0d6f7",
      ink: "#4b3393",
    },
    tasacion: {
      key: "tasacion",
      label: "Tasación",
      short: "Tasación",
      color: "#b8791b",
      bg: "#fbf0db",
      soft: "#f6e3b3",
      ink: "#7a4f0e",
    },
    vencimiento: {
      key: "vencimiento",
      label: "Vencimiento contrato",
      short: "Vencimiento",
      color: "#d8504a",
      bg: "#fbe9e8",
      soft: "#f6d4d2",
      ink: "#9c2e2a",
    },
    mantenimiento: {
      key: "mantenimiento",
      label: "Limpieza / mantenim.",
      short: "Limpieza",
      color: "#0e8a8a",
      bg: "#e1f3f3",
      soft: "#c8e9e9",
      ink: "#0a5e5e",
    },
  };

  const STATUS = {
    confirmada: { key: "confirmada", label: "Confirmada", color: "#15784f", bg: "#e7f4ee" },
    senia: { key: "senia", label: "Con seña", color: "#b8791b", bg: "#fbf0db" },
    pendiente: { key: "pendiente", label: "Pendiente", color: "#5a6b62", bg: "#eef1ef" },
    cancelada: { key: "cancelada", label: "Cancelada", color: "#d8504a", bg: "#fbe9e8" },
  };

  // ---------- Agentes (equipo real) ----------
  const AGENTS = [
    { id: "a1", name: "Silvia Fernández", initials: "SF", color: "#15784f", role: "Titular", email: "braicesfernandez@gmail.com" },
    { id: "a2", name: "Cecilia", initials: "C", color: "#7257c9", role: "Equipo", email: "martinoanacecilia@gmail.com" },
    { id: "a3", name: "Paul", initials: "P", color: "#0e8a8a", role: "Equipo", email: "paulgarciapamapas@gamil.com" },
    { id: "a4", name: "Fabiana", initials: "F", color: "#c2861a", role: "Equipo", email: "garciaafaa@gmail.com" },
    { id: "a5", name: "Pablo", initials: "P", color: "#2563eb", role: "Equipo", email: "Martino_pablo@hotmail.com" },
    { id: "a9", name: "Valentin", initials: "V", color: "#15784f", role: "Equipo" },
    { id: "a8", name: "Arom Aguilar", initials: "AA", color: "#9d4edd", role: "Super admin", email: "barriosarom@gmail.com" },
  ];
  // El array de arriba es solo la semilla inicial (se ve un instante antes de que responda el
  // backend). La lista real y viva viene de GET /api/users/roster y se aplica con setAgents().

  const AVATAR_PALETTE = ['#15784f', '#2563eb', '#b8791b', '#7257c9', '#0e8a8a', '#d8504a', '#c2861a', '#0a5e5e', '#9d4edd', '#e85d75'];
  function initialsOf(name) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    return (parts[0][0] + (parts[1] ? parts[1][0] : '')).toUpperCase();
  }
  function colorOf(str) {
    const s = String(str || '');
    let hash = 0;
    for (let i = 0; i < s.length; i++) hash = (hash * 31 + s.charCodeAt(i)) >>> 0;
    return AVATAR_PALETTE[hash % AVATAR_PALETTE.length];
  }
  function roleLabel(role) {
    if (role === 'SUPER_ADMIN') return 'Super admin';
    if (role === 'ADMIN') return 'Titular';
    return 'Equipo';
  }
  // Reemplaza en vivo el roster de agentes con lo que devuelve el backend (usuarios reales).
  // Muta el array en lugar de reasignarlo: todo lo que ya tiene una referencia a CAL.AGENTS
  // (toolbars, selects, recepción) ve el cambio en el próximo render, sin duplicar la lista
  // a mano en cada componente.
  function setAgents(list) {
    if (!Array.isArray(list) || !list.length) return;
    const mapped = list.map((u) => ({
      id: u.id || u._id,
      name: u.name,
      email: u.email,
      role: roleLabel(u.role),
      initials: initialsOf(u.name),
      color: colorOf(u.email || u.name),
    }));
    AGENTS.length = 0;
    AGENTS.push(...mapped);
  }

  // ---------- Propiedades (se cargan desde la app) ----------
  // X3: son las del CRM ({ id, name, kind, loc, status }), vía GET /properties/crm
  const PROPERTIES = [];
  function setProperties(list) {
    PROPERTIES.length = 0;
    PROPERTIES.push(...(list || []).map((p) => ({ ...p, id: String(p.id) })));
  }

  function propById(id) {
    return id == null || id === '' ? null : PROPERTIES.find((p) => p.id === String(id)) || null;
  }
  // La casa de un evento: la del CRM o, si todavía no está cargada ahí, la dirección escrita a mano.
  function eventProp(ev) {
    if (!ev) return null;
    return propById(ev.propertyId) || (ev.address ? { id: '', name: ev.address, kind: 'Dirección', loc: '' } : null);
  }

  // ---------- Eventos (se cargan desde el backend) ----------
  const EVENTS = [];

  // ============================================================
  //  Helpers de fecha
  // ============================================================
  const MONTHS = ["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"];
  const MONTHS_SHORT = ["ene","feb","mar","abr","may","jun","jul","ago","sep","oct","nov","dic"];
  const DAYS = ["lunes","martes","miércoles","jueves","viernes","sábado","domingo"];
  const DAYS_SHORT = ["Lun","Mar","Mié","Jue","Vie","Sáb","Dom"];

  function parse(s) { return s instanceof Date ? s : new Date(s); }
  function startOfDay(dt) { const x = parse(dt); return new Date(x.getFullYear(), x.getMonth(), x.getDate()); }
  function addDays(dt, n) { const x = startOfDay(dt); x.setDate(x.getDate() + n); return x; }
  function addMonths(dt, n) { const x = parse(dt); return new Date(x.getFullYear(), x.getMonth() + n, 1); }
  function startOfMonth(dt) { const x = parse(dt); return new Date(x.getFullYear(), x.getMonth(), 1); }
  // semana arranca lunes
  function startOfWeek(dt) {
    const x = startOfDay(dt);
    const wd = (x.getDay() + 6) % 7; // lunes=0
    return addDays(x, -wd);
  }
  function isSameDay(a, b) {
    const x = parse(a), y = parse(b);
    return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate();
  }
  function isSameMonth(a, b) {
    const x = parse(a), y = parse(b);
    return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth();
  }
  function dayDiff(a, b) { // días enteros b - a
    return Math.round((startOfDay(b) - startOfDay(a)) / 86400000);
  }
  function ymd(dt) {
    const x = parse(dt);
    return `${x.getFullYear()}-${String(x.getMonth()+1).padStart(2,"0")}-${String(x.getDate()).padStart(2,"0")}`;
  }
  function fmtTime(dt) {
    const x = parse(dt);
    const h = x.getHours(), m = x.getMinutes();
    return `${String(h).padStart(2,"0")}:${String(m).padStart(2,"0")}`;
  }
  function fmtMonthYear(dt) { const x = parse(dt); return `${MONTHS[x.getMonth()]} ${x.getFullYear()}`; }
  function minutesOfDay(dt) { const x = parse(dt); return x.getHours()*60 + x.getMinutes(); }
  function nights(ev) { return Math.max(1, dayDiff(ev.start, ev.end)); }

  // ---------- Línea de fecha/hora legible de un evento ----------
  function eventDateLine(ev) {
    const multi = ev.allDay && dayDiff(ev.start, ev.end) >= 1;
    return ev.allDay
      ? (multi
          ? `${parse(ev.start).getDate()} ${MONTHS_SHORT[parse(ev.start).getMonth()]} → ${parse(ev.end).getDate()} ${MONTHS_SHORT[parse(ev.end).getMonth()]} · ${nights(ev)} noches`
          : `${DAYS[(parse(ev.start).getDay()+6)%7]} ${parse(ev.start).getDate()} de ${MONTHS[parse(ev.start).getMonth()]}`)
      : `${DAYS[(parse(ev.start).getDay()+6)%7]} ${parse(ev.start).getDate()} · ${fmtTime(ev.start)} – ${fmtTime(ev.end)}`;
  }

  // ---------- Estado de vencimiento de un evento ("", "soon", "past") ----------
  function eventDueState(ev) {
    if (!ev || ev.status === "cancelada" || ev.done) return "";
    const now = new Date();
    if (ev.allDay) {
      const diff = dayDiff(startOfDay(now), parse(ev.start));
      if (diff < 0) return "past";
      if (diff <= 2) return "soon";
      return "";
    }
    const start = parse(ev.start), end = parse(ev.end);
    if (end < now) return "past";
    const minsToStart = (start - now) / 60000;
    if (minsToStart <= 120) return "soon";
    return "";
  }

  export const CAL = {
    EVENT_TYPES, STATUS, AGENTS, PROPERTIES, EVENTS, TODAY: startOfDay(new Date()),
    MONTHS, MONTHS_SHORT, DAYS, DAYS_SHORT,
    parse, startOfDay, addDays, addMonths, startOfMonth, startOfWeek,
    isSameDay, isSameMonth, dayDiff, ymd, fmtTime, fmtMonthYear, minutesOfDay, nights, eventDateLine, eventDueState,
    propById, eventProp,
    setProperties,
    agentById: (id) => AGENTS.find(a => a.id === id) || null,
    // Respaldo para cuando el id guardado ya no está en el roster vivo (p.ej. quedó
    // apuntando a la semilla vieja "a1".."a9" antes de que existiera el roster real):
    // arma un agente "de nombre" para no mostrar "Sin agente" habiendo un dato guardado.
    agentByName: (name) => (name ? AGENTS.find(a => a.name === name) : null) || null,
    agentFallback: (name) => (name ? { name, initials: initialsOf(name), color: colorOf(name) } : null),
    setAgents,
  };

