import { addisDay, REPORTS, type ReportName, type ReportView } from '@hm/shared';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useGet } from '../api';
import { money, words } from '../format';
import { Button, Field, Loaded, Page, Row, Select, Table } from '../ui';

const DAY_MS = 86_400_000;
type Cell = string | number | undefined;
/** Santim become birr. "averageAnswerMinutes" becomes "Average answer minutes". */
const titleOf = (name: string) =>
  words(name.replace(/Santim$/, '').replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`)) +
  (name.endsWith('Santim') ? ' (birr)' : '');
const shown = (name: string, value: Cell) =>
  name.endsWith('Santim') && typeof value === 'number' ? value / 100 : (value ?? '');

export function toCsv(rows: ReportView['rows'], names: string[]): string {
  const cell = (value: Cell) => {
    const text = String(value ?? '');
    // A spreadsheet would run a text that begins like a formula.
    const safe = typeof value === 'string' && /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return /[",\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
  };
  const lines = rows.map((row) => names.map((name) => cell(shown(name, row[name]))).join(','));
  return [names.map(titleOf).join(','), ...lines].join('\r\n');
}

export function ReportsPage() {
  const [params, setParams] = useSearchParams();
  const name = REPORTS.find((report) => report === params.get('report')) ?? 'orders';
  const [from, setFrom] = useState(() => addisDay(new Date(Date.now() - 29 * DAY_MS)));
  const [to, setTo] = useState(() => addisDay(new Date()));
  const report = useGet<ReportView>(`/admin/reports/${name}`, { from, to });
  return (
    <Page title="Reports">
      <Row>
        <Select<ReportName>
          label="Report"
          value={name}
          options={REPORTS.map((value) => ({ value, label: words(value) }))}
          onChange={(value) => setParams({ report: value })}
        />
        <Field label="From" type="date" value={from} onChange={setFrom} />
        <Field label="To" type="date" value={to} onChange={setTo} />
      </Row>
      <Loaded query={report}>
        {({ rows }) => {
          const names = [...new Set(rows.flatMap((row) => Object.keys(row)))];
          return (
            <>
              <Table<ReportView['rows'][number]>
                rows={rows}
                rowKey={(row) => JSON.stringify(row)}
                columns={names.map((column) => ({
                  title: titleOf(column),
                  cell: (row) => {
                    const value = row[column];
                    return column.endsWith('Santim') && typeof value === 'number'
                      ? money(value)
                      : (value ?? '');
                  },
                }))}
              />
              {rows.length > 0 ? (
                <div>
                  <Button kind="plain" onClick={() => save(`${name}-${from}-${to}.csv`, toCsv(rows, names))}>
                    Save for Excel
                  </Button>
                </div>
              ) : null}
            </>
          );
        }}
      </Loaded>
    </Page>
  );
}

export function save(name: string, text: string): void {
  // The mark at the start tells Excel that the file may contain Amharic letters.
  const url = URL.createObjectURL(new Blob([`\uFEFF${text}`], { type: 'text/csv' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}
