import { Schema, model } from 'mongoose';

const clientSchema = new Schema(
  {
    agentId: { type: String, default: 'a1', index: true },
    // Guardado en paralelo al id para poder mostrar el encargado aunque el roster de
    // agentes cambie de ids con el tiempo (ver Frontend/src/lib/data.js: agentFallback)
    agentName: { type: String, default: '' },
    fecha: { type: String, default: '' },
    cliente: { type: String, required: true, index: true },
    telefono: { type: String, default: '' },
    email: { type: String, default: '' },
    busca: { type: String, default: '' },
    presupuesto: { type: String, default: '' },
    // A2: presupuesto como número + moneda (el texto viejo queda en «presupuesto» como respaldo)
    presupuestoMonto: { type: Number, default: null },
    presupuestoMoneda: { type: String, default: '' },
    // A2: el link que mandó el cliente (antes el campo se mostraba pero no existía y no se guardaba)
    linkCliente: { type: String, default: '' },
    // A2: búsqueda guardada; con ella se avisa cuando entra al CRM una propiedad que coincide
    busqueda: {
      operacion: { type: String, default: '' }, // Venta | Alquiler | Alquiler temporal
      tipos: { type: [String], default: [] },
      zonas: { type: [String], default: [] },
      dormitorios: { type: Number, default: null },
    },
    // El asesor sacó las sugerencias del CRM para este cliente (la búsqueda queda guardada igual)
    sinCoincidencias: { type: Boolean, default: false },
    // Coincidencias que el asesor ya vio: las que no están acá se marcan como nuevas en la tarjeta
    matchesSeenIds: { type: [String], default: [] },
    matchesSeenAt: { type: Date, default: null },
    // X2: persona del CRM de la que salió este cliente (si vino de una consulta)
    crmKey: { type: String, default: '', index: true },
    // Cada ítem soporta el texto suelto viejo (String) o el objeto nuevo
    // { text, propertyRef, propertyPreview, crmId, comment, visited } con la propiedad anclada
    ofreci: { type: [Schema.Types.Mixed], default: [] },
    color: { type: String, default: '' },
    emoji: { type: String, default: '' },
    createdBy: { type: String, default: '', index: true },
    createdByName: { type: String, default: '' },
  },
  { timestamps: true }
);

export default model('Client', clientSchema);
