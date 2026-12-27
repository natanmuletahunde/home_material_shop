# Stage A: Ethiopian construction-material market research

Research date: 26 December 2026. Desk research only: no supplier or customer has been contacted.

## How to read this document

| Tag | Meaning |
|---|---|
| **[P]** | I read the source page. |
| **[S]** | Seen only in a search-result summary. Confirm before relying on it. |
| **[C]** | Sources conflict. |
| **[A]** | My assumption or inference, not a sourced fact. |

## 1. Main findings

1. **Prices move too fast for a static catalogue.** Cement reportedly rose about 110% within weeks in March 2026 [P: [Horn Frequency](https://thehornfrequency.substack.com/p/sharp-rise-in-cement-prices-hits)]. In July 2026, retail prices reportedly swung by up to ETB 150 per quintal within one day [P: [Addis Fortune](https://addisfortune.news/a-sack-of-cement-with-the-chain-no-one-can-see)].
2. **A direct competitor is already live in Addis Ababa.** Conmart (conmaret.com) has a bilingual catalogue, supplier onboarding, order tracking and a mobile app. See [Stage B](02-competitor-analysis.md).
3. **A cash transaction limit restricts cash on delivery.** Most sources put it at ETB 50,000. At about ETB 2,000 per quintal, that is only 25 quintals of cement.
4. **Google Maps cannot be the source of the supplier list.** Its terms forbid saving business names and addresses, and using its core services in a listings or directory service.
5. **Transport is part of the price, not an extra.** Cement, sand and aggregate are the inputs most sensitive to diesel cost, and regional towns pay more [P: [Birr Metrics](https://birrmetrics.com/fuel-scarcity-grounds-ethiopias-once-booming-construction-sector/)].

## 2. Reference prices

These are for planning only. **Do not load them into the app as live prices.**

| Material | Unit | ETB | VAT | Basis |
|---|---|---|---|---|
| Cement, PPC | quintal (100 kg) | 2,100 | excl. | City bureau list |
| Cement, OPC | quintal | 2,400 | excl. | City bureau list |
| Cement, Dangote | quintal | 1,980 | incl. | Conmart listing |
| Cement, Derba | quintal | 1,740 | incl. | Conmart listing |
| Rebar, local Grade 75 | kg | 200 | excl. | City bureau list |
| Rebar, imported Grade 75 | kg | 205 | excl. | City bureau list |
| Sand | m³ | 6,250 | excl. | City bureau list |
| Gravel 02 | m³ | 5,625 | excl. | City bureau list |
| Stone | m³ | 2,850 | excl. | City bureau list |
| Brick | piece | 30 | excl. | City bureau list |
| EGA roofing, 32 gauge | metre | 930 | incl. | Conmart listing |

- **City bureau list:** Addis Ababa City Design and Construction Works Bureau, fourth quarter of 2018 E.C. I read it through [Real.et](https://real.et/guides/construction-material-prices-in-ethiopia), not the original PDF. Real.et says these prices include loading, unloading and transport [P].
- **Conmart listing:** [price page](https://conmaret.com/construction-material-price-list-in-ethiopia-2026/) [P]. It shows today's date as "Updated", but individual rows have no price date. Some units look wrong; gravel, for example, is priced per "Sheet".
- **Blocks:** a concrete block reportedly rose from about ETB 35 to 85 [P: [Addis Fortune, July 2026](https://addisfortune.news/a-sack-of-cement-with-the-chain-no-one-can-see)].
- **Sand by the truck:** 16 m³ reportedly went from ETB 60,000 to 135,000 [P: [Addis Fortune](https://addisfortune.news/?p=47707), undated, content points to 2026].

**What this means for the product:** units differ by material (quintal, kg, bar, m³, truckload, piece, metre, m²). VAT treatment also differs between sellers. The app must standardise both, or price comparison will mislead customers.

## 3. Supply by category

| Category | What the evidence shows | Listed in register |
|---|---|---|
| Cement | 11 plants plus 3 grinders, 23.8 Mt/yr combined capacity; many plants run at 30-40% of capacity. Lemi National supplies about half the country's cement [P: [Addis Fortune](https://addisfortune.news/a-sack-of-cement-with-the-chain-no-one-can-see)] | 1 |
| Steel | About 190 registered firms in 2020, heavily dependent on imported raw material [P: [Addis Fortune, 2020](https://addisfortune.news/rebar-price-reverses-sales-shrink)] | 3 |
| Sand and aggregate | Coarse-aggregate supply gap in Addis Ababa above 50% [S: AAU thesis]. No dedicated sand seller found online | 0 dedicated; SUP-008 and SUP-015 advertise aggregate |
| Brick and block | Few producers have an online presence | 2 |
| Tile and ceramic | Mostly importers | 4 |
| Roofing | Corrugated and pre-painted (EGA) sheet; resin-bonded tiles | 2 |
| Plumbing | Several local PVC, HDPE and PPR makers | 4 |
| Electrical | Local cable makers plus Addis Ababa distributors | 4 |
| Paint | Local makers and importers | 2 |
| Doors and windows | Many Addis Ababa fabricators; products are mostly **made to order** | 2 |
| General building materials | The largest group and the most useful for launch [A] | 28 |

Doors and windows need a quotation flow rather than add-to-cart. I suggest leaving them out of the first release.

## 4. Supply by city

| City | In register | Comment |
|---|---|---|
| Addis Ababa | 21 | Best coverage in every category |
| Dire Dawa | 6 | Includes a cement plant listing |
| Bahir Dar | 6 | Includes a pipe-fitting manufacturer |
| Hawassa | 4 | General and sanitary shops |
| Mekelle | 2 | More exist in the directory |
| Adama | 1 | One block factory. A pipe factory in the industrial park was seen but not read [S] |
| Bishoftu | 0 | Steel plants are located there, but no retail shop was found |
| Jimma | 0 | One wholesaler appeared in a search summary only |
| Gondar | 0 | One entry, apparently a person's name, so left out |
| Other towns | 12 | Gelan, Kombolcha, Addis Zemen, Asela, Chiro, Nekemte, Harar, Jijiga, Hosaina (2), Alaba Kulito, Jinka |

A low count means a weak online presence, **not** a lack of suppliers. The GoAfrica directory shows 267 results for this category, and I read pages 1 to 4 of 9.

## 5. Candidate supplier register

File: [candidate-suppliers.csv](candidate-suppliers.csv), 52 businesses.

- Every entry has the status **DISCOVERED**. None has been contacted or verified, and none has agreed to join.
- 16 of the 52 state which products they sell. The other 36 show little more than a name and place.
- Opening hours were not stated on any listing. Ratings were not collected.
- **Contact details are not copied.** [2merkato's terms](https://www.2merkato.com/terms-of-use) forbid commercial reproduction without written permission, and GoAfrica signals reference use only. Each row links to its source page.
- Entries that looked like a private person's name were left out.
- Regions use current names. The directories still use the older "SNNPR" [A].

| Status | Meaning | Evidence needed |
|---|---|---|
| DISCOVERED | Found in a public source | Source URL and date |
| CONTACTED | We spoke with the business | Date, channel, staff member |
| VERIFIED | Documents and location checked | Trade licence, TIN, site visit or call record |
| APPROVED | Agreed to join | Signed supplier agreement |

## 6. Google Maps Platform

### What the terms allow

| Topic | Rule | Source |
|---|---|---|
| Scraping | No exporting, bulk download, or saving of business names, addresses or reviews | [Terms 3.2.3(a)](https://cloud.google.com/maps-platform/terms) [P] |
| Directories | Core Services must not be used "in a listings or directory service" | [Terms 3.2.3(d)(iii)](https://cloud.google.com/maps-platform/terms) [P] |
| Other maps | Not with or near a non-Google map in the same app | Terms 3.2.3(e) [P] |
| Place IDs | May be stored indefinitely | [Places policies](https://developers.google.com/maps/documentation/places/web-service/policies) [P] |
| Coordinates | Places and Routes coordinates may be cached for up to 30 days | [Service terms](https://cloud.google.com/maps-platform/terms/maps-service-terms) [P] |
| Attribution | "Google Maps" must stay visible, unaltered and untranslated | Places policies [P] |

**Consequence:** each supplier must drop its own pin and type its own details. That makes the location our data. Google supplies only the base map, address search and distance. Because of the directory clause, confirm the intended use with Google or a Maps partner before launch.

### Coverage and cost

- Ethiopia is not a prohibited territory [P: [list](https://cloud.google.com/maps-platform/terms/maps-prohibited-territories)].
- Map tiles, geocoding, traffic and driving directions are rated good quality for Ethiopia. Speed limits are not available [P: [coverage](https://developers.google.com/maps/coverage)].
- The Routes coverage page does not list Ethiopia by name. Test it with real Addis Ababa routes.

| Product | Free per month | Then, per 1,000 (USD) |
|---|---|---|
| Maps SDK (mobile) | Unlimited | - |
| Dynamic Maps (web) | 10,000 | 7.00 |
| Geocoding | 10,000 | 5.00 |
| Autocomplete | 10,000 | 2.83 |
| Compute Routes, Essentials | 10,000 | 5.00 |
| Places Text or Nearby Search, Pro | 5,000 | 32.00 |

Source: [pricing page](https://developers.google.com/maps/billing-and-pricing/pricing) [P].

### Access needed from you

I had no Maps Platform access, so no Places data was used here. For development you need:

1. A Google Cloud project that you own, with billing enabled and a budget alert.
2. Separate API keys for Android, iOS, web and server, each restricted to its app and APIs.
3. The keys placed in a local `.env` file. **Never share a Google password.**

Whether an Ethiopian-issued card is accepted for billing is **unconfirmed**.

## 7. Legal and regulatory findings

This is research, not legal advice. An Ethiopian lawyer should confirm every row.

| Topic | Finding | Confidence |
|---|---|---|
| Cash limit | A taxpayer may not receive more than ETB 50,000 in cash per transaction, or in total per person or per day, under new Article 81 [P: [YSA](https://ysalawoffice.com/2025/08/19/ethiopias-income-tax-overhaul-key-changes-under-proclamation-no-1395-2025/), [Dablo](https://dablolawfirm.com/whats-changed-under-ethiopias-new-income-tax-amendment-proclamation-no-1395-2025/), [Taza](https://tazalegal.com/update-on-ethiopias-new-income-tax-amendment-proclamation/)]. [Haymanot](https://www.haymanotbelay.com/ethiopias-income-tax-amendment-proclamation-a-comprehensive-overview/) says ETB 30,000 per day | [C] Enacted text not read |
| Withholding tax | Rate raised from 2% to 3%. Thresholds conflict: ETB 10,000 or 20,000 for goods | [C] |
| Cement payments | In November 2024 the trade minister said cashless payment **will become** mandatory for cement [P: [Reporter](https://www.thereporterethiopia.com/42599/)] | Current status unknown |
| Cement sellers | Plants must sell through licensed wholesalers and retailers; large projects may buy directly [P: [Addis Fortune](https://addisfortune.news/a-sack-of-cement-with-the-chain-no-one-can-see)] | Good; rules change often |
| Platform duties | Must verify sellers' identity, address and legitimacy before they trade [P: [Reporter commentary](https://www.thereporterethiopia.com/51498/)] | Secondary source |
| Consumer rights | Return within 7 days; withdrawal within 14 days if disclosure rules were not met; delivery within 30 days unless agreed; refund within 7 days if goods are unavailable [P: same] | Secondary source |
| Local products | Operators must make local products at least 50% of their offer [P: same] | Secondary source |
| Personal data | Register with the Ethiopian Communications Authority; report breaches within 72 hours; transfers abroad need safeguards [P: [Legal 500](https://www.legal500.com/intelligence/ethiopia/privacy/ethiopian-personal-data-protection-law-proclamation-1321-2024-business-compliance-guide)] | Good |
| Data hosting | Several summaries say data collected in Ethiopia must be stored there [S]; the Legal 500 guide states no such general rule | [C] Affects hosting choice |
| SMS | Unregistered sender IDs blocked on Ethio telecom from 8 October 2026 [S: [Twilio](https://www.twilio.com/en-us/guidelines/et/sms)] | Confirm with provider |

## 8. Delivery conditions

- **Addis Ababa restricts trucks by hour.** In 2019, trucks above 3.5 t were barred from 6:30 am to 8:00 pm, and those of 2.5-3.5 t during the morning and evening peaks [P: [Addis Fortune](https://addisfortune.news/?p=5868)]. Saturday daytime was later opened [P: [Capital](https://www.capitalethiopia.com/2019/09/30/truck-ban-lifted-for-saturdays/)]. **Today's hours are unconfirmed**, and the two 2019 reports disagree about medium trucks.
- **Trucking is informal.** One freight-platform founder describes phone calls, paper and cash deals, with trucks empty 30-40% of the time [P: [Capital, January 2026](https://capitalethiopia.com/2026/01/11/digital-logistics-disruptor-rewires-ethiopias-trucking-chain/)]. This is a company's own claim.
- Fuel shortages in 2026 stopped some projects and deliveries [P: Birr Metrics].

## 9. Digital readiness

- 31.1 million internet users, or 22.3% of the population, and 105 million mobile connections in October 2026 [P: [DataReportal](https://datareportal.com/reports/digital-2027-ethiopia)].
- Telebirr has roughly 59-61 million registered users [S].
- **Consequence:** SMS must carry every critical update, and staff need a way to enter phone orders. An app alone would exclude many buyers and small shops.

## 10. What is still missing

| Gap | How to close it |
|---|---|
| No interviews with customers, suppliers or drivers | Field visits; questions are in [Stage B, section 7](02-competitor-analysis.md#7-field-interview-guide) |
| Enacted tax, e-commerce, data and cement texts not read | Lawyer review |
| Current truck hours | Ask the Addis Ababa traffic authority |
| Thin data for Bishoftu, Jimma, Gondar, Adama | Local visits or trade bureau lists |
| Sand and aggregate sellers | Visit loading points; these sellers are barely online |
| Current rebar prices by size | Supplier quotes |
