/* Thrashing lab: illustrative CPU graph + faults-vs-frames table. */
const $ = id => document.getElementById(id);

// Illustrative model: CPU use rises, then collapses past KNEE processes.
const KNEE = 6;
function cpuUse(n) {
  let use = 100 * (1 - Math.pow(0.55, n));
  if (n > KNEE) use *= Math.max(0.05, 1 - 0.17 * (n - KNEE));
  return use;
}

function drawChart() {
  const c = $("cpuChart"), dpr = window.devicePixelRatio || 1;
  const w = c.clientWidth, h = c.clientHeight;
  c.width = w * dpr; c.height = h * dpr;
  const g = c.getContext("2d"); g.scale(dpr, dpr);
  const L = 40, R = 10, T = 10, B = 30;
  const x = n => L + (n - 1) / 11 * (w - L - R);
  const y = u => T + (1 - u / 100) * (h - T - B);
  g.fillStyle = "rgba(214,69,69,.12)";                       // thrashing zone
  g.fillRect(x(KNEE), T, w - R - x(KNEE), h - T - B);
  g.strokeStyle = "#5a6b7b"; g.fillStyle = "#5a6b7b"; g.font = "12px sans-serif";
  g.beginPath(); g.moveTo(L, T); g.lineTo(L, h - B); g.lineTo(w - R, h - B); g.stroke();
  g.fillText("CPU %", 4, 14);
  g.fillText("Running processes", w / 2 - 40, h - 8);
  g.fillText("Thrashing zone", x(KNEE) + 6, T + 16);
  g.strokeStyle = "#0e6f7a"; g.lineWidth = 3; g.beginPath();   // the curve
  for (let n = 1; n <= 12; n += 0.1) { const px = x(n), py = y(cpuUse(n)); n === 1 ? g.moveTo(px, py) : g.lineTo(px, py); }
  g.stroke();
  const n = $("mpRange").value * 1, thrash = n > KNEE;        // current point
  g.fillStyle = thrash ? "#d64545" : "#1f9d55";
  g.beginPath(); g.arc(x(n), y(cpuUse(n)), 7, 0, 7); g.fill();
  $("thrashMsg").textContent = `${n} processes: about ${Math.round(cpuUse(n))}% useful CPU. ` +
    (thrash ? "Thrashing: too many processes, so most time goes to swapping pages."
            : "Healthy: each process has enough frames.");
}

// Faults for 1 to 7 frames using the chosen algorithm
function renderTable() {
  const refs = parseRefs($("refInput").value);
  $("error").textContent = refs ? "" : "Enter up to 40 whole numbers (0-99), separated by commas.";
  if (!refs) return;
  const algo = $("algoSelect").value;
  let rows = "";
  for (let f = 1; f <= 7; f++) {
    const faults = simulate(refs, f, algo).faults, rate = Math.round(100 * faults / refs.length);
    rows += `<tr><td>${f}</td><td>${faults}</td><td><span class="bar"><i style="width:${rate}%"></i></span>${rate}%</td></tr>`;
  }
  $("frameTable").innerHTML = rows;
}

$("mpRange").oninput = () => { $("mpCount").textContent = $("mpRange").value; drawChart(); };
$("refInput").oninput = renderTable;
$("algoSelect").onchange = renderTable;
window.onresize = drawChart;
drawChart(); renderTable();
