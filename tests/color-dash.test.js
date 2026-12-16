// Automated tests for Color Dash (farbansage.html).
// Run: node --test tests/
// Uses headless Chromium with a fake clock and a recording speechSynthesis mock.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");

const PAGE = "file://" + path.resolve(__dirname, "..", "index.html");
const COLORS = ["Rot", "Gelb", "Grün", "Blau"];
let browser;

before(async () => { browser = await chromium.launch(); });
after(async () => { await browser.close(); });

/* speechSynthesis mock: records every utterance with its fake-clock time and fires onstart */
function speechMock() {
  window.__said = [];
  const fake = {
    speaking: false, pending: false,
    getVoices: () => [{ lang: "de-DE", localService: true, name: "Anna" }],
    addEventListener() {}, cancel() {}, resume() {},
    speak(u) { window.__said.push({ text: u.text, t: performance.now() }); setTimeout(() => u.onstart && u.onstart(), window.__lat || 0); }
  };
  Object.defineProperty(window, "speechSynthesis", { value: fake, configurable: true });
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  /* Web Audio mock: records the keep-alive tone that holds a Bluetooth link awake */
  window.__ctx = [];
  window.AudioContext = class {
    constructor() { this.state = "running"; this.destination = {}; this.osc = null; this.gain = null; window.__ctx.push(this); }
    createOscillator() { const ctx = this; return this.osc = { frequency: { value: 440 }, started: false, connect(n) { return n; }, start() { this.started = true; } }; }
    createGain() { return this.gain = { gain: { value: 1 }, connect(n) { return n; } }; }
    resume() { this.state = "running"; return Promise.resolve(); }
    suspend() { this.state = "suspended"; return Promise.resolve(); }
  };
  try { localStorage.clear(); } catch (e) {}
}

async function openApp(opts = {}) {
  const page = await browser.newPage({ viewport: { width: 390, height: 760 } });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.clock.install({ time: 0 });
  await page.addInitScript(speechMock);
  await page.goto(PAGE);
  if (opts.level) await page.click("#lv-" + opts.level);
  if (opts.lead) await page.click("#vl-" + opts.lead);
  if (opts.dur !== undefined) await page.click("#du-" + opts.dur);
  if (opts.jitter) await page.click("label[for=opt-jitter]");
  if (opts.repeat) await page.click("label[for=opt-norepeat]");
  page.errors = errors;
  return page;
}
const said = page => page.evaluate(() => window.__said);
const colorCalls = async page => (await said(page)).filter(s => COLORS.includes(s.text));
const stageOpen = page => page.evaluate(() => !document.getElementById("stage").hidden);
async function setHidden(page, hidden) {
  await page.evaluate(h => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => h });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
}
async function holdStop(page, ms) {
  const b = await page.locator("#stop").boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.clock.runFor(ms);
  await page.mouse.up();
}

for (const [level, secs] of [[7, 7], [5, 5], [3, 3]]) {
  test(`Stufe ${secs} s: Farben kommen exakt alle ${secs} Sekunden`, async () => {
    const page = await openApp({ level, lead: 3 });
    await page.click("#go");
    await page.clock.runFor(3000 + secs * 1000 * 5 + 100);
    const calls = await colorCalls(page);
    assert.equal(calls.length, 6, "6 Ansagen erwartet");
    for (let i = 1; i < calls.length; i++) {
      const gap = calls[i].t - calls[i - 1].t;
      assert.ok(Math.abs(gap - secs * 1000) <= 60, `Abstand ${gap} ms statt ${secs * 1000}`);
    }
    assert.deepEqual(page.errors, []);
    await page.close();
  });
}

test("Nur die vier Farben, nie zweimal hintereinander (Standard)", async () => {
  const page = await openApp({ level: 3, lead: 3 });
  await page.click("#go");
  await page.clock.runFor(3000 + 3000 * 200);
  const calls = (await colorCalls(page)).map(c => c.text);
  assert.ok(calls.length >= 200);
  for (let i = 1; i < calls.length; i++) assert.notEqual(calls[i], calls[i - 1]);
  for (const c of COLORS) assert.ok(calls.includes(c), c + " kommt nie vor");
  await page.close();
});

test("Mit Wiederholung erlaubt kommen auch Doppelte vor", async () => {
  const page = await openApp({ level: 3, lead: 3, repeat: true });
  await page.click("#go");
  await page.clock.runFor(3000 + 3000 * 200);
  const calls = (await colorCalls(page)).map(c => c.text);
  assert.ok(calls.some((c, i) => i && c === calls[i - 1]));
  await page.close();
});

