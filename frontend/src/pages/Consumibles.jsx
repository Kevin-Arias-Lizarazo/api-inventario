import { useListaPaginada } from '../hooks';
import Inventario from './Inventario';

export default function Consumibles() {
  const hook = useListaPaginada(
    ['consumibles', 'movimientos-consumibles', 'asignaciones-consumibles'],
    '/api/consumibles/paginado',
    30,
    {},
    { enUrl: true }
  );
  return (
    <Inventario
      config={{
        ...hook,
        base: '/api/consumibles',
        baseMovimientos: '/api/movimientos-consumibles',
        recursoMovimientos: 'movimientos-consumibles',
        nombreSingular: 'consumible',
        nombrePlural: 'consumibles',
        mostrarCodigo: true,
        mostrarMarca: true,
        decimales: true,
      }}
      titulo="Inventario de consumibles"
    />
  );
}