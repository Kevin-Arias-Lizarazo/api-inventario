import SeccionTabs from '../components/SeccionTabs';
import { TABS_INVENTARIO } from '../secciones';
import { useMemo, useState } from 'react';
import { post } from '../api';
import { useLista } from '../hooks';
import {
  MOTIVOS_STOCK,
  tipoDeCodigo,
  estadoCierre,
  loteAPayload,
  nuevoLote,
  errorTipoCruzado,
  agregarPendiente,
  quitarPendiente,
  loteConResultado,
  asignacionesAbiertas,
  filtrarDestinos,
} from './escaneo/utilidades';
import useBufferLotes, { leerBufferLotes } from './escaneo/useBufferLotes';
import LoteActual from './escaneo/LoteActual';
import TarjetaLote from './escaneo/TarjetaLote';
import ModalSelectorDestino from './escaneo/ModalSelectorDestino';
import ModalCreacionExpress from './escaneo/ModalCreacionExpress';
import ModalIncrementoStock from './escaneo/ModalIncrementoStock';
import ModalCuadrar from './escaneo/ModalCuadrar';

export default function Escaneo() {
  const { lista: herramientas } = useLista('herramientas', '/api/herramientas');
  const { lista: consumibles } = useLista('consumibles', '/api/consumibles');
  const { lista: empleados } = useLista('empleados', '/api/empleados');
  const { lista: proyectos } = useLista('proyectos', '/api/proyectos');
  const { lista: asignacionesHerramientas } = useLista(
    ['asignaciones-herramientas', 'herramientas'],
    '/api/asignaciones-herramientas'
  );

  const mapas = useMemo(() => {
    const porCodigo = (arr) => new Map((arr || []).map((x) => [x.codigo, x]));
    return {
      H: porCodigo(herramientas),
      C: porCodigo(consumibles),
      E: porCodigo(empleados),
      P: porCodigo(proyectos),
    };
  }, [herramientas, consumibles, empleados, proyectos]);

  const [loteActual, setLoteActual] = useState(null);
  const [lotes, setLotes] = useState(leerBufferLotes);
  const [modoDevolucion, setModoDevolucion] = useState(false);
  const [entrada, setEntrada] = useState('');
  const [mensaje, setMensaje] = useState(null);
  const [enviando, setEnviando] = useState(false);

  const [selectorDestino, setSelectorDestino] = useState(null);
  const [filtroDestino, setFiltroDestino] = useState('');

  const [creacionExpress, setCreacionExpress] = useState(null);
  const [formCreacion, setFormCreacion] = useState({ nombre: '', marca: '', unidad: '', cantidadTotal: 1 });

  const [incrementoStock, setIncrementoStock] = useState(null);
  const [formIncremento, setFormIncremento] = useState({ cantidad: '' });

  const [cuadrar, setCuadrar] = useState(null);
  const [formCuadrar, setFormCuadrar] = useState({});
  const [erroresCuadrar, setErroresCuadrar] = useState(null);

  const [erroresForm, setErroresForm] = useState(null);

  useBufferLotes(lotes);

  const nombreDestino = (lote) => {
    const letra = lote.destinoCodigo.charAt(0);
    const destino = mapas[letra]?.get(lote.destinoCodigo);
    return destino ? destino.nombre : lote.destinoCodigo;
  };

  const nombreItem = (codigo) => {
    const letra = codigo.charAt(0);
    const item = mapas[letra]?.get(codigo);
    return item ? item.nombre : codigo;
  };

  function cerrarLoteActual() {
    if (!loteActual || Object.keys(loteActual.items).length === 0) {
      setMensaje({ tipo: 'info', texto: 'FIN sin ítems: se ignora.' });
      return;
    }
    const cerrado = { ...loteActual, estado: estadoCierre(loteActual) };
    setLotes((ls) => [...ls, cerrado]);
    setLoteActual(null);
    setMensaje({
      tipo: cerrado.estado === 'pendiente' ? 'info' : 'ok',
      texto:
        cerrado.estado === 'pendiente'
          ? 'Lote cerrado pendiente de acomodar (hay ítems no registrados).'
          : `Lote cerrado (${Object.keys(cerrado.items).length} ítem(s)).`,
    });
  }

  function autoCerrarActual() {
    if (loteActual && Object.keys(loteActual.items).length > 0) {
      setLotes((ls) => [...ls, { ...loteActual, estado: estadoCierre(loteActual) }]);
    }
    setLoteActual(null);
  }

  function abrirConDestino(letra, codigo, textoOk) {
    // Returns only apply to an employee destination (E#); P# always opens an assignment.
    const tipo = modoDevolucion && letra === 'E' ? 'DEVOLUCION' : 'ASIGNACION';
    setModoDevolucion(false);
    autoCerrarActual();
    setLoteActual(nuevoLote(tipo, codigo));
    setMensaje({ tipo: 'ok', texto: textoOk });
  }

  function procesarCodigo(raw) {
    const codigo = (raw || '').trim().toUpperCase();
    if (!codigo) return;
    setMensaje(null);

    if (codigo === 'FIN') {
      cerrarLoteActual();
      return;
    }
    if (codigo === 'DV') {
      autoCerrarActual();
      setModoDevolucion(true);
      setMensaje({ tipo: 'info', texto: 'Devolución armada: escanee el empleado (E#) al que se devuelve.' });
      return;
    }

    const match = /^([EPHC])(\d+)$/.exec(codigo);
    if (!match) {
      setMensaje({ tipo: 'error', texto: `Código inválido: ${codigo}. Use E#/P# (destino), H#/C# (ítem), FIN o DV.` });
      return;
    }
    const letra = match[1];

    if (letra === 'E' || letra === 'P') {
      const destino = mapas[letra].get(codigo);
      if (!destino) {
        // R-EU-4: unregistered destination -> picker with the existing ones, never created.
        setFiltroDestino('');
        setSelectorDestino({ letra, codigo });
        return;
      }
      const etiqueta = letra === 'E' ? 'empleado' : 'proyecto';
      const esDevolucion = modoDevolucion && letra === 'E';
      abrirConDestino(
        letra,
        codigo,
        `Lote de ${esDevolucion ? 'devolución' : 'asignación'} para ${etiqueta} ${destino.nombre || codigo}.`
      );
      return;
    }

    agregarItem(letra, codigo);
  }

  function agregarItem(letra, codigo) {
    if (!loteActual) {
      setMensaje({ tipo: 'error', texto: 'Escanee primero un destino (E# empleado o P# proyecto) o DV para devoluciones.' });
      return;
    }

    // R-EU-2: cross-type guard, no state change.
    const errorTipo = errorTipoCruzado(loteActual, letra);
    if (errorTipo) {
      setMensaje({ tipo: 'error', texto: errorTipo });
      return;
    }

    const item = mapas[letra].get(codigo);
    if (!item) {
      // R-EU-3: unknown item -> lot blocked (pending); express creation is offered on click.
      setLoteActual((l) => agregarPendiente(l, codigo));
      setMensaje({ tipo: 'info', texto: `Código desconocido ${codigo}: el lote quedó pendiente de acomodar.` });
      return;
    }

    const duplicado = (loteActual.items[codigo] || 0) > 0;
    setLoteActual((l) => ({ ...l, items: { ...l.items, [codigo]: (l.items[codigo] || 0) + 1 } }));
    setMensaje(
      duplicado
        ? { tipo: 'info', texto: `${codigo} ya estaba en el lote: ahora ×${(loteActual.items[codigo] || 0) + 1}.` }
        : { tipo: 'ok', texto: `${codigo} agregado al lote.` }
    );
  }

  // --- Mini-form: express creation (nothing automatic) ---
  function abrirCreacion(codigo, loteId) {
    const lote = lotes.find((l) => l.id === loteId) || (loteActual && loteActual.id === loteId ? loteActual : null);
    const escaneada = lote?.items?.[codigo] || 1;
    setFormCreacion({ nombre: '', marca: '', unidad: '', cantidadTotal: Math.max(1, escaneada) });
    setErroresForm(null);
    setCreacionExpress({ codigo, loteId });
  }

  async function confirmarCreacion(e) {
    e.preventDefault();
    setErroresForm(null);
    try {
      const esConsumible = creacionExpress.codigo.startsWith('C');
      const cuerpo = {
        tipo: esConsumible ? 'CONSUMIBLE' : 'HERRAMIENTA',
        codigo: creacionExpress.codigo,
        nombre: formCreacion.nombre,
        marca: formCreacion.marca,
      };
      if (esConsumible) {
        cuerpo.unidad = formCreacion.unidad;
      } else {
        cuerpo.cantidadTotal = Math.max(1, Number(formCreacion.cantidadTotal) || 1);
      }
      await post('/api/escaneos/items', cuerpo);
      const codigo = creacionExpress.codigo;
      const loteId = creacionExpress.loteId;
      setLotes((ls) => ls.map((l) => (l.id !== loteId ? l : quitarPendiente(l, codigo, 'cerrado'))));
      if (loteActual && loteActual.id === loteId) {
        setLoteActual((l) => (l ? quitarPendiente(l, codigo, 'abierto') : l));
      }
      setCreacionExpress(null);
      setMensaje({ tipo: 'ok', texto: `Ítem ${codigo} creado. Ya puede confirmar el lote.` });
    } catch (err) {
      setErroresForm([err.message]);
    }
  }

  // --- Mini-form: increase stock (nothing automatic) ---
  function abrirIncremento(codigo, loteId) {
    setFormIncremento({ cantidad: '' });
    setErroresForm(null);
    setIncrementoStock({ codigo, loteId });
  }

  async function confirmarIncremento(e) {
    e.preventDefault();
    setErroresForm(null);
    try {
      const cuerpo = {
        tipo: tipoDeCodigo(incrementoStock.codigo),
        codigo: incrementoStock.codigo,
        cantidad: Number(formIncremento.cantidad),
      };
      await post('/api/escaneos/incrementar-stock', cuerpo);
      const loteId = incrementoStock.loteId;
      setIncrementoStock(null);
      setMensaje({ tipo: 'ok', texto: `Stock de ${cuerpo.codigo} incrementado. Reconfirmando el lote…` });
      await confirmarLote(loteId);
    } catch (err) {
      setErroresForm([err.message]);
    }
  }

  // --- Per-lot and all-lots confirmation ---
  function abrirMiniFormasSegunResultado(lote) {
    if (!lote || !lote.resultado) return;
    const conStock = (lote.resultado.errores || []).find((e) => MOTIVOS_STOCK.includes(e.motivo));
    if (conStock) abrirIncremento(conStock.codigo, lote.id);
  }

  function aplicarResultado(loteId, r) {
    const original = lotes.find((l) => l.id === loteId);
    if (!original) return null;
    const actualizado = loteConResultado(original, r);
    setLotes((ls) => ls.map((l) => (l.id === loteId ? actualizado : l)));
    return actualizado;
  }

  async function confirmarLote(loteId) {
    const lote = lotes.find((l) => l.id === loteId);
    if (!lote || enviando) return;
    setEnviando(true);
    setMensaje(null);
    try {
      const res = await post('/api/escaneos/lote', [loteAPayload(lote)]);
      const r = res && res[0];
      if (r && r.ok) {
        setLotes((ls) => ls.filter((l) => l.id !== loteId));
        setMensaje({ tipo: 'ok', texto: r.mensaje || `Lote procesado (${r.registrosCreados} registro(s)).` });
      } else if (r) {
        const actualizado = aplicarResultado(loteId, r);
        abrirMiniFormasSegunResultado(actualizado);
        setMensaje({ tipo: 'error', texto: r.mensaje || 'El lote no pudo procesarse.' });
      } else {
        setMensaje({ tipo: 'error', texto: 'Respuesta inesperada del servidor.' });
      }
    } catch (err) {
      setLotes((ls) => ls.map((l) => (l.id === loteId ? { ...l, estado: 'error' } : l)));
      setMensaje({ tipo: 'error', texto: err.message });
    } finally {
      setEnviando(false);
    }
  }

  async function confirmarTodos() {
    const aConfirmar = lotes.filter((l) => l.estado !== 'aprobado');
    if (aConfirmar.length === 0 || enviando) return;
    setEnviando(true);
    setMensaje(null);
    try {
      const res = await post('/api/escaneos/lote', aConfirmar.map(loteAPayload));
      let okCount = 0;
      let primerFallido = null;
      res.forEach((r, i) => {
        const lote = aConfirmar[i];
        if (!r || !lote) return;
        if (r.ok) {
          okCount += 1;
          setLotes((ls) => ls.filter((l) => l.id !== lote.id));
        } else if (!primerFallido) {
          primerFallido = aplicarResultado(lote.id, r);
        } else {
          aplicarResultado(lote.id, r);
        }
      });
      if (primerFallido) abrirMiniFormasSegunResultado(primerFallido);
      setMensaje({ tipo: okCount > 0 ? 'ok' : 'error', texto: `${okCount} de ${res.length} lote(s) confirmado(s) correctamente.` });
    } catch (err) {
      setMensaje({ tipo: 'error', texto: err.message });
    } finally {
      setEnviando(false);
    }
  }

  function quitarLote(id) {
    setLotes((ls) => ls.filter((l) => l.id !== id));
  }

  function limpiar() {
    setLotes([]);
    setLoteActual(null);
    setModoDevolucion(false);
    setSelectorDestino(null);
    setCreacionExpress(null);
    setIncrementoStock(null);
    setCuadrar(null);
    setMensaje(null);
    setEntrada('');
  }

  // --- Unregistered destination picker (R-EU-4) ---
  const opcionesDestino = useMemo(() => {
    if (!selectorDestino) return [];
    const lista = selectorDestino.letra === 'E' ? empleados || [] : proyectos || [];
    return filtrarDestinos(lista, filtroDestino);
  }, [selectorDestino, filtroDestino, empleados, proyectos]);

  function elegirDestino(opcion) {
    abrirConDestino(selectorDestino.letra, opcion.codigo, `Destino elegido: ${opcion.nombre} (${opcion.codigo}).`);
    setSelectorDestino(null);
    setFiltroDestino('');
  }

  // --- 'Cuadrar devoluciones' modal (R-EU-9, optional) ---
  const asignacionesCuadrar = useMemo(() => {
    if (!cuadrar) return [];
    const lote = lotes.find((l) => l.id === cuadrar.loteId);
    const empleado = lote ? mapas.E.get(lote.destinoCodigo) : null;
    return asignacionesAbiertas(asignacionesHerramientas, empleado, cuadrar.codigo);
  }, [cuadrar, lotes, asignacionesHerramientas, mapas]);

  function abrirCuadrar(loteId, codigo) {
    const lote = lotes.find((l) => l.id === loteId);
    const empleado = lote ? mapas.E.get(lote.destinoCodigo) : null;
    const abiertas = asignacionesAbiertas(asignacionesHerramientas, empleado, codigo);
    const previas = lote?.cuadrar?.[codigo] || [];
    const iniciales = {};
    abiertas.forEach((a) => {
      const previa = previas.find((p) => p.id === a.id);
      iniciales[a.id] = previa ? previa.cantidad : '';
    });
    setErroresCuadrar(null);
    setFormCuadrar(iniciales);
    setCuadrar({ loteId, codigo });
  }

  function guardarCuadrar(e) {
    e.preventDefault();
    const lote = lotes.find((l) => l.id === cuadrar.loteId);
    if (!lote) return;
    const escaneada = lote.items[cuadrar.codigo] || 0;
    const asignaciones = Object.entries(formCuadrar)
      .map(([id, cantidad]) => ({ id: Number(id), cantidad: Number(cantidad) }))
      .filter((a) => a.cantidad > 0);
    const suma = asignaciones.reduce((acc, a) => acc + a.cantidad, 0);
    if (suma !== escaneada) {
      setErroresCuadrar([`La suma cuadrada (${suma}) debe ser igual a la cantidad escaneada (${escaneada}).`]);
      return;
    }
    setLotes((ls) =>
      ls.map((l) =>
        l.id === cuadrar.loteId ? { ...l, cuadrar: { ...(l.cuadrar || {}), [cuadrar.codigo]: asignaciones } } : l
      )
    );
    setCuadrar(null);
    setMensaje({ tipo: 'ok', texto: `Devoluciones cuadradas para ${cuadrar.codigo}.` });
  }

  const etiquetaEntrada = !loteActual
    ? modoDevolucion
      ? 'Escanee el empleado para la devolución (E#)'
      : 'Escanee el destino (E# empleado / P# proyecto) o DV'
    : 'Escanee ítems (H# / C#) y luego FIN';

  function escanearEntrada() {
    procesarCodigo(entrada);
    setEntrada('');
  }

  return (
    <section>
      <SeccionTabs items={TABS_INVENTARIO} />
      <div className="pagina-cabecera">
        <h2>Escaneo de códigos</h2>
        <div className="acciones">
          <button type="button" className="btn btn-borde" onClick={limpiar}>
            Reiniciar
          </button>
          <button type="button" className="btn btn-primario" onClick={confirmarTodos} disabled={lotes.length === 0 || enviando}>
            {enviando ? 'Procesando…' : `Confirmar todos (${lotes.length})`}
          </button>
        </div>
      </div>

      <div className="escaneo-entrada">
        <input
          autoFocus
          type="text"
          value={entrada}
          placeholder={etiquetaEntrada}
          onChange={(e) => setEntrada(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') escanearEntrada();
          }}
        />
        <button type="button" className="btn btn-borde" onClick={escanearEntrada}>
          Escanear
        </button>
      </div>

      <div className="escaneo-atajos">
        {['FIN', 'DV'].map((c) => (
          <button key={c} type="button" className="btn btn-borde btn-mini" onClick={() => procesarCodigo(c)}>
            {c}
          </button>
        ))}
      </div>

      {mensaje && <p className={`escaneo-mensaje ${mensaje.tipo}`}>{mensaje.texto}</p>}

      <LoteActual lote={loteActual} modoDevolucion={modoDevolucion} nombreDestino={nombreDestino} nombreItem={nombreItem} />

      {lotes.length > 0 && (
        <div className="escaneo-bloques">
          <h3>Lotes escaneados</h3>
          {lotes.map((lote, i) => (
            <TarjetaLote
              key={lote.id}
              lote={lote}
              indice={i}
              enviando={enviando}
              nombreDestino={nombreDestino}
              nombreItem={nombreItem}
              onQuitar={quitarLote}
              onCuadrar={abrirCuadrar}
              onCrear={abrirCreacion}
              onIncrementar={abrirIncremento}
              onConfirmar={confirmarLote}
            />
          ))}
        </div>
      )}

      <ModalSelectorDestino
        selector={selectorDestino}
        filtro={filtroDestino}
        setFiltro={setFiltroDestino}
        opciones={opcionesDestino}
        onElegir={elegirDestino}
        onCerrar={() => {
          setSelectorDestino(null);
          setFiltroDestino('');
        }}
      />
      <ModalCreacionExpress
        creacion={creacionExpress}
        form={formCreacion}
        setForm={setFormCreacion}
        errores={erroresForm}
        onConfirmar={confirmarCreacion}
        onCerrar={() => setCreacionExpress(null)}
      />
      <ModalIncrementoStock
        incremento={incrementoStock}
        form={formIncremento}
        setForm={setFormIncremento}
        errores={erroresForm}
        onConfirmar={confirmarIncremento}
        onCerrar={() => setIncrementoStock(null)}
      />
      <ModalCuadrar
        cuadrar={cuadrar}
        asignaciones={asignacionesCuadrar}
        form={formCuadrar}
        setForm={setFormCuadrar}
        errores={erroresCuadrar}
        onGuardar={guardarCuadrar}
        onCerrar={() => setCuadrar(null)}
      />
    </section>
  );
}