test("Endlos läuft 30 Minuten weiter, bis gestoppt wird", async () => {
  const page = await openApp({ level: 7, lead: 3 });
  await page.click("#go");
  await page.clock.runFor(30 * 60 * 1000);
  assert.ok(await stageOpen(page));
  assert.ok((await colorCalls(page)).length >= 199);
  await page.close();
});

test("Unregelmäßiger Takt bleibt im Bereich ±25 %", async () => {
  const page = await openApp({ level: 5, lead: 3, jitter: true });
  await page.click("#go");
  await page.clock.runFor(3000 + 5000 * 60);
  const calls = await colorCalls(page);
  const gaps = calls.slice(1).map((c, i) => c.t - calls[i].t);
  assert.ok(gaps.every(g => g >= 3700 && g <= 6300), "Abstände außerhalb: " + gaps.join(","));
  assert.ok(new Set(gaps.map(g => Math.round(g / 100))).size > 3, "Takt schwankt nicht");
  await page.close();
});

test("Vorlauf: Drei, Zwei, Eins vor der ersten Farbe", async () => {
  const page = await openApp({ level: 7, lead: 3 });
  await page.click("#go");
  await page.clock.runFor(3200);
  const texts = (await said(page)).map(s => s.text);
  assert.deepEqual(texts.slice(0, 3), ["Drei", "Zwei", "Eins"]);
  assert.ok(COLORS.includes(texts[3]));
  await page.close();
});

test("Vorlauf 10 s: Ansage der Stufe, dann Countdown", async () => {
  const page = await openApp({ level: 5, lead: 10 });
  await page.click("#go");
  await page.clock.runFor(10200);
  const s = await said(page);
  assert.equal(s[0].text, "Mittel. Alle fünf Sekunden.");
  const drei = s.find(x => x.text === "Drei");
  assert.ok(drei.t - s[0].t >= 6000, "Countdown schneidet die Ansage ab");
  await page.close();
});

test("Antippen der Farbfläche stoppt nicht", async () => {
  const page = await openApp({ lead: 3 });
  await page.click("#go");
  await page.clock.runFor(5000);
  await page.mouse.click(195, 380);
  await page.clock.runFor(1000);
  assert.ok(await stageOpen(page));
  await page.close();
});

test("Kurzer Druck auf Stopp stoppt nicht, langer Druck schon", async () => {
  const page = await openApp({ lead: 3 });
  await page.click("#go");
  await page.clock.runFor(5000);
  await holdStop(page, 200);
  await page.clock.runFor(100);
  assert.ok(await stageOpen(page), "kurzer Druck hat gestoppt");
  await holdStop(page, 700);
  await page.clock.runFor(800);
  assert.equal(await stageOpen(page), false, "langer Druck hat nicht gestoppt");
  await page.close();
});

test("Esc stoppt sofort", async () => {
  const page = await openApp({ lead: 3 });
  await page.click("#go");
  await page.clock.runFor(5000);
  await page.keyboard.press("Escape");
  await page.clock.runFor(800);
  assert.equal(await stageOpen(page), false);
  await page.close();
});

test("Nach dem Stoppen kommen keine Farben mehr", async () => {
  const page = await openApp({ level: 3, lead: 3 });
  await page.click("#go");
  await page.clock.runFor(10000);
  await page.keyboard.press("Escape");
  const n = (await colorCalls(page)).length;
  await page.clock.runFor(60000);
  assert.equal((await colorCalls(page)).length, n);
  await page.close();
});

test("1 Minute: endet mit „Ende. N Ansagen.“", async () => {
  const page = await openApp({ level: 5, lead: 3, dur: 60 });
  await page.click("#go");
  await page.clock.runFor(3000 + 60000 + 1000);
  const s = await said(page);
  const n = s.filter(x => COLORS.includes(x.text)).length;
  assert.equal(s.at(-1).text, `Ende. ${n} Ansagen.`);
  assert.equal(n, 12);
  await page.clock.runFor(1000);
  assert.equal(await stageOpen(page), false);
  assert.match(await page.textContent("#last"), /Runde geschafft · 1:00 · 12 Ansagen/);
  await page.close();
});

