import {
  type AddressInput,
  addressInputSchema,
  DELIVERY_METHODS,
  type DeliveryMethod,
  type GroupChoice,
  normaliseMobile,
  type OfferComparison,
  type OrderView,
  PAYMENT_METHODS,
  type Page as PageOf,
  type PaymentMethod,
  type ProductCard,
  type PublicSupplier,
  parseQty,
  type QuoteView,
  windowChoices,
} from '@hm/shared';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { ApiError, call, useAction, useGet } from '../api';
import { money, span, t } from '../format';
import { Button, Card, Facts, Field, Loaded, Page, Problem, Row, Select, Table } from '../ui';

const CITIES = ['Addis Ababa', 'Sheger City'];
interface Chosen {
  offer: OfferComparison;
  name: string;
  qty: number;
}
interface Terms {
  method: DeliveryMethod;
  paymentMethod: PaymentMethod;
  window: number;
}
const TERMS: Terms = { method: 'DELIVERY', paymentMethod: 'CASH', window: 0 };

/** An order for somebody who calls. The code in the SMS proves that the caller agrees (FR-ORD-08). */
export function AssistedPage() {
  const navigate = useNavigate();
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [place, setPlace] = useState({
    city: CITIES[0] ?? '',
    landmark: '',
    directions: '',
    lat: '',
    lng: '',
  });
  const [chosen, setChosen] = useState<Chosen[]>([]);
  const [terms, setTerms] = useState<Record<string, Terms>>({});
  const [code, setCode] = useState('');
  const [key] = useState(() => crypto.randomUUID());

  const mobile = normaliseMobile(phone);
  const pin = { lat: Number(place.lat), lng: Number(place.lng) };
  const address = addressInputSchema.safeParse({
    label: 'Order by phone',
    city: place.city,
    landmark: place.landmark,
    phone: mobile,
    pin,
    ...(place.directions.trim() ? { directions: place.directions } : {}),
  });
  const branches = [...new Map(chosen.map(({ offer }) => [offer.locationId, offer])).values()];
  const items = chosen.map(({ offer, qty }) => ({ offerId: offer.offerId, qty }));

  const quote = useAction(async () => {
    if (!address.success) throw new ApiError({ message: 'Please check the phone number and the place.' });
    const groups = await Promise.all(
      branches.map((offer) => toGroup(offer, terms[offer.locationId] ?? TERMS)),
    );
    const request = { address: address.data, items, groups };
    return { view: await call<QuoteView>('POST', '/admin/assisted-orders/quote', request), request };
  });
  const sendCode = useAction(() => call('POST', '/admin/assisted-orders/otp', { phone: mobile }));
  const order = useAction(
    () =>
      call<OrderView>(
        'POST',
        '/admin/assisted-orders',
        {
          phone: mobile,
          code,
          ...(name.trim() ? { name: name.trim() } : {}),
          ...quote.data?.request,
          quoteHash: quote.data?.view.quoteHash,
        },
        key,
      ),
    ({ id }) => void navigate(`/orders/${id}`),
  );
  /** Anything that changes the price needs a new calculation. */
  const again = () => quote.reset();

  return (
    <Page title="Phone order" about="For customers who call. Read the total aloud before you send the code.">
      <Card title="1. Who and where">
        <div className="grid gap-3 md:grid-cols-2">
          <Field
            label="Mobile number of the caller"
            type="tel"
            value={phone}
            onChange={(value) => {
              setPhone(value);
              again();
            }}
          />
          <Field
            label="Name"
            hint="Needed when the caller has no account"
            value={name}
            onChange={setName}
            maxLength={80}
          />
          <Select
            label="City"
            value={place.city}
            options={CITIES.map((value) => ({ value, label: value }))}
            onChange={(city) => {
              setPlace({ ...place, city });
              again();
            }}
          />
          <Field
            label="Landmark"
            value={place.landmark}
            onChange={(landmark) => {
              setPlace({ ...place, landmark });
              again();
            }}
          />
          <Field
            label="Latitude"
            hint="From Google Maps, for example 9.03"
            inputMode="decimal"
            value={place.lat}
            onChange={(lat) => {
              setPlace({ ...place, lat });
              again();
            }}
          />
          <Field
            label="Longitude"
            hint="For example 38.76"
            inputMode="decimal"
            value={place.lng}
            onChange={(lng) => {
              setPlace({ ...place, lng });
              again();
            }}
          />
          <Field
            label="Directions"
            value={place.directions}
            onChange={(directions) => {
              setPlace({ ...place, directions });
              again();
            }}
          />
        </div>
      </Card>
      <Card title="2. Goods">
        <Goods
          pin={address.success ? address.data.pin : undefined}
          onAdd={(item) => {
            setChosen([...chosen.filter(({ offer }) => offer.offerId !== item.offer.offerId), item]);
            again();
          }}
        />
        <Table
          rows={chosen}
          rowKey={({ offer }) => offer.offerId}
          columns={[
            { title: 'Item', cell: (item) => item.name },
            { title: 'Shop', cell: ({ offer }) => `${offer.supplierName}, ${offer.locationName}` },
            { title: 'Quantity', cell: ({ offer, qty }) => `${qty / 1000} ${t(`unit.${offer.unit}`)}` },
            { title: 'Price', cell: ({ offer }) => money(offer.unitPrice) },
            {
              title: 'Remove',
              cell: ({ offer }) => (
                <Button
                  kind="danger"
                  onClick={() => {
                    setChosen(chosen.filter((item) => item.offer.offerId !== offer.offerId));
                    again();
                  }}
                >
                  Remove
                </Button>
              ),
            },
          ]}
        />
      </Card>
      {branches.length > 0 ? (
        <Card title="3. Delivery and payment">
          {branches.map((offer) => (
            <BranchTerms
              key={offer.locationId}
              offer={offer}
              terms={terms[offer.locationId] ?? TERMS}
              onChange={(next) => {
                setTerms({ ...terms, [offer.locationId]: next });
                again();
              }}
            />
          ))}
          <Problem error={quote.error} />
          <div>
            <Button busy={quote.isPending} onClick={() => quote.mutate()}>
              Calculate the total
            </Button>
          </div>
        </Card>
      ) : null}
      {quote.data ? (
        <Card title="4. Confirm with a code">
          <Total quote={quote.data.view} />
          <Row>
            <Button kind="plain" busy={sendCode.isPending} onClick={() => sendCode.mutate()}>
              {sendCode.isSuccess ? 'Send another code' : 'Send code by SMS'}
            </Button>
            <Field
              label="Code that the caller reads aloud"
              inputMode="numeric"
              maxLength={6}
              value={code}
              onChange={(value) => setCode(value.replace(/\D/g, ''))}
            />
            <Button disabled={code.length !== 6} busy={order.isPending} onClick={() => order.mutate()}>
              Place the order
            </Button>
          </Row>
          <Problem error={sendCode.error ?? order.error} />
        </Card>
      ) : null}
    </Page>
  );
}

