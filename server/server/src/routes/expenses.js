const express = require('express');
const router = express.Router();
const ExpenseClaim = require('../models/ExpenseClaim');
const { sendPhoto } = require('../utils/photo');
const { sendToEmployee } = require('../utils/realtime');

const LIST_FIELDS = '-receiptData'; // photo list me nahi (alag se /:id/photo se aati hai)

router.get('/', async (req, res) => {
  try {
    res.json(await ExpenseClaim.find({}, LIST_FIELDS).sort({ date: -1, createdAt: -1 }).limit(1000));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/', async (req, res) => {
  try {
    const { receiptData, receiptMime, hasReceipt, reviewedAt, reviewNote, ...body } = req.body || {};
    const expense = await ExpenseClaim.create({
      ...body,
      id: `exp_${Date.now()}`,
      status: 'PENDING',
    });
    const out = expense.toObject();
    delete out.receiptData;
    res.status(201).json(out);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// GET /api/expenses/:id/photo -> kharche ki photo / receipt
router.get('/:id/photo', async (req, res) => {
  try {
    const c = await ExpenseClaim.findOne({ id: req.params.id });
    if (!c || !c.receiptData) return res.status(404).json({ error: 'Photo nahi mili' });
    sendPhoto(res, c.receiptData, c.receiptMime);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/:id', async (req, res) => {
  try {
    const { status } = req.body || {}; // 'APPROVED' | 'REJECTED'
    if (!['APPROVED', 'REJECTED'].includes(status)) return res.status(400).json({ error: 'status APPROVED ya REJECTED hona chahiye' });
    const reviewNote = String((req.body || {}).reviewNote || '').trim().slice(0, 300);
    const expense = await ExpenseClaim.findOneAndUpdate(
      { id: req.params.id },
      { $set: { status, reviewNote, reviewedAt: new Date().toISOString() } },
      { new: true, projection: LIST_FIELDS }
    );
    if (!expense) return res.status(404).json({ error: 'Expense claim not found' });
    sendToEmployee(expense.employeeId, 'expense-updated', { id: expense.id, status });
    res.json(expense);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
