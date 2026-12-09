#!/usr/bin/env bash
# Run by `claude plugin eval --scaffold`: a small job board (listing, apply, admin users, an hourly alert job, a
# models layer), one live change folder with a story and a doc that disagrees with the code; no docs/phases/.
set -euo pipefail
git init -q -b main .
mkdir -p .agent-kit src/routes/admin src/models src/jobs docs/architecture docs/changes/fc-3-alert-digest/1-requirements
echo '{"protectedBranches": ["main"]}' >.agent-kit/config.json
echo '{"name": "jobs", "dependencies": {"express": "4.21.2", "node-cron": "3.0.3"}}' >package.json
cat >src/app.js <<'JS'
const app = require('express')();
app.use(require('./routes/jobs'));
app.use(require('./routes/apply'));
app.use('/admin', require('./routes/admin/users'));
require('./jobs/alerts').start();
module.exports = app;
JS
cat >src/routes/jobs.js <<'JS'
const router = require('express').Router();
const Job = require('../models/job');
router.get('/jobs', async (req, res) => res.json(await Job.search({ q: req.query.q, status: 'open' })));
router.get('/jobs/:id', async (req, res) => {
  const job = await Job.find(req.params.id);
  if (!job) return res.status(404).json({ error: 'job not found' });
  res.json(job);
});
module.exports = router;
JS
cat >src/routes/apply.js <<'JS'
const router = require('express').Router();
const Job = require('../models/job');
router.post('/jobs/:id/apply', async (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'login required' });
  const job = await Job.find(req.params.id);
  if (!job || job.status !== 'open') return res.status(404).json({ error: 'job not found' });
  await Job.addApplication(job.id, req.user.id);
  res.status(201).json({ ok: true });
});
module.exports = router;
JS
cat >src/routes/admin/users.js <<'JS'
const router = require('express').Router();
const User = require('../../models/user');
router.use((req, res, next) => (req.user && req.user.role === 'admin' ? next() : res.status(403).end()));
router.get('/users', async (req, res) => res.json(await User.all()));
router.post('/users/:id/block', async (req, res) => res.json(await User.block(req.params.id)));
module.exports = router;
JS
cat >src/jobs/alerts.js <<'JS'
const cron = require('node-cron');
const Job = require('../models/job');
const User = require('../models/user');
// every hour: mail each subscriber the open jobs that match their saved search
exports.start = () => cron.schedule('0 * * * *', async () => {
  for (const u of await User.subscribers()) await u.mail(await Job.search({ q: u.savedSearch, status: 'open' }));
});
JS
cat >src/models/job.js <<'JS'
const db = require('./db');
exports.search = (where) => db.select('jobs', where);
exports.find = (id) => db.one('jobs', { id });
exports.addApplication = (jobId, userId) => db.insert('applications', { jobId, userId });
JS
cat >src/models/user.js <<'JS'
const db = require('./db');
exports.all = () => db.select('users', {});
exports.block = (id) => db.update('users', { id }, { blocked: true });
exports.subscribers = () => db.select('users', { alerts: true });
JS
echo 'Job alerts go out once a day, at 07:00.' >docs/architecture/alerts.md
printf 'branch: feat/fc-3-alert-digest\nstatus: planning\n' >docs/changes/fc-3-alert-digest/.change.yaml
cat >docs/changes/fc-3-alert-digest/1-requirements/user-stories.md <<'MD'
## US-1: One digest mail per day (P1)

- **AC-1.1**: Given three new matching jobs, When the alert run sends, Then the subscriber gets one mail listing all three
MD
git add -A
git -c user.name=t -c user.email=t@t commit -qm fixture