test("Verdeckter Tab: Pause, keine Ansagen, dann 3 s Wieder-Einzählen", async () => {
  const page = await openApp({ level: 3, lead: 3 });
  await page.click("#go");
  await page.clock.runFor(4000);
  await setHidden(page, true);
  const before = (await said(page)).length;
  await page.clock.runFor(30000);
  assert.equal((await said(page)).length, before, "spricht im Hintergrund");
  await setHidden(page, false);
  await page.clock.runFor(3100);
  const after = (await said(page)).slice(before).map(s => s.text);
  assert.deepEqual(after.slice(0, 3), ["Drei", "Zwei", "Eins"]);
  assert.ok(COLORS.includes(after[3]));
  await page.close();
});

test("Pause zählt nicht zur Rundendauer", async () => {
  const page = await openApp({ level: 5, lead: 3, dur: 60 });
  await page.click("#go");
  await page.clock.runFor(3000 + 30000);
  await setHidden(page, true);
  await page.clock.runFor(120000);
  await setHidden(page, false);
  await page.clock.runFor(3000 + 29000);
  assert.ok(await stageOpen(page), "Runde endet zu früh");
  await page.clock.runFor(3000);
  assert.equal(await stageOpen(page), false, "Runde endet nicht");
  await page.close();
});

test("Stopp-Knopf behält auf jeder Farbe dieselbe Farbe", async () => {
  const page = await openApp({ lead: 3 });
  await page.click("#go");
  await page.clock.runFor(3500);
  const styles = [];
  for (const c of ["rot", "gelb", "gruen", "blau"]) {
    styles.push(await page.evaluate(c => {
      document.getElementById("stage").dataset.c = c;
      const s = getComputedStyle(document.getElementById("stop"));
      return s.backgroundColor + "|" + s.color;
    }, c));
  }
  assert.equal(new Set(styles).size, 1, styles.join(" / "));
  await page.close();
});

test("Warnhinweis steht direkt über dem Start-Knopf", async () => {
  const page = await openApp();
  const ok = await page.evaluate(() => {
    const h = document.getElementById("hint");
    return h.parentElement.classList.contains("dock") && h.nextElementSibling.classList.contains("actions");
  });
  assert.ok(ok);
  await page.close();
});

test("Titel ist „LG OeMF | Color Dash“", async () => {
  const page = await openApp();
  assert.equal(await page.title(), "LG OeMF | Color Dash");
  await page.close();
});

test("Sprechverzögerung verlängert den Takt nicht (400 ms Latenz, Schwer)", async () => {
  const page = await openApp({ level: 3, lead: 3 });
  await page.evaluate(() => { window.__lat = 400; });
  await page.click("#go");
  await page.clock.runFor(3000 + 3000 * 20 + 100);
  const calls = await colorCalls(page);
  assert.equal(calls.length, 21);
  const gaps = calls.slice(1).map((c, i) => c.t - calls[i].t);
  assert.ok(gaps.every(g => Math.abs(g - 3000) <= 60), "Abstände: " + gaps.join(","));
  await page.close();
});

test("Letzte Farbe einer Runde wird nicht von „Ende“ abgeschnitten", async () => {
  const page = await openApp({ level: 3, lead: 3, dur: 60 });
  await page.evaluate(() => { window.__lat = 300; });
  await page.click("#go");
  await page.clock.runFor(3000 + 62000);
  const s = await said(page);
  const end = s.find(x => x.text.startsWith("Ende"));
  const lastColor = s.filter(x => COLORS.includes(x.text)).at(-1);
  assert.ok(end.t - lastColor.t >= 1500, `Ende nur ${end.t - lastColor.t} ms nach der letzten Farbe`);
  await page.close();
});

test("Während der Runde sind die Einstellungen nicht erreichbar (inert)", async () => {
  const page = await openApp({ lead: 3 });
  await page.click("#go");
  await page.clock.runFor(4000);
  assert.ok(await page.evaluate(() => document.getElementById("app").inert && document.querySelector(".dock").inert));
  await page.keyboard.press("Escape");
  await page.clock.runFor(800);
  assert.ok(await page.evaluate(() => !document.getElementById("app").inert && !document.querySelector(".dock").inert));
  await page.close();
});

