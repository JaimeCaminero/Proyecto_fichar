import { Outlet } from 'react-router-dom';
import AppShell from '../../components/AppShell.jsx';

/**
 * Las pantallas de administración comparten el marco de la aplicación: la misma
 * barra lateral y la misma barra superior que ve un empleado, solo con más
 * entradas en el menú. Antes eran dos marcos distintos y la aplicación parecía
 * dos productos pegados.
 */
export default function AdminLayout() {
  return (
    <AppShell>
      <Outlet />
    </AppShell>
  );
}
