# P8-4 Web Performance Baseline (Main `c4382a4`)

Measured on `dist-production` exported with `node scripts/check-bundle-modules.mjs dist-production --export` (Lighthouse CI `@lhci/cli`, Slow 4G preset `rttMs=150`, `throughputKbps=1638.4`, `cpuSlowdownMultiplier=4`, mobile `360x800` DPR 2, 3 runs per route, median).

## Bundle Report Baseline (`dist-production/bundle-report.json`)

- **JS files**: 39
- **Total JS (gzip)**: `1,795,699 B` (`1,753.6 KB`)
- **Shell chunk (`entry-*.js`) gzip**: `289,159 B` (`282.4 KB`)
- **Total modules**: 2,572

## Lighthouse CI Slow-4G Medians (Baseline — Uncompressed Local Server)

| Route | LCP (ms) | TBT (ms) | CLS | JS Transferred | Total Transferred |
|---|---:|---:|---:|---:|---:|
| `/` (Home) | 35,592 | 3,381 | 0.1340 | 5,481,671 B | 6,316,464 B |
| `/restaurant/1` | 33,332 | 2,638 | 0.0004 | 5,471,919 B | 5,902,769 B |
| `/?cart=1` (Cart) | 35,528 | 3,232 | 0.1340 | 5,481,671 B | 6,316,826 B |
| `/orders` (Order tracking) | 818 | 2,386 | 0.0001 | 5,486,205 B | 6,510,305 B |
| `/restaurant-portal` | 35,881 | 2,540 | 0.0002 | 6,096,440 B | 6,531,530 B |

## P8-4 CI Budgets (`perf` job)

- **LCP**: `<= 2,500 ms` on all 5 pages
- **TBT**: `<= 300 ms` on all 5 pages
- **CLS**: `<= 0.1` on all 5 pages
- **Shell chunk gzip (`entry-*.js`)**: `<= 173,495 B` (`<= 60%` of `289,159 B` baseline)
- **Home total transfer (gzipped HTTP)**: `<= 450,000 B` (`~440 KB`)

## CI budget: ratchet until P8-4b

The perf job fails a PR that makes any page more than 10% slower than the P8-4 numbers above (LCP, TBT per page; CLS 0.15; shell gzip 318,000 B). The real targets stay LCP 2,500 ms, TBT 300 ms, CLS 0.1 and shell gzip 173,495 B; P8-4b lowers the ratchet to them.

## P8-4b Progress (Icons shim + Lazy Supabase + Above-the-fold CLS)

- `__common-*.js` raw: `4,171 KB` -> `3,883 KB` (P8-4) -> `3,182 KB` (P8-4b)
- `totalGzip`: `1,795,699 B` -> `1,688,192 B`
- Home `/`: LCP `12,229 ms` -> `11,285 ms`, TBT `2,817 ms` -> `2,077 ms`, JS transfer `1,309 KB` -> `1,184 KB`
- `/orders`: LCP `11,790 ms` -> `10,463 ms`, TBT `2,186 ms` -> `1,921 ms`
- `/restaurant-portal`: LCP `11,528 ms` -> `10,088 ms`, TBT `3,678 ms` -> `2,024 ms`