test("Zweimal verdeckt beim Wieder-Einzählen: Uhr läuft nicht rückwärts", async () => {
  const page = await openApp({ level: 7, lead: 3 });
  await page.click("#go");
  await page.clock.runFor(3000 + 20000);
  const elapsed = () => page.evaluate(() => performance.now() - runStart);
  const before = await elapsed();
  await setHidden(page, true); await page.clock.runFor(10000);
  await setHidden(page, false); await page.clock.runFor(1000);
  await setHidden(page, true); await page.clock.runFor(10000);
  await setHidden(page, false); await page.clock.runFor(3100);
  const after = await elapsed();
  assert.ok(after >= before, `Uhr zurückgesprungen: ${before} -> ${after}`);
  assert.ok(after - before <= 1200, `Pause mitgezählt: ${after - before}`);
  await page.close();
});

test("Gehaltene Leertaste (Tastenwiederholung) stoppt nicht", async () => {
  const page = await openApp({ lead: 3 });
  await page.click("#go");
  await page.clock.runFor(4000);
  await page.evaluate(() => document.dispatchEvent(new KeyboardEvent("keydown", { code: "Space", key: " ", repeat: true, bubbles: true })));
  await page.clock.runFor(800);
  assert.ok(await stageOpen(page));
  await page.close();
});

test("Wiederholung eines verschluckten Worts nur bei Farben, nicht im Countdown", async () => {
  const page = await openApp({ level: 7, lead: 10 });
  await page.evaluate(() => {
    window.__drop = true;
    const orig = speechSynthesis.speak;
    speechSynthesis.speak = u => { window.__said.push({ text: u.text, t: performance.now() }); if (!window.__drop || /^Ende/.test(u.text)) setTimeout(() => u.onstart && u.onstart(), 0); };
  });
  await page.evaluate(() => { window.__drop = false; });
  await page.click(".chip.c-rot");    // the engine reports onstart once, so the app enables retries
  await page.clock.runFor(100);
  await page.evaluate(() => { window.__drop = true; });
  await page.click("#go");
  await page.clock.runFor(10000);
  const texts = (await said(page)).map(s => s.text);
  const counts = ["Drei", "Zwei", "Eins"].map(n => texts.filter(t => t === n).length);
  assert.deepEqual(counts, [1, 1, 1], texts.join(","));
  await page.close();
});

test("Branding: Vereinslogo oben, Start-Knopf in Vereinsorange", async () => {
  const page = await openApp();
  const r = await page.evaluate(() => {
    const logo = document.querySelector("header img.logo");
    const go = getComputedStyle(document.getElementById("go"));
    return { alt: logo && logo.alt, loaded: logo && logo.naturalWidth > 0, bg: go.backgroundColor, fg: go.color };
  });
  assert.equal(r.alt, "LG Oerather Mühlenfeld e.V.");
  assert.ok(r.loaded, "Logo lädt nicht");
  assert.equal(r.bg, "rgb(255, 143, 54)");
  assert.equal(r.fg, "rgb(1, 0, 0)");
  await page.close();
});

test("Branding: Vorlauf zeigt den Verlauf aus dem Logo", async () => {
  const page = await openApp({ lead: 5 });
  await page.click("#go");
  await page.clock.runFor(1000);
  const bgImg = await page.evaluate(() => getComputedStyle(document.getElementById("stage")).backgroundImage);
  assert.match(bgImg, /gradient/);
  await page.clock.runFor(4500);
  const colored = await page.evaluate(() => getComputedStyle(document.getElementById("stage")).backgroundImage);
  assert.equal(colored, "none", "Signalfarben dürfen keinen Verlauf haben");
  await page.close();
});

test("Kein Dark Mode: auch bei dunklem Handy weiße Seite, Logo ohne Kachel", async () => {
  for (const scheme of ["dark", "light"]) {
    const page = await browser.newPage({ viewport: { width: 390, height: 760 }, colorScheme: scheme });
    await page.goto(PAGE);
    await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
    const r = await page.evaluate(() => {
      const cs = el => getComputedStyle(el);
      const logo = document.querySelector("header img.logo");
      return { body: cs(document.body).backgroundColor, fg: cs(document.body).color,
               logoBg: cs(logo).backgroundColor, logoPad: cs(logo).paddingTop };
    });
    assert.equal(r.body, "rgb(255, 255, 255)", scheme);
    assert.equal(r.fg, "rgb(28, 28, 30)", scheme);
    assert.equal(r.logoBg, "rgba(0, 0, 0, 0)", scheme);
    assert.equal(r.logoPad, "0px", scheme);
    await page.close();
  }
});

