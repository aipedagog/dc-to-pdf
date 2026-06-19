#!/usr/bin/env node
// Claude Design (.dc.html) -> чистый PDF формата A4.
// Рендерит через DevTools-протокол Chrome с preferCSSPageSize (честный @page A4)
// и printBackground (градиенты/плашки как на экране). Оригинальный HTML не меняется:
// при необходимости поджимает переполненные .page-секции стилями в самой загруженной странице.
//
// Использование:  node make_pdf.js "<input .html>" ["<output .pdf>"]
// По умолчанию PDF кладётся рядом с исходником (расширение .pdf).

const { spawn } = require('child_process');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const INPUT = process.argv[2];
if (!INPUT || !fs.existsSync(INPUT)) {
  console.error('ERR Не найден входной файл. Использование: node make_pdf.js "<input.html>" ["<output.pdf>"]');
  process.exit(1);
}
const ABS_IN = path.resolve(INPUT);
const OUT = process.argv[3]
  ? path.resolve(process.argv[3])
  : ABS_IN.replace(/\.dc\.html$/i, '').replace(/\.html?$/i, '') + '.pdf';

const CHROME_CANDIDATES = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  process.env.HOME + '/Library/Caches/ms-playwright/chromium-1223/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
];
const CHROME = CHROME_CANDIDATES.find(p => { try { fs.accessSync(p, fs.constants.X_OK); return true; } catch (e) { return false; } });
if (!CHROME) { console.error('ERR Не найден браузер на базе Chrome (Google Chrome / Chromium / Edge).'); process.exit(1); }

const PORT = 9300 + (process.pid % 400);
const userDataDir = `/tmp/dc-pdf-profile-${process.pid}`;
try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch (e) {}

const chrome = spawn(CHROME, [
  '--headless=new',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${userDataDir}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu',
  '--disable-extensions', '--mute-audio', '--disable-background-networking',
], { stdio: 'ignore' });

function getJSON(p) {
  return new Promise((res, rej) => {
    const tryonce = (n) => {
      http.get({ host: '127.0.0.1', port: PORT, path: p }, r => {
        let d = ''; r.on('data', c => d += c); r.on('end', () => res(JSON.parse(d)));
      }).on('error', e => { if (n > 0) setTimeout(() => tryonce(n - 1), 300); else rej(e); });
    };
    tryonce(60);
  });
}

const cleanup = () => { try { chrome.kill(); } catch (e) {} try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch (e) {} };

(async () => {
  const ver = await getJSON('/json/version');
  const ws = new WebSocket(ver.webSocketDebuggerUrl);
  let id = 0; const pending = new Map(); const events = {};
  const send = (method, params = {}, sessionId) => new Promise((res, rej) => {
    const mid = ++id; pending.set(mid, { res, rej });
    ws.send(JSON.stringify({ id: mid, method, params, sessionId }));
  });
  const waitEvent = (name) => new Promise(res => { events[name] = res; });
  ws.addEventListener('message', ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id); pending.delete(m.id);
      if (m.error) p.rej(new Error(JSON.stringify(m.error))); else p.res(m.result);
    } else if (m.method && events[m.method]) {
      const r = events[m.method]; delete events[m.method]; r(m.params);
    }
  });
  await new Promise(r => ws.addEventListener('open', r));

  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  await send('Page.enable', {}, sessionId);
  await send('Runtime.enable', {}, sessionId);

  const loaded = waitEvent('Page.loadEventFired');
  await send('Page.navigate', { url: pathToFileURL(ABS_IN).href }, sessionId);
  await loaded;
  // ждём веб-шрифты (Raleway и т.п.) — иначе высоты «поедут»
  await send('Runtime.evaluate', { expression: 'document.fonts.ready.then(()=>true)', awaitPromise: true }, sessionId);
  await new Promise(r => setTimeout(r, 1500));

  // меряем и при необходимости ужимаем переполненные секции под печатной медиа-моделью
  await send('Emulation.setEmulatedMedia', { media: 'print' }, sessionId);
  await new Promise(r => setTimeout(r, 200));

  const fixExpr = `(() => {
    const PAGE = 297 / 25.4 * 96;            // высота A4 в CSS-px при margin:0
    const TOL = 2;                            // допуск на округление
    const secs = [...document.querySelectorAll('.page')];
    const report = [];
    secs.forEach((s, i) => {
      let h = s.getBoundingClientRect().height;
      const rec = { i: i + 1, h0: Math.round(h), fixed: false };
      if (h > PAGE + TOL) {
        const ps = s.querySelectorAll('p, li');
        // прогрессивно: межстрочный интервал + верхний отступ (низ не трогаем — там подвал)
        const steps = [[1.45, 38], [1.38, 30], [1.30, 24]];
        for (const [lh, padTop] of steps) {
          ps.forEach(p => { p.style.lineHeight = lh; });
          s.style.paddingTop = padTop + 'px';
          h = s.getBoundingClientRect().height;
          rec.fixed = true;
          if (h <= PAGE + TOL) break;
        }
      }
      rec.h1 = Math.round(h);
      rec.pages = Math.max(1, Math.ceil((h - TOL) / PAGE));
      report.push(rec);
    });
    return JSON.stringify({
      sections: secs.length,
      predictedPages: report.reduce((a, r) => a + r.pages, 0),
      fixed: report.filter(r => r.fixed).map(r => r.i),
      stillOver: report.filter(r => r.pages > 1).map(r => r.i),
      detail: report,
    });
  })()`;
  const fixRes = await send('Runtime.evaluate', { expression: fixExpr, returnByValue: true }, sessionId);
  const info = fixRes.result.value ? JSON.parse(fixRes.result.value) : { sections: 0 };

  const pdf = await send('Page.printToPDF', {
    printBackground: true, preferCSSPageSize: true,
    marginTop: 0, marginBottom: 0, marginLeft: 0, marginRight: 0, scale: 1,
  }, sessionId);
  fs.writeFileSync(OUT, Buffer.from(pdf.data, 'base64'));

  const kb = (fs.statSync(OUT).size / 1024).toFixed(0);
  console.log('OK ' + OUT);
  console.log('  секций: ' + info.sections + ' | страниц ожидается: ' + info.predictedPages + ' | размер: ' + kb + ' КБ');
  if (info.fixed && info.fixed.length) console.log('  поджаты под лист: секции ' + info.fixed.join(', '));
  if (info.stillOver && info.stillOver.length) console.log('  ВНИМАНИЕ: не уместились на 1 лист (разобьются): секции ' + info.stillOver.join(', '));

  cleanup();
  process.exit(0);
})().catch(e => { console.error('ERR', e && e.message ? e.message : e); cleanup(); process.exit(1); });
