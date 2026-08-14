import { Alert, Field } from './Ui.jsx';

/**
 * Selector de organización del superadmin. No se renderiza para un `admin`, que
 * solo puede operar sobre la suya.
 */
export default function OrgPicker({ scope }) {
  if (!scope.isSuper) return null;

  return (
    <div className="card" style={{ marginBottom: '1.1rem' }}>
      <div className="card__body" style={{ paddingBottom: '1rem' }}>
        {scope.error && (
          <div style={{ marginBottom: '1rem' }}>
            <Alert kind="error">No se pudo cargar la lista de organizaciones: {scope.error}</Alert>
          </div>
        )}
        <div style={{ maxWidth: 380 }}>
          <Field
            label="Organización"
            htmlFor="org-picker"
            hint="Como superadministrador trabajas sobre la organización que elijas aquí."
          >
            <select
              id="org-picker"
              value={scope.orgId}
              onChange={(e) => scope.setOrgId(e.target.value)}
            >
              {scope.orgs.length === 0 && <option value="">Sin organizaciones dadas de alta</option>}
              {scope.orgs.map((o) => (
                <option key={o.id} value={o.id}>{o.name}</option>
              ))}
            </select>
          </Field>
        </div>
      </div>
    </div>
  );
}
