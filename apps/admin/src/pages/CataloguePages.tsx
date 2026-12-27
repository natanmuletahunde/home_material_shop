import {
  type CategoryInput,
  type CategoryView,
  categoryInputSchema,
  PRODUCT_STATUSES,
  type ProductInput,
  type ProductStatus,
  type ProductView,
  productInputSchema,
  UNITS,
  type Unit,
} from '@hm/shared';
import { useState } from 'react';
import { ApiError, call, uploadPicture, useAction, useGet, useList } from '../api';
import { t, words } from '../format';
import {
  AskReason,
  Badge,
  Button,
  Card,
  Check,
  Field,
  List,
  Loaded,
  Page,
  Photos,
  Problem,
  Row,
  Select,
  Table,
} from '../ui';

const useCategories = () => useGet<CategoryView[]>('/admin/categories');
const listOf = (text: string) =>
  text
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
/** The shared rules find mistakes before anything is sent. */
function checked<T>(
  result: { success: true; data: T } | { success: false; error: { issues: Array<{ path: PropertyKey[] }> } },
): T {
  if (result.success) return result.data;
  const fields = [...new Set(result.error.issues.map(({ path }) => path.join('.')))];
  throw new ApiError({
    message: 'Please check these fields',
    fields: fields.map((path) => ({ path, message: '' })),
  });
}

export function CategoriesPage() {
  const categories = useCategories();
  const [open, setOpen] = useState<CategoryView | 'new' | null>(null);
  return (
    <Page title="Categories" about="They decide the units, and how long a price stays valid.">
      <div>
        <Button onClick={() => setOpen('new')}>New category</Button>
      </div>
      {open ? (
        <CategoryForm
          key={open === 'new' ? 'new' : open.id}
          category={open === 'new' ? undefined : open}
          onDone={() => setOpen(null)}
        />
      ) : null}
      <Loaded query={categories}>
        {(list) => (
          <Table
            rows={list}
            rowKey={({ id }) => id}
            columns={[
              { title: 'Name', cell: ({ category }) => category.name.en },
              { title: 'Amharic', cell: ({ category }) => category.name.am },
              { title: 'Compared by', cell: ({ category }) => t(`unit.${category.comparisonUnit}`) },
              { title: 'Price valid', cell: ({ category }) => `${category.priceValidHours} hours` },
              {
                title: 'Status',
                cell: ({ category }) => (
                  <Badge
                    code={category.active ? 'ACTIVE' : 'RETIRED'}
                    text={category.active ? 'Active' : 'Retired'}
                  />
                ),
              },
              {
                title: 'Change',
                cell: (category) => (
                  <Button kind="plain" onClick={() => setOpen(category)}>
                    Change
                  </Button>
                ),
              },
            ]}
          />
        )}
      </Loaded>
    </Page>
  );
}

