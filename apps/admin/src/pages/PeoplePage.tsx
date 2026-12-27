import { normaliseMobile, ROLES, type Role, type StaffCreated, type UserView } from '@hm/shared';
import { useState } from 'react';
import { useIsAdmin, useMe } from '../App';
import { ApiError, call, useAction, useList } from '../api';
import { words } from '../format';
import { AskReason, Badge, Button, Card, Facts, Field, List, Page, Problem, Row, Select } from '../ui';

export function PeoplePage() {
  const isAdmin = useIsAdmin();
  const me = useMe().data;
  const [q, setQ] = useState('');
  const [role, setRole] = useState<Role | ''>('');
  const people = useList<UserView>('/admin/users', { q: q.trim(), role });
  const change = useAction(({ id, ...body }: { id: string; status: 'ACTIVE' | 'BLOCKED'; reason: string }) =>
    call('PATCH', `/admin/users/${id}`, body),
  );
  return (
    <Page title="People">
      {isAdmin ? <NewStaff /> : null}
      <Row>
        <Field label="Search" hint="Name or phone" value={q} onChange={setQ} />
        <Select
          label="Role"
          value={role}
          none="All"
          options={ROLES.map((value) => ({ value, label: words(value) }))}
          onChange={setRole}
        />
      </Row>
      <Problem error={change.error} />
      <List
        query={people}
        columns={[
          { title: 'Name', cell: ({ name }) => name },
          { title: 'Phone', cell: ({ phone }) => phone },
          { title: 'Roles', cell: ({ roles }) => roles.map((grant) => words(grant.role)).join(', ') },
          { title: 'Status', cell: ({ status }) => <Badge code={status} text={words(status)} /> },
          {
            title: 'Change',
            cell: ({ id, status }) => {
              if (!isAdmin || status === 'DELETED' || id === me?.id) return null;
              const next = status === 'ACTIVE' ? 'BLOCKED' : 'ACTIVE';
              return (
                <AskReason
                  key={status}
                  label={status === 'ACTIVE' ? 'Block' : 'Allow again'}
                  kind={status === 'ACTIVE' ? 'danger' : 'plain'}
                  busy={change.isPending}
                  onSend={(reason) => change.mutate({ id, status: next, reason })}
                />
              );
            },
          },
        ]}
      />
    </Page>
  );
}

function NewStaff() {
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState<'support' | 'admin' | ''>('support');
  const create = useAction(() => {
    const mobile = normaliseMobile(phone);
    if (!mobile) throw new ApiError({ message: 'This is not an Ethiopian mobile number.' });
    return call<StaffCreated>('POST', '/admin/staff', { phone: mobile, name: name.trim(), role });
  });
  if (!open) {
    return (
      <div>
        <Button onClick={() => setOpen(true)}>New staff account</Button>
      </div>
    );
  }
  return (
    <Card title="New staff account">
      {create.data ? (
        <>
          <p className="font-semibold">Write this down now. It is shown only once.</p>
          <Facts
            items={[
              ['Phone', create.data.user.phone],
              ['Password', <code key="password">{create.data.password}</code>],
              [
                'Key for the authenticator app',
                <code key="key">{new URL(create.data.otpauthUrl).searchParams.get('secret')}</code>,
              ],
            ]}
          />
        </>
      ) : (
        <Row>
          <Field
            label="Mobile number"
            hint="It must not have an account yet"
            value={phone}
            onChange={setPhone}
          />
          <Field label="Full name" value={name} onChange={setName} maxLength={80} />
          <Select
            label="Role"
            value={role}
            options={[
              { value: 'support', label: 'Support' },
              { value: 'admin', label: 'Administrator' },
            ]}
            onChange={setRole}
          />
          <Button busy={create.isPending} disabled={name.trim().length < 2} onClick={() => create.mutate()}>
            Create
          </Button>
        </Row>
      )}
      <Problem error={create.error} />
      <div>
        <Button
          kind="plain"
          onClick={() => {
            create.reset();
            setOpen(false);
          }}
        >
          Close
        </Button>
      </div>
    </Card>
  );
}
