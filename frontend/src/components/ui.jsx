export function Badge({ tipo, children }) {
  return <span className={`badge badge-${tipo || 'neutro'}`}>{children}</span>;
}

export function Cargando({ texto = 'Cargando…' }) {
  return (
    <p className="vacio cargando" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      {texto}
    </p>
  );
}

/**
 * Data table. A column becomes sortable when it declares `orden` (the backend sort field)
 * and the table receives `onOrdenar`; `orden`/`dir` mark the active column.
 * Optional `claveFila(fila, i)` gives the row key when `id` is not unique (mixed sources), and
 * `atributosFila(fila)` adds attributes such as `title` to the row.
 */
export function Tabla({ columnas, filas, vacio, orden, dir, onOrdenar, claveFila, atributosFila }) {
  if (filas.length === 0) {
    return <p className="vacio">{vacio || 'No hay registros todavía.'}</p>;
  }
  return (
    <div className="tabla-envoltura">
      <table className="tabla">
        <thead>
          <tr>
            {columnas.map((c) => {
              const ordenable = c.orden && onOrdenar;
              const activo = ordenable && orden === c.orden;
              return (
                <th
                  key={c.clave || c.titulo}
                  aria-sort={activo ? (dir === 'desc' ? 'descending' : 'ascending') : undefined}
                >
                  {ordenable ? (
                    <button type="button" className="th-orden" onClick={() => onOrdenar(c.orden)}>
                      {c.titulo}
                      <span className="th-flecha" aria-hidden="true">
                        {activo ? (dir === 'desc' ? '▼' : '▲') : '↕'}
                      </span>
                    </button>
                  ) : (
                    c.titulo
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {filas.map((fila, i) => (
            <tr key={claveFila ? claveFila(fila, i) : (fila.id ?? i)} {...(atributosFila ? atributosFila(fila) : {})}>
              {columnas.map((c) => (
                <td key={c.clave || c.titulo} data-label={typeof c.titulo === 'string' ? c.titulo : undefined}>
                  {c.render ? c.render(fila, i) : fila[c.clave]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function MiniImagen({ url, alt, alto }) {
  if (!url) return <span className="sin-dato">&mdash;</span>;
  return (
    <a href={url} target="_blank" rel="noreferrer" title="Ampliar">
      <img src={url} alt={alt || 'imagen'} className="mini-imagen" style={{ height: alto || 34 }} />
    </a>
  );
}

export function Microsofto({ errores }) {
  if (!errores) return null;
  return (
    <div className="alerta" role="alert" aria-live="polite">
      <ul>
        {errores.map((e, i) => (
          <li key={i}>{e}</li>
        ))}
      </ul>
    </div>
  );
}

export function Paginacion({ pagina, total, totalPaginas, tamano, onPagina, onTamano }) {
  if (total === 0) return null;
  return (
    <nav className="paginacion" aria-label="Paginación">
      <button
        type="button"
        className="btn btn-borde"
        disabled={pagina <= 0}
        onClick={() => onPagina(pagina - 1)}
      >
        ‹ Anterior
      </button>
      <span aria-live="polite">
        Página {pagina + 1} de {totalPaginas} ({total} registros)
      </span>
      <button
        type="button"
        className="btn btn-borde"
        disabled={pagina + 1 >= totalPaginas}
        onClick={() => onPagina(pagina + 1)}
      >
        Siguiente ›
      </button>
      <select
        value={tamano}
        aria-label="Registros por página"
        onChange={(e) => onTamano(Number(e.target.value))}
      >
        {[15, 30, 50, 100].map((n) => (
          <option key={n} value={n}>
            {n} por página
          </option>
        ))}
      </select>
    </nav>
  );
}

export function FilterBar({ campos, filtros = {}, onCambio, onLimpiar }) {
  return (
    <div className="minuta-filtros">
      {campos.map((campo) => {
        const valor = filtros[campo.clave] ?? '';
        const cambiar = (e) => onCambio({ ...filtros, [campo.clave]: e.target.value });
        if (campo.tipo === 'search') {
          return (
            <input
              key={campo.clave}
              type="search"
              placeholder={campo.etiqueta}
              aria-label={campo.etiqueta}
              value={valor}
              onChange={cambiar}
            />
          );
        }
        if (campo.tipo === 'date') {
          return (
            <input
              key={campo.clave}
              type="date"
              value={valor}
              title={campo.etiqueta}
              aria-label={campo.etiqueta}
              onChange={cambiar}
            />
          );
        }
        if (campo.tipo === 'select' || campo.tipo === 'orden') {
          return (
            <select key={campo.clave} value={valor} title={campo.etiqueta} aria-label={campo.etiqueta} onChange={cambiar}>
              {(campo.opciones || []).map((op) => (
                <option key={op.valor} value={op.valor}>
                  {op.etiqueta}
                </option>
              ))}
            </select>
          );
        }
        return null;
      })}
      <button type="button" className="btn btn-borde" onClick={onLimpiar}>
        Limpiar
      </button>
    </div>
  );
}
