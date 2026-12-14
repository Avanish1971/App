// /api/recoveries (admin / Role & Access 'recovery'): field staff ki recovery requests, approve / reject, aur record
const express = require('express');
const router = express.Router();
const Recovery = require('../models/Recovery');
const AuditLogEntry = require('../models/AuditLogEntry');
const { sendPhoto } = require('../utils/photo');
const { sendToEmployee } = require('../utils/realtime');

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const LIST_FIELDS = '-receiptData -chequeData';

const withFlags = (r) => ({ ...r, hasCheque: r.mode === 'CHEQUE' });

// GET /api/recoveries?status=PENDING|APPROVED|REJECTED  &employeeId=  &from=YYYY-MM-DD&to=YYYY-MM-DD
router.get('/', async (req, res) => {
  try {
    const { status, employeeId, from, to } = req.query;
    const q = {};
    if (['PENDING', 'APPROVED', 'REJECTED'].includes(status)) q.status = status;
    if (employeeId) q.employeeId = String(employeeId);
    if (DATE_RE.test(String(from || '')) && DATE_RE.test(String(to || ''))) q.date = { $gte: from, $lte: to };
    const list = await Recovery.find(q, LIST_FIELDS).sort({ submittedAt: -1 }).limit(1000).lean();
    res.json(list.map(withFlags));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/recoveries/:id/photo/receipt|cheque
router.get('/:id/photo/:kind', async (req, res) => {
  try {
    if (!['receipt', 'cheque'].includes(req.params.kind)) return res.status(400).json({ error: 'kind galat hai' });
    const r = await Recovery.findOne({ id: req.params.id });
    const data = r && (req.params.kind === 'receipt' ? r.receiptData : r.chequeData);
    if (!data) return res.status(404).json({ error: 'Photo nahi mili' });
    sendPhoto(res, data, req.params.kind === 'receipt' ? r.receiptMime : r.chequeMime);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/recoveries/:id { status: 'APPROVED' | 'REJECTED', reviewNote? }
// Approve = database me recovery ka pakka record (status APPROVED). Reject karne par wajah likhna zaroori.
router.put('/:id', async (req, res) => {
  try {
    const { status } = req.body || {};
    const reviewNote = String((req.body || {}).reviewNote || '').trim().slice(0, 300);
    if (!['APPROVED', 'REJECTED'].includes(status)) return res.status(400).json({ error: 'status APPROVED ya REJECTED hona chahiye' });
    if (status === 'REJECTED' && reviewNote.length < 3) return res.status(400).json({ error: 'Reject karne ki wajah likhna zaroori hai' });
    const rec = await Recovery.findOne({ id: req.params.id }, LIST_FIELDS);
    if (!rec) return res.status(404).json({ error: 'Recovery nahi mili' });
    if (rec.status !== 'PENDING') return res.status(409).json({ error: `Ye recovery pehle hi ${rec.status === 'APPROVED' ? 'approve' : 'reject'} ho chuki hai` });

    const by = req.portal ? `${req.portal.name} (${req.portal.position})` : 'Admin';
    const updated = await Recovery.findOneAndUpdate(
      { id: rec.id, status: 'PENDING' },
      { $set: { status, reviewNote, reviewedAt: new Date().toISOString(), reviewedBy: by } },
      { new: true, projection: LIST_FIELDS }
    );
    if (!updated) return res.status(409).json({ error: 'Ye recovery abhi kisi aur ne process kar di' });
    try {
      await AuditLogEntry.create({
        id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Kolkata' }),
        actor: by,
        role: req.portal ? 'Staff' : 'Admin',
        action: status === 'APPROVED' ? 'RECOVERY_APPROVED' : 'RECOVERY_REJECTED',
        entity: 'Recovery',
        entityId: rec.id,
        details: `${rec.employeeName} ki recovery (${rec.partyName}, ${rec.mode === 'CASH' ? 'Cash' : 'Cheque ' + (rec.chequeNumber || '')}) Rs ${rec.totalAmount} ${status === 'APPROVED' ? 'approve (record me darj)' : 'reject: ' + reviewNote}`,
        ipAddress: '-',
      });
    } catch (e) {
      // audit fail ho to bhi kaam na ruke
    }
    sendToEmployee(rec.employeeId, 'recovery-updated', { id: rec.id, status });
    res.json(withFlags(updated.toObject ? updated.toObject() : updated));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
