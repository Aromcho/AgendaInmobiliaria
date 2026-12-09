// Montos escritos a mano -> número + moneda + aviso si parece mal escrito (A2 presupuesto, A3 valor).
// Misma lógica que Backend/src/utils/money.util.js.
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

// Monto guardado como número (nuevo) o, si no hay, el texto viejo interpretado
export function moneyOf(amount, currency, legacyText) {
  if (amount != null && amount !== '' && Number.isFinite(Number(amount))) {
    return { amount: Number(amount), currency: currency || 'USD', suspicious: false, reason: '', fromNumber: true };
  }
  const p = parseMoney(legacyText);
  return p ? { ...p, fromNumber: false } : null;
}