const Total = ({ quote }: { quote: QuoteView }) => (
  <Facts
    items={[
      ...quote.groups.map(
        (group) =>
          [
            group.supplierName,
            `${money(group.items)} + delivery ${money(group.deliveryFee)} = ${money(group.total)}`,
          ] as const,
      ),
      ...quote.groups
        .filter(({ cashAllowed, total }) => cashAllowed < total)
        .map((group) => [`${group.supplierName}, cash`, `At most ${money(group.cashAllowed)}`] as const),
      ['Total', <strong key="total">{money(quote.total)}</strong>],
    ]}
  />
);

const branchOf = async ({ supplierId, locationId }: OfferComparison) => {
  const supplier = await call<PublicSupplier>('GET', `/suppliers/${supplierId}`);
  return supplier.locations.find(({ id }) => id === locationId);
};
async function toGroup(
  offer: OfferComparison,
  { method, paymentMethod, window }: Terms,
): Promise<GroupChoice> {
  const choice = windowChoices((await branchOf(offer))?.hours ?? [], new Date())[window];
  if (!choice)
    throw new ApiError({ message: `${offer.supplierName} has no free time. Choose another shop.` });
  const times = { windowStart: choice.start.toISOString(), windowEnd: choice.end.toISOString() };
  return { locationId: offer.locationId, method, paymentMethod, ...times };
}

