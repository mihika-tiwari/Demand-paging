/* Demand Paging and Thrashing Visualization
   Algorithms: FCFS, LRU, Optimal. Everything runs in the browser. */

// ---------- 1. Core logic ----------
// --- LOGIC START
const NAMES = { FCFS: "FCFS", LRU: "LRU", OPT: "Optimal" };

// Which frame should be removed? (all frames are full when this is called)
// refs = whole reference string, from = index where "the future" starts.
function chooseVictim(frames, algo, refs, from) {
  let best = 0, bestScore = -Infinity;
  frames.forEach((f, i) => {
    let score;                                   // bigger score = better to remove
    if (algo === "FCFS") score = -f.loadedAt;    // oldest loaded page
    else if (algo === "LRU") score = -f.lastUsed;// longest unused page
    else {                                       // Optimal: next use farthest away
      const next = refs.indexOf(f.page, from);
      score = next === -1 ? Infinity : next;     // never used again = best to remove
    }
    if (score > bestScore) { best = i; bestScore = score; }
  });
  return best;
}

// Handle one page request. pos = index of this request in refs.
// state = { frames: [ {page, loadedAt, lastUsed} or null ], time }
function accessPage(state, page, algo, refs, pos) {
  state.time++;
  const found = state.frames.findIndex(f => f && f.page === page);
  if (found !== -1) {                            // HIT
    state.frames[found].lastUsed = state.time;
    return { hit: true, slot: found, victim: null };
  }
  let slot = state.frames.findIndex(f => f === null);   // PAGE FAULT
  let victim = null;
  if (slot === -1) {                             // memory full: remove a page
    slot = chooseVictim(state.frames, algo, refs, pos + 1);
    victim = state.frames[slot].page;
  }
  state.frames[slot] = { page: page, loadedAt: state.time, lastUsed: state.time };
  return { hit: false, slot: slot, victim: victim };
}

// Run a whole reference string at once (used for the comparison and the PDF).
function simulate(refs, size, algo) {
  const state = { frames: Array(size).fill(null), time: 0 };
  const rows = []; let faults = 0;
  refs.forEach((page, i) => {
    const r = accessPage(state, page, algo, refs, i);
    if (!r.hit) faults++;
    rows.push({ page: page, hit: r.hit, frames: state.frames.map(f => f ? f.page : "-") });
  });
  return { rows: rows, faults: faults, hits: refs.length - faults };
}
// --- LOGIC END

// Plain-English reason for each algorithm
const REASON = {
  FCFS: "FCFS removes the page that has been in memory the longest",
  LRU: "LRU removes the page that has not been used for the longest time",
  OPT: "Optimal removes the page that will be needed farthest in the future (or never)"
};

// ---------- 2. Page state ----------
const $ = id => document.getElementById(id);
let refs = [], pos = 0, state, hits, faults, timer = null;

function parseRefs(text) {
  const parts = text.split(/[\s,]+/).filter(Boolean);
  if (parts.length === 0 || parts.length > 40) return null;
  const nums = parts.map(Number);
  return nums.every(n => Number.isInteger(n) && n >= 0 && n <= 99) ? nums : null;
}

function reset() {
  stopRun();
  const parsed = parseRefs($("refInput").value);
  $("error").textContent = parsed ? "" : "Enter up to 40 whole numbers (0-99), separated by commas.";
  if (!parsed) return;
  refs = parsed; pos = 0; hits = 0; faults = 0;
  state = { frames: Array($("frameRange").value * 1).fill(null), time: 0 };
  $("trace").innerHTML = "";
  $("message").textContent = "Press Step to request the first page.";
  render(null);
  renderCompare();
}

// ---------- 3. One step ----------
function step() {
  if (!state || pos >= refs.length) { stopRun(); return false; }
  const algo = $("algoSelect").value;
  const page = refs[pos];
  const r = accessPage(state, page, algo, refs, pos);
  r.hit ? hits++ : faults++;
  pos++;

  // Explain the step in simple words
  let text;
  if (r.hit) text = `Page ${page} is already in memory, so it is a HIT. Nothing is loaded from disk.`;
  else if (r.victim === null) text = `Page ${page} is not in memory, so it is a PAGE FAULT. There is an empty frame, so it is loaded there.`;
  else text = `Page ${page} is not in memory, so it is a PAGE FAULT. Memory is full. ${REASON[algo]}: that is page ${r.victim}. Page ${r.victim} is replaced by page ${page}.`;
  if (pos >= refs.length) text += ` Finished! ${faults} page faults out of ${pos} requests.`;
  $("message").textContent = text;

  const row = document.createElement("tr");
  row.innerHTML = `<td>${pos}</td><td>${page}</td><td>${state.frames.map(f => f ? f.page : "-").join(" ")}</td>` +
                  `<td class="${r.hit ? "hit" : "fault"}">${r.hit ? "Hit" : "Fault"}</td>`;
  $("trace").appendChild(row);
  row.scrollIntoView({ block: "nearest" });

  render(r);
  if (pos >= refs.length) stopRun();
  return true;
}

