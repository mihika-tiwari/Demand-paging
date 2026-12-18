/* Simulator page: step, run, pause, reset, compare and Save as PDF. */

// ---------- 2. Page state ----------
const $ = id => document.getElementById(id);
let refs = [], pos = 0, state, hits, faults, timer = null;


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

reset();
