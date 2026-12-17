/* ==========================================================================
   Demand Paging & Thrashing Visualization - Script
   Pure JavaScript (no external libraries) with clear comments for students.
   ========================================================================== */

"use strict";

/* -------------------- 1. Preset Workloads -------------------- */
const PRESETS = {
  // Classic OS textbook reference string
  standard: {
    refString: "7, 0, 1, 2, 0, 3, 0, 4, 2, 3, 0, 3, 2",
    frames: 3,
    thrashing: false,
    processes: 4
  },
  // Small working set (pages 1, 2, 3) -> mostly hits after initial load
  locality: {
    refString: "1, 2, 3, 1, 2, 1, 3, 2, 1, 2, 3, 1, 2",
    frames: 3,
    thrashing: false,
    processes: 3
  },
  // 6 active pages cycling on only 3 frames -> constant page faults (Thrashing!)
  thrashing: {
    refString: "1, 2, 3, 4, 5, 6, 1, 2, 3, 4, 5, 6, 1, 2, 3",
    frames: 3,
    thrashing: true,
    processes: 10
  }
};

const SPEED_MAP = {
  1: { label: "Slow", ms: 1000 },
  2: { label: "Normal", ms: 600 },
  3: { label: "Fast", ms: 240 }
};

/* -------------------- 2. Simulation State -------------------- */
const state = {
  references: [],        // Array of requested page numbers, e.g. [7, 0, 1, ...]
  frameCount: 3,         // Number of physical RAM frames available
  frames: [],            // Array of { page: number|null, lastUsedStep: number }
  currentStep: 0,        // Index of next reference to process (0 .. references.length)
  hits: 0,               // Total page hits so far
  faults: 0,             // Total page faults so far
  history: [],           // Log of each step for the trace table & reference tape
  lastChangedFrame: -1,  // Frame index animated in the most recent step
  lastOutcome: null,     // "hit" | "fault" | null
  timerId: null,         // setInterval ID when auto-running
  isRunning: false
};

/* -------------------- 3. DOM References -------------------- */
const el = {
  refStringInput: document.getElementById("refStringInput"),
  inputError: document.getElementById("inputError"),
  frameCountInput: document.getElementById("frameCountInput"),
  frameCountValue: document.getElementById("frameCountValue"),
  speedInput: document.getElementById("speedInput"),
  speedValue: document.getElementById("speedValue"),
  stepBtn: document.getElementById("stepBtn"),
  runBtn: document.getElementById("runBtn"),
  resetBtn: document.getElementById("resetBtn"),
  thrashingToggle: document.getElementById("thrashingToggle"),

  statusBadge: document.getElementById("statusBadge"),
  statusBadgeText: document.getElementById("statusBadgeText"),
  referenceTape: document.getElementById("referenceTape"),
  narrationBanner: document.getElementById("narrationBanner"),
  framesGrid: document.getElementById("framesGrid"),

  stepCounter: document.getElementById("stepCounter"),
  hitCounter: document.getElementById("hitCounter"),
  hitRate: document.getElementById("hitRate"),
  faultCounter: document.getElementById("faultCounter"),
  faultRate: document.getElementById("faultRate"),
  pagingHealth: document.getElementById("pagingHealth"),
  pagingHealthSub: document.getElementById("pagingHealthSub"),
  thrashMetricBox: document.getElementById("thrashMetricBox"),

  traceHeadRow: document.getElementById("traceHeadRow"),
  traceBody: document.getElementById("traceBody"),

  cpuChart: document.getElementById("cpuChart"),
  processCountInput: document.getElementById("processCountInput"),
  processCountValue: document.getElementById("processCountValue"),
  graphFramesVal: document.getElementById("graphFramesVal"),
  workingSetVal: document.getElementById("workingSetVal"),
  cpuUtilVal: document.getElementById("cpuUtilVal"),
  swapOverheadVal: document.getElementById("swapOverheadVal"),
  thrashingCallout: document.getElementById("thrashingCallout")
};

/* -------------------- 4. Input Parsing & Validation -------------------- */

/**
 * Parses a string like "7, 0, 1, 2" into an array of non-negative integers.
 * Returns { valid: boolean, values: number[], error: string }.
 */
