import { type ComponentProps, type ReactNode, useId, useState } from 'react';
import { Link } from 'react-router';
import { ApiError } from './api';

export function Page({ title, about, children }: { title: string; about?: string; children: ReactNode }) {
  return (
    <main className="p-6 grid gap-5 content-start max-w-6xl">
      <header>
        <h1 className="text-2xl font-bold">{title}</h1>
        {about ? <p className="text-stone-600">{about}</p> : null}
      </header>
      {children}
    </main>
  );
}
export const Card = ({ title, children }: { title?: string; children: ReactNode }) => (
  <section className="border border-stone-300 rounded-lg p-4 grid gap-3 content-start">
    {title ? <h2 className="text-lg font-semibold">{title}</h2> : null}
    {children}
  </section>
);
export const Row = ({ children }: { children: ReactNode }) => (
  <div className="flex flex-wrap items-end gap-3">{children}</div>
);

const KINDS = {
  main: 'bg-brand text-white hover:bg-brand-dark',
  plain: 'border border-brand text-brand bg-white hover:bg-panel',
  danger: 'border border-danger text-danger bg-white hover:bg-red-50',
};
export function Button({
  kind = 'main',
  busy = false,
  disabled,
  ...rest
}: ComponentProps<'button'> & { kind?: keyof typeof KINDS; busy?: boolean }) {
  return (
    <button
      type="button"
      {...rest}
      disabled={disabled || busy}
      className={`min-h-10 px-4 rounded-md font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-default ${KINDS[kind]}`}
    />
  );
}

const TONES = {
  good: 'bg-green-100 text-green-900',
  wait: 'bg-amber-100 text-amber-900',
  bad: 'bg-red-100 text-red-900',
  plain: 'bg-stone-200 text-stone-800',
};
const GOOD = ['APPROVED', 'ACTIVE', 'CONFIRMED', 'COMPLETED', 'DELIVERED', 'RESOLVED', 'VALID'];
const BAD = [
  'REJECTED',
  'SUSPENDED',
  'BLOCKED',
  'DISPUTED',
  'FAILED',
  'DELIVERY_FAILED',
  'DECLINED',
  'VOID',
  'EXPIRED',
];
const PLAIN = ['DRAFT', 'RETIRED', 'CANCELLED', 'DELETED'];
/** The colour repeats the words and never replaces them. */
export function Badge({ code, text }: { code: string; text: string }) {
  const tone = GOOD.includes(code)
    ? 'good'
    : BAD.includes(code)
      ? 'bad'
      : PLAIN.includes(code)
        ? 'plain'
        : 'wait';
  return (
    <span className={`px-2 py-0.5 rounded text-sm font-semibold whitespace-nowrap ${TONES[tone]}`}>
      {text}
    </span>
  );
}

const INPUT = 'min-h-10 w-full px-3 rounded-md border border-stone-400 bg-white';
interface FieldProps extends Omit<ComponentProps<'input'>, 'onChange'> {
  label: string;
  hint?: string;
  onChange?(value: string): void;
}
export function Field({ label, hint, onChange, ...rest }: FieldProps) {
  return (
    <label className="grid gap-1 text-sm font-semibold content-end">
      <span>
        {label}
        {hint ? <span className="block font-normal text-stone-600">{hint}</span> : null}
      </span>
      <input
        {...rest}
        onChange={(event) => onChange?.(event.target.value)}
        className={`${INPUT} font-normal text-base`}
      />
    </label>
  );
}
export function TextArea({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange(value: string): void;
}) {
  return (
    <label className="grid gap-1 text-sm font-semibold">
      <span>{label}</span>
      <textarea
        rows={3}
        maxLength={1000}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={`${INPUT} py-2 font-normal text-base`}
      />
    </label>
  );
}
interface SelectProps<T extends string> {
  label: string;
  value: T | '';
  options: ReadonlyArray<{ value: T; label: string }>;
  /** The text of the empty choice. Without it, something is always chosen. */
  none?: string;
  onChange(value: NoInfer<T> | ''): void;
}
export function Select<T extends string>({ label, value, options, none, onChange }: SelectProps<T>) {
  return (
    <label className="grid gap-1 text-sm font-semibold">
      <span>{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value as T | '')}
        className={`${INPUT} font-normal text-base`}
      >
        {none === undefined ? null : <option value="">{none}</option>}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}
export function Check({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange(on: boolean): void;
}) {
  return (
    <label className="flex items-center gap-2 min-h-8">
      <input
        type="checkbox"
        className="size-5 accent-brand"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      {label}
    </label>
  );
}

