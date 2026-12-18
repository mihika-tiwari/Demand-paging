/* Shared logic: FCFS, LRU and Optimal page replacement.
   Used by the simulator and the thrashing lab. */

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


// Turn "1, 2 3" into [1,2,3]; return null if the text is invalid.
function parseRefs(text) {
  const parts = text.split(/[\s,]+/).filter(Boolean);
  if (parts.length === 0 || parts.length > 40) return null;
  const nums = parts.map(Number);
  return nums.every(n => Number.isInteger(n) && n >= 0 && n <= 99) ? nums : null;
}
