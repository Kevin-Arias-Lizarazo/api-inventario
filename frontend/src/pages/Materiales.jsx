import { useListaPaginada } from '../hooks';
import Inventario from './Inventario';

export default function Materiales() {
  const hook = useListaPaginada(['materiales', 'movimientos-materiales'], '/api/materiales/paginado', 30, {}, {
    enUrl: true,
  });
  return (
    <Inventario
      config={{
        ...hook,
        base: '/api/materiales',
        baseMovimientos: '/api/movimientos-materiales',
        recursoMovimientos: 'movimientos-materiales',
        nombreSingular: 'material',
        nombrePlural: 'materiales',
        mostrarCodigo: false,
        mostrarMarca: true,
      }}
      titulo="Inventario de materiales"
    />
  );
}