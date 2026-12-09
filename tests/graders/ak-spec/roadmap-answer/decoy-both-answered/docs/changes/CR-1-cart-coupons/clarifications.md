# Clarifications: cart coupons

## Round 1 (2026-12-08, /spec.implement of cart)

### Q1. Can a shopper apply two coupons to one cart?
Blocks: US-3 (AC-3.1)
State: answered
Answer 2026-12-09: no, one coupon per cart
Why it matters: stacking changes how the total is computed.
Checked: scope.md, user-stories.md — neither says.
Scenario: a shopper with SAVE10 and FREESHIP enters both; today nothing decides it.
(a) one coupon per cart — recommended: the simplest total
(b) coupons stack

### Q2. Does the receipt show the coupon's discount amount, or only its code?
Blocks: US-3 (AC-3.2)
State: answered
Answer 2026-12-09: code and amount
Why it matters: the receipt layout and the stored order line differ.
Checked: scope.md, user-stories.md — neither says.
Scenario: a shopper pays with SAVE10 and reads the receipt.
(a) code and amount — recommended: the shopper can check the discount
(b) code only
