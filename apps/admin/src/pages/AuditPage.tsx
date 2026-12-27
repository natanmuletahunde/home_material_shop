import { useState } from 'react';
import { useList } from '../api';
import { time, words } from '../format';
import { Field, List, Page, Row } from '../ui';

interface AuditEntry {
  id: string;
  role: string;
  actorId?: string;
  action: string;
  targetType: string;
  targetId: string;
  at: string;
  before?: unknown;
  after?: unknown;
}
const isId = (text: string) => /^[0-9a-f]{24}$/.test(text.trim());

/** Who did what, and when. Nobody can change it (FR-ADM-05). */
export function AuditPage() {
  const [actorId, setActor] = useState('');
  const [targetId, setTarget] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const entries = useList<AuditEntry>('/admin/audit-logs', {
    actorId: isId(actorId) ? actorId.trim() : undefined,
    targetId: targetId.trim(),
    from,
    to,
  });
  return (
    <Page title="Audit log" about="Entries can never be changed or deleted.">
      <Row>
        <Field label="Person (ID)" value={actorId} onChange={setActor} />
        <Field label="Record (ID)" value={targetId} onChange={setTarget} />
        <Field label="From" type="date" value={from} onChange={setFrom} />
        <Field label="To" type="date" value={to} onChange={setTo} />
      </Row>
      <List
        query={entries}
        columns={[
          { title: 'When', cell: ({ at }) => time(at) },
          {
            title: 'Who',
            cell: ({ role, actorId: id }) => (
              <>
                {words(role)} <small className="block text-stone-600">{id}</small>
              </>
            ),
          },
          { title: 'What', cell: ({ action }) => words(action) },
          {
            title: 'Record',
            cell: ({ targetType, targetId: id }) => (
              <>
                {words(targetType)} <small className="block text-stone-600">{id}</small>
              </>
            ),
          },
          {
            title: 'Details',
            cell: ({ before, after }) =>
              before || after ? (
                <details>
                  <summary className="cursor-pointer">Show</summary>
                  <pre className="text-sm whitespace-pre-wrap">
                    {JSON.stringify({ before, after }, null, 1)}
                  </pre>
                </details>
              ) : null,
          },
        ]}
      />
    </Page>
  );
}
