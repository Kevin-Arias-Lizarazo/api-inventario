import { useRef, useState } from 'react';

// Shortest password the server accepts by default (PASSWORD_MIN); the server re-validates.
const CLAVE_MINIMA = 8;

export default function Instalacion() {
  const [token, setToken] = useState('');
  const [rootPassword, setRootPassword] = useState('');
  const [confirmar, setConfirmar] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [dbArchivo, setDbArchivo] = useState(null);
  const [uploadsArchivo, setUploadsArchivo] = useState(null);
  const [sobrescribir, setSobrescribir] = useState('');
  const [error, setError] = useState(null);
  // Field that caused the last error, so the message is shown next to it and focused.
  const [campoError, setCampoError] = useState(null);
  const refs = { token: useRef(null), clave: useRef(null), confirmar: useRef(null), sobrescribir: useRef(null) };
  const [resultado, setResultado] = useState(null);
  const [cargando, setCargando] = useState(false);

  const hayImportacion = !!dbArchivo || !!uploadsArchivo;

  function fallar(campo, mensaje) {
    setCampoError(campo);
    setError(mensaje);
    refs[campo]?.current?.focus();
  }

  async function completar(e) {
    e.preventDefault();
    setError(null);
    setCampoError(null);
    if (!token.trim()) {
      fallar('token', 'Escriba el token de instalación (vea abajo dónde encontrarlo)');
      return;
    }
    if (rootPassword.length < CLAVE_MINIMA) {
      fallar('clave', `La contraseña de root debe tener al menos ${CLAVE_MINIMA} caracteres`);
      return;
    }
    if (rootPassword !== confirmar) {
      fallar('confirmar', 'Las contraseñas no coinciden');
      return;
    }
    if (hayImportacion && sobrescribir !== 'SOBRESCRIBIR') {
      fallar('sobrescribir', 'Para importar una base o uploads debe escribir SOBRESCRIBIR');
      return;
    }
    setCargando(true);
    try {
      const fd = new FormData();
      fd.append('tokenInstalacion', token.trim());
      fd.append('rootPassword', rootPassword);
      if (adminPassword) fd.append('adminPassword', adminPassword);
      if (dbArchivo) fd.append('db', dbArchivo);
      if (uploadsArchivo) fd.append('uploads', uploadsArchivo);
      const res = await fetch('/api/instalacion/completar', { method: 'POST', body: fd });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        const mensaje = d.mensaje || 'No se pudo completar la instalación';
        if (res.status === 403) {
          fallar('token', `${mensaje}. Copie el token más reciente: cambia cada vez que el servidor se reinicia.`);
        } else if (/contraseña de root/i.test(mensaje)) {
          fallar('clave', mensaje);
        } else {
          setError(mensaje);
        }
        return;
      }
      setResultado(d);
    } catch {
      setError('No se pudo conectar con el servidor. Verifique que la aplicación esté encendida e intente de nuevo.');
    } finally {
      setCargando(false);
    }
  }

  const errorDe = (campo) => (campoError === campo && error ? (
    <p id={`inst-error-${campo}`} className="texto-error" role="alert">{error}</p>
  ) : null);
  const invalido = (campo) => (campoError === campo
    ? { 'aria-invalid': true, 'aria-describedby': `inst-error-${campo}` }
    : {});

  if (resultado) {
    return (
      <div className="login-pantalla">
        <div className="login-tarjeta">
          <h1 className="login-titulo">Instalación completada</h1>
          <p className="texto-aviso">
            Usuario raíz: <strong>{resultado.usuario?.username}</strong>
          </p>
          {resultado.adminPasswordTemporal && (
            <div className="campo">
              <label>Contraseña temporal del admin</label>
              <textarea readOnly value={resultado.adminPasswordTemporal} rows={1}
                style={{ width: '100%', fontFamily: 'monospace' }} />
              <p className="texto-aviso" role="alert">
                Guárdela ahora: se genera automáticamente y solo se muestra una vez.
              </p>
            </div>
          )}
          <div className="campo">
            <label>Secreto de recuperación</label>
            <textarea readOnly value={resultado.secretoRecuperacion || ''} rows={2}
              style={{ width: '100%', fontFamily: 'monospace' }} />
          </div>
          <p className="texto-aviso" role="alert">
            Guarde este secreto en un lugar seguro. Solo sirve para restablecer la contraseña del
            administrador desde la pantalla de inicio de sesión.
          </p>
          <button type="button" className="btn btn-primario" style={{ width: '100%' }}
            onClick={() => window.location.reload()}>
            Continuar al inicio de sesión
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="login-pantalla">
      <div className="login-tarjeta">
        <h1 className="login-titulo">Instalación inicial</h1>
        <p className="texto-aviso">
          Cree el usuario raíz y opcionalmente importe una base de datos o archivos existentes.
        </p>
        <form className="form" onSubmit={completar}>
          <div className="campo">
            <label htmlFor="inst-token">Token de instalación</label>
            <input id="inst-token" ref={refs.token} type="text" value={token} spellCheck={false} autoComplete="off"
              autoFocus aria-describedby="inst-token-ayuda" {...invalido('token')}
              onChange={(e) => setToken(e.target.value)} required />
            {errorDe('token')}
            <details id="inst-token-ayuda" className="texto-aviso">
              <summary>¿Dónde encuentro el token?</summary>
              <p>
                El servidor lo genera al arrancar mientras la instalación está pendiente, lo guarda en el
                archivo <code>/data/install-token</code> y lo escribe en su registro (log) con el texto{' '}
                <code>Install token:</code>. Si el servidor se reinicia, el token cambia: use el más reciente.
              </p>
              <ul>
                <li>
                  <strong>Docker Desktop (sin comandos):</strong> abra Docker Desktop, entre a{' '}
                  <em>Containers</em>, haga clic en el contenedor <code>api</code> y abra la pestaña{' '}
                  <em>Logs</em>; busque <code>Install token</code>.
                </li>
                <li>
                  <strong>PowerShell o terminal</strong>, en la carpeta <code>api</code> del programa:
                  <br />
                  <code>docker compose -f docker-compose.prod.yml exec api cat /data/install-token</code>
                </li>
                <li>
                  <strong>Windows:</strong> el script <code>scripts\Instalar-Api.ps1</code> lo muestra al terminar.
                </li>
              </ul>
            </details>
          </div>
          <div className="campo">
            <label htmlFor="inst-clave">Contraseña de root (mínimo 8 caracteres)</label>
            <input id="inst-clave" ref={refs.clave} type="password" value={rootPassword} {...invalido('clave')}
              onChange={(e) => setRootPassword(e.target.value)} autoComplete="new-password" required />
            {errorDe('clave')}
          </div>
          <div className="campo">
            <label htmlFor="inst-confirmar">Confirmar contraseña</label>
            <input id="inst-confirmar" ref={refs.confirmar} type="password" value={confirmar} {...invalido('confirmar')}
              onChange={(e) => setConfirmar(e.target.value)} autoComplete="new-password" required />
            {errorDe('confirmar')}
          </div>
          <div className="campo">
            <label htmlFor="inst-admin">Contraseña del admin (opcional; si se deja vacío se genera una automática)</label>
            <input id="inst-admin" type="password" value={adminPassword}
              onChange={(e) => setAdminPassword(e.target.value)} autoComplete="new-password" />
          </div>

          <h3 style={{ margin: '1rem 0 .5rem' }}>Importar datos (opcional)</h3>
          <div className="campo">
            <label htmlFor="inst-db">Base de datos SQLite existente (.db)</label>
            <input id="inst-db" type="file" accept=".db,application/octet-stream"
              onChange={(e) => setDbArchivo(e.target.files?.[0] || null)} />
          </div>
          <div className="campo">
            <label htmlFor="inst-uploads">Carpeta de uploads comprimida (.zip)</label>
            <input id="inst-uploads" type="file" accept=".zip,application/zip"
              onChange={(e) => setUploadsArchivo(e.target.files?.[0] || null)} />
          </div>
          {hayImportacion && (
            <div className="campo">
              <label htmlFor="inst-sobrescribir">
                Esto reemplazará la base de datos y/o los uploads actuales. Escriba{' '}
                <strong>SOBRESCRIBIR</strong>:
              </label>
              <input id="inst-sobrescribir" ref={refs.sobrescribir} value={sobrescribir} {...invalido('sobrescribir')}
                onChange={(e) => setSobrescribir(e.target.value)} />
              {errorDe('sobrescribir')}
            </div>
          )}

          {error && !campoError && <p className="texto-error" role="alert">{error}</p>}
          <button type="submit" className="btn btn-primario" style={{ width: '100%' }} disabled={cargando}>
            {cargando ? 'Instalando…' : 'Completar instalación'}
          </button>
        </form>
      </div>
    </div>
  );
}