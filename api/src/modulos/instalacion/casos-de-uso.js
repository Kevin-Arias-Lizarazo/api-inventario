// @ts-check
// First-run installation (fixes S2 with the single-use token, C3). Port of Java InstalacionAplicacion.
import { invalido, prohibido } from '#nucleo/errores.js';
import { cumpleMinimo, validarLongitudMaxima } from '#nucleo/contrasenas.js';
import { aRespuesta, generarClaveTemporal } from './dominio.js';

/**
 * @typedef {{
 *   id: number, username: string, passwordHash: string, nombre: string | null, nivel: string | null,
 *   activo: boolean | null, fechaCreacion: string | null, ultimoAcceso: string | null,
 *   fechaBloqueo: string | null, motivoBloqueo: string | null,
 * }} Usuario
 */

/**
 * @typedef {{
 *   usuarios: {
 *     porUsername: (u: string) => Usuario | null,
 *     insertar: (u: Omit<Usuario, 'id'>) => Usuario,
 *     actualizar: (u: Usuario) => Usuario,
 *     existeConNivel: (nivel: string) => boolean,
 *     usuarioRaizId: () => number | null,
 *     fijarUsuarioRaiz: (id: number) => void,
 *   },
 *   hashear: (t: string) => Promise<string>,
 *   enteroHasta: (max: number) => number,
 *   secreto: { generar: () => Promise<string>, desdeEntorno: boolean },
 *   token: { valido: (t: string | null | undefined) => boolean, consumir: () => Promise<void> },
 *   restaurarBd: ((rutaArchivo: string, ctx: import('../../nucleo/puertos.js').ContextoAuditoria) => Promise<void>) | null,
 *   extraerUploads: (rutaZip: string) => Promise<void>,
 *   revocarTodasLasSesiones: () => void,
 *   ahoraLocal: () => string,
 *   transaccion: import('../../nucleo/puertos.js').Transaccion,
 *   auditor: import('../../nucleo/puertos.js').Auditor,
 *   passwordMin: number,
 * }} Puertos
 */

/** @param {Puertos} p */
export const crearCasosInstalacion = (p) => {
  const pendiente = () => p.usuarios.usuarioRaizId() == null;
  let enCurso = false;

  const verificarPendiente = () => {
    if (!pendiente()) throw invalido('La instalación ya fue completada');
  };

  /**
   * Header check run before the upload is read: the install must be pending and, when the client
   * sends the token in X-Install-Token (the SPA always does), it must be the current one.
   * Clients that only send the form field keep working (the token is then checked after the body).
   * @param {string | null} tokenCabecera
   */
  const verificarAntesDelCuerpo = (tokenCabecera) => {
    verificarPendiente();
    if (tokenCabecera !== null && !p.token.valido(tokenCabecera)) throw prohibido('Token de instalación inválido');
  };

  return {
    pendiente,
    verificarPendiente,
    verificarAntesDelCuerpo,

    /**
     * @param {{
     *   rootPassword?: string | null,
     *   adminPassword?: string | null,
     *   tokenInstalacion?: string | null,
     *   db?: string | null,
     *   uploads?: string | null,
     * }} cmd db/uploads are temp file paths of the uploaded files
     * @param {import('../../nucleo/puertos.js').ContextoAuditoria} ctx
     */
    async completar(cmd, ctx) {
      verificarPendiente();
      if (!p.token.valido(cmd.tokenInstalacion)) throw prohibido('Token de instalación inválido');
      if (enCurso) throw invalido('La instalación ya está en curso');
      enCurso = true;
      try {
        const min = p.passwordMin;
        if (!cumpleMinimo(cmd.rootPassword, min)) throw invalido(`La contraseña de root debe tener al menos ${min} caracteres`);
        validarLongitudMaxima(cmd.rootPassword);
        const adminIndicada = cmd.adminPassword != null && cmd.adminPassword.trim() !== '';
        if (adminIndicada && !cumpleMinimo(cmd.adminPassword, min)) {
          throw invalido(`La contraseña del admin debe tener al menos ${min} caracteres`);
        }
        validarLongitudMaxima(cmd.adminPassword);

        if (cmd.db) {
          if (!p.restaurarBd) throw invalido('La restauración durante la instalación aún no está disponible');
          await p.restaurarBd(cmd.db, ctx);
        }
        if (cmd.uploads) await p.extraerUploads(cmd.uploads);

        const hashRoot = await p.hashear(/** @type {string} */ (cmd.rootPassword));
        const necesitaAdmin = !p.usuarios.existeConNivel('ADMIN');
        const claveAdmin = adminIndicada ? /** @type {string} */ (cmd.adminPassword) : generarClaveTemporal(p.enteroHasta);
        const hashAdmin = necesitaAdmin ? await p.hashear(claveAdmin) : null;
        const secretoRecuperacion = p.secreto.desdeEntorno ? null : await p.secreto.generar();

        const root = p.transaccion(() => {
          const existente = p.usuarios.porUsername('root');
          const r = existente
            ? p.usuarios.actualizar({ ...existente, passwordHash: hashRoot, activo: true, nivel: 'ROOT' })
            : p.usuarios.insertar({
              username: 'root', nombre: 'Root', passwordHash: hashRoot, activo: true, nivel: 'ROOT',
              fechaCreacion: p.ahoraLocal(), ultimoAcceso: null, fechaBloqueo: null, motivoBloqueo: null,
            });
          p.usuarios.fijarUsuarioRaiz(r.id);
          if (hashAdmin) {
            const a = p.usuarios.insertar({
              username: 'admin', nombre: 'Administrador', passwordHash: hashAdmin, activo: true, nivel: 'ADMIN',
              fechaCreacion: p.ahoraLocal(), ultimoAcceso: null, fechaBloqueo: null, motivoBloqueo: null,
            });
            p.auditor.registrar(ctx, { accion: 'usuarios.crear', entidad: { tipo: 'usuarios', id: a.id }, despues: aRespuesta(a) });
          }
          p.auditor.registrar(
            { ...ctx, actor: { usuarioId: r.id, username: 'root', nivel: 'ROOT', sesionId: null } },
            { accion: 'instalacion.completar', entidad: { tipo: 'usuarios', id: r.id }, motivo: `Instalación completada. Root: ${r.username}` },
          );
          return r;
        });
        await p.token.consumir();
        if (cmd.db) p.revocarTodasLasSesiones();
        return {
          usuario: aRespuesta(root),
          secretoRecuperacion,
          // Returned ONCE, only when generated; never logged.
          adminPasswordTemporal: hashAdmin && !adminIndicada ? claveAdmin : null,
        };
      } finally {
        enCurso = false;
      }
    },
  };
};

/** @typedef {ReturnType<typeof crearCasosInstalacion>} CasosInstalacion */
