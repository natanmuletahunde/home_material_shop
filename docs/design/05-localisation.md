# Stage H: Ethiopian localisation

Implements SRS section 17. **All Amharic text here is a draft and needs review by a native speaker** (LOC-08).

## 1. Languages

- Release 1: English and Amharic. Afaan Oromo later, by adding one translation file and the `om` text in categories and products.
- First launch asks for the language before anything else. It can be changed in Profile at any time.
- Missing translations fall back to English and are reported during testing.
- Amharic text can be taller and wider than English, so buttons must grow with their text and never cut it off.

## 2. Money

| Language | Format |
|---|---|
| English | `ETB 1,980.00` |
| Amharic | `1,980.00 ብር` |

Prices always say whether VAT is included.

## 3. Phone numbers

| Typed | Stored |
|---|---|
| `0911 234 567` | `+251911234567` |
| `911234567` | `+251911234567` |
| `+251 711 234 567` | `+251711234567` |
| `0111234567` | Rejected for login (landline); accepted as a shop phone |

Mobile numbers must match `^\+251[79]\d{8}$`. The numbers above are examples only.

## 4. Addresses

Many places have no street name or house number, so the form is built around **pin + landmark + phone**.

| Field | Needed | Example |
|---|---|---|
| City | Yes | Addis Ababa |
| Pin on map | Yes | Dropped by the customer, or by phone location |
| Landmark | Yes | "Behind the blue mosque" |
| Contact phone at the site | Yes | May differ from the account |
| Region | Filled from city | |
| Sub-city, woreda, kebele | Optional | Shown only where they apply |
| Directions | Optional | "Second gravel road on the left" |
| Photo of the entrance | Optional | |

**Truck access** is asked for heavy goods: road type (asphalt, cobblestone, gravel, dirt), largest vehicle that can enter (pickup, light, medium, heavy), and whether people are available to unload.

Region, city and sub-city lists are data that administrators can edit, because boundaries change. The official list must be sourced before launch.

## 5. Dates and time

- **Calendar:** the user chooses Ethiopian or Gregorian. The Ethiopian calendar has 13 months.
- **Clock:** Ethiopian time counts from 6:00 in the morning. A delivery "at 2:00" can mean two different times, so the app **always shows the part of the day**, and shows both clocks for delivery times.

| International | Ethiopian clock | Shown in Amharic mode |
|---|---|---|
| 8:00 am | 2:00, morning | ጠዋት 2:00 (8:00 AM) |
| 2:00 pm | 8:00, afternoon | ከሰዓት 8:00 (2:00 PM) |
| 7:00 pm | 1:00, evening | ምሽት 1:00 (7:00 PM) |

Calendar values checked on this computer, for use as test cases:

| Gregorian | Ethiopian |
|---|---|
| 11 September 2026 | Meskerem 1, 2019 |
| 26 December 2026 | Tahsas 17, 2019 |
| 7 January 2027 | Tahsas 29, 2019 |
| 11 September 2027 | Pagumen 6, 2019 (leap year) |
| 12 September 2027 | Meskerem 1, 2020 |

The app uses its own small conversion function, tested against Node's built-in calendar. Phones may not all support the Ethiopian calendar in the same way.

## 6. Units

| Material | Sold as | Compared as |
|---|---|---|
| Cement | Quintal, 50 kg bag | ETB per quintal |
| Rebar | Bar (12 m), kg, quintal | ETB per kg |
| Sand, aggregate | m³, truckload with stated m³ | ETB per m³ |
| Blocks, bricks | Piece | ETB per piece |
| Roofing sheet | Sheet, metre | ETB per m² |
| Tiles | m², carton with stated m² | ETB per m² |
| Pipe | Piece with stated length | ETB per metre |
| Cable | Roll, metre | ETB per metre |
| Paint | Bucket with stated litres | ETB per litre |

**Rebar weight** per metre is approximately diameter² ÷ 162 (diameter in mm). A 12 mm bar of 12 m weighs about 10.7 kg. This is the **theoretical** weight, and the app says so, because real bars can be lighter.

A truckload may only be sold with its volume stated. "One truck of sand" alone is rejected.

## 7. Search in Amharic

Several Amharic letters sound the same and are used interchangeably. Before saving and searching, text is normalised:

| Letters | Treated as |
|---|---|
| ሀ ሐ ኀ (and their forms) | ሀ |
| ሰ ሠ | ሰ |
| አ ዐ | አ |
| ጸ ፀ | ጸ |

Each product can also have extra search words, such as "ferro" for rebar, "ሲሚንቶ" and "cement". The list will come from the supplier interviews.

## 8. Slow connections

- Lists load 20 items with small thumbnails; large pictures load only when opened.
- Screens show saved data immediately and refresh in the background, with "Last updated" when offline.
- A "Use less data" switch hides pictures and shows lists instead of maps.
- Every form keeps its content if the connection drops or the app closes.
- Critical updates also go by SMS.
