import { Shield, UserCheck } from 'lucide-react';
import { VALIDATOR_ROLES, roleLabel, validatorRoleById } from '../lib/roles';
import { useCluster } from './ClusterProvider';

function dotClass(online: boolean | undefined, mode: string | undefined): string {
  if (online === false) return 'dot-off';
  if (mode === 'byzantine') return 'dot-bad';
  return 'dot-ok';
}

export function RoleBar() {
  const { snapshot, activeRole, setActiveRole } = useCluster();
  const nodes = snapshot?.nodes ?? [];
  const activeSpec = validatorRoleById(activeRole);

  return (
    <div className="rolebar" role="region" aria-label="Quick validator login">
      <span className="rolebar-label">
        <UserCheck size={14} strokeWidth={1.8} aria-hidden="true" />
        Quick login
      </span>
      <div className="rolebar-list" role="group" aria-label="Switch acting role">
        <button
          type="button"
          className="role-chip"
          aria-pressed={activeRole === 'operator'}
          onClick={() => setActiveRole('operator')}
        >
          Operator (All)
        </button>
        {VALIDATOR_ROLES.map((r) => {
          const node = nodes.find((n) => n.nodeId === r.id || n.nodeIndex === r.index);
          const pressed = activeRole === r.id;
          return (
            <button
              key={r.id}
              type="button"
              className="role-chip"
              aria-pressed={pressed}
              onClick={() => setActiveRole(r.id)}
            >
              <span className={`role-dot ${dotClass(node?.online, node?.mode)}`} aria-hidden="true" />
              {r.label}
              {r.isAuditor && <Shield size={12} strokeWidth={2} aria-hidden="true" className="role-shield" />}
            </button>
          );
        })}
      </div>
      <span className="rolebar-status faint">
        Acting as <strong>{roleLabel(activeRole)}</strong>
        {activeSpec ? ` (${activeSpec.sector})` : ''}
      </span>
    </div>
  );
}
