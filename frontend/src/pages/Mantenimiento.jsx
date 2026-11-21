import { useState } from 'react';
import { descargar, hoy, post } from '../api';
import { Microsofto } from '../components/ui';
import { confirmar } from '../components/dialogos-api';

/** Local "yyyy-mm-dd_hhmm" stamp so every downloaded backup keeps its own file name. */
function marcaLocal() {
  const d = new Date();
  return `${hoy()}_${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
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

  async function ejecutar(accion, fn) {
    setMsg(null);
    setOcupado(accion);
    try {
      await fn();
    } catch (err) {
      setMsg({ tipo: 'error', texto: err.message });
    } finally {
      setOcupado(null);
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