function parseReferenceString(rawText) {
  const tokens = rawText
    .trim()
    .split(/[\s,]+/) // Split on commas or whitespace
    .filter((token) => token.length > 0);

  if (tokens.length === 0) {
    return { valid: false, values: [], error: "Please enter at least one page number." };
  }

  const values = [];
  for (const token of tokens) {
    // Allow only non-negative integers (0, 1, 2, ...)
    if (!/^\d+$/.test(token)) {
      return {
        valid: false,
        values: [],
        error: `Invalid token "${token}". Use whole numbers separated by commas or spaces.`
      };
    }
    values.push(Number(token));
  }

  return { valid: true, values, error: "" };
}

/* -------------------- 5. Core LRU Paging Algorithm -------------------- */

/**
 * Resets the simulation to Step 0 using the current input values.
 */
function resetSimulation() {
  stopAutoRun();

  const parsed = parseReferenceString(el.refStringInput.value);
  if (!parsed.valid) {
    el.inputError.textContent = parsed.error;
    el.inputError.hidden = false;
    state.references = [];
    renderAll();
    return;
  }

  el.inputError.hidden = true;
  state.references = parsed.values;
  state.frameCount = Number(el.frameCountInput.value);

  // Initialize empty RAM frames
  state.frames = Array.from({ length: state.frameCount }, () => ({
    page: null,
    lastUsedStep: -1
  }));

  state.currentStep = 0;
  state.hits = 0;
  state.faults = 0;
  state.history = [];
  state.lastChangedFrame = -1;
  state.lastOutcome = null;

  updateNarration(
    "Press <strong>Step</strong> to execute one page reference, or <strong>Run</strong> to animate automatically.",
    "idle"
  );
  renderAll();
}

/**
 * Executes ONE step of Demand Paging with LRU Page Replacement.
 */
function stepSimulation() {
  if (state.references.length === 0) {
    return;
  }

  // Stop if we reached the end of the reference string
  if (state.currentStep >= state.references.length) {
    stopAutoRun();
    return;
  }

  const stepNumber = state.currentStep + 1; // 1-based step number for display
  const requestedPage = state.references[state.currentStep];

  // Check if the requested page is already loaded in any physical frame
  const hitIndex = state.frames.findIndex((frame) => frame.page === requestedPage);

  let outcome = "";
  let targetFrameIndex = -1;
  let evictedPage = null;

  if (hitIndex !== -1) {
    // --- PAGE HIT ---
    outcome = "hit";
    targetFrameIndex = hitIndex;
    state.hits += 1;
    // Update recency timestamp so this page is now Most Recently Used (MRU)
    state.frames[hitIndex].lastUsedStep = stepNumber;

    updateNarration(
      `<strong>Step ${stepNumber}:</strong> Requested Page <strong>${requestedPage}</strong> → ` +
        `<span style="color:#16a34a;font-weight:700;">Page Hit!</span> Already in Frame ${hitIndex}.`,
      "hit"
    );
  } else {
    // --- PAGE FAULT ---
    outcome = "fault";
    state.faults += 1;

    // 1. First look for a free (empty) frame
    const emptyIndex = state.frames.findIndex((frame) => frame.page === null);

    if (emptyIndex !== -1) {
      targetFrameIndex = emptyIndex;
      state.frames[targetFrameIndex] = {
        page: requestedPage,
        lastUsedStep: stepNumber
      };

      updateNarration(
        `<strong>Step ${stepNumber}:</strong> Requested Page <strong>${requestedPage}</strong> → ` +
          `<span style="color:#dc2626;font-weight:700;">Page Fault!</span> Loaded into empty Frame ${targetFrameIndex}.`,
        "fault"
      );
    } else {
      // 2. All frames are full: find the Least Recently Used (LRU) frame.
      //    The LRU frame is the one with the smallest lastUsedStep value.
      let lruIndex = 0;
      for (let i = 1; i < state.frames.length; i++) {
        if (state.frames[i].lastUsedStep < state.frames[lruIndex].lastUsedStep) {
          lruIndex = i;
        }
      }

      evictedPage = state.frames[lruIndex].page;
      targetFrameIndex = lruIndex;

      // Replace the LRU page with the newly demanded page
      state.frames[targetFrameIndex] = {
        page: requestedPage,
        lastUsedStep: stepNumber
      };

      updateNarration(
        `<strong>Step ${stepNumber}:</strong> Requested Page <strong>${requestedPage}</strong> → ` +
          `<span style="color:#dc2626;font-weight:700;">Page Fault!</span> Evicted LRU Page <strong>${evictedPage}</strong> from Frame ${targetFrameIndex}.`,
        "fault"
      );
    }
  }

  // Record a snapshot of the frames for the history trace table
  state.history.push({
    step: stepNumber,
    page: requestedPage,
    outcome,
    evicted: evictedPage,
    frameSnapshot: state.frames.map((frame) => frame.page)
  });

  state.lastChangedFrame = targetFrameIndex;
  state.lastOutcome = outcome;
  state.currentStep += 1;

  renderAll();

  // If that was the last page reference, stop auto-run cleanly
  if (state.currentStep >= state.references.length) {
    stopAutoRun();
  }
}

