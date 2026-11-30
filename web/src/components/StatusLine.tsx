import { useEffect, useState } from 'react';
import { agoText, nodeName } from '../lib/format';
import { computeStatus } from '../lib/status';
import { useCluster, useTamperedIds } from './ClusterProvider';
import { useActions } from './Toasts';

export function StatusLine() {
  const { snapshot, callApi } = useCluster();
  const { runAction, busy } = useActions();
  const tampered = useTamperedIds();
  const audit = snapshot?.watchdog?.audit;
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  if (!snapshot) {
    return (
      <div className="status-line warn" role="status">
        <span>
          <strong>Connecting to the gateway.</strong> Data appears as soon as it answers.
        </span>
      </div>
    );
  }

  const status = computeStatus(snapshot.nodes ?? [], tampered, audit?.outOfSyncNodes ?? []);
  const repairId = status.repairNodeId;
  const repairName = repairId ? nodeName(repairId) : '';

  return (
    <div className={`status-line ${status.tone === 'ok' ? '' : status.tone}`} role="status" aria-live="polite">
      <span>
        <strong>{status.headline}</strong> {status.detail}
      </span>
      {repairId ? (
        <button
          type="button"
          className="btn"
          disabled={Boolean(busy)}
          onClick={() =>
            runAction(`Repair ${repairName}`, () => callApi(`/api/nodes/${repairId}/repair`, {}), `${repairName}'s ledger repaired from quorum`)
          }
        >
          Repair {repairName} from quorum
        </button>
      ) : (
        audit?.checkedAt && <span className="when">checked {agoText(audit.checkedAt, now)}</span>
      )}
    </div>
  );
}
