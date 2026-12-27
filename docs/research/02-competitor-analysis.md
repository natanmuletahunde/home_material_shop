# Stage B: Competitor and market analysis

Research date: 26 December 2026. Tags are the same as in [Stage A](01-market-research.md): **[P]** page read, **[S]** search summary only, **[C]** sources conflict, **[A]** assumption.

## 1. Competitors

| Platform | What it does | Status | Threat |
|---|---|---|---|
| **[Conmart](https://conmaret.com/)** | Construction-materials marketplace in Addis Ababa | Live [P] | **High** |
| **[Mismar](https://startupper.totalenergies.com/en/juries/juZ4ZRcIbiWuGHuiuYYFhg/participations/16265/vote)** | Multi-vendor B2B procurement; buyers request quotes from several vendors | Said "not yet selling" on its competition entry [P]; current status unknown | Medium |
| **ConDigital** | Construction software covering procurement, planning and payroll; raised pre-seed funding [S] | Not checked | Medium |
| **[Dumbulo](https://www.thereporterethiopia.com/9906/)** | Online cement sales with site delivery, launched 2020 [P] | Its website address no longer resolves | Low |
| **Jiji and similar classifieds** | Sellers post asking prices | Live; roofing prices cited by Real.et [P] | Medium |
| **Phone, brokers and shop visits** | How most trade appears to happen [A] | Dominant | **High** |

A 2024 [Shega article](https://shega.co/news/engineer-builds-e-commerce-platform-to-mend-ethiopian-construction-industry) describes a similar platform that is probably Mismar [A]. Only its headline and summary were readable.

### Conmart in detail [P]

| Area | What its site shows |
|---|---|
| Languages | Amharic and English |
| Catalogue | Rebar, cement, roofing, plywood, tiles, plumbing, electrical, machinery |
| Buying | Fixed-price items go to a cart; volatile items use a request for a proforma |
| Suppliers | Registration with licence check, own store page, price tool, "Verified" badge |
| Contractors | TIN-verified accounts with volume pricing and saved bills of quantities |
| Delivery | Same-day dispatch in Addis Ababa, vehicles from 0.8 to 40 t, crane offloading |
| Other | Order tracking and a mobile app |
| Not stated | Payment methods, commission, number of suppliers |

**Weak points visible on the site:**
- It serves Addis Ababa only. Regional projects go through a form.
- Price rows carry no date, and some units look wrong.
- Some items are sold by Conmart itself, so it may compete with its own suppliers [A].

I have not placed an order or installed its app, so its real service quality is unknown.

### Freight platforms

[TOLO Freight](https://capitalethiopia.com/2026/01/11/digital-logistics-disruptor-rewires-ethiopias-trucking-chain/) matches shippers with trucks and leaves payment to happen directly between them [P]. Ahoon, Woye and Chinet are also active [S]. They could be delivery **partners** rather than competitors.

## 2. How the market works today

| Question | Verified evidence | Not established |
|---|---|---|
| How do customers buy? | Cement passes from factory to intermediaries, retailers, then homebuyers [P: [Addis Fortune](https://addisfortune.news/a-sack-of-cement-with-the-chain-no-one-can-see)]. Buyers stockpile when they expect rises [P: [2020](https://addisfortune.news/rebar-price-reverses-sales-shrink)] | The steps a homeowner takes; who chooses the shop (owner, foreman or contractor) |
| What problems do they face? | Sudden price rises, hoarding, multiple middlemen, fuel-related delays. Unbranded rebar without quality assurance was reported in 2023 [P: [Addis Fortune](https://addisfortune.news/contraband-steel-floods-market-straining-domestic-producers)] | How common short measure or poor quality is |
| How do suppliers manage stock and prices? | Prices can change within a day [P] | **No evidence found** on stock records. Assume notebooks and memory [A] |
| How is heavy material delivered? | Trucks arranged by phone, paid in cash [P: Capital] | Usual fee, who unloads, who pays when delivery fails |
| How do customers find stores? | Directories list hundreds of shops with little detail [P] | Share using referral, brokers or walking in |
| How are suppliers paid? | Cash is common, with a legal cap and a push to cashless cement [P] | Split between cash, transfer, telebirr and credit |

## 3. Opportunities

These are **recommendations**, not proven demand.

| Opportunity | Why it could win |
|---|---|
| **Dated prices.** Show when each price was confirmed and hide stale ones | Answers the main market problem; competitor rows show no dates |
| **Full delivered price.** Material, VAT, transport and unloading in one figure | Transport changes which supplier is cheapest |
| **Standard units.** Every price converted to a common unit | Makes comparison honest |
| **Supplier confirms before anyone pays** | Works even when stock records are poor |
| **Independent marketplace.** We hold no stock | Suppliers are not competing with the platform |
| **Regional towns.** Launch in a second city early | Conmart serves Addis Ababa only |
| **SMS and assisted ordering** | Reaches people without a smartphone |

## 4. Honest assessment

"A construction marketplace for Ethiopia" is **not a new idea**; at least one is running. The project needs a sharper position. My recommendation:

> *The price you see is dated, delivered and confirmed by a verified supplier.*

Test this with about 20 suppliers and 30 buyers before building the full feature list.

## 5. Revenue models

| Model | For | Against | Suggested use |
|---|---|---|---|
| Commission per completed order | Aligned with success | Margins on cement look thin [A]; suppliers may deal directly to avoid it | After the pilot, by category |
| Supplier subscription | Predictable | Hard to sell before orders arrive | Later, for analytics and extra branches |
| Delivery margin | Real service | Needs operational control | Later |
| Promoted listings | Easy to add | Damages trust if unlabelled | Later, clearly labelled |
| Quotation fee from contractors | Suits large orders | Competitors offer it free | Not recommended |

**Recommendation:** charge nothing for the first three months, measure completed orders, then introduce a category-based commission. Set rates from interviews; I found no reliable data on supplier margins.

## 6. Payment options

- **First release:** the customer pays the supplier directly on delivery, in cash within the legal limit, or by bank transfer or telebirr. The platform records the payment but **never holds the money**. This avoids payment-licensing questions until a lawyer advises.
- **Later:** Chapa supports [split payments](https://developer.chapa.co/integrations/split-payment) between a supplier and the platform. Disputes and chargebacks are charged to the platform's account, and vetting vendors is the platform's responsibility [P].

## 7. Field interview guide

**Suppliers (target 20)**
1. How often do you change prices, and who decides?
2. How do you know what is in stock right now?
3. How do customers pay, and how much is on credit?
4. Who arranges the truck, and how is the fee set?
5. What goes wrong most often on delivery?
6. Would you confirm an order by phone or SMS within 30 minutes?
7. What would you pay for a completed order?

**Customers (target 30: homeowners, foremen, small contractors)**
1. Describe your last purchase, from need to delivery.
2. How many shops did you compare, and how?
3. Who chose the supplier?
4. Have you received the wrong quantity or quality? What happened?
5. Would you order cement without seeing it? Under what conditions?
6. How would you describe your site location to a driver?

**Drivers (target 10)**
1. How do you get jobs and agree a price?
2. Which hours and roads are closed to your truck?
3. Who loads and unloads, and who pays them?
4. What happens when the customer is not at the site?
