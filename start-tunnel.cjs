const { spawn } = require('child_process');
const path = require('path');

const bin = path.join(__dirname, 'node_modules', 'cloudflared', 'bin', 'cloudflared.exe');
const proc = spawn(bin, ['tunnel', '--url', 'http://127.0.0.1:5000'], {
  windowsHide: true,
  stdio: ['ignore', 'pipe', 'pipe']
});

proc.stdout.on('data', (d) => process.stdout.write(d));
proc.stderr.on('data', (d) => process.stderr.write(d));
proc.on('exit', (code) => {
  console.log('cloudflared exited with code', code);
  process.exit(code || 1);
});