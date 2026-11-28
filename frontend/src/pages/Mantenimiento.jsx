import { useCallback, useEffect, useState } from 'react';
import { descargar, get, hoy, post } from '../api';
import { Cargando, Microsofto } from '../components/ui';
import { fmtFechaHora } from '../formato';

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

/** Restore status reported by GET /api/sistema/estado, when the server includes it. */
function EstadoRestauracion({ estado }) {
  if (!estado) return null;
  const ultima = estado.ultimaRestauracion;
  return (
    <>
      {estado.restauracionPendiente === true && (
        <p className="texto-aviso" role="status">
          Hay una restauración validada esperando: reinicie el servicio para aplicarla.
        </p>
      )}
      {ultima?.aplicada && (
        <p className="texto-aviso" role="status">La última restauración se aplicó correctamente.</p>
      )}
      {ultima && !ultima.aplicada && (
        <p className="texto-error" role="alert">
          La última restauración no se aplicó: {ultima.motivo || 'motivo desconocido'}. Revise el archivo y
          vuelva a intentarlo.
        </p>
      )}
    </>
  );
}

export default function Mantenimiento() {
  const [recurso, setRecurso] = useState('proveedores');
  const [csv, setCsv] = useState('nombre,telefono,correo,direccion\n');
  const [resultado, setResultado] = useState(null);
  const [errores, setErrores] = useState(null);
  // Backup section feedback: { tipo: 'ok' | 'error', texto }.
  const [msg, setMsg] = useState(null);
  // Action in progress ('backup', 'uploads', 'importar') or null.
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
      </div>
      <div aria-live="polite">
        {msg && (
          <p className={msg.tipo === 'error' ? 'texto-error' : 'texto-aviso'} role={msg.tipo === 'error' ? 'alert' : 'status'}>
            {msg.texto}
          </p>
        )}
      </div>

      <h3>Restaurar un backup</h3>
      <p className="texto-aviso">
        La restauración se hace con la aplicación detenida, copiando los archivos a mano; esta pantalla no
        sube archivos. Antes de restaurar, descargue un backup actual: la base que se reemplace queda
        guardada como copia en la carpeta de backups configurada.
      </p>
      <div aria-live="polite">
        <EstadoRestauracion estado={estado} />
      </div>
      <h4>Base de datos (.db)</h4>
      <ol>
        <li>Pida a los demás usuarios que guarden su trabajo y detenga el servicio.</li>
        <li>
          Copie el archivo descargado con el nombre <code>restaurar-pendiente.db</code> en la carpeta de
          datos configurada (la misma donde vive la base de datos actual).
        </li>
        <li>
          Vuelva a iniciar el servicio. La aplicación valida el archivo y lo aplica al arrancar; si no es
          una base de datos válida lo descarta y deja la actual intacta.
        </li>
      </ol>
      <h4>Imágenes y archivos (.zip)</h4>
      <ol>
        <li>Detenga el servicio.</li>
        <li>
          Extraiga el contenido del ZIP sobre la carpeta de uploads configurada, reemplazando los archivos
          existentes.
        </li>
        <li>Vuelva a iniciar el servicio.</li>
      </ol>
      <p className="texto-aviso">
        Para detener e iniciar use el mismo método con el que administra la aplicación: los accesos
        directos del equipo, Docker Desktop (contenedor → <em>Stop</em> / <em>Start</em>) o los comandos de
        Docker Compose del servidor.
      </p>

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
