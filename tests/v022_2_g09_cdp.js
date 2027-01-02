// Headless Chrome against a real editor server (arguments: chrome.exe, server url, profile folder, [screenshot folder]).
// Real mouse input goes to the outer page, so hit positions are tested through the zoom frame.
const {spawn} = require("child_process"), fs = require("fs"), path = require("path");
const [chrome, url, prof, shots] = process.argv.slice(2);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ck = (label, cond, extra) => console.log((cond ? "PASS " : "FAIL ") + label + (cond ? "" : " | " + JSON.stringify(extra)));
(async () => {
  const c = spawn(chrome, ["--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + prof, "--no-first-run", "--window-size=1600,900", "about:blank"], {stdio: "ignore"});
  try {
    let port; for (let i = 0; i < 100 && !port; i++){ await sleep(100); try { port = fs.readFileSync(path.join(prof, "DevToolsActivePort"), "utf8").split("\n")[0]; } catch (e) {} }
    const list = await (await fetch("http://127.0.0.1:" + port + "/json")).json();
    const ws = new WebSocket(list.find(t => t.type === "page").webSocketDebuggerUrl);
    await new Promise(r => ws.onopen = r);
    let n = 0; const wait = new Map(), errs = [];
    ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id){ wait.get(d.id)(d); wait.delete(d.id); } else if (d.method === "Runtime.exceptionThrown") errs.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text); };
    const send = (method, params) => new Promise((res, rej) => { const id = ++n; wait.set(id, d => d.error ? rej(new Error(d.error.message)) : res(d.result)); ws.send(JSON.stringify({id, method, params})); });
    await send("Runtime.enable"); await send("Page.enable");
    await send("Emulation.setDeviceMetricsOverride", {width: 1600, height: 900, deviceScaleFactor: 1, mobile: false});
    const top = async x => { const r = await send("Runtime.evaluate", {expression: x, returnByValue: true, awaitPromise: true}); if (r.exceptionDetails) throw new Error(x + " : " + (r.exceptionDetails.exception?.description || r.exceptionDetails.text)); return r.result.value; };
    const inner = x => top("document.getElementById('te').contentWindow.eval(" + JSON.stringify(x) + ")");
    const ready = async () => { for (let i = 0; i < 200; i++){ await sleep(100); try { if (await top("!!(document.getElementById('te') && document.getElementById('te').contentWindow.document.querySelector('#canvas .w') && document.getElementById('te').contentWindow.document.getElementById('zoomsel'))")) return true; } catch (e) {} } return false; };
    await send("Page.navigate", {url: url + "/"});
    ck("the browser gets the zoom frame with the editor and its Zoom dropdown inside", await ready());
    await inner("closeModal()");
    const zoom = async v => { await inner("(s=>{ s.value='" + v + "'; s.onchange(); })(document.getElementById('zoomsel'))"); await sleep(400); };
    const mouse = (type, x, y, extra) => send("Input.dispatchMouseEvent", Object.assign({type, x, y, button: "none", buttons: 0}, extra));
    const down = (x, y) => mouse("mousePressed", x, y, {button: "left", buttons: 1, clickCount: 1});
    const up = (x, y) => mouse("mouseReleased", x, y, {button: "left", buttons: 0, clickCount: 1});
    // centre of the n-th widget in window (outer) pixels
    const at = async (i, z) => { const r = await inner("(r=>[r.left+r.width/2, r.top+r.height/2, r.left, r.top, r.right, r.bottom])(document.querySelectorAll('#canvas .w')[" + i + "].getBoundingClientRect())"); return r.map(v => v * z / 100); };
    const heights = {};
    for (const z of [50, 67, 75, 80, 90, 100, 110, 125, 150]){
      await zoom(z);
      const g = await inner("({w: innerWidth, h: innerHeight, sw: document.body.scrollWidth, app: document.getElementById('app').getBoundingClientRect().toJSON(), top: document.getElementById('top').offsetHeight, rows: ['tbr1','tbr2'].map(i=>document.getElementById(i).offsetHeight)})");
      const f = await top("(r=>[r.width, r.height])(document.getElementById('te').getBoundingClientRect())");
      heights[z] = g.rows;
      ck(z + " %: the editor fills the window exactly (no cut-off bottom, no empty strip)", Math.abs(f[0] - 1600) < 2 && Math.abs(f[1] - 900) < 2 && Math.abs(g.app.height - g.h) < 2 && Math.abs(g.w * z / 100 - 1600) < 2, [f, g]);
      await inner("sel.clear(); drawSel(); renderPanel()");
      const [x, y] = await at(0, z);
      await mouse("mouseMoved", x, y); await down(x, y); await up(x, y); await sleep(80);
      const got = await inner("[...sel].join() === document.querySelectorAll('#canvas .w')[0]._it.uid + ''");
      ck(z + " %: a click selects the widget under the pointer", got, await inner("JSON.stringify([[...sel], document.querySelectorAll('#canvas .w')[0]._it.uid, document.getElementById('modal').style.display, (e=>e&&(e.id||e.className))(document.elementFromPoint(" + x*100/z + "," + y*100/z + "))])"));
      const m = await inner("(()=>{ const r=document.querySelectorAll('#canvas .w')[0].getBoundingClientRect(), s=document.getElementById('stage').getBoundingClientRect(); return [s.left+3, s.top+3, r.left+r.width/2, r.top+r.height/2]; })()").then(a => a.map(v => v * z / 100));
      await inner("sel.clear(); drawSel()");
      await mouse("mouseMoved", m[0], m[1]); await down(m[0], m[1]); await mouse("mouseMoved", m[2], m[3], {button: "left", buttons: 1});
      const box = await inner("(r=>[r.right, r.bottom])(document.getElementById('marq').getBoundingClientRect())");
      await up(m[2], m[3]); await sleep(50);
      ck(z + " %: the marquee ends at the pointer and selects the widget", Math.abs(box[0] * z / 100 - m[2]) < 2 && Math.abs(box[1] * z / 100 - m[3]) < 2 && await inner("sel.size > 0"), [box, m]);
      if (shots){ const s = await send("Page.captureScreenshot", {format: "png"}); fs.writeFileSync(path.join(shots, "zoom" + z + ".png"), Buffer.from(s.data, "base64")); }
    }
    ck("100 %, 1600 px: each of the two top-row lines stays one line high", heights[100].every(h => h < 45), heights);
    await zoom(125);
    await send("Page.reload"); await sleep(500);
    ck("the zoom is remembered after a reload", await ready() && await inner("document.getElementById('zoomsel').value") === "125" && await inner("innerWidth") === 1280);
    await inner("closeModal()"); await zoom(100);
    // ---- tooltip
    const shown = () => inner("getComputedStyle(document.getElementById('tip')).display !== 'none' && document.getElementById('tip').style.display === 'block'");
    let [x, y] = await at(0, 100);
    await mouse("mouseMoved", 5, 300); await sleep(100); await mouse("mouseMoved", x, y);
    await sleep(700); ck("tooltip: not yet after 0.7 s on a widget", !(await shown()));
    await sleep(600); ck("tooltip: there after 1 s of resting", await shown());
    await down(x, y); ck("tooltip: gone at once on press", !(await shown()));
    await up(x, y); await sleep(700); ck("tooltip: after a click not before 1 s", !(await shown()));
    await sleep(600); ck("tooltip: after a click there again after 1 s of resting", await shown());
    await mouse("mouseMoved", 5, 300); await sleep(30); ck("tooltip: gone at once when the pointer leaves", !(await shown()));
    await mouse("mouseMoved", x, y); await sleep(400); await mouse("mouseMoved", 5, 300); await sleep(900); ck("tooltip: a short visit shows nothing", !(await shown()));
    await inner("document.getElementById('tips').click()"); await mouse("mouseMoved", x, y); await sleep(1300);
    ck("tooltip: switched off shows nothing", await inner("getComputedStyle(document.getElementById('tip')).display === 'none'"));
    await inner("document.getElementById('tips').click()");
    // ---- Cancel of the Windows file window (the server's dialog is a stand-in that only waits)
    const press = async sel => { const r = await inner("(r=>[r.left+r.width/2, r.top+r.height/2])(document.querySelector(" + JSON.stringify(sel) + ").getBoundingClientRect())"); await mouse("mouseMoved", r[0], r[1]); await down(r[0], r[1]); await up(r[0], r[1]); };
    const modal = () => inner("document.getElementById('modal').style.display");
    for (const turn of [1, 2]){
      await press("#btnload"); await sleep(600);
      ck("Load " + turn + ": the message has a Cancel button", await inner("!!document.querySelector('#mbox [data-pickcancel]')") && await modal() === "flex");
      await press("#mbox [data-pickcancel]"); await sleep(700);
      ck("Load " + turn + ": Cancel gives the page back", await modal() !== "flex");
    }
    await inner("window.__n=0; const f=fetch; window.fetch=(u,o)=>{ if (u==='/api/pick_cancel') window.__n++; return f(u,o); }");
    await press("#btnload"); await sleep(500); await inner("closeModal()"); await sleep(700);
    ck("Load: a message closed another way closes the file window too", await inner("window.__n") === 1);
    await inner("teSaveOpen('as')"); await sleep(600); await press("#tesvgo"); await sleep(1500);
    ck("Save as new project: Cancel button while the save window is open", await inner("!!document.querySelector('#mbox [data-pickcancel]')"), await inner("document.getElementById('mbox').textContent.slice(0,200)"));
    await press("#mbox [data-pickcancel]"); await sleep(900);
    ck("Save as new project: Cancel gives the page back", await modal() !== "flex", await inner("document.getElementById('mbox').textContent.slice(0,200)"));
    await press("#plbtn"); await sleep(400); await press("#plcap"); await press("#plside [data-cap=pick]"); await sleep(600);
    ck("Plugins, Pick an export: Cancel button", await inner("!!document.querySelector('#plside [data-pickcancel]')"));
    await press("#plside [data-pickcancel]"); await sleep(700);
    ck("Plugins, Pick an export: Cancel gives the panel back", await inner("!document.querySelector('#plside [data-pickcancel]') && !!document.querySelector('#plside [data-cap=pick]')"));
    await press("#plclose"); await press("#cvbtn"); await sleep(2500);
    const ctl = x => inner("document.querySelector('#cv2 iframe').contentWindow.eval(" + JSON.stringify(x) + ")");
    for (const [name, js] of [["Browse", "openFormShow('view'); document.getElementById('ofBrowse').click()"], ["Folder", "document.getElementById('ofFolder').click()"], ["Add controller, Browse", "document.getElementById('ctlBrowse').click()"]]){
      await ctl(js); await sleep(600);
      ck("Controllers, " + name + ": message with Cancel", await ctl("!!document.querySelector('[data-pickcancel]')"));
      await ctl("document.querySelector('[data-pickcancel]').click()"); await sleep(700);
      ck("Controllers, " + name + ": Cancel gives the page back", await ctl("!document.querySelector('[data-pickcancel]')"));
    }
    ck("no script errors", !errs.length, errs.slice(0, 3));
    ws.close();
  } catch (e) { console.log("FAIL crashed | " + (e.stack || e)); }
  c.kill(); process.exit(0);
})();
