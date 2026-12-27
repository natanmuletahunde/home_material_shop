import {
  type Decision,
  type LinkView,
  type LocationView,
  SUPPLIER_STATUSES,
  type SupplierStatus,
  type SupplierView,
  type VerificationChecks,
} from '@hm/shared';
import { useState } from 'react';
import { useParams } from 'react-router';
import { useIsAdmin } from '../App';
import { call, useAction, useGet, useList } from '../api';
import { day, mapLink, time, words } from '../format';
import {
  AskReason,
  Badge,
  Button,
  Card,
  Check,
  Facts,
  Field,
  List,
  Loaded,
  OutLink,
  Page,
  Problem,
  Row,
  Select,
  TextArea,
  TextLink,
} from '../ui';

export function SuppliersPage() {
  const [status, setStatus] = useState<SupplierStatus | ''>('');
  const [q, setQ] = useState('');
  const [unchecked, setUnchecked] = useState(false);
  const suppliers = useList<SupplierView>('/admin/suppliers', {
    status,
    q: q.trim(),
    locationCheck: unchecked ? 'NEEDED' : undefined,
  });
  return (
    <Page title="Suppliers" about="Only approved shops are visible to customers.">
      <Row>
        <Field label="Search" hint="Name or TIN" value={q} onChange={setQ} />
        <Select
          label="Status"
          value={status}
          none="All"
          options={SUPPLIER_STATUSES.map((value) => ({ value, label: words(value) }))}
          onChange={setStatus}
        />
        <Check label="Branch position not checked" checked={unchecked} onChange={setUnchecked} />
      </Row>
      <List
        query={suppliers}
        columns={[
          {
            title: 'Shop',
            cell: ({ id, profile }) => <TextLink to={`/suppliers/${id}`}>{profile.tradeName}</TextLink>,
          },
          { title: 'Legal name', cell: ({ profile }) => profile.legalName },
          { title: 'Status', cell: ({ status: code }) => <Badge code={code} text={words(code)} /> },
          { title: 'Licence ends', cell: ({ profile }) => day(`${profile.licence.expiresAt}T09:00:00Z`) },
        ]}
      />
    </Page>
  );
}

interface SupplierFile {
  supplier: SupplierView;
  ownerName: string;
  ownerPhone: string;
  locations: LocationView[];
  reviews: Array<{ decision: Decision; at: string; reason?: string; checks?: VerificationChecks }>;
}

export function SupplierPage() {
  const { id = '' } = useParams();
  const file = useGet<SupplierFile>(`/admin/suppliers/${id}`);
  const isAdmin = useIsAdmin();
  return (
    <Page title={file.data?.supplier.profile.tradeName ?? 'Supplier'}>
      <Loaded query={file}>
        {({ supplier, ownerName, ownerPhone, locations, reviews }) => {
          const { profile } = supplier;
          return (
            <>
              <div>
                <Badge code={supplier.status} text={words(supplier.status)} />
              </div>
              <div className="grid gap-5 lg:grid-cols-2">
                <Card title="Business">
                  <Facts
                    items={[
                      ['Legal name', profile.legalName],
                      ['TIN', profile.tin],
                      ['VAT registered', profile.vatRegistered ? 'Yes' : 'No'],
                      ['Licence', profile.licence.number],
                      ['Licence ends', day(`${profile.licence.expiresAt}T09:00:00Z`)],
                      ['Licensed for', profile.licence.categories.join(', ')],
                      ['Owner', `${ownerName}, ${ownerPhone}`],
                      ...(profile.paymentAccounts ?? []).map(
                        (account) =>
                          [account.provider, `${account.accountNumber}, ${account.accountName}`] as const,
                      ),
                    ]}
                  />
                </Card>
                <Card title="Documents">
                  {supplier.documents.map((document) => (
                    <DocumentRow key={document.id} supplierId={id} document={document} canOpen={isAdmin} />
                  ))}
                  {supplier.documents.length === 0 ? <p>No documents yet.</p> : null}
                </Card>
              </div>
              {locations.map((branch) => (
                <Branch key={branch.id} supplierId={id} branch={branch} canConfirm={isAdmin} />
              ))}
              {isAdmin ? <Decide supplier={supplier} /> : null}
              <Card title="Earlier decisions">
                {reviews.length === 0 ? <p>None yet.</p> : null}
                <ul className="grid gap-2">
                  {[...reviews].reverse().map((review) => (
                    <li key={review.at + review.decision}>
                      <strong>{words(review.decision)}</strong> {time(review.at)}
                      {review.reason ? `: ${review.reason}` : ''}
                      {review.checks ? ` (${review.checks.evidence})` : ''}
                    </li>
                  ))}
                </ul>
              </Card>
            </>
          );
        }}
      </Loaded>
    </Page>
  );
}

