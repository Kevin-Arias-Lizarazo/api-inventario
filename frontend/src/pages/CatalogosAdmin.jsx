import { useMemo, useState } from 'react';
import { useLista } from '../hooks';
import { post, put, del } from '../api';
import Modal from '../components/Modal';
import { Tabla, Microsofto, Cargando } from '../components/ui';
import { confirmar, avisar } from '../components/dialogos-api';
import { centavosAPesosTexto, fmtMoneda, pesosACentavos } from '../formato';

const TIPOS_CATEGORIA = ['LABORAL', 'PRESTACION_SERVICIOS', 'APRENDIZAJE'];
const PRESTACION_CATEGORIA = ['PRESTACION', 'SEGURIDAD_SOCIAL', 'PARAFISCAL'];
const PRESTACION_TIPO = ['LABORAL', 'PRESTACION_SERVICIOS', 'APRENDIZAJE'];
const QUIEN_PAGA = ['EMPLEADOR', 'TRABAJADOR', 'CONTRATISTA'];

const PESTANAS = [
  { id: 'tipos', titulo: 'Tipos de contrato' },
  { id: 'prestaciones', titulo: 'Prestaciones' },
  { id: 'parametros', titulo: 'Parámetros legales' },
  { id: 'matriz', titulo: 'Matriz de prestaciones' },
  { id: 'categorias-gasto', titulo: 'Categorías de gasto' },
];

/** Converts an empty string / null into null, otherwise a number. */
function numO(valor) {
  return valor === '' || valor === null || valor === undefined ? null : Number(valor);
}