export function Problem({ error }: { error: unknown }) {
  if (!error) return null;
  const fields = error instanceof ApiError ? error.fields : [];
  const text = error instanceof ApiError ? error.message : 'No connection to the server. Please try again.';
  return (
    <p role="alert" className="border border-danger text-danger rounded-md px-3 py-2">
      {text}
      {fields.length > 0 ? ` (${fields.join(', ')})` : ''}
    </p>
  );
}

/** Opens a small form that asks for a reason, so nothing important happens with one click. */
export function AskReason({
  label,
  question = 'Reason',
  kind = 'plain',
  busy,
  children,
  onSend,
}: {
  label: string;
  question?: string;
  kind?: keyof typeof KINDS;
  busy?: boolean;
  children?: ReactNode;
  onSend(reason: string): void;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  if (!open) {
    return (
      <Button kind={kind} onClick={() => setOpen(true)}>
        {label}
      </Button>
    );
  }
  return (
    <form
      className="border border-stone-300 bg-panel rounded-md p-3 grid gap-3 basis-full max-w-xl"
      onSubmit={(event) => {
        event.preventDefault();
        onSend(reason.trim());
      }}
    >
      {children}
      <TextArea label={question} value={reason} onChange={setReason} />
      <Row>
        <Button
          type="submit"
          kind={kind === 'plain' ? 'main' : kind}
          busy={busy}
          disabled={reason.trim().length < 5}
        >
          {label}
        </Button>
        <Button kind="plain" onClick={() => setOpen(false)}>
          Close
        </Button>
      </Row>
    </form>
  );
}

interface Loading<T> {
  data: T | undefined;
  error: unknown;
}
export function Loaded<T>({ query, children }: { query: Loading<T>; children(data: T): ReactNode }) {
  if (query.data !== undefined) return children(query.data);
  return query.error ? <Problem error={query.error} /> : <p>Loading…</p>;
}

export interface Column<T> {
  title: string;
  cell(row: T): ReactNode;
}
export function Table<T>({
  rows,
  columns,
  rowKey,
}: {
  rows: readonly T[];
  columns: ReadonlyArray<Column<T>>;
  rowKey(row: T): string;
}) {
  if (rows.length === 0) return <p className="text-stone-600">Nothing here.</p>;
  return (
    <div className="overflow-x-auto border border-stone-300 rounded-lg">
      <table className="w-full text-left">
        <thead className="bg-panel">
          <tr>
            {columns.map(({ title }) => (
              <th key={title} scope="col" className="px-3 py-2 text-sm">
                {title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={rowKey(row)} className="border-t border-stone-200 align-top">
              {columns.map(({ title, cell }) => (
                <td key={title} className="px-3 py-2">
                  {cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface ListQuery<T> extends Loading<{ pages: Array<{ items: T[] }> }> {
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  fetchNextPage(): unknown;
}
export function List<T extends { id: string }>({
  query,
  columns,
}: {
  query: ListQuery<T>;
  columns: ReadonlyArray<Column<T>>;
}) {
  return (
    <Loaded query={query}>
      {({ pages }) => (
        <>
          <Table rows={pages.flatMap(({ items }) => items)} columns={columns} rowKey={({ id }) => id} />
          {query.hasNextPage ? (
            <div>
              <Button kind="plain" busy={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
                Show more
              </Button>
            </div>
          ) : null}
        </>
      )}
    </Loaded>
  );
}

export function Facts({ items }: { items: ReadonlyArray<readonly [name: string, value: ReactNode]> }) {
  return (
    <dl className="grid grid-cols-[minmax(8rem,auto)_1fr] gap-x-4 gap-y-1">
      {items.map(([name, value]) =>
        value === undefined || value === null || value === '' ? null : (
          <div key={name} className="contents">
            <dt className="text-stone-600">{name}</dt>
            <dd>{value}</dd>
          </div>
        ),
      )}
    </dl>
  );
}
export const TextLink = ({ to, children }: { to: string; children: ReactNode }) => (
  <Link to={to} className="text-brand font-semibold underline">
    {children}
  </Link>
);
export const OutLink = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noreferrer" className="text-brand font-semibold underline">
    {children}
  </a>
);
export function Photos({ urls = [], label }: { urls?: string[]; label: string }) {
  const id = useId();
  if (urls.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {urls.map((url, index) => (
        <a key={`${id}${url}`} href={url} target="_blank" rel="noreferrer">
          <img src={url} alt={`${label} ${index + 1}`} className="h-28 rounded border border-stone-300" />
        </a>
      ))}
    </div>
  );
}