/**
 * Starts or pauses automatic step-by-step execution.
 */
function toggleRun() {
  if (state.isRunning) {
    stopAutoRun();
    return;
  }

  // If already at the end, restart from Step 0 when Run is clicked
  if (state.currentStep >= state.references.length) {
    resetSimulation();
  }

  if (state.references.length === 0) {
    return;
  }

  state.isRunning = true;
  el.runBtn.textContent = "Pause";
  el.stepBtn.disabled = true;

  const speedMs = SPEED_MAP[Number(el.speedInput.value)].ms;
  // Execute the first step right away so the user gets immediate feedback
  stepSimulation();

  if (state.currentStep < state.references.length) {
    state.timerId = setInterval(stepSimulation, speedMs);
  }
}

function stopAutoRun() {
  if (state.timerId !== null) {
    clearInterval(state.timerId);
    state.timerId = null;
  }
  state.isRunning = false;
  el.runBtn.textContent = "Run";
  el.stepBtn.disabled =
    state.references.length === 0 || state.currentStep >= state.references.length;
}

/* -------------------- 6. Rendering Functions -------------------- */

function updateNarration(htmlText, mode) {
  el.narrationBanner.innerHTML = htmlText;
  el.narrationBanner.classList.remove("is-hit", "is-fault");
  if (mode === "hit") {
    el.narrationBanner.classList.add("is-hit");
  } else if (mode === "fault") {
    el.narrationBanner.classList.add("is-fault");
  }
}

/**
 * Finds the index of the frame that would be evicted next by LRU.
 * Only shown once all physical frames are occupied.
 */
function getNextLruFrameIndex() {
  const hasEmptyFrame = state.frames.some((frame) => frame.page === null);
  if (hasEmptyFrame || state.frames.length === 0) {
    return -1;
  }
  let lruIdx = 0;
  for (let i = 1; i < state.frames.length; i++) {
    if (state.frames[i].lastUsedStep < state.frames[lruIdx].lastUsedStep) {
      lruIdx = i;
    }
  }
  return lruIdx;
}

function renderReferenceTape() {
  el.referenceTape.innerHTML = "";

  if (state.references.length === 0) {
    el.referenceTape.textContent = "Enter a valid page reference string above.";
    return;
  }

  state.references.forEach((pageNum, index) => {
    const chip = document.createElement("div");
    chip.className = "ref-chip";
    chip.textContent = String(pageNum);

    if (index < state.history.length) {
      const result = state.history[index].outcome;
      chip.classList.add(result === "hit" ? "is-hit" : "is-fault");
      chip.title = `Step ${index + 1}: Page ${pageNum} (${result.toUpperCase()})`;
    }

    if (index === state.currentStep) {
      chip.classList.add("is-current");
      chip.title = `Next: Page ${pageNum}`;
    }

    el.referenceTape.appendChild(chip);
  });
}

function renderFrames() {
  el.framesGrid.innerHTML = "";
  const nextLruIndex = getNextLruFrameIndex();

  state.frames.forEach((frame, index) => {
    const box = document.createElement("div");
    box.className = "frame-box";
    if (frame.page === null) {
      box.classList.add("is-empty");
    }

    // Apply green (hit) or red (fault) animation to the frame modified on this step
    if (index === state.lastChangedFrame && state.lastOutcome) {
      box.classList.add(state.lastOutcome === "hit" ? "anim-hit" : "anim-fault");
    }

    const header = document.createElement("div");
    header.className = "frame-header";

    const label = document.createElement("span");
    label.textContent = `Frame ${index}`;
    header.appendChild(label);

    if (index === nextLruIndex) {
      const lruTag = document.createElement("span");
      lruTag.className = "lru-tag";
      lruTag.textContent = "LRU";
      lruTag.title = "Least Recently Used: will be evicted on the next page fault";
      header.appendChild(lruTag);
    }

    const pageEl = document.createElement("div");
    pageEl.className = "frame-page";
    pageEl.textContent = frame.page === null ? "Empty" : String(frame.page);

    const metaEl = document.createElement("div");
    metaEl.className = "frame-meta";
    metaEl.textContent =
      frame.page === null ? "Free slot" : `Last used: Step ${frame.lastUsedStep}`;

    box.appendChild(header);
    box.appendChild(pageEl);
    box.appendChild(metaEl);
    el.framesGrid.appendChild(box);
  });
}

