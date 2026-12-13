# MloHub Copy & Voice Guidelines

Short, friendly, action-first copy in both **Swahili** and **English**.

## Standard Button Verbs
| Action | Swahili | English |
|---|---|---|
| Place / start order | Agiza | Order |
| Pay now | Lipa | Pay |
| Accept order | Kubali | Accept |
| Decline order | Kataa | Decline |
| Mark ready | Tayari | Ready |
| Try again / Retry | Jaribu tena | Try again |
| Save changes | Hifadhi | Save |
| Cancel | Ghairi | Cancel |
| View details | Tazama | View |

## Rules
1. **No technical jargon** (never expose RPC names, HTTP codes, UUIDs, or stack traces to customers or merchants).
2. **No ALL CAPS labels** in buttons, headers, or section titles — reserve uppercase strictly for compact status badges (`Badge` / `StatusBadge`).
3. **One language per screen** — every visible string goes through `t()` / `translate()` with exact EN/SW parity (see `docs/swahili-glossary.md`).
4. **Honest totals & times** — always show item subtotal, delivery fee, service fee, and total before Pay, and express ETAs as honest time windows (`25–35 min` / `dakika 25–35`).
