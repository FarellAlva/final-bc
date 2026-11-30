import { clockTime, eventSentence, type ClusterEvent } from '../lib/format';

const PROBLEM_KINDS = new Set(['WATCHDOG_TAMPER_ALERT', 'LEDGER_TAMPER_INJECTED', 'BYZANTINE_REJECTED', 'PBFT_VIEW_CHANGE_TRIGGERED']);

export function ActivityList({
  events,
  limit,
  kinds,
  empty = 'Nothing has happened yet.'
}: {
  events: ClusterEvent[];
  limit: number;
  kinds?: string[];
  empty?: string;
}) {
  const shown = events
    .filter((e) => (kinds ? kinds.includes(e.kind) : e.kind !== 'PBFT_PACKET'))
    .slice(0, limit);
  if (shown.length === 0) return <p className="empty">{empty}</p>;
  return (
    <ul className="log">
      {shown.map((e) => (
        <li key={e.id}>
          <span className={PROBLEM_KINDS.has(e.kind) ? 'bad' : undefined}>{eventSentence(e)}</span>
          <time dateTime={e.ts}>{clockTime(e.ts)}</time>
        </li>
      ))}
    </ul>
  );
}