function CrudTab({ recurso, url, titulo, vacio, columnas, inicial, alEditar, alEnviar, confirmarEliminar, formulario }) {
  const { lista, cargando, error, recargar } = useLista(recurso, url);
  const [abierto, setAbierto] = useState(false);
  const [editando, setEditando] = useState(null);
  const [form, setForm] = useState(inicial);
  const [errores, setErrores] = useState(null);

  function abrirNuevo() {
    setEditando(null);
    setForm(inicial());
    setErrores(null);
    setAbierto(true);
  }

  function abrirEdicion(item) {
    setEditando(item);
    setForm(alEditar(item));
    setErrores(null);
    setAbierto(true);
  }

  async function guardar(e) {
    e.preventDefault();
    setErrores(null);
    try {
      if (editando) {
        await put(`${url}/${editando.id}`, alEnviar(form));
      } else {
        await post(url, alEnviar(form));
      }
      setAbierto(false);
      await recargar();
    } catch (err) {
      setErrores([err.message]);
    }
  }

  async function eliminar(item) {
    const mensaje = confirmarEliminar ? confirmarEliminar(item) : `¿Eliminar el registro?`;
    if (!await confirmar(mensaje)) return;
    try {
      await del(`${url}/${item.id}`);
      await recargar();
    } catch (err) {
      avisar(err.message);
    }
  }

  const columnasConAcciones = [...columnas, columnaAcciones(abrirEdicion, eliminar)];

  return (
    <div>
      <div className="pagina-cabecera">
        <h3>{titulo}</h3>
        <button type="button" className="btn btn-primario" onClick={abrirNuevo}>
          + Nuevo
        </button>
      </div>
      {cargando && <Cargando />}
      {!cargando && error && <p className="texto-error">{error}</p>}
      {!cargando && !error && <Tabla columnas={columnasConAcciones} filas={lista} vacio={vacio} />}

      <Modal titulo={editando ? `Editar ${titulo.toLowerCase()}` : `Nuevo ${titulo.toLowerCase()}`} abierto={abierto} onCerrar={() => setAbierto(false)}>
        <form className="form" onSubmit={guardar}>
          {formulario({ form, setForm, editando })}
          <Microsofto errores={errores} />
          <div className="form-acciones">
            <button type="button" className="btn btn-borde" onClick={() => setAbierto(false)}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-primario">
              {editando ? 'Guardar cambios' : 'Crear'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

function columnaAcciones(abrirEdicion, eliminar) {
  return {
    clave: 'acciones',
    titulo: '',
    render: (item) => (
      <div className="acciones">
        <button type="button" className="btn btn-borde" onClick={() => abrirEdicion(item)}>
          Editar
        </button>
        <button type="button" className="btn btn-peligro" onClick={() => eliminar(item)}>
          Eliminar
        </button>
      </div>
    ),
  };
}

function CampoTextarea({ form, setForm, campo, etiqueta }) {
  return (
    <div className="campo">
      <label>{etiqueta}</label>
      <textarea
        rows="2"
        value={form[campo] || ''}
        onChange={(e) => setForm({ ...form, [campo]: e.target.value })}
      />
    </div>
  );
}

function CampoTexto({ form, setForm, campo, etiqueta, requerido = false }) {
  return (
    <div className="campo">
      <label>{etiqueta}{requerido ? ' *' : ''}</label>
      <input
        type="text"
        value={form[campo] || ''}
        onChange={(e) => setForm({ ...form, [campo]: e.target.value })}
        required={requerido}
      />
    </div>
  );
}

function CampoSelect({ form, setForm, campo, etiqueta, opciones, permitirVacio = true }) {
  return (
    <div className="campo">
      <label>{etiqueta}</label>
      <select value={form[campo] || ''} onChange={(e) => setForm({ ...form, [campo]: e.target.value })}>
        {permitirVacio && <option value="">—</option>}
        {opciones.map((op) => (
          <option key={op} value={op}>
            {op}
          </option>
        ))}
      </select>
    </div>
  );
}

function CampoNumero({ form, setForm, campo, etiqueta, paso = 'any', min = '0', requerido = false }) {
  return (
    <div className="campo">
      <label>{etiqueta}{requerido ? ' *' : ''}</label>
      <input
        type="number"
        step={paso}
        min={min}
        value={form[campo] === null || form[campo] === undefined ? '' : form[campo]}
        onChange={(e) => setForm({ ...form, [campo]: e.target.value })}
        required={requerido}
      />
    </div>
  );
}

function CampoCheck({ form, setForm, campo, etiqueta }) {
  return (
    <div className="campo">
      <label>{etiqueta}</label>
      <input type="checkbox" checked={!!form[campo]} onChange={(e) => setForm({ ...form, [campo]: e.target.checked })} />
    </div>
  );
}

function TabTipos() {
  const columnas = [
    { clave: 'nombre', titulo: 'Nombre' },
    { clave: 'descripcion', titulo: 'Descripción' },
    { clave: 'codigo', titulo: 'Código' },
    { clave: 'categoria', titulo: 'Categoría' },
    { clave: 'activo', titulo: 'Activo' },
  ];
  return (
    <CrudTab
      recurso="tipos-contrato"
      url="/api/tipos-contrato"
      titulo="Tipos de contrato"
      vacio="No hay tipos de contrato."
      columnas={columnas}
      inicial={() => ({ nombre: '', descripcion: '', codigo: '', categoria: '', activo: true })}
      alEditar={(item) => ({ nombre: item.nombre, descripcion: item.descripcion || '', codigo: item.codigo || '', categoria: item.categoria || '', activo: !!item.activo })}
      alEnviar={(form) => ({ ...form, activo: !!form.activo })}
      confirmarEliminar={(item) => `¿Eliminar el tipo de contrato "${item.nombre}"?`}
      formulario={({ form, setForm }) => (
        <>
          <CampoTexto form={form} setForm={setForm} campo="nombre" etiqueta="Nombre" requerido />
          <CampoTextarea form={form} setForm={setForm} campo="descripcion" etiqueta="Descripción" />
          <CampoTexto form={form} setForm={setForm} campo="codigo" etiqueta="Código" />
          <CampoSelect form={form} setForm={setForm} campo="categoria" etiqueta="Categoría" opciones={TIPOS_CATEGORIA} />
          <CampoCheck form={form} setForm={setForm} campo="activo" etiqueta="Activo" />
        </>
      )}
    />
  );
}

function TabPrestaciones() {
  const columnas = [
    { clave: 'nombre', titulo: 'Nombre' },
    { clave: 'tipo', titulo: 'Tipo' },
    { clave: 'codigo', titulo: 'Código' },
    { clave: 'categoria', titulo: 'Categoría' },
    { clave: 'quienPaga', titulo: 'Quién paga' },
    { clave: 'porcentaje', titulo: 'Porcentaje' },
    { clave: 'valorBase', titulo: 'Valor base', render: (p) => (p.valorBase != null ? fmtMoneda(p.valorBase) : '') },
    { clave: 'obligatoria', titulo: 'Obligatoria' },
    { clave: 'activo', titulo: 'Activo' },
  ];
  return (
    <CrudTab
      recurso="prestaciones"
      url="/api/prestaciones"
      titulo="Prestaciones"
      vacio="No hay prestaciones."
      columnas={columnas}
      inicial={() => ({
        nombre: '',
        tipo: '',
        codigo: '',
        categoria: '',
        quienPaga: '',
        porcentaje: '',
        valorBase: '',
        obligatoria: false,
        activo: true,
      })}
      alEditar={(item) => ({
        nombre: item.nombre,
        tipo: item.tipo || '',
        codigo: item.codigo || '',
        categoria: item.categoria || '',
        quienPaga: item.quienPaga || '',
        porcentaje: item.porcentaje === null || item.porcentaje === undefined ? '' : item.porcentaje,
        valorBase: centavosAPesosTexto(item.valorBase),
        obligatoria: !!item.obligatoria,
        activo: !!item.activo,
      })}
      alEnviar={(form) => ({
        ...form,
        porcentaje: numO(form.porcentaje),
        valorBase: pesosACentavos(form.valorBase),
        obligatoria: !!form.obligatoria,
        activo: !!form.activo,
      })}
      confirmarEliminar={(item) => `¿Eliminar la prestación "${item.nombre}"?`}
      formulario={({ form, setForm }) => (
        <>
          <CampoTexto form={form} setForm={setForm} campo="nombre" etiqueta="Nombre" requerido />
          <CampoSelect form={form} setForm={setForm} campo="tipo" etiqueta="Tipo" opciones={PRESTACION_TIPO} />
          <CampoTexto form={form} setForm={setForm} campo="codigo" etiqueta="Código" />
          <CampoSelect form={form} setForm={setForm} campo="categoria" etiqueta="Categoría" opciones={PRESTACION_CATEGORIA} />
          <CampoSelect form={form} setForm={setForm} campo="quienPaga" etiqueta="Quién paga" opciones={QUIEN_PAGA} />
          <CampoNumero form={form} setForm={setForm} campo="porcentaje" etiqueta="Porcentaje (%)" />
          <CampoNumero form={form} setForm={setForm} campo="valorBase" etiqueta="Valor base" paso="0.01" />
          <CampoCheck form={form} setForm={setForm} campo="obligatoria" etiqueta="Obligatoria" />
          <CampoCheck form={form} setForm={setForm} campo="activo" etiqueta="Activo" />
        </>
      )}
    />
  );
}

function TabParametros() {
  const columnas = [
    { clave: 'anio', titulo: 'Año' },
    { clave: 'smlmv', titulo: 'SMLMV', render: (p) => (p.smlmv != null ? fmtMoneda(p.smlmv) : '') },
    {
      clave: 'auxilioTransporte',
      titulo: 'Auxilio',
      render: (p) => (p.auxilioTransporte != null ? fmtMoneda(p.auxilioTransporte) : ''),
    },
    { clave: 'porcentajeSalud', titulo: 'Salud %' },
    { clave: 'porcentajePension', titulo: 'Pensión %' },
    { clave: 'porcentajeArl', titulo: 'ARL %' },
    { clave: 'porcentajeCaja', titulo: 'Caja %' },
    { clave: 'porcentajeSena', titulo: 'SENA %' },
    { clave: 'porcentajeIcbf', titulo: 'ICBF %' },
    { clave: 'umbralAuxilioTransporteSmmlv', titulo: 'Umbral auxilio (SMLMV)' },
    { clave: 'exencionParafiscalesTrabajadores', titulo: 'Exención parafiscales' },
  ];
  return (
    <CrudTab
      recurso="parametros-legales"
      url="/api/parametros-legales"
      titulo="Parámetros legales"
      vacio="No hay parámetros legales."
      columnas={columnas}
      inicial={() => ({
        anio: '',
        smlmv: '',
        auxilioTransporte: '',
        porcentajeSalud: '',
        porcentajePension: '',
        porcentajeArl: '',
        porcentajeCaja: '',
        porcentajeSena: '',
        porcentajeIcbf: '',
        umbralAuxilioTransporteSmmlv: '',
        exencionParafiscalesTrabajadores: false,
      })}
      alEditar={(item) => ({
        anio: item.anio ?? '',
        smlmv: centavosAPesosTexto(item.smlmv),
        auxilioTransporte: centavosAPesosTexto(item.auxilioTransporte),
        porcentajeSalud: item.porcentajeSalud === null || item.porcentajeSalud === undefined ? '' : item.porcentajeSalud,
        porcentajePension: item.porcentajePension === null || item.porcentajePension === undefined ? '' : item.porcentajePension,
        porcentajeArl: item.porcentajeArl === null || item.porcentajeArl === undefined ? '' : item.porcentajeArl,
        porcentajeCaja: item.porcentajeCaja === null || item.porcentajeCaja === undefined ? '' : item.porcentajeCaja,
        porcentajeSena: item.porcentajeSena === null || item.porcentajeSena === undefined ? '' : item.porcentajeSena,
        porcentajeIcbf: item.porcentajeIcbf === null || item.porcentajeIcbf === undefined ? '' : item.porcentajeIcbf,
        umbralAuxilioTransporteSmmlv:
          item.umbralAuxilioTransporteSmmlv === null || item.umbralAuxilioTransporteSmmlv === undefined ? '' : item.umbralAuxilioTransporteSmmlv,
        exencionParafiscalesTrabajadores: !!item.exencionParafiscalesTrabajadores,
      })}
      alEnviar={(form) => ({
        ...form,
        anio: Number(form.anio),
        // C5: typed pesos -> integer cents.
        smlmv: pesosACentavos(form.smlmv),
        auxilioTransporte: pesosACentavos(form.auxilioTransporte),
        porcentajeSalud: numO(form.porcentajeSalud),
        porcentajePension: numO(form.porcentajePension),
        porcentajeArl: numO(form.porcentajeArl),
        porcentajeCaja: numO(form.porcentajeCaja),
        porcentajeSena: numO(form.porcentajeSena),
        porcentajeIcbf: numO(form.porcentajeIcbf),
        umbralAuxilioTransporteSmmlv: numO(form.umbralAuxilioTransporteSmmlv),
        exencionParafiscalesTrabajadores: !!form.exencionParafiscalesTrabajadores,
      })}
      confirmarEliminar={(item) => `¿Eliminar los parámetros legales del año ${item.anio}?`}
      formulario={({ form, setForm }) => (
        <>
          <CampoNumero form={form} setForm={setForm} campo="anio" etiqueta="Año" paso="1" requerido />
          <CampoNumero form={form} setForm={setForm} campo="smlmv" etiqueta="SMLMV" paso="0.01" requerido />
          <CampoNumero form={form} setForm={setForm} campo="auxilioTransporte" etiqueta="Auxilio de transporte" paso="0.01" requerido />
          <CampoNumero form={form} setForm={setForm} campo="porcentajeSalud" etiqueta="Salud (%)" />
          <CampoNumero form={form} setForm={setForm} campo="porcentajePension" etiqueta="Pensión (%)" />
          <CampoNumero form={form} setForm={setForm} campo="porcentajeArl" etiqueta="ARL (%)" />
          <CampoNumero form={form} setForm={setForm} campo="porcentajeCaja" etiqueta="Caja de compensación (%)" />
          <CampoNumero form={form} setForm={setForm} campo="porcentajeSena" etiqueta="SENA (%)" />
          <CampoNumero form={form} setForm={setForm} campo="porcentajeIcbf" etiqueta="ICBF (%)" />
          <CampoNumero form={form} setForm={setForm} campo="umbralAuxilioTransporteSmmlv" etiqueta="Umbral auxilio (SMLMV)" />
          <CampoCheck form={form} setForm={setForm} campo="exencionParafiscalesTrabajadores" etiqueta="Exención parafiscales (trabajadores)" />
        </>
      )}
    />
  );
}

function TabMatriz() {
  const { lista: matriz, cargando, error, recargar } = useLista('prestaciones', '/api/matriz-prestaciones');
  const { lista: tipos } = useLista('tipos-contrato', '/api/tipos-contrato');
  const { lista: prestaciones } = useLista('prestaciones', '/api/prestaciones');
  const [abierto, setAbierto] = useState(false);
  const [editando, setEditando] = useState(null);
  const [form, setForm] = useState(() => inicialMatriz());
  const [errores, setErrores] = useState(null);

  const tipoPorId = useMemo(() => new Map(tipos.map((t) => [t.id, t])), [tipos]);
  const prestacionPorId = useMemo(() => new Map(prestaciones.map((p) => [p.id, p])), [prestaciones]);

  function inicialMatriz() {
    return { tipoContratoId: '', prestacionId: '', aplica: true, obligatoria: true, porcentajeOverride: '' };
  }

  function abrirNuevo() {
    setEditando(null);
    setForm(inicialMatriz());
    setErrores(null);
    setAbierto(true);
  }

  function abrirEdicion(item) {
    setEditando(item);
    setForm({
      tipoContratoId: item.tipoContratoId ?? '',
      prestacionId: item.prestacionId ?? '',
      aplica: item.aplica !== false,
      obligatoria: item.obligatoria !== false,
      porcentajeOverride: item.porcentajeOverride === null || item.porcentajeOverride === undefined ? '' : item.porcentajeOverride,
    });
    setErrores(null);
    setAbierto(true);
  }

  async function guardar(e) {
    e.preventDefault();
    setErrores(null);
    const payload = {
      tipoContratoId: Number(form.tipoContratoId),
      prestacionId: Number(form.prestacionId),
      aplica: !!form.aplica,
      obligatoria: !!form.obligatoria,
      porcentajeOverride: numO(form.porcentajeOverride),
    };
    try {
      if (editando) {
        await put(`/api/matriz-prestaciones/${editando.id}`, payload);
      } else {
        await post('/api/matriz-prestaciones', payload);
      }
      setAbierto(false);
      await recargar();
    } catch (err) {
      setErrores([err.message]);
    }
  }

  async function eliminar(item) {
    const tipo = tipoPorId.get(item.tipoContratoId);
    const prestacion = prestacionPorId.get(item.prestacionId);
    const nombreTipo = tipo ? tipo.nombre : String(item.tipoContratoId);
    const nombrePrestacion = prestacion ? prestacion.nombre : String(item.prestacionId);
    if (!await confirmar(`¿Eliminar la fila de matriz (${nombreTipo} / ${nombrePrestacion})?`)) return;
    try {
      await del(`/api/matriz-prestaciones/${item.id}`);
      await recargar();
    } catch (err) {
      avisar(err.message);
    }
  }

  const columnas = [
    {
      clave: 'tipo',
      titulo: 'Tipo de contrato',
      render: (fila) => {
        const t = tipoPorId.get(fila.tipoContratoId);
        return t ? t.nombre : String(fila.tipoContratoId);
      },
    },
    {
      clave: 'prestacion',
      titulo: 'Prestación',
      render: (fila) => {
        const p = prestacionPorId.get(fila.prestacionId);
        return p ? p.nombre : String(fila.prestacionId);
      },
    },
    { clave: 'aplica', titulo: 'Aplica', render: (fila) => (fila.aplica === false ? 'No' : 'Sí') },
    { clave: 'obligatoria', titulo: 'Obligatoria', render: (fila) => (fila.obligatoria === false ? 'No' : 'Sí') },
    {
      clave: 'porcentajeOverride',
      titulo: 'Override %',
      render: (fila) => (fila.porcentajeOverride === null || fila.porcentajeOverride === undefined ? '—' : fila.porcentajeOverride),
    },
    columnaAcciones(abrirEdicion, eliminar),
  ];

  return (
    <div>
      <div className="pagina-cabecera">
        <h3>Matriz de prestaciones</h3>
        <button type="button" className="btn btn-primario" onClick={abrirNuevo}>
          + Nueva fila
        </button>
      </div>
      {cargando && <Cargando />}
      {!cargando && error && <p className="texto-error">{error}</p>}
      {!cargando && !error && (
        <Tabla columnas={columnas} filas={matriz} vacio="No hay filas en la matriz." />
      )}

      <Modal
        titulo={editando ? 'Editar fila de matriz' : 'Nueva fila de matriz'}
        abierto={abierto}
        onCerrar={() => setAbierto(false)}
      >
        <form className="form" onSubmit={guardar}>
          <div className="campo">
            <label>Tipo de contrato *</label>
            <select
              value={form.tipoContratoId}
              onChange={(e) => setForm({ ...form, tipoContratoId: e.target.value })}
              required
            >
              <option value="">—</option>
              {tipos.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.nombre}
                </option>
              ))}
            </select>
          </div>
          <div className="campo">
            <label>Prestación *</label>
            <select
              value={form.prestacionId}
              onChange={(e) => setForm({ ...form, prestacionId: e.target.value })}
              required
            >
              <option value="">—</option>
              {prestaciones.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nombre}
                </option>
              ))}
            </select>
          </div>
          <CampoCheck form={form} setForm={setForm} campo="aplica" etiqueta="Aplica" />
          <CampoCheck form={form} setForm={setForm} campo="obligatoria" etiqueta="Obligatoria" />
          <CampoNumero form={form} setForm={setForm} campo="porcentajeOverride" etiqueta="Override (%)" />
          <Microsofto errores={errores} />
          <div className="form-acciones">
            <button type="button" className="btn btn-borde" onClick={() => setAbierto(false)}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-primario">
              {editando ? 'Guardar cambios' : 'Crear'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

/** Project expense categories: DELETE deactivates (old expenses keep their category). */
function TabCategoriasGasto() {
  const columnas = [
    { clave: 'nombre', titulo: 'Nombre' },
    { clave: 'activo', titulo: 'Activa', render: (c) => (c.activo ? 'Sí' : 'No') },
  ];
  return (
    <CrudTab
      recurso="categorias-gasto"
      url="/api/categorias-gasto"
      titulo="Categorías de gasto"
      vacio="No hay categorías de gasto."
      columnas={columnas}
      inicial={() => ({ nombre: '', activo: true })}
      alEditar={(item) => ({ nombre: item.nombre, activo: !!item.activo })}
      alEnviar={(form) => ({ nombre: form.nombre, activo: !!form.activo })}
      confirmarEliminar={(item) => `¿Desactivar la categoría "${item.nombre}"? Los gastos existentes la conservan.`}
      formulario={({ form, setForm }) => (
        <>
          <CampoTexto form={form} setForm={setForm} campo="nombre" etiqueta="Nombre" requerido />
          <CampoCheck form={form} setForm={setForm} campo="activo" etiqueta="Activa" />
        </>
      )}
    />
  );
}

export default function CatalogosAdmin() {
  const [pestana, setPestana] = useState('tipos');

  return (
    <section>
      <div className="pagina-cabecera">
        <h2>Catálogos</h2>
      </div>
      <div className="codigos-filtros">
        {PESTANAS.map((p) => (
          <button
            key={p.id}
            type="button"
            className={`btn ${pestana === p.id ? 'btn-primario' : 'btn-borde'}`}
            onClick={() => setPestana(p.id)}
          >
            {p.titulo}
          </button>
        ))}
      </div>
      {pestana === 'tipos' && <TabTipos />}
      {pestana === 'prestaciones' && <TabPrestaciones />}
      {pestana === 'parametros' && <TabParametros />}
      {pestana === 'matriz' && <TabMatriz />}
      {pestana === 'categorias-gasto' && <TabCategoriasGasto />}
    </section>
  );
}