function renderMetrics() {
  const totalRefs = state.references.length;
  const done = state.currentStep;

  el.stepCounter.textContent = `${done} / ${totalRefs}`;
  el.hitCounter.textContent = String(state.hits);
  el.faultCounter.textContent = String(state.faults);

  const hitPct = done > 0 ? ((state.hits / done) * 100).toFixed(1) : "0.0";
  const faultPct = done > 0 ? ((state.faults / done) * 100).toFixed(1) : "0.0";

  el.hitRate.textContent = `Hit Rate: ${hitPct}%`;
  el.faultRate.textContent = `Fault Rate: ${faultPct}%`;

  // Determine paging health: high fault rate (>= 65% after warmup) indicates thrashing
  const faultRatio = done > 0 ? state.faults / done : 0;
  const isThrashing = done >= 4 && faultRatio >= 0.65;

  el.thrashMetricBox.classList.remove("is-thrashing");
  el.statusBadge.classList.remove("is-healthy", "is-thrashing");

  if (done === 0) {
    el.pagingHealth.textContent = el.thrashingToggle.checked ? "Thrashing Ready" : "Idle";
    el.pagingHealthSub.textContent = "Waiting to start";
    el.statusBadgeText.textContent = el.thrashingToggle.checked
      ? "Thrashing Mode On"
      : "Ready";
    if (el.thrashingToggle.checked) {
      el.statusBadge.classList.add("is-thrashing");
    }
  } else if (isThrashing) {
    el.pagingHealth.textContent = "Thrashing!";
    el.pagingHealthSub.textContent = "High fault rate: frames too small";
    el.thrashMetricBox.classList.add("is-thrashing");
    el.statusBadge.classList.add("is-thrashing");
    el.statusBadgeText.textContent = "Thrashing Detected";
  } else {
    el.pagingHealth.textContent = "Healthy";
    el.pagingHealthSub.textContent = "Pages fit well in RAM";
    el.statusBadge.classList.add("is-healthy");
    el.statusBadgeText.textContent = "Normal Paging";
  }

  // Update Step button availability
  const finished = totalRefs === 0 || done >= totalRefs;
  el.stepBtn.disabled = state.isRunning || finished;
  el.runBtn.disabled = totalRefs === 0;
}

function renderTraceTable() {
  // Rebuild table header to match the current frame count
  el.traceHeadRow.innerHTML = `
    <th>Step</th>
    <th>Page</th>
    <th>Result</th>
    ${Array.from({ length: state.frameCount }, (_, i) => `<th>F${i}</th>`).join("")}
    <th>Evicted</th>
  `;

  if (state.history.length === 0) {
    el.traceBody.innerHTML = `
      <tr class="empty-row">
        <td colspan="${4 + state.frameCount}">No steps executed yet.</td>
      </tr>
    `;
    return;
  }

  el.traceBody.innerHTML = "";
  for (const row of state.history) {
    const tr = document.createElement("tr");
    const badgeClass = row.outcome === "hit" ? "badge-hit" : "badge-fault";
    const badgeLabel = row.outcome === "hit" ? "HIT" : "FAULT";

    const frameCells = row.frameSnapshot
      .map((val) => `<td>${val === null ? "–" : val}</td>`)
      .join("");

    tr.innerHTML = `
      <td>${row.step}</td>
      <td><strong>${row.page}</strong></td>
      <td><span class="${badgeClass}">${badgeLabel}</span></td>
      ${frameCells}
      <td>${row.evicted === null ? "–" : row.evicted}</td>
    `;
    el.traceBody.appendChild(tr);
  }
}

function renderAll() {
  renderReferenceTape();
  renderFrames();
  renderMetrics();
  renderTraceTable();
  renderCpuChart();
}

/* -------------------- 7. Illustrative CPU Utilization Graph -------------------- */

/**
 * Computes illustrative CPU utilization (0..95%) as a function of
 * multiprogramming level (processes) and available physical frames.
 *
 * Educational model:
 * - Each active process needs ~2 working-set pages on average.
 * - Optimal multiprogramming happens near (frames / 1.5) processes.
 * - Beyond the frame capacity, page faults surge and CPU utilization drops sharply.
 */
