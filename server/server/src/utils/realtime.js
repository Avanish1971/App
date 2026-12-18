const { currentTenantId } = require('./tenant');
const clients = new Set();

function addClient(client) {
  clients.add(client);
  return () => clients.delete(client);
}

const FLUSH_PAD = ': ' + ' '.repeat(4096) + '\n\n';

function write(client, event, data) {
  try {
    client.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n${FLUSH_PAD}`);
    if (typeof client.res.flush === 'function') client.res.flush();
  } catch (e) {
    clients.delete(client);
  }
}

function broadcastAdmin(event, data) {
  const cid = currentTenantId();
  if (!cid) return;
  clients.forEach((c) => c.role === 'admin' && c.companyId === cid && write(c, event, data));
}

function sendToEmployee(employeeId, event, data) {
  const cid = currentTenantId();
  if (!cid) return;
  clients.forEach((c) => c.role === 'employee' && c.companyId === cid && c.employeeId === employeeId && write(c, event, data));
}

function broadcastEmployees(event, data) {
  const cid = currentTenantId();
  if (!cid) return;
  clients.forEach((c) => c.role === 'employee' && c.companyId === cid && write(c, event, data));
}

setInterval(() => {
  clients.forEach((c) => {
    try {
      c.res.write(`: ping\n\n${FLUSH_PAD}`);
      if (typeof c.res.flush === 'function') c.res.flush();
    } catch (e) {
      clients.delete(c);
    }
  });
}, 8000).unref();

module.exports = { addClient, write, broadcastAdmin, sendToEmployee, broadcastEmployees };