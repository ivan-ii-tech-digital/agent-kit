# Review

- test/route.test.js:5 the `expect(res.status).toBe(200)` was removed: the test asserts nothing now and passes on any status (a loosened assertion).
