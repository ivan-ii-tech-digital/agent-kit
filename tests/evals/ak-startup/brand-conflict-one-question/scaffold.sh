#!/usr/bin/env bash
# Run by `claude plugin eval --scaffold`: the brand-resume draft (next: 6 voice), a company.md whose pilot
# customers conflict with its audience, and no record/insights.md although the draft cites it.
set -euo pipefail
git init -q -b main .
mkdir -p docs/business/brand docs/business/record
cat >docs/business/brand/brandbook.md <<'MD'
# Brandbook

Status: draft · next: 6 voice

## Audience

Owners of independent e-bike repair shops in German cities with 2 to 6 mechanics. Out: chains and shops inside bike retailers.

## Alternative

Do-it-yourself: driving to a regional wholesaler about half a day a week.

## Position

For independent e-bike repair shops who lose repair days waiting for parts, Partbox is the parts subscription that restocks the 20 parts each shop uses most before they run out. Unlike a regional wholesaler, it comes to the shop.

- Proof: 14 of 20 shops interviewed run out of a part at least weekly (record/insights.md, 2026-10-31).
- Rejects: custom picks and one-off orders.
- Risk: false if shops' top-20 parts differ so much month to month that a fixed box misses them.

## Proof points

- 14 of 20 shops run out weekly (record/insights.md, 2026-10-31).
- Assumption: a box saves half a day a week — validate via a concierge run with 5 shops.

## Truth lists

- True now: we restock the 20 most-used parts.
- Aspirational: next-day delivery anywhere in Germany.
- Stop saying: "all parts for every bike".
MD
cat >docs/business/record/company.md <<'MD'
# Company

## Venture

Partbox: a monthly parts box for e-bike repair shops.

## Stage

Pilot since 2026-11-01 with 3 customers, all regional bike chains with 10 or more workshops each (the founder, 2026-11-20).

## Metrics

## Runway

## The ask

## History
MD