const EMPTY: CategoryInput = {
  name: { en: '', am: '' },
  comparisonUnit: 'PIECE',
  sellingUnits: ['PIECE'],
  priceValidHours: 168,
  nonCashOnly: false,
  sortOrder: 100,
  active: true,
};
function CategoryForm({ category, onDone }: { category?: CategoryView; onDone(): void }) {
  const [input, setInput] = useState(category?.category ?? EMPTY);
  const [licence, setLicence] = useState(input.requiredLicence?.join(', ') ?? '');
  const change = (part: Partial<CategoryInput>) => setInput({ ...input, ...part });
  const save = useAction(async () => {
    const words = listOf(licence);
    const { requiredLicence: _old, ...rest } = input;
    const body = checked(
      categoryInputSchema.safeParse({ ...rest, ...(words.length ? { requiredLicence: words } : {}) }),
    );
    return category
      ? call('PUT', `/admin/categories/${category.id}`, body)
      : call('POST', '/admin/categories', body);
  }, onDone);
  const toggle = (unit: Unit, on: boolean) =>
    change({
      sellingUnits: on ? [...input.sellingUnits, unit] : input.sellingUnits.filter((item) => item !== unit),
    });
  return (
    <Card title={category ? 'Change category' : 'New category'}>
      <div className="grid gap-3 md:grid-cols-2">
        <Field
          label="Name in English"
          value={input.name.en}
          onChange={(en) => change({ name: { ...input.name, en } })}
        />
        <Field
          label="Name in Amharic"
          value={input.name.am}
          onChange={(am) => change({ name: { ...input.name, am } })}
        />
        <Select
          label="Prices are compared by"
          value={input.comparisonUnit}
          options={UNITS.filter((unit) => unit !== 'TRUCKLOAD' && unit !== 'ROLL').map((value) => ({
            value,
            label: t(`unit.${value}`),
          }))}
          onChange={(value) => value && change({ comparisonUnit: value })}
        />
        <Field
          label="A price stays valid for (hours)"
          type="number"
          min={1}
          max={720}
          value={input.priceValidHours}
          onChange={(value) => change({ priceValidHours: Number(value) })}
        />
        <Field
          label="Licence words, separated by commas"
          hint="The trade licence of a seller must mention one of them. Empty: no check."
          value={licence}
          onChange={setLicence}
        />
        <Field
          label="Place in the list"
          type="number"
          min={0}
          value={input.sortOrder}
          onChange={(value) => change({ sortOrder: Number(value) })}
        />
      </div>
      <fieldset>
        <legend className="font-semibold">Shops may sell by</legend>
        <div className="flex flex-wrap gap-x-5">
          {UNITS.map((unit) => (
            <Check
              key={unit}
              label={t(`unit.${unit}`)}
              checked={input.sellingUnits.includes(unit)}
              onChange={(on) => toggle(unit, on)}
            />
          ))}
        </div>
      </fieldset>
      <Check
        label="Cash is not possible"
        checked={input.nonCashOnly}
        onChange={(nonCashOnly) => change({ nonCashOnly })}
      />
      <Check label="Active" checked={input.active} onChange={(active) => change({ active })} />
      <Problem error={save.error} />
      <Row>
        <Button busy={save.isPending} onClick={() => save.mutate()}>
          Save
        </Button>
        <Button kind="plain" onClick={onDone}>
          Close
        </Button>
      </Row>
    </Card>
  );
}

export function ProductsPage() {
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<ProductStatus | ''>('');
  const [open, setOpen] = useState<ProductView | 'new' | null>(null);
  const products = useList<ProductView>('/admin/products', { q: q.trim(), status });
  const categories = useCategories();
  const nameOf = (id: string) => categories.data?.find((entry) => entry.id === id)?.category.name.en ?? '';
  return (
    <Page title="Products" about="Every shop uses the same item, so that customers can compare prices.">
      <Row>
        <Field label="Search" value={q} onChange={setQ} />
        <Select
          label="Status"
          value={status}
          none="All"
          options={PRODUCT_STATUSES.map((value) => ({ value, label: words(value) }))}
          onChange={setStatus}
        />
        <Button onClick={() => setOpen('new')}>New product</Button>
      </Row>
      {open ? (
        <ProductForm
          key={open === 'new' ? 'new' : open.id}
          product={open === 'new' ? undefined : open}
          categories={categories.data ?? []}
          onDone={() => setOpen(null)}
        />
      ) : null}
      <List
        query={products}
        columns={[
          { title: 'Name', cell: ({ product }) => product.name.en },
          { title: 'Amharic', cell: ({ product }) => product.name.am },
          { title: 'Category', cell: ({ product }) => nameOf(product.categoryId) },
          { title: 'Status', cell: ({ status: code }) => <Badge code={code} text={words(code)} /> },
          {
            title: 'Change',
            cell: (product) =>
              product.status === 'RETIRED' ? null : (
                <Button kind="plain" onClick={() => setOpen(product)}>
                  {product.status === 'PROPOSED' ? 'Check' : 'Change'}
                </Button>
              ),
          },
        ]}
      />
    </Page>
  );
}

