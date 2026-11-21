import { useCallback, useEffect, useState } from 'react';
import { descargar, get, hoy, post } from '../api';
import { Cargando, Microsofto } from '../components/ui';
import { fmtFechaHora } from '../formato';
import { confirmar } from '../components/dialogos-api';

/** Local "yyyy-mm-dd_hhmm" stamp so every downloaded backup keeps its own file name. */
function marcaLocal() {
  const d = new Date();
  return `${hoy()}_${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
}

/** Bytes as a short human size (es-CO decimals). */
function fmtBytes(bytes) {
  if (bytes === null || bytes === undefined) return '—';
  const unidades = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < unidades.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v.toLocaleString('es-CO', { maximumFractionDigits: i === 0 ? 0 : 1 })} ${unidades[i]}`;
}

/** Uptime in days/hours/minutes. */
function fmtDuracion(segundos) {
  const d = Math.floor(segundos / 86400);
  const h = Math.floor((segundos % 86400) / 3600);
  const m = Math.floor((segundos % 3600) / 60);
  if (d > 0) return `${d} d ${h} h`;
  if (h > 0) return `${h} h ${m} min`;
  return `${m} min`;
}

/** Operator diagnostics from GET /api/sistema/estado (version, disk, backups, notices). */
function EstadoSistema({ estado, error, onActualizar }) {
  if (error) {
    return (
      <p className="texto-error" role="alert">
        No se pudo leer el estado del sistema: {error}{' '}
        <button type="button" className="btn-enlace" onClick={onActualizar}>Reintentar</button>
      </p>
    );
  }
  if (!estado) return <Cargando texto="Leyendo el estado del sistema…" />;
  const { disco, backups } = estado;
  return (
    <div>
      {estado.avisos.length > 0 && (
        <div className="alerta" role="status">
          <ul>{estado.avisos.map((a) => <li key={a}>{a}</li>)}</ul>
        </div>
      )}
      <dl className="estado-sistema">
        <div><dt>Versión</dt><dd>{estado.version}</dd></div>
        <div><dt>Encendido desde</dt><dd>{fmtFechaHora(estado.iniciadoEn)} ({fmtDuracion(estado.segundosEncendido)})</dd></div>
        <div><dt>Espacio libre en disco</dt><dd>{disco ? `${fmtBytes(disco.libreBytes)} de ${fmtBytes(disco.totalBytes)}` : 'No disponible'}</dd></div>
        <div><dt>Tamaño de la base de datos</dt><dd>{fmtBytes(estado.baseDatosBytes)}</dd></div>
        <div><dt>Último backup</dt><dd>{backups.ultimo ? fmtFechaHora(backups.ultimo.fecha) : 'Ninguno'}</dd></div>
        <div><dt>Backups guardados en el servidor</dt><dd>{backups.cantidad} ({fmtBytes(backups.bytes)})</dd></div>
        {estado.seguridad && (
          <>
            <div>
              <dt>Perfil de red</dt>
              <dd>{estado.seguridad.perfil === 'servidor' ? 'Servidor detrás de proxy (TRUST_PROXY configurado)' : 'Este equipo / red local (sin proxy)'}</dd>
            </div>
            <div>
              <dt>Clave de firma</dt>
              <dd>{estado.seguridad.claveFirma === 'generada' ? 'Generada por el servidor y guardada en la carpeta de datos' : 'Definida en la configuración (SECRETO_FIRMA)'}</dd>
            </div>
            <div>
              <dt>Orígenes externos permitidos (CORS)</dt>
              <dd>{estado.seguridad.origenesCors === 0 ? 'Ninguno (la aplicación se abre desde la misma dirección)' : estado.seguridad.origenesCors}</dd>
            </div>
          </>
        )}
      </dl>
      <button type="button" className="btn btn-borde" onClick={onActualizar}>Actualizar estado</button>
    </div>
  );
}

