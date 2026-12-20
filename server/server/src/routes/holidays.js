const express = require('express');
const router = express.Router();
const Holiday = require('../models/Holiday');
const { holidayInfo, WEEKLY_OFF } = require('../utils/holidays');
const { todayIST } = require('../utils/time');
const { broadcastEmployees, broadcastAdmin } = require('../utils/realtime');

const isDate = (s) => /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(s || '');

// GET /api/holidays?year=2026 -> weekly off din + us saal ki saari holiday
router.get('/', async (req, res) => {
  try {
    const year = /^\d{4}$/.test(req.query.year || '') ? req.query.year : todayIST().slice(0, 4);
    const holidays = await Holiday.find({ date: { $regex: `^${year}-` } }).sort({ date: 1 }).lean();
    res.json({ weeklyOff: WEEKLY_OFF, holidays });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/holidays/today -> aaj holiday hai ya nahi
router.get('/today', async (req, res) => {
  try {
    res.json(await holidayInfo(todayIST()));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/holidays { date, name }
router.post('/', async (req, res) => {
  try {
    const date = String((req.body && req.body.date) || '').trim();
    const name = String((req.body && req.body.name) || '').trim().slice(0, 80);
    if (!isDate(date)) return res.status(400).json({ error: 'Date galat hai' });
    if (name.length < 2) return res.status(400).json({ error: 'Holiday ka naam likhna zaroori hai (jaise Diwali)' });
    if (await Holiday.findOne({ date })) return res.status(409).json({ error: 'Is date par holiday pehle se lagi hui hai' });
    const by = req.portal ? `${req.portal.name} (${req.portal.position})` : 'Admin';
    const created = await Holiday.create({ id: `hol_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, date, name, createdBy: by });
    broadcastEmployees('holiday-updated', { date });
    broadcastAdmin('holiday-updated', { date });
    res.status(201).json(created.toObject());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/holidays/:id
router.delete('/:id', async (req, res) => {
  try {
    const gone = await Holiday.findOneAndDelete({ id: req.params.id });
    if (!gone) return res.status(404).json({ error: 'Holiday nahi mili' });
    broadcastEmployees('holiday-updated', { date: gone.date });
    broadcastAdmin('holiday-updated', { date: gone.date });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
