import { useEffect, useState } from 'react';
import { get } from '../api';
import { Paginacion, Tabla } from '../components/ui';
import { useListaPaginada } from '../hooks';
import { fmtFechaHora } from '../formato';

export default function Auditoria() {
  const filtrosIniciales = { fecha: '', usuario: '', accion: '' };
  const {
    lista: eventos,
    pagina,
    tamano,
    total,
    totalPaginas,
    filtros,
    setFiltros,
    setPagina,
    setTamano,
  } = useListaPaginada('auditoria', '/api/auditoria', 30, filtrosIniciales);
  const [fechas, setFechas] = useState([]);

  useEffect(() => {
    get('/api/auditoria/fechas').then(setFechas).catch(() => {});
  }, []);

  return (
    <section>
      <div className="pagina-cabecera"><h2>Auditoría</h2></div>
      <div className="fila-form" style={{ marginBottom: '1rem' }}>
        <div className="campo">
          <label htmlFor="au-fecha">Fecha</label>
          <select
            id="au-fecha"
            value={filtros.fecha || ''}
            onChange={(e) => setFiltros({ ...filtros, fecha: e.target.value })}
          >
            <option value="">Todas</option>
            {fechas.map((f) => (
              <option key={f} value={f}>{f}</option>
            ))}
          </select>
        </div>
        <div className="campo">
          <label htmlFor="au-usuario">Usuario</label>
          <input
            id="au-usuario"
            value={filtros.usuario || ''}
            onChange={(e) => setFiltros({ ...filtros, usuario: e.target.value })}
          />
        </div>
        <div className="campo">
          <label htmlFor="au-accion">Acción</label>
          <input
            id="au-accion"
            value={filtros.accion || ''}
            onChange={(e) => setFiltros({ ...filtros, accion: e.target.value })}
          />
        </div>
      </div>
      <Tabla
        vacio="No hay eventos de auditoría"
        columnas={[
          { titulo: 'Fecha', render: (e) => fmtFechaHora(e.fecha) },
          { titulo: 'Usuario', clave: 'usuario' },
          { titulo: 'Rol', clave: 'rol' },
          { titulo: 'Método', clave: 'metodo' },
          { titulo: 'Ruta', clave: 'ruta' },
          { titulo: 'Acción', clave: 'accion' },
          { titulo: 'Resultado', render: (e) => (e.resultado === 'OK' ? 'OK' : e.resultado) },
          { titulo: 'ms', clave: 'duracionMs' },
          { titulo: 'Detalle', clave: 'detalle' },
        ]}
        filas={eventos}
      />
      <Paginacion
        pagina={pagina}
        total={total}
        totalPaginas={totalPaginas}
        tamano={tamano}
        onPagina={setPagina}
        onTamano={setTamano}
      />
    </section>
  );
}