test("Kopf: Logo und Überschrift stehen mittig", async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 760 } });
  await page.goto(PAGE);
  const r = await page.evaluate(() => {
    const mid = el => { const b = el.getBoundingClientRect(); return b.left + b.width / 2; };
    const h1 = document.querySelector("header h1");
    const range = document.createRange(); range.selectNodeContents(h1);
    const t = range.getBoundingClientRect();
    return { page: mid(document.querySelector("header")), logo: mid(document.querySelector("header img.logo")), title: t.left + t.width / 2 };
  });
  assert.ok(Math.abs(r.logo - r.page) < 2, `Logo ${r.logo} vs ${r.page}`);
  assert.ok(Math.abs(r.title - r.page) < 2, `Titel ${r.title} vs ${r.page}`);
  await page.close();
});

const tone = page => page.evaluate(() => {
  const c = window.__ctx[0];
  return c ? { n: window.__ctx.length, state: c.state, started: !!(c.osc && c.osc.started), hz: c.osc && c.osc.frequency.value, gain: c.gain && c.gain.gain.value } : null;
});

test("Bluetooth: unhörbarer Ton hält die Verbindung von Start bis nach dem Ende wach", async () => {
  const page = await openApp({ level: 3, lead: 3 });
  assert.equal(await tone(page), null, "vor dem Start läuft nichts");
  await page.click("#go");
  let t = await tone(page);
  assert.equal(t.state, "running"); assert.ok(t.started);
  assert.ok(t.hz <= 40, "so tief, dass man ihn nicht hört");
  assert.ok(t.gain > 0 && t.gain <= 0.005, "leise, aber kein digitales Nichts");
  await page.clock.runFor(30000);
  t = await tone(page);
  assert.equal(t.state, "running", "läuft auch zwischen den Ansagen");
  await holdStop(page, 900);
  await page.clock.runFor(1000);
  assert.equal((await tone(page)).state, "running", "Ende-Ansage kommt noch durch");
  await page.clock.runFor(5000);
  assert.equal((await tone(page)).state, "suspended", "danach Ruhe für den Akku");
  await page.click("#go");
  t = await tone(page);
  assert.equal(t.n, 1, "derselbe Ton wird wiederverwendet");
  assert.equal(t.state, "running");
  assert.deepEqual(page.errors, []);
  await page.close();
});

test("Bluetooth: Ton testen wartet kurz, bis die Verbindung wach ist", async () => {
  const page = await openApp();
  await page.click("#test");
  const text = "Rot. Gelb. Grün. Blau.";
  assert.equal((await said(page)).filter(s => s.text === text).length, 0, "nicht sofort, sonst wird der Anfang verschluckt");
  assert.equal((await tone(page)).state, "running");
  await page.clock.runFor(1000);
  assert.equal((await said(page)).filter(s => s.text === text).length, 1);
  await page.clock.runFor(2000);
  await page.click("#test");      // Verbindung ist jetzt wach: sofort sprechen
  assert.equal((await said(page)).filter(s => s.text === text).length, 2);
  assert.deepEqual(page.errors, []);
  await page.close();
});

test("Stufen: Leicht 7 s, Mittel 5 s, Schwer 3 s", async () => {
  const page = await openApp();
  const labels = await page.$$eval("#seg-level button", bs => bs.map(b => b.innerText.replace(/\s+/g, " ").trim()));
  assert.deepEqual(labels, ["Leicht alle 7 s", "Mittel alle 5 s", "Schwer alle 3 s"]);
  await page.close();
});

for (const [old, now] of [[9, 7], [6, 5], [42, 7]]) {
  test(`Alte gespeicherte Stufe ${old} wird zu ${now} s`, async () => {
    const page = await browser.newPage({ viewport: { width: 390, height: 760 } });
    const errors = []; page.on("pageerror", e => errors.push(e.message));
    await page.clock.install({ time: 0 });
    await page.addInitScript(speechMock);
    await page.addInitScript(l => localStorage.setItem("farbansage", JSON.stringify({ level: l, lead: 3 })), old);
    await page.goto(PAGE);
    assert.equal(await page.getAttribute("#lv-" + now, "aria-checked"), "true");
    await page.click("#go");
    await page.clock.runFor(3000 + now * 1000 + 100);
    const calls = await colorCalls(page);
    assert.equal(calls.length, 2);
    assert.ok(Math.abs(calls[1].t - calls[0].t - now * 1000) <= 60);
    assert.deepEqual(errors, []);
    await page.close();
  });
}
