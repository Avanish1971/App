const mongoose = require('mongoose');

// Field work wale employee ki recovery (client se paisa wasooli): cash (500/200/100 ke notes) ya cheque.
// Admin approve kare tabhi "recorded" maani jaati hai (status APPROVED).
const RecoverySchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  employeeId: { type: String, required: true, index: true },
  employeeName: String,
  date: { type: String, required: true, index: true }, // YYYY-MM-DD (IST)
  time: String,
  partyName: { type: String, required: true }, // kisse recovery ki
  mode: { type: String, enum: ['CASH', 'CHEQUE'], required: true },
  notes500: { type: Number, default: 0 },
  notes200: { type: Number, default: 0 },
  notes100: { type: Number, default: 0 },
  cashAmount: { type: Number, default: 0 },
  chequeAmount: { type: Number, default: 0 },
  chequeNumber: String,
  chequeBank: String,
  totalAmount: { type: Number, required: true },
  remarks: String,
  receiptData: Buffer, // recovery ki receipt ki photo
  receiptMime: String,
  chequeData: Buffer, // cheque ki photo (sirf cheque se recovery me)
  chequeMime: String,
  status: { type: String, enum: ['PENDING', 'APPROVED', 'REJECTED'], default: 'PENDING', index: true },
  submittedAt: String, // ISO
  reviewedAt: String, // ISO
  reviewedBy: String,
  reviewNote: String,
}, { timestamps: true, versionKey: false });

RecoverySchema.plugin(require('../utils/tenant').tenantPlugin);

module.exports = mongoose.model('Recovery', RecoverySchema);