function BranchTerms({
  offer,
  terms,
  onChange,
}: {
  offer: OfferComparison;
  terms: Terms;
  onChange(terms: Terms): void;
}) {
  const supplier = useGet<PublicSupplier>(`/suppliers/${offer.supplierId}`);
  const hours = supplier.data?.locations.find(({ id }) => id === offer.locationId)?.hours ?? [];
  const windows = windowChoices(hours, new Date()).slice(0, 10);
  return (
    <div className="grid gap-3 md:grid-cols-4 items-end">
      <p className="font-semibold">{offer.supplierName}</p>
      <Select
        label="How"
        value={terms.method}
        options={DELIVERY_METHODS.map((value) => ({
          value,
          label: value === 'PICKUP' ? 'Collects' : 'Delivery',
        }))}
        onChange={(method) => method && onChange({ ...terms, method })}
      />
      <Select
        label="When"
        value={String(terms.window)}
        options={windows.map(({ start, end }, index) => ({
          value: String(index),
          label: span(start.toISOString(), end.toISOString()),
        }))}
        onChange={(window) => onChange({ ...terms, window: Number(window) })}
      />
      <Select
        label="Payment"
        value={terms.paymentMethod}
        options={PAYMENT_METHODS.map((value) => ({ value, label: t(`pay.${value}`) }))}
        onChange={(paymentMethod) => paymentMethod && onChange({ ...terms, paymentMethod })}
      />
    </div>
  );
}

function Goods({ pin, onAdd }: { pin: AddressInput['pin'] | undefined; onAdd(item: Chosen): void }) {
  const [q, setQ] = useState('');
  const [product, setProduct] = useState<ProductCard | null>(null);
  const [qty, setQty] = useState('10');
  const wanted = parseQty(qty);
  const products = useGet<PageOf<ProductCard>>('/products', { q: q.trim(), limit: 10 }, q.trim().length > 1);
  const offers = useGet<PageOf<OfferComparison>>(
    `/products/${product?.id}/offers`,
    { qty: wanted ?? undefined, unit: product?.unit, lat: pin?.lat, lng: pin?.lng, limit: 10 },
    product !== null && wanted !== null && wanted > 0,
  );
  return (
    <>
      <Row>
        <Field
          label="Search an item"
          value={q}
          onChange={(value) => {
            setQ(value);
            setProduct(null);
          }}
        />
        <Field
          label={product ? `Quantity (${t(`unit.${product.unit}`)})` : 'Quantity'}
          inputMode="decimal"
          value={qty}
          onChange={setQty}
        />
      </Row>
      {product === null && products.data ? (
        <Row>
          {products.data.items.map((item) => (
            <Button key={item.id} kind="plain" onClick={() => setProduct(item)}>
              {item.name.en}
            </Button>
          ))}
          {products.data.items.length === 0 ? <p>No item found.</p> : null}
        </Row>
      ) : null}
      {product ? (
        <Loaded query={offers}>
          {({ items }) => (
            <Table
              rows={items}
              rowKey={({ offerId }) => offerId}
              columns={[
                {
                  title: product.name.en,
                  cell: ({ supplierName, locationName }) => `${supplierName}, ${locationName}`,
                },
                {
                  title: 'Price',
                  cell: ({ unitPrice, unit }) => `${money(unitPrice)} per ${t(`unit.${unit}`)}`,
                },
                {
                  title: 'With delivery',
                  cell: ({ deliveredTotal, qty: sold, unit }) =>
                    deliveredTotal === undefined
                      ? 'Enter the place first'
                      : `${money(deliveredTotal)} for ${sold / 1000} ${t(`unit.${unit}`)}`,
                },
                {
                  title: 'Choose',
                  cell: (offer) =>
                    offer.orderable ? (
                      <Button
                        kind="plain"
                        onClick={() => onAdd({ offer, name: product.name.en, qty: offer.qty })}
                      >
                        Add
                      </Button>
                    ) : offer.reason ? (
                      t(`problem.${offer.reason}`)
                    ) : null,
                },
              ]}
            />
          )}
        </Loaded>
      ) : null}
    </>
  );
}
