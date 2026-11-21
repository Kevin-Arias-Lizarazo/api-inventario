import { useEffect, useRef, useState } from 'react';
import SeccionTabs from '../components/SeccionTabs';
import { TABS_EMPLEADOS } from '../secciones';
import { get, post } from '../api';
import { Tabla, Microsofto, Badge } from '../components/ui';
import { fmtMoneda, pesosACentavos } from '../formato';

// CC3 (task 4.1, R1): the employer-cost simulator. Defaults come from the
// legal snapshot (GET /api/parametros-legales, most recent year) — never
// hardcoded. The backend is the authority on validation and math.
const PARAFISCALES = [
  { codigo: 'CAJA_COMPENSACION', etiqueta: 'Caja de Compensación', campo: 'porcentajeCaja' },
  { codigo: 'ICBF', etiqueta: 'ICBF', campo: 'porcentajeIcbf' },
  { codigo: 'SENA', etiqueta: 'SENA', campo: 'porcentajeSena' },
];

function numero(n) {
  return n == null ? 0 : Number(n);
}

export default function CalculadoraCosto() {
  const [parametros, setParametros] = useState(null);
  const [errorParametros, setErrorParametros] = useState(null);
  const [salario, setSalario] = useState(() => new URLSearchParams(window.location.search).get('salario') || '');
  const [asegurado, setAsegurado] = useState(true);
  const [salud, setSalud] = useState('');
  const [pension, setPension] = useState('');
  const [arl, setArl] = useState('');
  const [parafiscales, setParafiscales] = useState({
    CAJA_COMPENSACION: true,
    ICBF: true,
    SENA: true,
  });
  const [resultado, setResultado] = useState(null);
  const [errores, setErrores] = useState(null);
  const [cargando, setCargando] = useState(false);
  const sembrados = useRef(false);

  useEffect(() => {
    get('/api/parametros-legales')
      .then((todos) => {
        const masReciente = [...todos].sort((a, b) => b.anio - a.anio)[0];
        setParametros(masReciente || null);
        setErrorParametros(null);
      })
      .catch((e) => setErrorParametros(e.message));
  }, []);

  // Seed the asegurado percentages from the snapshot once the params load
  // (BD is the single source of truth; the user can still edit them).
  useEffect(() => {
    if (!parametros || sembrados.current) return;
    sembrados.current = true;
    setSalud(String(parametros.porcentajeSalud ?? ''));
    setPension(String(parametros.porcentajePension ?? ''));
    setArl(String(parametros.porcentajeArl ?? ''));
  }, [parametros]);

  function alternarParafiscal(codigo) {
    setParafiscales((p) => ({ ...p, [codigo]: !p[codigo] }));
  }

  async function calcular(e) {
    e.preventDefault();
    setErrores(null);
    setResultado(null);
    const conceptos = [];
    if (asegurado) {
      if (salud === '' || pension === '' || arl === '') {
        setErrores(['Complete los porcentajes del asegurado']);
        return;
      }
      conceptos.push({ codigo: 'SALUD', porcentaje: Number(salud) });
      conceptos.push({ codigo: 'PENSION', porcentaje: Number(pension) });
      conceptos.push({ codigo: 'ARL', porcentaje: Number(arl) });
    }
    if (parametros) {
      for (const p of PARAFISCALES) {
        if (parafiscales[p.codigo]) {
          conceptos.push({ codigo: p.codigo, porcentaje: numero(parametros[p.campo]) });
        }
      }
    }
    if (conceptos.length === 0) {
      setErrores(['Seleccione al menos un concepto']);
      return;
    }
    // C5: the salary is typed in pesos and travels as integer cents.
    const salarioCentavos = pesosACentavos(salario);
    if (!Number.isSafeInteger(salarioCentavos)) {
      setErrores(['El salario admite máximo 2 decimales']);
      return;
    }
    setCargando(true);
    try {
      setResultado(await post('/api/simulador-costo/calcular', { salario: salarioCentavos, conceptos }));
    } catch (err) {
      setErrores([err.message]);
    } finally {
      setCargando(false);
    }
  }

  const columnas = [
    { clave: 'concepto', titulo: 'Concepto' },
    { clave: 'codigo', titulo: 'Código' },
    {
      clave: 'quienPaga',
      titulo: 'Quién paga',
      render: (l) =>
        l.quienPaga === 'EMPLEADOR' ? <Badge tipo="azul">Empleador</Badge> : <Badge tipo="gris">Contratista</Badge>,
    },
    { clave: 'porcentaje', titulo: '%', render: (l) => `${l.porcentaje}%` },
    { clave: 'valorMensual', titulo: 'Mensual', render: (l) => fmtMoneda(l.valorMensual) },
  ];

  return (
    <section>
      <SeccionTabs items={TABS_EMPLEADOS} />
      <div className="pagina-cabecera">
        <h2>Calculadora de costo del empleador</h2>
      </div>

      {errorParametros && <p className="texto-error">{errorParametros}</p>}
      {!errorParametros && parametros === null && <p className="vacio">Cargando parámetros legales…</p>}

      <form className="form" onSubmit={calcular}>
        <div className="form-grid">
          <div className="campo">
            <label>Salario mensual (COP) *</label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={salario}
              onChange={(e) => setSalario(e.target.value)}
              required
            />
          </div>
          <div className="campo">
            <label>Vigencia de los parámetros</label>
            <p className="sin-dato">{parametros ? `Año ${parametros.anio}` : '—'}</p>
          </div>
        </div>

        <div className="campo">
          <label>Asegurado (salud, pensión y ARL)</label>
          <label className="campo-check">
            <input type="checkbox" checked={asegurado} onChange={(e) => setAsegurado(e.target.checked)} />
            Incluir aportes de seguridad social
          </label>
          {asegurado && (
            <div className="form-grid">
              {[
                { codigo: 'SALUD', etiqueta: 'Salud (%)', valor: salud, set: setSalud },
                { codigo: 'PENSION', etiqueta: 'Pensión (%)', valor: pension, set: setPension },
                { codigo: 'ARL', etiqueta: 'ARL (%)', valor: arl, set: setArl },
              ].map((c) => (
                <div className="campo" key={c.codigo}>
                  <label>{c.etiqueta}</label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="any"
                    value={c.valor}
                    onChange={(e) => c.set(e.target.value)}
                  />
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="campo">
          <label>Parafiscales</label>
          {parametros &&
            PARAFISCALES.map((p) => (
              <label className="campo-check" key={p.codigo}>
                <input
                  type="checkbox"
                  checked={parafiscales[p.codigo]}
                  onChange={() => alternarParafiscal(p.codigo)}
                />
                {p.etiqueta} ({parametros[p.campo]}%)
              </label>
            ))}
        </div>

        <Microsofto errores={errores} />
        <div className="form-acciones">
          <button type="submit" className="btn btn-primario" disabled={cargando || !parametros}>
            {cargando ? 'Calculando…' : 'Calcular costo'}
          </button>
        </div>
      </form>

      {resultado && (
        <div>
          <Tabla columnas={columnas} filas={resultado.conceptos} vacio="Sin líneas." />
          <p>
            Salario mensual: <strong>{fmtMoneda(resultado.salario)}</strong>
          </p>
          <p>
            Total costo empleador: <strong>{fmtMoneda(resultado.totalEmpleador)}</strong>
          </p>
        </div>
      )}
    </section>
  );
}