// The username box: Settings and the results screen both have one, and they behave the same.
import { myName, ensureName, setName, randomName } from "./savecode.js";

export const DICE = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><rect x="3.5" y="3.5" width="17" height="17" rx="3.2" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="8.6" cy="8.6" r="1.35" fill="currentColor"/><circle cx="15.4" cy="8.6" r="1.35" fill="currentColor"/><circle cx="12" cy="12" r="1.35" fill="currentColor"/><circle cx="8.6" cy="15.4" r="1.35" fill="currentColor"/><circle cx="15.4" cy="15.4" r="1.35" fill="currentColor"/></svg>';
export const NAME_NOTE = "Shown on the leaderboard. Change it, or roll a new one.";

// `box` and `note` give the input and the line under it, looked up each time because Settings redraws.
export function nameField(box, note) {
  let seq = 0, timer = 0, taken = false, refused = "", busy = Promise.resolve();
  const say = (t, bad) => { const m = note(), b = box(); if (m) { m.textContent = t; m.classList.toggle("bad", !!bad); } if (b) b.classList.toggle("bad", !!bad); };
  const run = fn => (busy = fn().catch(() => {}));
  // Check what is typed. Taken or not allowed turns the box red and says why.
  // A refused name gets a nudge to rethink it. A second, different try at one gets a made up name instead. While typing, a longer or shorter
  // version of the same word is not a new try; pressing Enter on it is.
  async function check(entered) {
    timer = 0; const b = box(), at = ++seq, typed = b.value.trim().toLowerCase(), r = await setName(b.value); if (at !== seq) return;
    if (r.refused) {
      const last = refused; refused = typed;
      if (last && last !== typed && (entered || !(typed.startsWith(last) || last.startsWith(typed)))) {
        const n = await randomName(); if (at !== seq) return;
        b.value = n; refused = ""; taken = false; const k = await setName(n); say(k.ok ? "You are now " + n + "." : k.msg, !k.ok); return;
      }
    } else if (r.ok) refused = "";
    taken = !!r.taken; say(r.ok ? "Saved." : r.msg, !r.ok);
  }
  // Leaving the box with a name that is taken: you get another one made up. A name that is not allowed just goes back to what you had.
  async function settle() {
    const b = box(); if (!b || (!taken && !b.classList.contains("bad"))) return; clearTimeout(timer); timer = 0; ++seq;
    if (taken) { const was = b.value.trim(), n = await randomName(); b.value = n; await setName(n); taken = false; say(was + " was taken, so you are " + n + ".", false); }
    else { b.value = myName() || (await ensureName()); say("Kept " + b.value + ".", false); }
  }
  return {
    show() { return ensureName().then(n => { const b = box(); if (b && document.activeElement !== b) b.value = n; }); },
    typing() { clearTimeout(timer); timer = setTimeout(() => run(() => check(false)), 280); },   // a moment after the last key
    enter() { clearTimeout(timer); run(() => check(true)); },
    leave() { run(settle); },
    roll() { clearTimeout(timer); timer = 0; ++seq; run(async () => { const n = await randomName(); box().value = n; taken = false; const r = await setName(n); say(r.ok ? "Saved." : r.msg, !r.ok); }); },
    // before the page goes away: finish checking what was just typed
    async done() { if (timer) { clearTimeout(timer); run(() => check(false)); } await busy; },
  };
}
