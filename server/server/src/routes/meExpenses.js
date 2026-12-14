// /api/me/expenses  (sirf employee, sirf FIELD WORK wale): apna kharcha add karna aur dekhna
const express = require('express');
const router = express.Router();
const Employee = require('../models/Employee');
const ExpenseClaim = require('../models/ExpenseClaim');
const { todayIST } = require('../utils/time');
const { readPhoto, sendPhoto } = require('../utils/photo');

const CATEGORIES = ['FUEL', 'TRAVEL', 'FOOD', 'ACCOMMODATION', 'CLIENT_MEET', 'TOLL_PARKING', 'OTHER'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const LIST_FIELDS = '-receiptData';

// Sirf field work wala active employee
async function fieldEmployee(req, res) {
  const emp = await Employee.findOne({ id: req.auth.employeeId });
  if (!emp || emp.status === 'INACTIVE') {
    res.status(403).json({ error: 'Aapki ID band hai' });
    return null;
  }
  if (emp.workType !== 'FIELD_WORK') {
    res.status(403).json({ error: 'Kharcha (Expense) sirf Field Work wale employee ke liye hai' });
    return null;
  }
  return emp;
}

const daysAgo = (n) => {
  const d = new Date(`${todayIST()}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};

router.get('/', async (req, res) => {
  try {
    if (!(await fieldEmployee(req, res))) return;
    res.json(await ExpenseClaim.find({ employeeId: req.auth.employeeId }, LIST_FIELDS).sort({ date: -1, createdAt: -1 }).limit(200));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/', async (req, res) => {
  try {
    const emp = await fieldEmployee(req, res);
    if (!emp) return;
    const b = req.body || {};
    if (!CATEGORIES.includes(b.category)) return res.status(400).json({ error: 'Kharche ka type chuno (Petrol, Khana, Travel...)' });
    const amount = Math.round(Number(b.amount) * 100) / 100;
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000) return res.status(400).json({ error: 'Kharche ki rakam sahi likho' });
    const date = String(b.date || todayIST());
    if (!DATE_RE.test(date) || date > todayIST() || date < daysAgo(60)) {
      return res.status(400).json({ error: 'Kharche ki date galat hai (aaj ya pichle 60 din ke andar)' });
    }
    const receipt = readPhoto(b.receiptBase64, b.receiptMime);
    if (!receipt) return res.status(400).json({ error: 'Kharche ki photo ya receipt lagana zaroori hai (JPG/PNG, max 2 MB)' });
    const description = String(b.description || '').trim().slice(0, 300);

    const claim = await ExpenseClaim.create({
      id: `exp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      employeeId: emp.id,
      employeeName: emp.fullName,
      category: b.category,
      amount,
      date,
      description,
      receiptName: `${b.category.toLowerCase()}_${date}.jpg`,
      receiptData: receipt,
      receiptMime: b.receiptMime,
      hasReceipt: true,
      status: 'PENDING',
    });
    const out = claim.toObject();
    delete out.receiptData;
    res.status(201).json(out);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/:id/photo', async (req, res) => {
  try {
    const c = await ExpenseClaim.findOne({ id: req.params.id, employeeId: req.auth.employeeId });
    if (!c || !c.receiptData) return res.status(404).json({ error: 'Photo nahi mili' });
    sendPhoto(res, c.receiptData, c.receiptMime);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
module.exports.CATEGORIES = CATEGORIES;
