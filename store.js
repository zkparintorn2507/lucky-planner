/* Lucky Planner : เก็บในเครื่องก่อน (IndexedDB) แล้วค่อยซิงก์กับ Google Sheet ผ่าน GAS */
(() => {
  const req = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const opened = new Promise((ok, no) => {
    const r = indexedDB.open('planner2027', 2);
    r.onupgradeneeded = () => { const d = r.result, has = n => d.objectStoreNames.contains(n); if (!has('docs')) d.createObjectStore('docs', { keyPath: 'p' }).createIndex('d', 'd'); if (!has('meta')) d.createObjectStore('meta'); if (!has('pics')) d.createObjectStore('pics', { keyPath: 'id' }).createIndex('d', 'd'); };
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
  const tx = async (n, m, f) => { const d = await opened, t = d.transaction(n, m), out = f(t.objectStore(n)); await new Promise((ok, no) => { t.oncomplete = ok; t.onerror = t.onabort = () => no(t.error); }); return out; };
  const getMeta = async k => req((await opened).transaction('meta').objectStore('meta').get(k)), setMeta = (k, v) => tx('meta', 'readwrite', s => { s.put(v, k); });
  const under = async c => req((await opened).transaction('docs').objectStore('docs').getAll(IDBKeyRange.bound(c + '/', c + '/\uffff')));
  const short = p => p.replace(/^data\/users\/me\/ink\//, 'i/').replace(/^data\/users\/me$/, 'm');
  const L = new Set(); let conf = null, st = { s: '', t: '' }, busy = false, again = false, timer = 0, last = 0, firstDone;
  const first = new Promise(r => firstDone = r);
  const say = d => dispatchEvent(new CustomEvent('plx', { detail: d || {} }));
  const snap = m => { const docs = [...m].map(([id, v]) => ({ id, exists: true, data: () => v })); return { docs, size: docs.length, empty: !docs.length, metadata: { fromCache: false, hasPendingWrites: false } }; };
  const emit = l => { if (l.ready && !l.off) l.cb(snap(l.map)); };
  const toMap = (c, rows) => new Map(rows.filter(r => r.v !== null).map(r => [r.p.slice(c.length + 1), r.v]));

  /* เขียนลงเครื่อง ตีตราเวลา แล้วรอซิงก์ */
  async function write(p, v) {
    await tx('docs', 'readwrite', s => { const g = s.get(p); g.onsuccess = () => s.put({ p, v, t: Math.max(Date.now(), (g.result?.t || 0) + 1), d: 1 }); });
    touch(p, v); L.forEach(l => { if (p.startsWith(l.c + '/')) emit(l); }); status(); later(4000);
  }
  const touch = (p, v) => L.forEach(l => { if (p.startsWith(l.c + '/')) { const id = p.slice(l.c.length + 1); v === null ? l.map.delete(id) : l.map.set(id, v); } });
  const collection = path => { const c = short(path); return {
    doc: id => ({ set: v => write(c + '/' + id, JSON.parse(JSON.stringify(v))), delete: () => write(c + '/' + id, null) }),
    get: async () => snap(toMap(c, await under(c))),
    onSnapshot(cb, err) { const l = { c, cb, map: new Map(), ready: false }; L.add(l); (async () => { if (c === 'm' && conf === null) await first; l.map = toMap(c, await under(c)); l.ready = true; emit(l); })().catch(e => err?.(e)); return () => { l.off = true; L.delete(l); }; }
  }; };
  window.claude = { use: async n => n === 'db' ? { collection } : n === 'user' ? { id: async () => 'me' } : n === 'assets' ? { upload: addPic, delete: dropPic } : null };

  /* รูปในโน้ต: เก็บในเครื่องก่อน แล้วค่อยส่งขึ้นโฟลเดอร์ใน Google Drive  (b = ข้อมูลรูป, d = 1 รอส่ง, x = 1 รอลบ) */
  const urls = new Map(), asked = new Map(), miss = new Map(), BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  const picRow = async id => req((await opened).transaction('pics').objectStore('pics').get(id));
  const urlOf = r => { if (!urls.has(r.id)) urls.set(r.id, URL.createObjectURL(new Blob([r.b], { type: r.t }))); return urls.get(r.id); };
  async function addPic(blob) {
    const r = { id: 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 9), t: blob.type, b: await blob.arrayBuffer(), d: 1 };
    try { await tx('pics', 'readwrite', s => { s.put(r); }); } catch (e) { throw e?.name === 'QuotaExceededError' ? { code: 'quota_or_state' } : { code: 'store_unavailable' }; }
    status(); later(1500); return { id: r.id, url: urlOf(r) };
  }
  async function dropPic(id) { await tx('pics', 'readwrite', s => { conf ? s.put({ id, d: 1, x: 1 }) : s.delete(id); }); if (urls.has(id)) { URL.revokeObjectURL(urls.get(id)); urls.delete(id); } status(); later(1500); return { deleted: true }; }
  const b64 = async buf => new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(f.result.slice(f.result.indexOf(',') + 1)); f.onerror = no; f.readAsDataURL(new Blob([buf])); });
  const bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0)).buffer;
  const show = r => document.querySelectorAll('img[data-pid]').forEach(e => { if (e.dataset.pid === r.id) e.src = urlOf(r); });
  /* หาในเครื่องก่อน ไม่มีค่อยขอจาก Drive แล้วเก็บไว้ดูตอนออฟไลน์ */
  async function getPic(id) {
    const r = await picRow(id); if (r?.b) return r; if (r?.x || !conf || Date.now() - (miss.get(id) || 0) < 20000) return null;
    const me = conf; let j; try { j = await call(me, { op: 'picget', id }); } catch (e) { miss.set(id, Date.now()); throw e; } if (conf !== me) return null; if (!j.data) { miss.set(id, Date.now()); return null; }
    const n = { id, t: j.type, b: bytes(j.data), d: 0 }; await tx('pics', 'readwrite', s => { s.put(n); }); return n;
  }
  const askPic = id => { if (!asked.has(id)) asked.set(id, getPic(id).then(r => { if (r) show(r); return r; }).finally(() => asked.delete(id))); return asked.get(id); };
  async function syncPics(me) {
    for (let i = 0; i < 500; i++) {
      const r = await req((await opened).transaction('pics').objectStore('pics').index('d').get(1)); if (!r) break;
      await call(me, r.x ? { op: 'picdel', id: r.id } : { op: 'pic', id: r.id, type: r.t, data: await b64(r.b) }); if (conf !== me) return;
      await tx('pics', 'readwrite', s => { const g = s.get(r.id); g.onsuccess = () => { const o = g.result; if (!o || !!o.x !== !!r.x) return; if (o.x) s.delete(o.id); else { o.d = 0; s.put(o); } }; });
      status();
    }
    const have = new Set(await req((await opened).transaction('pics').objectStore('pics').getAllKeys()));
    for (const r of await under('m')) if (r.v?.k === 'note') for (const o of r.v.pics || []) if (!have.has(o.id)) { if (conf !== me) return; await askPic(o.id); }
  }

  /* ซิงก์ */
  const later = ms => { clearTimeout(timer); if (conf) timer = setTimeout(sync, ms); };
  const dirtyN = async () => req((await opened).transaction('docs').objectStore('docs').index('d').count(1)), dirtyP = async () => req((await opened).transaction('pics').objectStore('pics').index('d').count(1));
  const ago = () => last ? 'ซิงก์ล่าสุด ' + new Date(last).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }) + ' น.' : 'ยังไม่เคยซิงก์';
  async function status(err) {
    const n = await dirtyN() + await dirtyP();
    st = !conf ? { s: '', t: 'เก็บในเครื่องนี้อย่างเดียว ยังไม่ได้เชื่อม Google Sheet' } : err ? { s: navigator.onLine ? 'err' : 'wait', t: err + (n ? ' (รอส่ง ' + n + ' รายการ)' : '') } : n ? { s: 'wait', t: 'รอส่ง ' + n + ' รายการ · ' + ago() } : { s: 'ok', t: 'ข้อมูลตรงกันแล้ว · ' + ago() };
    say();
  }
  /* นัดจาก Google (ดูอย่างเดียว) เก็บสำเนาไว้ดูตอนออฟไลน์ */
  let G = { h: '', ev: [], hol: {} }, gm = new Map(), gAt = 0, gErr = '', cErr = '';
  const gIndex = () => { gm = new Map(); G.ev.forEach(([d, t, e, x, l]) => { if (!gm.has(d)) gm.set(d, []); gm.get(d).push({ d, t, e, x, l, g: 1 }); }); };
  async function pullCal(force) {
    if (!conf || (!force && Date.now() - gAt < 300000)) return; const me = conf; gAt = Date.now();
    try { const j = await call(me, { op: 'cal', h: G.h }); if (conf !== me) return; gErr = ''; if (!j.same) { G = { h: j.h, ev: j.ev, hol: j.hol }; gIndex(); await setMeta('gcal', G); say({ cal: true }); } }
    catch (e) { gErr = e.message; } say();
  }
  const MSG = { pic: 'เก็บรูปลง Google Drive ไม่ได้ เช็กการอนุญาตสิทธิ์',  cal: 'อ่าน Google Calendar ไม่ได้ เช็กการอนุญาตสิทธิ์',  key: 'รหัสลับไม่ตรงกับใน GAS', setup: 'ยังไม่ได้ตั้งรหัสลับใน GAS (อย่างน้อย 10 ตัว)', busy: 'ชีตกำลังทำงานอยู่ เดี๋ยวลองใหม่ให้', error: 'GAS แจ้งข้อผิดพลาด' };
  async function call(c, body) {
    const ab = new AbortController(), t = setTimeout(() => ab.abort(), 60000);
    let r; try { r = await fetch(c.url, { method: 'POST', body: JSON.stringify({ key: c.key, ...body }), headers: { 'Content-Type': 'text/plain;charset=utf-8' }, credentials: 'omit', signal: ab.signal }); } catch { throw Error(navigator.onLine ? 'ติดต่อ GAS ไม่ได้ เช็กลิงก์และสิทธิ์ Anyone' : 'ออฟไลน์อยู่ จะซิงก์ให้เมื่อมีเน็ต'); } finally { clearTimeout(t); }
    let j; try { j = await r.json(); } catch { throw Error('ลิงก์นี้ไม่ได้ตอบแบบแพลนเนอร์ เช็กการ Deploy'); }
    if (!j.ok) throw Error((MSG[j.code] || 'ซิงก์ไม่สำเร็จ') + (j.msg ? ': ' + j.msg : '')); return j;
  }
  async function sync() {
    if (!conf) return; if (busy) { again = true; return; } busy = true; const me = conf;
    try {
      for (let round = 0; round < 200; round++) {
        const all = await req((await opened).transaction('docs').objectStore('docs').index('d').getAll(1, 150)), push = []; let n = 0;
        for (const r of all) { const z = JSON.stringify(r.v).length; if (push.length && n + z > 1500000) break; n += z; push.push({ p: r.p, t: r.t, v: r.v }); }
        const j = await call(me, { since: (await getMeta('since')) || 0, push }); if (conf !== me) return;
        const hit = new Set();
        await tx('docs', 'readwrite', s => {
          push.forEach(x => { const g = s.get(x.p); g.onsuccess = () => { const o = g.result; if (o && o.t === x.t) { o.d = 0; s.put(o); } }; });
          j.docs.forEach(x => { const g = s.get(x.p); g.onsuccess = () => { const o = g.result; if (!o || x.t > o.t) { s.put({ p: x.p, v: x.v, t: x.t, d: 0 }); touch(x.p, x.v); L.forEach(l => { if (x.p.startsWith(l.c + '/')) hit.add(l); }); } else if (o.t === x.t && o.d) { o.d = 0; s.put(o); } }; });
        });
        if (j.cal) { cErr = j.cal.ok ? '' : 'ส่งนัดไป Google Calendar ไม่ได้: ' + (j.cal.msg || ''); if (j.cal.left || !j.cal.ok) later(j.cal.ok ? 1500 : 60000); }
        await setMeta('since', j.seq); if (j.docs.some(x => x.p[0] === 'm')) say({ real: j.docs.some(x => x.v !== null) }); hit.forEach(emit);
        if (!j.more && !(await dirtyN())) break;
      }
      last = Date.now(); await setMeta('last', last); firstDone(); await status(); pullCal(sync.loud); await syncPics(me); await status();
    } catch (e) { await status(e.message); later(60000); if (sync.loud) throw e; }
    finally { busy = false; firstDone(); if (again) { again = false; later(500); } }
  }

  /* หน้าตั้งค่า */
  const escq = s => String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  window.PLX = {
    status: () => st, img: id => { if (urls.has(id)) return urls.get(id); askPic(id).catch(() => {}); return BLANK; }, blob: async id => { const r = await getPic(id); if (!r) throw Error('ไม่พบรูป'); return new Blob([r.b], { type: r.t }); }, ev: d => gm.get(d) || [], hol: d => G.hol[d] || '',
    calText: () => cErr || gErr || (G.h ? `Google Calendar: ส่งนัดไปปฏิทิน "Lucky Planner" และแสดงนัดจากปฏิทินหลัก ${G.ev.length} รายการ` : 'Google Calendar: จะเริ่มทำงานหลังซิงก์ครั้งแรก'),
    html: () => `<h3>ซิงก์กับ Google Sheet</h3><p id="plxs">${escq(st.t)}</p>${conf ? `<p id="plxc">${escq(PLX.calText())}</p>` : ""}<label>ลิงก์ GAS (ลงท้ายด้วย /exec)<input id="gurl" type="url" autocomplete="off" autocapitalize="off" placeholder="https://script.google.com/macros/s/…/exec" value="${escq(conf?.url)}"></label><label>รหัสลับ<input id="gkey" type="password" autocomplete="off" placeholder="${conf ? 'ตั้งไว้แล้ว ใส่ใหม่เมื่อต้องการเปลี่ยน' : 'รหัสเดียวกับที่ตั้งใน GAS'}"></label><div class="act"><button type="button" class="btn" data-a="plx" data-v="save">${conf ? 'บันทึกและซิงก์' : 'เชื่อมต่อ'}</button>${conf ? '<button type="button" class="btn s" data-a="plx" data-v="off">หยุดซิงก์</button>' : ''}</div><hr>`,
    importHtml: () => `<hr><h3>นำเข้าจากไฟล์สำรอง</h3><p>รายการเดิมที่ตรงกันจะถูกแทนที่ รายการอื่นยังอยู่</p><input id="gfile" type="file" accept=".json,application/json,text/plain" aria-label="ไฟล์สำรอง"><label>หรือวางข้อความที่คัดลอกมา<textarea id="gtext" rows="2"></textarea></label><button type="button" class="btn s" data-a="plx" data-v="import">นำเข้า</button>`,
    async save(name, data) {
      const f = new File([data], name, { type: 'application/json' });
      if (navigator.canShare?.({ files: [f] }) && /iP(ad|hone)|Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1) { try { await navigator.share({ files: [f] }); return; } catch (e) { if (e.name === 'AbortError') throw Error('ยกเลิกการบันทึกแล้ว'); } }
      const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    },
    async act(v) {
      const $ = i => document.getElementById(i);
      if (v === 'save') {
        const url = $('gurl').value.trim(), key = $('gkey').value || conf?.key || '';
        if (!/^https:\/\/script\.google\.com\/(a\/[^/]+\/)?macros\/(a\/[^/]+\/)?s\/[\w-]+\/exec$/.test(url)) throw Error('ลิงก์ไม่ถูกต้อง ต้องขึ้นต้นด้วย https://script.google.com/ และลงท้ายด้วย /exec');
        if (!key) throw Error('ใส่รหัสลับก่อนนะ');
        say({ toast: 'กำลังเชื่อมต่อ' }); await call({ url, key }, { since: 9e15, push: [] });
        if (conf?.url !== url) { await tx('docs', 'readwrite', s => { const c = s.openCursor(); c.onsuccess = () => { const k = c.result; if (k) { k.update({ ...k.value, d: 1 }); k.continue(); } }; }); await setMeta('since', 0); await tx('pics', 'readwrite', s => { const c = s.openCursor(); c.onsuccess = () => { const k = c.result; if (k) { if (k.value.b) k.update({ ...k.value, d: 1 }); k.continue(); } }; }); }
        conf = { url, key }; await setMeta('conf', conf); sync.loud = true; try { await sync(); } finally { sync.loud = false; } say({ toast: 'เชื่อมต่อแล้ว', redraw: true });
      }
      if (v === 'off') { conf = null; clearTimeout(timer); await setMeta('conf', null); G = { h: '', ev: [], hol: {} }; gIndex(); gErr = cErr = ''; await setMeta('gcal', null); say({ cal: true }); await status(); say({ toast: 'หยุดซิงก์แล้ว ข้อมูลในเครื่องยังอยู่', redraw: true }); }
      if (v === 'import') {
        const f = $('gfile').files[0], raw = f ? await f.text() : $('gtext').value.trim(); if (!raw) throw Error('เลือกไฟล์หรือวางข้อความก่อนนะ');
        let b; try { b = JSON.parse(raw); } catch { throw Error('อ่านไฟล์นี้ไม่ได้ อาจคัดลอกมาไม่ครบ'); } if (b.app !== 'planner2027' || !b.docs || !b.ink) throw Error('ไม่ใช่ไฟล์สำรองของแพลนเนอร์นี้');
        const ok = /^[\w\-.~:@+]+$/, rows = [], now = Date.now(), obj = x => x && typeof x === 'object' && !Array.isArray(x);
        for (const [id, x] of Object.entries(b.docs)) if (ok.test(id) && obj(x)) rows.push(['m/' + id, x]);
        for (const [k, c] of Object.entries(b.ink)) if (ok.test(k)) for (const [id, x] of Object.entries(c)) if (ok.test(id) && Array.isArray(x?.s)) rows.push(['i/' + k + '/' + id, x]);
        if (!rows.length) throw Error('ไฟล์นี้ไม่มีรายการ');
        const pics = Object.entries(b.pics || {}).map(([id, u]) => { const m = ok.test(id) && /^data:(image\/(?:jpeg|png|webp|gif));base64,([\w+/=]+)$/.exec(u); return m && { id, t: m[1], b: bytes(m[2]), d: 1 }; }).filter(Boolean);
        for (const r of pics) await tx('pics', 'readwrite', s => { s.put(r); });
        await tx('docs', 'readwrite', s => rows.forEach(([p, x]) => { const g = s.get(p); g.onsuccess = () => s.put({ p, v: x, t: Math.max(now, (g.result?.t || 0) + 1), d: 1 }); }));
        rows.forEach(([p, x]) => touch(p, x)); say({ real: true }); L.forEach(emit); await status(); later(300);
        say({ toast: `นำเข้าแล้ว ${Object.keys(b.docs).length} รายการ และลายเส้น ${Object.keys(b.ink).length} หน้า` + (pics.length ? ` รูป ${pics.length} รูป` : ''), redraw: true });
      }
    }
  };
  (async () => { conf = (await getMeta('conf')) || undefined; last = (await getMeta('last')) || 0; const g0 = await getMeta('gcal'); if (g0 && conf) { G = g0; gIndex(); say({ cal: true }); } if (!conf || last) firstDone(); else setTimeout(firstDone, 12000); await status(); sync(); })().catch(() => firstDone());
  addEventListener('online', () => later(300));
  document.addEventListener('visibilitychange', () => { if (conf) document.hidden ? setTimeout(sync, 900) : later(200); });
  setInterval(() => { if (conf && !document.hidden) sync(); }, 60000);
  navigator.storage?.persist?.().catch(() => {});

  /* ออฟไลน์และอัปเดตเวอร์ชัน */
  if ('serviceWorker' in navigator && isSecureContext) {
    const had = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) say({ toast: 'มีเวอร์ชันใหม่ ปิดแอปแล้วเปิดใหม่ได้เลย' }); });
  }
})();
