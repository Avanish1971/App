// /api/me/recoveries  (sirf employee, sirf FIELD WORK wale): client se wasooli ki recovery bhejna aur apni dekhna
const express = require('express');
const router = express.Router();
const Employee = require('../models/Employee');
const Recovery = require('../models/Recovery');
const { todayIST, nowTimeIST } = require('../utils/time');
const { readPhoto, sendPhoto } = require('../utils/photo');

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const LIST_FIELDS = '-receiptData -chequeData';

async function fieldEmployee(req, res) {
  const emp = await Employee.findOne({ id: req.auth.employeeId });
  if (!emp || emp.status === 'INACTIVE') {
    res.status(403).json({ error: 'Aapki ID band hai' });
    return null;
  }
  if (emp.workType !== 'FIELD_WORK') {
    res.status(403).json({ error: 'Recovery sirf Field Work wale employee ke liye hai' });
    return null;
  }
  return emp;
}

// Note ki ginti: poora (0 ya usse zyada) ank hi chalega, khali nahi
function count(v) {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n <= 100000 ? n : null;
}

router.get('/', async (req, res) => {
  try {
    if (!(await fieldEmployee(req, res))) return;
    res.json(await Recovery.find({ employeeId: req.auth.employeeId }, LIST_FIELDS).sort({ submittedAt: -1 }).limit(200));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/', async (req, res) => {
  try {
    const emp = await fieldEmployee(req, res);
    if (!emp) return;
    const b = req.body || {};
    const clean = (v, max) => String(v || '').trim().slice(0, max);

    const partyName = clean(b.partyName, 150);
    if (partyName.length < 2) return res.status(400).json({ error: 'Kisse recovery ki (party / client ka naam) likhna zaroori hai' });
    if (!['CASH', 'CHEQUE'].includes(b.mode)) return res.status(400).json({ error: 'Cash ya Cheque chuno' });

    const date = String(b.date || todayIST());
    if (!DATE_RE.test(date) || date > todayIST()) return res.status(400).json({ error: 'Recovery ki date galat hai' });

    let n500 = 0;
    let n200 = 0;
    let n100 = 0;
    let cashAmount = 0;
    let chequeAmount = 0;
    let chequeNumber = '';
    let chequeBank = '';
    let chequeImg = null;

    if (b.mode === 'CASH') {
      const a = count(b.notes500);
      const c = count(b.notes200);
      const d = count(b.notes100);
      if (a === null || c === null || d === null) {
        return res.status(400).json({ error: '500, 200 aur 100 ke notes ki ginti bharna zaroori hai (nahi hain to 0 likho)' });
      }
      n500 = a;
      n200 = c;
      n100 = d;
      cashAmount = n500 * 500 + n200 * 200 + n100 * 100;
      if (cashAmount <= 0) return res.status(400).json({ error: 'Kam se kam ek note ki ginti 0 se zyada honi chahiye' });
    } else {
      chequeAmount = Math.round(Number(b.chequeAmount) * 100) / 100;
      if (!Number.isFinite(chequeAmount) || chequeAmount <= 0 || chequeAmount > 100000000) return res.status(400).json({ error: 'Cheque ki rakam sahi likho' });
      chequeNumber = clean(b.chequeNumber, 30);
      if (!/^[A-Za-z0-9\- ]{3,30}$/.test(chequeNumber)) return res.status(400).json({ error: 'Cheque number sahi likho' });
      chequeBank = clean(b.chequeBank, 80);
      chequeImg = readPhoto(b.chequeBase64, b.chequeMime);
      if (!chequeImg) return res.status(400).json({ error: 'Cheque ki photo lagana zaroori hai (JPG/PNG, max 2 MB)' });
    }

    const receipt = readPhoto(b.receiptBase64, b.receiptMime);
    if (!receipt) return res.status(400).json({ error: 'Recovery ki receipt ki photo lagana zaroori hai (JPG/PNG, max 2 MB)' });

    const rec = await Recovery.create({
      id: `rec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      employeeId: emp.id,
      employeeName: emp.fullName,
      date,
      time: nowTimeIST(),
      partyName,
      mode: b.mode,
      notes500: n500,
      notes200: n200,
      notes100: n100,
      cashAmount,
      chequeAmount,
      chequeNumber,
      chequeBank,
      totalAmount: b.mode === 'CASH' ? cashAmount : chequeAmount,
      remarks: clean(b.remarks, 300),
      receiptData: receipt,
      receiptMime: b.receiptMime,
      chequeData: chequeImg || undefined,
      chequeMime: chequeImg ? b.chequeMime : undefined,
      status: 'PENDING',
      submittedAt: new Date().toISOString(),
    });
    const out = rec.toObject();
    delete out.receiptData;
    delete out.chequeData;
    res.status(201).json(out);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/:id/photo/:kind', async (req, res) => {
  try {
    if (!['receipt', 'cheque'].includes(req.params.kind)) return res.status(400).json({ error: 'kind galat hai' });
    const r = await Recovery.findOne({ id: req.params.id, employeeId: req.auth.employeeId });
    const data = r && (req.params.kind === 'receipt' ? r.receiptData : r.chequeData);
    if (!data) return res.status(404).json({ error: 'Photo nahi mili' });
    sendPhoto(res, data, req.params.kind === 'receipt' ? r.receiptMime : r.chequeMime);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