function ProductForm({
  product,
  categories,
  onDone,
}: {
  product?: ProductView;
  categories: CategoryView[];
  onDone(): void;
}) {
  const [input, setInput] = useState<ProductInput>(
    product?.product ?? { categoryId: '', name: { en: '', am: '' }, attributes: {} },
  );
  const [searchWords, setSearchWords] = useState(input.searchWords?.join(', ') ?? '');
  const change = (part: Partial<ProductInput>) => setInput({ ...input, ...part });
  const save = useAction(
    async () => {
      const { searchWords: _old, brand, ...rest } = input;
      const other = listOf(searchWords);
      const body = checked(
        productInputSchema.safeParse({
          ...rest,
          ...(brand?.trim() ? { brand } : {}),
          ...(other.length ? { searchWords: other } : {}),
        }),
      );
      return product
        ? call('PUT', `/admin/products/${product.id}`, body)
        : call('POST', '/admin/products', body);
    },
    product?.status === 'PROPOSED' ? undefined : onDone,
  );
  const picture = useAction(uploadPicture, (id) =>
    change({ imageUploadIds: [...(input.imageUploadIds ?? []), id] }),
  );
  const retire = useAction(() => call('DELETE', `/admin/products/${product?.id}`), onDone);
  return (
    <Card title={product ? product.product.name.en : 'New product'}>
      <div className="grid gap-3 md:grid-cols-2">
        <Field
          label="Name in English"
          value={input.name.en}
          onChange={(en) => change({ name: { ...input.name, en } })}
        />
        <Field
          label="Name in Amharic"
          value={input.name.am}
          onChange={(am) => change({ name: { ...input.name, am } })}
        />
        <Select
          label="Category"
          value={input.categoryId}
          none="Choose"
          options={categories.map(({ id, category }) => ({ value: id, label: category.name.en }))}
          onChange={(categoryId) => change({ categoryId })}
        />
        <Field label="Brand" value={input.brand ?? ''} onChange={(brand) => change({ brand })} />
        <Field
          label="Other search words, separated by commas"
          hint="How people call it in daily life"
          value={searchWords}
          onChange={setSearchWords}
        />
        <label className="grid gap-1 text-sm font-semibold">
          <span>Add a picture</span>
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) picture.mutate(file);
            }}
          />
        </label>
      </div>
      <Photos urls={product?.imageUrls} label={input.name.en} />
      {picture.isSuccess ? <p>The picture is ready. Save to use it.</p> : null}
      <Problem error={save.error ?? picture.error ?? retire.error} />
      <Row>
        <Button busy={save.isPending || picture.isPending} onClick={() => save.mutate()}>
          Save
        </Button>
        {product?.status === 'ACTIVE' ? (
          <Button kind="danger" busy={retire.isPending} onClick={() => retire.mutate()}>
            Retire
          </Button>
        ) : null}
        <Button kind="plain" onClick={onDone}>
          Close
        </Button>
      </Row>
      {product?.status === 'PROPOSED' ? <DecideProposal product={product} onDone={onDone} /> : null}
    </Card>
  );
}

/** A shop proposed this item. Often it already exists under another name. */
function DecideProposal({ product, onDone }: { product: ProductView; onDone(): void }) {
  const [q, setQ] = useState('');
  const same = useList<ProductView>('/admin/products', { status: 'ACTIVE', q: q.trim() });
  const [mergeIntoId, setMergeInto] = useState('');
  const decide = useAction(
    (body: object) => call('POST', `/admin/products/${product.id}/decision`, body),
    onDone,
  );
  const options = same.data?.pages.flatMap(({ items }) => items) ?? [];
  return (
    <Card title="Proposed by a shop">
      <Row>
        <Button busy={decide.isPending} onClick={() => decide.mutate({ decision: 'APPROVE' })}>
          Approve
        </Button>
        <AskReason
          label="Reject"
          kind="danger"
          question="Reason, visible to the shop"
          busy={decide.isPending}
          onSend={(reason) => decide.mutate({ decision: 'REJECT', reason })}
        />
      </Row>
      <Row>
        <Field label="It already exists: search" value={q} onChange={setQ} />
        <Select
          label="Existing item"
          value={mergeIntoId}
          none="Choose"
          options={options.map(({ id, product: item }) => ({ value: id, label: item.name.en }))}
          onChange={setMergeInto}
        />
        <Button
          kind="plain"
          disabled={!mergeIntoId}
          busy={decide.isPending}
          onClick={() => decide.mutate({ decision: 'MERGE', mergeIntoId })}
        >
          Use the existing item
        </Button>
      </Row>
      <Problem error={decide.error} />
    </Card>
  );
}