/** The link to a private file works for a few minutes, so it is only asked for when needed. */
function DocumentRow({
  supplierId,
  document,
  canOpen,
}: {
  supplierId: string;
  document: SupplierView['documents'][number];
  canOpen: boolean;
}) {
  const open = useAction(() =>
    call<LinkView>('GET', `/admin/suppliers/${supplierId}/documents/${document.id}`),
  );
  return (
    <div className="flex flex-wrap items-center gap-3">
      <span className="font-medium">{words(document.type)}</span>
      <span className="text-stone-600">{time(document.uploadedAt)}</span>
      {open.data ? (
        <OutLink href={open.data.url}>Open in a new tab</OutLink>
      ) : canOpen ? (
        <Button kind="plain" busy={open.isPending} onClick={() => open.mutate()}>
          Get document
        </Button>
      ) : null}
      <Problem error={open.error} />
    </div>
  );
}

function Branch({
  supplierId,
  branch,
  canConfirm,
}: {
  supplierId: string;
  branch: LocationView;
  canConfirm: boolean;
}) {
  const { location } = branch;
  const confirm = useAction((evidence: string) =>
    call('POST', `/admin/suppliers/${supplierId}/locations/${branch.id}/confirm`, { evidence }),
  );
  return (
    <Card title={`Branch: ${location.name}`}>
      <Facts
        items={[
          [
            'Address',
            [location.address.landmark, location.address.subCity, location.address.city]
              .filter(Boolean)
              .join(', '),
          ],
          ['Phone', location.phone],
          [
            'Position',
            <OutLink key="map" href={mapLink(location.pin)}>
              Show on Google Maps
            </OutLink>,
          ],
          ['Position checked', branch.pinVerified ? 'Yes' : 'No'],
          ['Delivers', location.deliveryEnabled ? `up to ${location.maxKm} km` : 'No, pickup only'],
        ]}
      />
      {canConfirm && !branch.pinVerified ? (
        <AskReason
          label="Position is right"
          question="How was it checked?"
          busy={confirm.isPending}
          onSend={(evidence) => confirm.mutate(evidence)}
        />
      ) : null}
      <Problem error={confirm.error} />
    </Card>
  );
}

const CHECKS: ReadonlyArray<[Exclude<keyof VerificationChecks, 'evidence'>, string]> = [
  ['licenceValid', 'The trade licence is genuine and valid'],
  ['tinValid', 'The TIN belongs to this business'],
  ['categoryMatches', 'The licence covers the goods'],
  ['phoneConfirmed', 'The phone was answered by the business'],
  ['locationConfirmed', 'The branch was visited or confirmed'],
];
const NEXT: Record<SupplierStatus, readonly Decision[]> = {
  DRAFT: [],
  SUBMITTED: ['START_REVIEW'],
  UNDER_REVIEW: ['APPROVE', 'REQUEST_CHANGES', 'REJECT'],
  APPROVED: ['SUSPEND'],
  SUSPENDED: ['RESTORE'],
  CHANGES_NEEDED: [],
  REJECTED: ['START_REVIEW'],
};

function Decide({ supplier }: { supplier: SupplierView }) {
  const [checks, setChecks] = useState<Partial<VerificationChecks>>({});
  const [evidence, setEvidence] = useState('');
  const decide = useAction((body: { decision: Decision; reason?: string; checks?: object }) =>
    call('POST', `/admin/suppliers/${supplier.id}/decision`, body),
  );
  const possible = NEXT[supplier.status];
  if (possible.length === 0) return null;
  const complete = CHECKS.every(([key]) => checks[key]) && evidence.trim().length > 1;
  const allChecks = {
    ...Object.fromEntries(CHECKS.map(([key]) => [key, checks[key] ?? false])),
    evidence: evidence.trim(),
  };
  const needsChecks = possible.some((decision) => decision === 'APPROVE' || decision === 'RESTORE');
  return (
    <Card title="Decision">
      {needsChecks ? (
        <fieldset className="grid gap-1">
          <legend className="font-semibold">Everything must be checked before customers see the shop</legend>
          {CHECKS.map(([key, label]) => (
            <Check
              key={key}
              label={label}
              checked={checks[key] ?? false}
              onChange={(on) => setChecks({ ...checks, [key]: on })}
            />
          ))}
          <TextArea label="How was it checked?" value={evidence} onChange={setEvidence} />
        </fieldset>
      ) : null}
      <Row>
        {possible.map((decision) => {
          const label = words(decision);
          if (decision === 'START_REVIEW' || decision === 'APPROVE') {
            const body = decision === 'APPROVE' ? { decision, checks: allChecks } : { decision };
            return (
              <Button
                key={decision}
                busy={decide.isPending}
                disabled={decision === 'APPROVE' && !complete}
                onClick={() => decide.mutate(body)}
              >
                {label}
              </Button>
            );
          }
          return (
            <AskReason
              key={decision}
              label={label}
              kind={decision === 'RESTORE' ? 'plain' : 'danger'}
              question="Reason, visible to the supplier"
              busy={decide.isPending}
              onSend={(reason) =>
                decide.mutate({ decision, reason, ...(decision === 'RESTORE' ? { checks: allChecks } : {}) })
              }
            />
          );
        })}
      </Row>
      <Problem error={decide.error} />
    </Card>
  );
}