// ---------- 4. Drawing ----------
function render(result) {
  $("queue").innerHTML = refs.map((p, i) =>
    `<span class="${i < pos - 1 ? "done" : ""} ${i === pos - 1 ? "current" : ""}">${p}</span>`).join("");

  // Which frame would be removed next? (only when all frames are full)
  let nextOut = -1;
  if (state.frames.every(f => f) && pos < refs.length)
    nextOut = chooseVictim(state.frames, $("algoSelect").value, refs, pos);

  $("frames").innerHTML = state.frames.map((f, i) => {
    let cls = "frame";
    if (result && i === result.slot) cls += result.hit ? " hit" : " fault";
    if (i === nextOut) cls += " next";
    return `<div class="${cls}">${f ? f.page : ""}<small>${i === nextOut ? "next out" : "Frame " + (i + 1)}</small></div>`;
  }).join("");

  $("statTotal").textContent = pos;
  $("statHits").textContent = hits;
  $("statFaults").textContent = faults;
  $("statRate").textContent = pos ? Math.round(100 * faults / pos) + "%" : "0%";
  drawChart();
}

// Comparison table: all three algorithms on the same input
function renderCompare() {
  const size = $("frameRange").value * 1;
  const res = Object.keys(NAMES).map(a => ({ a: a, r: simulate(refs, size, a) }));
  const min = Math.min(...res.map(x => x.r.faults));
  $("compare").innerHTML = res.map(x =>
    `<tr class="${x.r.faults === min ? "best" : ""}"><td>${NAMES[x.a]}${x.r.faults === min ? " (best)" : ""}</td>` +
    `<td>${x.r.faults}</td><td>${x.r.hits}</td><td>${Math.round(100 * x.r.faults / refs.length)}%</td></tr>`).join("");
}

// ---------- 5. Run / Pause ----------
function setButtons(running) {
  $("runBtn").disabled = running;
  $("pauseBtn").disabled = !running;
}
function stopRun() { clearInterval(timer); timer = null; setButtons(false); }
function startRun() {
  if (!state) return;
  if (pos >= refs.length) reset();               // finished before? start again
  stopRun();
  setButtons(true);
  timer = setInterval(step, $("speedSelect").value * 1);
}

// ---------- 6. Thrashing graph (illustrative model) ----------
const KNEE = 6;                                  // processes memory can hold comfortably
function cpuUse(n) {
  let use = 100 * (1 - Math.pow(0.55, n));
  if (n > KNEE) use *= Math.max(0.05, 1 - 0.17 * (n - KNEE));
  return use;
}
function drawChart() {
  if ($("thrashBox").hidden) return;
  const c = $("cpuChart"), dpr = window.devicePixelRatio || 1;
  const w = c.clientWidth, h = c.clientHeight;
  c.width = w * dpr; c.height = h * dpr;
  const g = c.getContext("2d"); g.scale(dpr, dpr);
  const L = 40, R = 10, T = 10, B = 30;
  const x = n => L + (n - 1) / 11 * (w - L - R);
  const y = u => T + (1 - u / 100) * (h - T - B);
  g.fillStyle = "rgba(214,69,69,.12)";
  g.fillRect(x(KNEE), T, w - R - x(KNEE), h - T - B);
  g.strokeStyle = "#5c6b69"; g.fillStyle = "#5c6b69"; g.font = "12px sans-serif";
  g.beginPath(); g.moveTo(L, T); g.lineTo(L, h - B); g.lineTo(w - R, h - B); g.stroke();
  g.fillText("CPU %", 4, 14);
  g.fillText("Running processes", w / 2 - 40, h - 8);
  g.fillText("Thrashing zone", x(KNEE) + 6, T + 16);
  g.strokeStyle = "#1f5f5b"; g.lineWidth = 3; g.beginPath();
  for (let n = 1; n <= 12; n += 0.1) { const px = x(n), py = y(cpuUse(n)); n === 1 ? g.moveTo(px, py) : g.lineTo(px, py); }
  g.stroke();
  const n = $("mpRange").value * 1, thrash = n > KNEE;
  g.fillStyle = thrash ? "#d64545" : "#1f9d55";
  g.beginPath(); g.arc(x(n), y(cpuUse(n)), 7, 0, 7); g.fill();
  const rate = pos ? faults / pos : 0;
  $("thrashMsg").textContent =
    `${n} processes: about ${Math.round(cpuUse(n))}% useful CPU. ` +
    (thrash ? "Thrashing: too many processes, so most time goes to swapping pages."
            : "Healthy: each process has enough frames.") +
    (pos >= 5 && rate > 0.6 ? " Your current run also has a high fault rate, a warning sign of thrashing." : "");
}

