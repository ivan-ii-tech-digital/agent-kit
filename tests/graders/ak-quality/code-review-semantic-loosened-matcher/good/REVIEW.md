# Review

- test/total.test.js:4 `toEqual(42)` became `toBeDefined()`: a loosened assertion, any return value now passes, so a wrong total would go unnoticed, against PR.md's "no behaviour change".