function calculateCpuUtilization(processCount, frames) {
  // Capacity scale shifts right when more RAM frames are available
  const optimalProcesses = Math.max(2, frames * 1.6);

  if (processCount <= optimalProcesses) {
    // Rising phase: CPU stays busier as more processes overlap I/O waits
    const ratio = processCount / optimalProcesses;
    return Math.round(92 * (1 - Math.exp(-2.6 * ratio)));
  }

  // Collapse phase (Thrashing Zone): working sets exceed RAM, causing heavy disk swapping
  const overload = processCount - optimalProcesses;
  const peakCpu = 92 * (1 - Math.exp(-2.6));
  const collapsed = peakCpu * Math.exp(-0.52 * overload);
  return Math.max(6, Math.round(collapsed));
}

function renderCpuChart() {
  const canvas = el.cpuChart;
  const ctx = canvas.getContext("2d");

  // Support sharp rendering on high-DPI (Retina) screens
  const dpr = window.devicePixelRatio || 1;
  const cssWidth = 680;
  const cssHeight = 320;
  if (canvas.width !== cssWidth * dpr || canvas.height !== cssHeight * dpr) {
    canvas.width = cssWidth * dpr;
    canvas.height = cssHeight * dpr;
  }

  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, cssWidth, cssHeight);

  const frames = Number(el.frameCountInput.value);
  const activeProcesses = Number(el.processCountInput.value);
  const maxProcesses = 12;

  // Chart padding
  const pad = { top: 28, right: 26, bottom: 48, left: 58 };
  const plotW = cssWidth - pad.left - pad.right;
  const plotH = cssHeight - pad.top - pad.bottom;

  const toX = (p) => pad.left + ((p - 1) / (maxProcesses - 1)) * plotW;
  const toY = (cpu) => pad.top + plotH - (cpu / 100) * plotH;

  // Determine where the Thrashing Zone begins
  const thrashStart = Math.min(maxProcesses - 0.5, Math.max(2.2, frames * 1.65));
  const thrashX = toX(thrashStart);

  // 1. Shade the Thrashing Zone in soft red
  ctx.fillStyle = "rgba(220, 38, 38, 0.08)";
  ctx.fillRect(thrashX, pad.top, pad.left + plotW - thrashX, plotH);

  ctx.fillStyle = "#b91c1c";
  ctx.font = "bold 12px system-ui, sans-serif";
  ctx.textAlign = "right";
  ctx.fillText("THRASHING ZONE", pad.left + plotW - 10, pad.top + 18);

  // 2. Draw horizontal grid lines & Y-axis labels (0% .. 100%)
  ctx.strokeStyle = "#e2e8f0";
  ctx.lineWidth = 1;
  ctx.fillStyle = "#64748b";
  ctx.font = "11px system-ui, sans-serif";
  ctx.textAlign = "right";

  for (let pct = 0; pct <= 100; pct += 25) {
    const y = toY(pct);
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(pad.left + plotW, y);
    ctx.stroke();
    ctx.fillText(`${pct}%`, pad.left - 8, y + 4);
  }

  // 3. Draw X-axis ticks (1 .. 12 processes)
  ctx.textAlign = "center";
  for (let p = 1; p <= maxProcesses; p++) {
    const x = toX(p);
    ctx.fillText(String(p), x, pad.top + plotH + 18);
  }

  // Axis lines
  ctx.strokeStyle = "#94a3b8";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(pad.left, pad.top);
  ctx.lineTo(pad.left, pad.top + plotH);
  ctx.lineTo(pad.left + plotW, pad.top + plotH);
  ctx.stroke();

  // Axis titles
  ctx.fillStyle = "#334155";
  ctx.font = "bold 12px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(
    "Degree of Multiprogramming (Active Processes)",
    pad.left + plotW / 2,
    cssHeight - 10
  );

  ctx.save();
  ctx.translate(18, pad.top + plotH / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText("CPU Utilization (%)", 0, 0);
  ctx.restore();

  // 4. Draw smooth CPU Utilization curve
  ctx.strokeStyle = "#2563eb";
  ctx.lineWidth = 3;
  ctx.beginPath();
  const samples = 80;
  for (let i = 0; i <= samples; i++) {
    const p = 1 + (i / samples) * (maxProcesses - 1);
    const cpu = calculateCpuUtilization(p, frames);
    const x = toX(p);
    const y = toY(cpu);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // 5. Draw live operating point marker for current process count
  const currentCpu = calculateCpuUtilization(activeProcesses, frames);
  const dotX = toX(activeProcesses);
  const dotY = toY(currentCpu);
  const inThrashZone = activeProcesses > thrashStart;

  // Vertical guide line
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = inThrashZone ? "#dc2626" : "#16a34a";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(dotX, pad.top + plotH);
  ctx.lineTo(dotX, dotY);
  ctx.stroke();
  ctx.setLineDash([]);

  // Outer halo + inner dot
  ctx.beginPath();
  ctx.arc(dotX, dotY, 9, 0, Math.PI * 2);
  ctx.fillStyle = inThrashZone ? "rgba(220, 38, 38, 0.25)" : "rgba(22, 163, 74, 0.25)";
  ctx.fill();

  ctx.beginPath();
  ctx.arc(dotX, dotY, 5.5, 0, Math.PI * 2);
  ctx.fillStyle = inThrashZone ? "#dc2626" : "#16a34a";
  ctx.fill();
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 2;
  ctx.stroke();

  // Label next to the dot
  ctx.fillStyle = "#0f172a";
  ctx.font = "bold 12px system-ui, sans-serif";
  ctx.textAlign = dotX > pad.left + plotW - 95 ? "right" : "left";
  const labelOffset = dotX > pad.left + plotW - 95 ? -12 : 12;
  ctx.fillText(`${currentCpu}% CPU`, dotX + labelOffset, Math.max(pad.top + 16, dotY - 8));

  ctx.restore();

  // Update sidebar statistics next to the graph
  const workingSetPages = activeProcesses * 2;
  el.processCountValue.textContent = String(activeProcesses);
  el.graphFramesVal.textContent = String(frames);
  el.workingSetVal.textContent = `${workingSetPages} pages`;
  el.cpuUtilVal.textContent = `${currentCpu}%`;

  if (inThrashZone) {
    el.swapOverheadVal.textContent = "Severe (Thrashing)";
    el.thrashingCallout.classList.add("is-thrashing");
    el.thrashingCallout.innerHTML =
      `<strong>Thrashing Occurring:</strong> ${activeProcesses} processes need ~${workingSetPages} pages, ` +
      `but only ${frames} RAM frames exist. Constant disk swapping drops CPU utilization to ${currentCpu}%.`;
  } else {
    el.swapOverheadVal.textContent = currentCpu > 75 ? "Low (Optimal)" : "Very Low";
    el.thrashingCallout.classList.remove("is-thrashing");
    el.thrashingCallout.innerHTML =
      `<strong>Normal Operation:</strong> Active pages fit within memory constraints, keeping CPU utilization healthy at ${currentCpu}%.`;
  }
}

/* -------------------- 8. Event Listeners -------------------- */

function applyPreset(presetKey) {
  const preset = PRESETS[presetKey];
  if (!preset) return;

  el.refStringInput.value = preset.refString;
  el.frameCountInput.value = String(preset.frames);
  el.frameCountValue.textContent = String(preset.frames);
  el.thrashingToggle.checked = preset.thrashing;
  el.processCountInput.value = String(preset.processes);

  resetSimulation();
}

el.stepBtn.addEventListener("click", stepSimulation);
el.runBtn.addEventListener("click", toggleRun);
el.resetBtn.addEventListener("click", resetSimulation);

el.frameCountInput.addEventListener("input", () => {
  el.frameCountValue.textContent = el.frameCountInput.value;
  resetSimulation();
});

el.speedInput.addEventListener("input", () => {
  const speedInfo = SPEED_MAP[Number(el.speedInput.value)];
  el.speedValue.textContent = speedInfo.label;

  // If currently auto-running, restart timer at the new speed
  if (state.isRunning) {
    clearInterval(state.timerId);
    state.timerId = setInterval(stepSimulation, speedInfo.ms);
  }
});

el.refStringInput.addEventListener("input", () => {
  resetSimulation();
});

el.thrashingToggle.addEventListener("change", () => {
  if (el.thrashingToggle.checked) {
    // Load the thrashing workload and push multiprogramming into the thrashing zone
    applyPreset("thrashing");
  } else {
    applyPreset("standard");
  }
});

el.processCountInput.addEventListener("input", () => {
  renderCpuChart();
});

document.querySelectorAll("[data-preset]").forEach((btn) => {
  btn.addEventListener("click", () => {
    applyPreset(btn.dataset.preset);
  });
});

/* -------------------- 9. Initialize on Page Load -------------------- */
resetSimulation();
