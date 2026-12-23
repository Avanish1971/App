require('dotenv').config();
const path = require('path');
const express = require('express');
const cors = require('cors');
const connectDB = require('./db');

const employeesRouter = require('./routes/employees');
const officesRouter = require('./routes/offices');
const shiftsRouter = require('./routes/shifts');
const holidaysRouter = require('./routes/holidays');
const attendanceRouter = require('./routes/attendance');
const leavesRouter = require('./routes/leaves');
const regularizationsRouter = require('./routes/regularizations');
const expensesRouter = require('./routes/expenses');
const auditLogsRouter = require('./routes/auditLogs');
const policyRouter = require('./routes/policy');
const { startSweeper } = require('./utils/geofence');
const authRouter = require('./routes/auth');
const meRouter = require('./routes/me');
const messagesRouter = require('./routes/messages');
const employeeDocumentsRouter = require('./routes/employeeDocuments');
const clientVisitsRouter = require('./routes/clientVisits');
const salarySlipsRouter = require('./routes/salarySlips');
const salarySlipsAllRouter = require('./routes/salarySlipsAll');
const companyRouter = require('./routes/company');
const employeePhotoRouter = require('./routes/employeePhoto');
const photosRouter = require('./routes/photos');
const slipDownloadRouter = require('./routes/slipDownload');
const eventsRouter = require('./routes/events');
const mailRouter = require('./routes/mail');
const accessRouter = require('./routes/access');
const meExpensesRouter = require('./routes/meExpenses');
const meRecoveriesRouter = require('./routes/meRecoveries');
const recoveriesRouter = require('./routes/recoveries');
const { requireRole, guard, attendanceGuard, requestsGuard, tenantScope } = require('./middleware/auth');
const { migrate } = require('./utils/migrate');

const app = express();
app.use('/ota', express.static(path.join(__dirname, '../../../dist/ota')));

// ---- Security headers (helmet jaisa, bina extra package ke) ----
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(self), camera=(self), microphone=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  }
  next();
});

// ---- CORS: sirf apni site / app se ----
// .env CLIENT_ORIGIN me apni site likho (comma se kai: https://a.com,https://b.com). '*' likha ho to sab ko ijazat (sirf purani setting).
// Hamesha allowed: localhost (dev), phone app (capacitor/ionic), aur bina Origin wali request (server-to-server, same-site).
const ALLOWED_ORIGINS = String(process.env.CLIENT_ORIGIN || '')
  .split(',')
  .map((s) => s.trim().replace(/\/$/, ''))
  .filter(Boolean);
const ALLOW_ALL_ORIGINS = ALLOWED_ORIGINS.includes('*');
if (ALLOW_ALL_ORIGINS) {
  console.warn('⚠️  CLIENT_ORIGIN=* hai: koi bhi website API se baat kar sakti hai. .env me apni site ka link likho (jaise https://rajarshishahugramin.in).');
}
const ALWAYS_OK = /^(https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?|capacitor:\/\/localhost|ionic:\/\/localhost)$/i;
app.use(cors({
  origin(origin, cb) {
    if (!origin || ALLOW_ALL_ORIGINS || ALWAYS_OK.test(origin) || ALLOWED_ORIGINS.includes(origin)) return cb(null, true);
    return cb(null, false); // CORS header nahi lagta, browser jawab padhne nahi deta
  },
  credentials: true,
}));
const DOC_ROUTE = /^\/api\/(employees\/[^/]+\/(documents|salary-slips|photo)|me\/(client-visits|expenses|recoveries)|company|mail|auth\/register)/;
const smallJson = express.json();
app.use((req, res, next) => (DOC_ROUTE.test(req.path) ? next() : smallJson(req, res, next)));

app.get('/api/health', (req, res) => res.json({ status: 'ok', message: 'location_app API running' }));

const admin = requireRole('admin');
// Role & Access: admin (owner) hamesha andar. Admin ka diya hua staff sirf wahi jo uski permissions me hai.
const can = (...modules) => guard({ read: modules, write: modules });
const canView = (...read) => (...write) => guard({ read, write });
app.use('/api/auth', authRouter);
app.use('/api/slip-download', slipDownloadRouter);
app.use('/api/photos', photosRouter); // login zaroori (photos.js me check hota hai)
app.use('/api/company', companyRouter);
app.use('/api/events', eventsRouter);
app.use('/api/me/client-visits', requireRole('employee'), express.json({ limit: '6mb' }));
// Field work wale employee ka kharcha (1 photo) aur recovery (2 photo): server khud check karta hai ki employee field work wala hai
app.use('/api/me/expenses', requireRole('employee'), express.json({ limit: '6mb' }), tenantScope, meExpensesRouter);
app.use('/api/me/recoveries', requireRole('employee'), express.json({ limit: '10mb' }), tenantScope, meRecoveriesRouter);
app.use('/api/me', requireRole('employee'), tenantScope, meRouter);
app.use('/api/access', accessRouter);
app.use('/api/messages', can('messages'), tenantScope, messagesRouter);
// Apna khud ka email connect karna (account) 'view' access se bhi ho sakta hai; mail bhejna / delete 'edit' se.
const mailGuard = can('mail');
const mailAccountGuard = guard({ read: ['mail'], write: ['mail'], writeNeeds: 'view' });
app.use('/api/mail', (req, res, next) => (req.path === '/account' ? mailAccountGuard : mailGuard)(req, res, next), express.json({ limit: '30mb' }), tenantScope, mailRouter);
app.use('/api/client-visits', canView('visits', 'employees')('visits'), tenantScope, clientVisitsRouter);
app.use('/api/employees/:id/documents', can('employees'), express.json({ limit: '6mb' }), tenantScope, employeeDocumentsRouter);
app.use('/api/employees/:id/photo', can('employees'), express.json({ limit: '3mb' }), tenantScope, employeePhotoRouter);
app.use('/api/employees/:id/salary-slips', canView('salaryslip', 'employees')('salaryslip'), express.json({ limit: '6mb' }), tenantScope, salarySlipsRouter);
app.use('/api/salary-slips', can('salaryslip'), tenantScope, salarySlipsAllRouter);
app.use('/api/employees', canView('*')('employees'), tenantScope, employeesRouter);
app.use('/api/offices', canView('*')('locations'), tenantScope, officesRouter);
app.use('/api/shifts', canView('*')('policy'), tenantScope, shiftsRouter);
app.use('/api/holidays', canView('*')('policy'), tenantScope, holidaysRouter);
app.use('/api/attendance', attendanceGuard, tenantScope, attendanceRouter);
app.use('/api/leaves', requestsGuard, tenantScope, leavesRouter);
app.use('/api/regularizations', requestsGuard, tenantScope, regularizationsRouter);
app.use('/api/expenses', can('approvals'), tenantScope, expensesRouter);
app.use('/api/recoveries', can('recovery'), tenantScope, recoveriesRouter);
app.use('/api/audit-logs', canView('audit')('*'), tenantScope, auditLogsRouter);
app.use('/api/policy', canView('*')('policy'), tenantScope, policyRouter);

app.get('/', (req, res) => res.json({ status: 'GeoAttend API Server Online' }));

const PORT = process.env.PORT || 5000;

connectDB().then(async () => {
  await migrate().catch((err) => console.error('Migration error:', err.message));
  startSweeper();
  app.listen(PORT, '0.0.0.0', () => {
    console.log("Server running on port " + PORT);
  });
});

