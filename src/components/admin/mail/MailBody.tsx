import { useMemo } from 'react';

// Aayi hui mail ki HTML ko surakshit tareeke se dikhao:
//  - iframe sandbox (script nahi chalti, portal ka data nahi dikhta)
//  - CSP: bahar ki images/files tab tak band jab tak admin "Images dikhao" na dabaye
export function buildMailDoc(html: string, allowImages: boolean): string {
  const csp = `default-src 'none'; img-src data: ${allowImages ? 'https: http:' : ''}; style-src 'unsafe-inline'; font-src data:`;
  return (
    `<!doctype html><html><head><meta charset="utf-8">` +
    `<meta http-equiv="Content-Security-Policy" content="${csp}">` +
    `<base target="_blank">` +
    `<style>html,body{margin:0}body{padding:18px 20px;font-family:'Segoe UI',Roboto,Arial,sans-serif;font-size:14px;line-height:1.55;color:#1e293b;word-wrap:break-word;overflow-wrap:anywhere}` +
    `img{max-width:100%;height:auto}table{max-width:100%}pre{white-space:pre-wrap}a{color:#4338ca}` +
    `blockquote{margin:8px 0 8px 4px;padding-left:12px;border-left:3px solid #cbd5e1;color:#475569}</style>` +
    `</head><body>${html || '<p style="color:#94a3b8">(Is mail me kuch likha nahi hai)</p>'}</body></html>`
  );
}

export function MailBody({ html, allowImages }: { html: string; allowImages: boolean }) {
  const doc = useMemo(() => buildMailDoc(html, allowImages), [html, allowImages]);
  return (
    <iframe
      title="Mail body"
      sandbox="allow-popups allow-popups-to-escape-sandbox"
      srcDoc={doc}
      className="w-full h-full border-0 bg-white"
    />
  );
}
