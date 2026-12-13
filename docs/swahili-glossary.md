# MloHub Swahili Glossary & Tone Guide

Use this glossary across all customer, restaurant portal, admin, and notification strings so MloHub speaks one natural, polite, concise Tanzanian Swahili everywhere.

## Tone Rules
- **Short and clear**: prefer 3–6 words for buttons, badges, and headings.
- **Natural phrasing**: translate meaning, never word-for-word English syntax.
- **Polite and calm**: use *Tafadhali* where helpful on errors/prompts; never blame the user.
- **No mixed languages** on one screen: keep English and Swahili cleanly separated via `t()`.

## Core Terms

| English | Swahili (Preferred) | Avoid / Notes |
| --- | --- | --- |
| Order | **Oda** | Avoid mixing *Agizo* and *Oda* on the same screen; use *Oda* in customer & kitchen UI |
| Restaurant | **Mgahawa** | Plural: *Migahawa* |
| Kitchen | **Jikoni** / **Jiko** | *Jikoni* (in the kitchen), *Jiko* (the kitchen) |
| Delivery | **Usafirishaji** / **Kufikishiwa** | *Usafirishaji* for mode/fee; *Kufikishiwa* for customer action |
| Takeaway / Pickup | **Chukua mwenyewe** / **Kuchukua mwenyewe** | Short tab label: *Chukua mwenyewe* |
| Dine-in | **Kula mgahawani** | Short badge: *Mgahawani* |
| Menu | **Menyu** | — |
| Dish / Food | **Chakula** (pl. **Vyakula**) | — |
| Cart | **Kikapu** | — |
| Checkout | **Malipo** / **Kamilisha oda** | — |
| Earnings | **Mapato** | — |
| Payout | **Malipo** / **Malipo ya mgahawa** | — |
| Refund | **Marejesho** | — |
| Accept | **Kubali** | — |
| Decline / Reject | **Kataa** | — |
| Cooking / Preparing | **Inapikwa** | — |
| Ready | **Tayari** | — |
| Completed | **Imekamilika** | — |
| Cancelled | **Imeghairiwa** | For restaurant declines, always state the coded reason |
| Sold out today | **Imeisha leo** / **Vimeisha leo** | — |
| Open now | **Wazi sasa** | — |
| Closed | **Imefungwa** | — |
| Paused | **Imesimamishwa** | — |
| Busy | **Kuna shughuli nyingi** | — |
| New | **Mpya** | — |
| Verified kitchen | **Jiko lililothibitishwa** | — |
| Remind restaurant | **Kumbusha mgahawa** | — |
| Call restaurant | **Piga simu mgahawa** | — |
| Help / Support | **Msaada** | — |
| Today / Yesterday | **Leo** / **Jana** | — |
| Minutes | **dakika** (short: **dak**) | — |

## Formatting Standard (`utils/format.ts`)
- **Money**: `TZS 4,500` (integer TZS, comma thousands, no decimals).
- **Distance**: `850 m` (under 1 km), `4.2 km` (1 km and above).
- **Time windows**: `25–35 min` (EN) / `dakika 25–35` (SW).
- **Dates & times** (always `Africa/Dar_es_Salaam`, UTC+3):
  - Same day: `Today 14:05` / `Leo 14:05`
  - Previous day: `Yesterday 19:08` / `Jana 19:08`
  - Older: `Fri 12 Dec` / `Ijumaa 12 Des`
- **Relative times**: `just now` / `sasa hivi`, `5 min ago` / `dakika 5 zilizopita`, `2h ago` / `saa 2 zilizopita`.
- **Counts**: `1 order` / `3 orders` (EN), `oda 1` / `oda 3` (SW).
