const ngrok = require('@ngrok/ngrok');
(async function() {
  const listener = await ngrok.forward({
    addr: 5000,
    authtoken: 'NEW_TOKEN',
    domain: 'NEW_DOMAIN'
  });
  console.log('Ngrok API Live at:', listener.url());
  setInterval(() => {}, 1000 * 60 * 60);
})();