// GET /api/photos/:token — profile photo. Login zaroori hai aur photo sirf usi company ke log dekh sakte hain.
// (App ka Avatar component photo ko login token ke saath fetch karke dikhata hai.)
const express = require('express');
const router = express.Router();
const EmployeePhoto = require('../models/EmployeePhoto');
const { runUnscoped } = require('../utils/tenant');
const { readAuth } = require('../middleware/auth');

router.get('/:token', async (req, res) => {
  try {
    const auth = readAuth(req);
    if (!auth) return res.status(401).json({ error: 'Login zaroori hai' });
    const token = String(req.params.token || '');
    if (!/^[a-f0-9]{32}$/.test(token)) return res.status(404).end();
    const p = await runUnscoped(async () => await EmployeePhoto.findOne({ token }));
    if (!p || p.companyId !== auth.companyId) return res.status(404).end();
    res.set({
      'Content-Type': p.mimeType || 'image/jpeg',
      'Content-Length': p.data.length,
      'Cache-Control': 'private, max-age=86400', // sirf us user ke browser me, 1 din
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    });
    res.send(p.data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