/** Restart steps shown after a database restore (it is applied when the service starts). */
function PasosReinicio() {
  return (
    <div className="texto-aviso" role="status">
      <p><strong>Falta un paso: reinicie el servicio para aplicar la restauración.</strong></p>
      <ol>
        <li>Pida a los demás usuarios que guarden su trabajo y cierren la aplicación.</li>
        <li>
          En este equipo: doble clic en <strong>Inventario - Detener</strong> y luego en{' '}
          <strong>Inventario - Iniciar</strong>. O en Docker Desktop: <em>Containers</em> → contenedor de la
          aplicación → botón <em>Restart</em>.
        </li>
        <li>
          En un servidor: <code>docker compose -f docker-compose.prod.yml restart api</code> (en la carpeta{' '}
          <code>api</code>).
        </li>
        <li>Vuelva a iniciar sesión. Antes de reemplazarla, la base actual se guarda como copia en la carpeta de backups del servidor.</li>
      </ol>
    </div>
  );
}

export default function Mantenimiento() {
  const [recurso, setRecurso] = useState('proveedores');
  const [csv, setCsv] = useState('nombre,telefono,correo,direccion\n');
  const [resultado, setResultado] = useState(null);
  const [errores, setErrores] = useState(null);
  // Backup section feedback: { tipo: 'ok' | 'error', texto } plus restart steps after a DB restore.
  const [msg, setMsg] = useState(null);
  const [reinicioPendiente, setReinicioPendiente] = useState(false);
  // Action in progress ('backup', 'uploads', 'restaurar', 'restaurar-uploads', 'importar') or null.
  const [ocupado, setOcupado] = useState(null);
  const [estado, setEstado] = useState(null);
  const [errorEstado, setErrorEstado] = useState(null);

  const cargarEstado = useCallback(async () => {
    setErrorEstado(null);
    try {
      setEstado(await get('/api/sistema/estado'));
    } catch (err) {
      setErrorEstado(err.message);
    }
  }, []);

  useEffect(() => {
    cargarEstado();
  }, [cargarEstado]);

  async function ejecutar(accion, fn) {
    setMsg(null);
    setOcupado(accion);
    try {
      await fn();
    } catch (err) {
      setMsg({ tipo: 'error', texto: err.message });
    } finally {
      setOcupado(null);
      cargarEstado();
    }
  }

  function descargarBackup() {
    return ejecutar('backup', async () => {
      await descargar('/api/backup', { nombreArchivo: `inventario-backup-${marcaLocal()}.db` });
      setMsg({ tipo: 'ok', texto: 'Backup descargado. Cópielo fuera de este equipo (USB o nube): contiene todos los datos, incluidos usuarios.' });
    });
  }

  function descargarUploads() {
    return ejecutar('uploads', async () => {
      await descargar('/api/backup/exportar-uploads', { metodo: 'POST' });
      setMsg({ tipo: 'ok', texto: 'Archivos (fotos y firmas) descargados en un .zip. Guárdelo junto al backup de la base.' });
    });
  }

  async function restaurar(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    const ok = await confirmar(
      `¿Restaurar la base de datos con "${file.name}"? Todos los datos actuales se reemplazarán por los del archivo `
      + 'cuando reinicie el servicio (la base actual queda guardada como copia).',
      { titulo: 'Restaurar backup', aceptar: 'Restaurar', peligro: true },
    );
    if (!ok) return;
    await ejecutar('restaurar', async () => {
      const fd = new FormData();
      fd.append('archivo', file);
      const r = await post('/api/backup/restaurar', fd);
      setMsg({ tipo: 'ok', texto: r?.mensaje || 'Backup validado.' });
      setReinicioPendiente(true);
    });
  }

  async function restaurarUploads(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    const ok = await confirmar(
      `¿Restaurar las imágenes y archivos subidos con "${file.name}"?`,
      { titulo: 'Restaurar uploads', aceptar: 'Restaurar', peligro: true },
    );
    if (!ok) return;
    await ejecutar('restaurar-uploads', async () => {
      const fd = new FormData();
      fd.append('archivo', file);
      const r = await post('/api/backup/restaurar-uploads', fd);
      setMsg({ tipo: 'ok', texto: r?.mensaje || 'Uploads restaurados.' });
    });
  }

  async function importar(e) {
    e.preventDefault();
    setErrores(null); setResultado(null);
    setOcupado('importar');
    try {
      const r = await post(`/api/importar/${recurso}`, csv);
      setResultado(r);
    } catch (err) {
      setErrores([err.message]);
    } finally {
      setOcupado(null);
    }
  }

  const hayAccion = ocupado !== null;

  return (
    <section>
      <div className="pagina-cabecera"><h2>Mantenimiento</h2></div>

      <h3>Estado del sistema</h3>
      <EstadoSistema estado={estado} error={errorEstado} onActualizar={cargarEstado} />

      <h3>Backup</h3>
      <p className="texto-aviso">
        Haga un backup al menos una vez por semana y antes de actualizar la aplicación. Descargue los dos
        archivos (base de datos y uploads) y guárdelos fuera de este equipo.
      </p>
      <div className="acciones" style={{ marginBottom: '1rem' }} aria-busy={hayAccion}>
        <button type="button" className="btn btn-primario" onClick={descargarBackup} disabled={hayAccion}>
          {ocupado === 'backup' ? 'Generando backup…' : 'Descargar backup (.db)'}
        </button>
        <button type="button" className="btn btn-primario" onClick={descargarUploads} disabled={hayAccion}>
          {ocupado === 'uploads' ? 'Comprimiendo archivos…' : 'Descargar uploads (.zip)'}
        </button>
        <label className={`btn btn-borde${hayAccion ? ' btn-deshabilitado' : ''}`} aria-disabled={hayAccion}>
          {ocupado === 'restaurar' ? 'Validando backup…' : 'Restaurar backup'}
          <input type="file" accept=".db,application/octet-stream" className="oculto-accesible"
            onChange={restaurar} disabled={hayAccion} />
        </label>
        <label className={`btn btn-borde${hayAccion ? ' btn-deshabilitado' : ''}`} aria-disabled={hayAccion}>
          {ocupado === 'restaurar-uploads' ? 'Restaurando archivos…' : 'Restaurar uploads (.zip)'}
          <input type="file" accept=".zip,application/zip" className="oculto-accesible"
            onChange={restaurarUploads} disabled={hayAccion} />
        </label>
      </div>
      <div aria-live="polite">
        {msg && (
          <p className={msg.tipo === 'error' ? 'texto-error' : 'texto-aviso'} role={msg.tipo === 'error' ? 'alert' : 'status'}>
            {msg.texto}
          </p>
        )}
        {reinicioPendiente && <PasosReinicio />}
      </div>

      <h3>Importar CSV</h3>
      <p className="texto-aviso">Recursos: proveedores, materiales, consumibles, epp. Primera fila = encabezados.</p>
      <form className="form" onSubmit={importar}>
        <div className="campo">
          <label htmlFor="mant-recurso">Recurso</label>
          <select id="mant-recurso" value={recurso} onChange={(e) => setRecurso(e.target.value)}>
            <option value="proveedores">Proveedores (nombre,telefono,correo,direccion)</option>
            <option value="materiales">Materiales (nombre,marca,unidad,descripcion)</option>
            <option value="consumibles">Consumibles (nombre,marca,unidad,descripcion)</option>
            <option value="epp">EPP (nombre,marca,descripcion)</option>
          </select>
        </div>
        <div className="campo">
          <label htmlFor="mant-csv">CSV</label>
          <textarea id="mant-csv" rows={8} value={csv} onChange={(e) => setCsv(e.target.value)} style={{ width: '100%', fontFamily: 'monospace' }} />
        </div>
        <Microsofto errores={errores} />
        <button type="submit" className="btn btn-primario" disabled={hayAccion}>
          {ocupado === 'importar' ? 'Importando…' : 'Importar'}
        </button>
      </form>
      {resultado && (
        <div className="texto-aviso" role="status">
          Creados: {resultado.creados}. Errores: {(resultado.errores || []).length}
          {(resultado.errores || []).length > 0 && (
            <ul>{resultado.errores.map((e, i) => <li key={i}>{e}</li>)}</ul>
          )}
        </div>
      )}
    </section>
  );
}
