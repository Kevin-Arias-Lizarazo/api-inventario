// @ts-check
// Audit trail queries (ADMIN). Reading the audit trail is itself audited (sensitive read).
import { normalizarFecha, aNombreLegado } from './dominio.js';
import { paginaSegura, tamanoSeguro } from '#nucleo/paginacion.js';

/** @typedef {import('./dominio.js').EventoVista} EventoVista */

/**
 * @typedef {{
 *   repo: {
 *     paginar: (f: import('./dominio.js').FiltrosAuditoria, pagina: number, tamano: number) => import('../../nucleo/paginacion.js').Pagina<EventoVista>,
 *     dias: () => string[],
 *     historia: (tipo: string, id: string) => EventoVista[],
 *     todos: (desdeSeq: number, limite: number) => EventoVista[],
 *   },
 *   verificarCadena: () => { valida: boolean, total: number, primerRoto: number | null, ultimoHash: string },
 *   transaccion: import('../../nucleo/puertos.js').Transaccion,
 *   auditor: import('../../nucleo/puertos.js').Auditor,
 * }} Puertos
 */

/** @param {Puertos} p */
export const crearCasosAuditoria = (p) => {
  /** @param {import('../../nucleo/puertos.js').ContextoAuditoria} ctx @param {string} accion @param {string | null} motivo */
  const auditarLectura = (ctx, accion, motivo) => p.transaccion(() => p.auditor.registrar(ctx, { accion, motivo }));

  return {
    /**
     * @param {{ fecha?: string, usuario?: string, accion?: string, resultado?: string, pagina?: number, tamano?: number }} q
     */
    consultar(q) {
      const fecha = normalizarFecha(q.fecha);
      if (q.fecha && q.fecha.trim() !== '' && !fecha) {
        return { contenido: [], pagina: paginaSegura(q.pagina), tamano: tamanoSeguro(q.tamano, 30), total: 0, totalPaginas: 0 };
      }
      return p.repo.paginar(
        { fecha, usuario: q.usuario?.trim() || null, accion: q.accion?.trim() || null, resultado: q.resultado?.trim() || null },
        paginaSegura(q.pagina),
        tamanoSeguro(q.tamano, 30),
      );
    },

    /** Same naming as the Java log files (dd_MM_yyyy), sorted as strings. */
    fechas: () => [...new Set(p.repo.dias().map(aNombreLegado))].sort(),

    /** @param {string} tipo @param {string} id */
    historia: (tipo, id) => p.repo.historia(tipo, id),

    /** @param {import('../../nucleo/puertos.js').ContextoAuditoria} ctx */
    verificar(ctx) {
      const r = p.verificarCadena();
      auditarLectura(ctx, 'auditoria.verificar', r.valida ? `Cadena válida (${r.total} eventos)` : `Cadena rota en seq ${r.primerRoto}`);
      return r;
    },

    /**
     * Full export as JSONL with a hash manifest.
     * @param {import('../../nucleo/puertos.js').ContextoAuditoria} ctx
     */
    exportar(ctx) {
      auditarLectura(ctx, 'auditoria.exportar', null);
      /** @type {string[]} */
      const lineas = [];
      let desde = 0;
      for (;;) {
        const lote = p.repo.todos(desde, 1000);
        if (lote.length === 0) break;
        for (const e of lote) lineas.push(JSON.stringify(e));
        desde = lote[lote.length - 1].seq;
      }
      const v = p.verificarCadena();
      lineas.push(JSON.stringify({ manifiesto: { total: v.total, ultimoHash: v.ultimoHash, valida: v.valida, primerRoto: v.primerRoto } }));
      return lineas.join('\n') + '\n';
    },
  };
};

/** @typedef {ReturnType<typeof crearCasosAuditoria>} CasosAuditoria */
