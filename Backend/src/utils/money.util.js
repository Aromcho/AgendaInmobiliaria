// Lectura de montos escritos a mano («Usd 63.0000», «usd 430.000-usd440.000», «💰100.0000», «65000»).
// Devuelve el número, la moneda y si parece mal escrito (A2 presupuesto de clientes, A3 valor de
// captaciones). La misma lógica está en Frontend/src/lib/money.js.
export function parseMoney(raw) {
  const text = String(raw ?? '').trim();
  if (!text) return null;
  const currency = /(u\$s|usd|us\$|d[oó]lar|u\$d|\bus\b)/i.test(text) ? 'USD'
    : /(\bars\b|\bpesos?\b|\$)/i.test(text) ? 'ARS' : 'USD';
  const tokens = text.match(/\d[\d.,]*/g) || [];
  if (!tokens.length) return null;
  const token = tokens[0].replace(/[.,]$/, '');
  let suspicious = false;
  let reason = '';
  let amount;
  if (/^\d{1,3}([.,]\d{3})+$/.test(token)) {
    amount = Number(token.replace(/[.,]/g, ''));
  } else if (/^\d+$/.test(token)) {
    amount = Number(token);
  } else {
    // Puntos o comas mal puestos: «63.0000», «100.0000», «1.00.000»
    amount = Number(token.replace(/[.,]/g, ''));
    suspicious = true;
    reason = `«${token}» tiene los puntos mal puestos`;
  }
  if (!suspicious && tokens.length > 1 && /[-–a]/i.test(text.slice(text.indexOf(tokens[0]) + tokens[0].length))) {
    reason = 'es un rango: se toma el primer valor';
  }
  if (!suspicious && currency === 'USD' && amount > 0 && amount < 1000) {
    suspicious = true;
    reason = `USD ${amount} parece incompleto (¿faltan los miles?)`;
  }
  if (!suspicious && currency === 'USD' && amount > 5000000) {
    suspicious = true;
    reason = `USD ${amount.toLocaleString('es-AR')} parece tener ceros de más`;
  }
  return { amount, currency, suspicious, reason };
}

export function formatMoney(amount, currency = 'USD') {
  if (amount == null || amount === '' || !Number.isFinite(Number(amount))) return '';
  return `${currency === 'ARS' ? '$' : 'USD'} ${Number(amount).toLocaleString('es-AR')}`;
}

// «Sup cubierta 61m² / Lote 350m²» -> { cubierta: 61, lote: 350 }
export function parseSurfaces(raw) {
  const text = String(raw || '');
  const num = (m) => (m ? Number(String(m[2]).replace(/\./g, '').replace(',', '.')) : null);
  return {
    cubierta: num(text.match(/(cub[a-záé.]*|cubierta)\s*:?\s*(\d+[\d.,]*)/i)),
    lote: num(text.match(/(lote|terreno)\s*:?\s*(\d+[\d.,]*)/i)),
  };
}
