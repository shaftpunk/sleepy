# Capacity estimates · Sleepy 1.1

## Measurements

Windows, Node 24.20, synthetic 36-day trace, warm-up and median of 15 calls. Run `node tests/benchmark11.cjs` in a checkout containing 7206a52. The test compares main with the candidate on identical inputs and asserts identical serialized daily output for the trace. Test harness timings do not establish an iPhone frame budget.

| Operation | Median ms | Incremental requests and storage |
| --- | ---: | --- |
| Main next sleep + daily plan | 5.41 | Existing |
| Candidate next sleep + daily plan | 5.66 | None |
| Explanation | One extra prior-wake projection when eligible | No I/O |
| What If duration scenario | 13.07 | No I/O, ephemeral intervals |
| Weekly comparison and transitions | 70.77 | No I/O, on expansion |
| Chronological replay | 75.03 | No I/O, on expansion |
| Admin | Server dependent | One existing report RPC per visit or retry, no writes |
| Pending tracking | Linear in pending bytes | Device only until manual save |

Analytics reuse loaded sessions. No external AI, new timer, background polling or scheduled job. The clock already updates by minute. Recheck long histories on older devices, particularly weekly details and replay. Consider a worker if device traces show sustained blocking. Web precache grew from 3108.42 KiB on main to 3130.70 KiB, about 22.28 KiB per uncached install before compression.

Pending data is a scoped encrypted array with one key and a fresh IV per update. A typical small entry requires hundreds of bytes plus IndexedDB overhead and any note. A panel mount reads local storage. Each manual save rechecks membership and child linkage (three service calls), plus a sleep overlap or wake check where relevant. One normal tracking mutation, then existing scoped refresh. Duplicate confirmations may add one read. No new server table or event stream.

## Illustrative monthly sensitivity, USD

[Supabase Pro pricing](https://supabase.com/pricing) lists a $25 base, 100,000 included MAU then $0.00325 each, 8 GB disk then $0.125 per GB and 250 GB uncached egress then $0.09 per GB. Assume a single project, decimal GB, one authenticated identity per user, ten active days per month, ten entries per active day, 200 KB of uncached responses per active day, 1 KB per stored event including indexes and twelve months of steady-state records. This is a sizing assumption, not a retention policy. Assume 3% Plus conversion. Conversion does not change MAU charges. No revenue or price change is assumed.

One percent of entries go through reconciliation, averaging four extra reads and 12 KB additional responses per replay. These are illustrative payloads. Baseline GB per MAU are 0.002 egress and 0.0012 disk. Additional egress is 0.000012 GB per MAU. Planning, replay and weekly features add zero data-service calls.

| MAU | Plus accounts | Extra reads | Baseline subtotal | Extra egress | New subtotal |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1,000 | 30 | 4,000 | 25.00 | 0.00 | 25.00 |
| 10,000 | 300 | 40,000 | 25.50 | 0.00 | 25.50 |
| 100,000 | 3,000 | 400,000 | 39.00 | 0.00 | 39.00 |
| 1,000,000 | 30,000 | 4,000,000 | 3256.50 | 1.08 | 3257.58 |
| 7,000,000 | 210,000 | 28,000,000 | 24736.50 | 7.56 | 24744.06 |

These subtotals exclude scaled compute, replicas, backups, realtime messages and peak connections, functions, web hosting, notifications, payment fees, support, tax, discounts and custom contracts. Seven million MAU implies 700 million tracking mutations per month, about 270 per second averaged across 30 days before bursts or reads. Benchmark peak writes and realtime capacity with synthetic data before budgeting. The local tests do not establish production capacity.