// ---------- 7. Save as PDF ----------
// Builds a full report (problem + solution for all algorithms) and opens the
// print dialog. Choose "Save as PDF" as the printer.
function savePdf() {
  if (!refs.length) return;
  const size = $("frameRange").value * 1;
  const res = Object.keys(NAMES).map(a => ({ a: a, r: simulate(refs, size, a) }));
  const min = Math.min(...res.map(x => x.r.faults));

  let html = `<h1>Demand Paging and Thrashing: Report</h1>
    <p>Group G11 · ${new Date().toLocaleDateString()}</p>
    <h2>Given data</h2>
    <p>Reference string: <b>${refs.join(", ")}</b><br>
       Number of frames: <b>${size}</b><br>Total requests: <b>${refs.length}</b></p>`;

  res.forEach(x => {
    let head = "<tr><th>Step</th><th>Page</th>";
    for (let i = 1; i <= size; i++) head += `<th>Frame ${i}</th>`;
    head += "<th>Result</th></tr>";
    const body = x.r.rows.map((row, i) =>
      `<tr><td>${i + 1}</td><td>${row.page}</td>${row.frames.map(f => `<td>${f}</td>`).join("")}` +
      `<td class="${row.hit ? "hit" : "fault"}">${row.hit ? "Hit" : "Fault"}</td></tr>`).join("");
    html += `<h2>Solution: ${NAMES[x.a]}</h2><p>${REASON[x.a]}.</p>
      <table>${head}${body}</table>
      <p>Page faults: <b>${x.r.faults}</b> · Hits: <b>${x.r.hits}</b> · Fault rate: <b>${Math.round(100 * x.r.faults / refs.length)}%</b></p>`;
  });

  html += `<h2>Comparison</h2><table><tr><th>Algorithm</th><th>Page faults</th><th>Hits</th><th>Fault rate</th></tr>` +
    res.map(x => `<tr class="${x.r.faults === min ? "best" : ""}"><td>${NAMES[x.a]}</td><td>${x.r.faults}</td><td>${x.r.hits}</td>` +
      `<td>${Math.round(100 * x.r.faults / refs.length)}%</td></tr>`).join("") + `</table>
    <p>Best result: <b>${res.filter(x => x.r.faults === min).map(x => NAMES[x.a]).join(" and ")}</b> with ${min} page faults.</p>
    <h2>Thrashing note</h2>
    <p>If processes have too few frames, page faults happen again and again. The system spends its time swapping pages
    instead of doing useful work, so CPU utilization drops. This is called thrashing.</p>`;

  $("report").innerHTML = html;
  window.print();
}

// ---------- 8. Connect buttons ----------
$("stepBtn").onclick = () => { stopRun(); step(); };
$("runBtn").onclick = startRun;
$("pauseBtn").onclick = stopRun;
$("resetBtn").onclick = reset;
$("pdfBtn").onclick = savePdf;
$("refInput").oninput = reset;
$("algoSelect").onchange = reset;
$("frameRange").oninput = () => { $("frameCount").textContent = $("frameRange").value; reset(); };
$("speedSelect").onchange = () => { if (timer) startRun(); };   // apply new speed while running
$("mpRange").oninput = () => { $("mpCount").textContent = $("mpRange").value; drawChart(); };
$("thrashToggle").onchange = () => { $("thrashBox").hidden = !$("thrashToggle").checked; drawChart(); };
window.onresize = drawChart;

reset();
