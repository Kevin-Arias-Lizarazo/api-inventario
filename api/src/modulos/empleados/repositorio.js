// @ts-check
// Drizzle adapter for `empleados`. Paged listing uses the same whitelists as Java EmpleadoPersistenciaJpa.
import { and, asc, count, eq, ne, not, sql } from 'drizzle-orm';
import { empleados } from '#plataforma/db/esquema/index.js';
import { paginar } from '#plataforma/db/listados.js';
import { CAPTURA_NULA } from '#plataforma/sincronizacion/captura.js';

/** @typedef {import('./dominio.js').Empleado} Empleado */

/**
 * Schema introspection provided by main.js: `contratos` belongs to a module not ported yet.
 * @typedef {{
 *   existeTabla: (tabla: string) => boolean,
 *   existeColumna: (tabla: string, columna: string) => boolean,
 * }} Catalogo
 */

/** @param {typeof empleados.$inferSelect} f @returns {Empleado} */
const aDominio = (f) => ({
  id: f.id,
  codigo: f.codigo,
  nombre: f.nombre,
  documento: f.documento,
  cargo: f.cargo,
  telefono: f.telefono,
  correo: f.correo,
  direccion: f.direccion,
  fechaIngreso: f.fechaIngreso,
  hojaVida: f.hojaVida,
  fotoUrl: f.fotoUrl,
});

/** @param {import('./dominio.js').DatosEmpleado} d */
const aFila = (d) => ({
  codigo: d.codigo,
  nombre: d.nombre,
  documento: d.documento,
  cargo: d.cargo,
  telefono: d.telefono,
  correo: d.correo,
  direccion: d.direccion,
  fechaIngreso: d.fechaIngreso,
  hojaVida: d.hojaVida,
  fotoUrl: d.fotoUrl,
});

/**
 * Java porContratado: EXISTS a contract of this employee in state ACTIVO (voided ones excluded once C4 lands).
 * @param {Catalogo} catalogo
 * @returns {import('drizzle-orm').SQL}
 */
const existeContratoActivo = (catalogo) => {
  if (!catalogo.existeTabla('contratos')) return sql`0 = 1`;
  return catalogo.existeColumna('contratos', 'anulado_en')
    ? sql`EXISTS (SELECT 1 FROM contratos c WHERE c.empleado_id = ${empleados.id} AND c.estado = ${'ACTIVO'} AND c.anulado_en IS NULL)`
    : sql`EXISTS (SELECT 1 FROM contratos c WHERE c.empleado_id = ${empleados.id} AND c.estado = ${'ACTIVO'})`;
};

/**
 * @param {Catalogo} catalogo
 * @returns {import('#plataforma/db/listados.js').ConfigListado}
 */
const listado = (catalogo) => ({
  campos: {
    cargo: { columna: empleados.cargo, tipo: 'TEXTO_EXACTO' },
    contratados: {
      tipo: 'BOOLEANO',
      predicado: (valor) => {
        const existe = existeContratoActivo(catalogo);
        return valor.trim().toLowerCase() === 'true' ? existe : not(existe);
      },
    },
  },
  buscables: [empleados.codigo, empleados.nombre, empleados.documento, empleados.cargo, empleados.correo],
  ordenables: {
    id: empleados.id,
    codigo: empleados.codigo,
    nombre: empleados.nombre,
    documento: empleados.documento,
    cargo: empleados.cargo,
    fechaIngreso: empleados.fechaIngreso,
  },
  ordenPorDefecto: 'id',
  id: empleados.id,
});

/**
 * @param {import('#plataforma/db/conexion.js').Bd} bd
 * @param {Catalogo} catalogo
 * @param {import('#plataforma/sincronizacion/captura.js').PuertoCaptura} [captura]
 * @returns {import('./casos-de-uso.js').RepositorioEmpleados}
 */
export const crearRepositorioEmpleados = (bd, catalogo, captura = CAPTURA_NULA) => {
  const LISTADO = listado(catalogo);
  return {
    todos: () => bd.select().from(empleados).orderBy(asc(empleados.id)).all().map(aDominio),

    paginar: (c) =>
      paginar(c, LISTADO, {
        contar: (where) => bd.select({ n: count() }).from(empleados).where(where).get()?.n ?? 0,
        listar: (where, orderBy, limit, offset) =>
          bd.select().from(empleados).where(where).orderBy(...orderBy).limit(limit).offset(offset).all().map(aDominio),
      }),

    porId: (id) => {
      const f = bd.select().from(empleados).where(eq(empleados.id, id)).get();
      return f ? aDominio(f) : null;
    },

    // Java contarPorNombre: case-insensitive match, excluding the given id.
    existeNombre: (nombre, excluirId) =>
      !!bd.select({ id: empleados.id }).from(empleados)
        .where(and(sql`lower(${empleados.nombre}) = lower(${nombre})`, excluirId == null ? undefined : ne(empleados.id, excluirId)))
        .get(),

    insertar: (d) => {
      const f = bd.insert(empleados).values(aFila(d)).returning().get();
      captura.registrar({ tabla: 'empleados', op: 'alta', clave: { id: f.id }, fila: f });
      return aDominio(f);
    },

    actualizar: (id, d) => {
      const f = bd.update(empleados).set(aFila(d)).where(eq(empleados.id, id)).returning().get();
      captura.registrar({ tabla: 'empleados', op: 'cambio', clave: { id: f.id }, fila: f });
      return aDominio(f);
    },

    eliminar: (id) => {
      bd.delete(empleados).where(eq(empleados.id, id)).run();
      captura.registrar({ tabla: 'empleados', op: 'baja', clave: { id }, fila: null });
    },
  };
};
