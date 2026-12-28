// The username box: Settings and the results screen both have one, and they behave the same.
import { myName, ensureName, setName, randomName } from "./savecode.js";

export const DICE = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><rect x="3.5" y="3.5" width="17" height="17" rx="3.2" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="8.6" cy="8.6" r="1.35" fill="currentColor"/><circle cx="15.4" cy="8.6" r="1.35" fill="currentColor"/><circle cx="12" cy="12" r="1.35" fill="currentColor"/><circle cx="8.6" cy="15.4" r="1.35" fill="currentColor"/><circle cx="15.4" cy="15.4" r="1.35" fill="currentColor"/></svg>';
export const NAME_NOTE = "Shown on the leaderboard. Change it, or roll a new one.";

const CHECK = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><path d="M4.5 12.5l5 5 10-11" fill="none" stroke="currentColor" stroke-width="3"/></svg>';

// `box`, `note` and `save` give the input, the line under it and the button beside it, looked up each time because Settings redraws.
// The button says SAVE while there is something to save and SAVED, with a check, once it is.
export function nameField(box, note, save) {
  let seq = 0, tried = "", taken = false, refused = "", busy = Promise.resolve();
  const say = (t, bad) => { const m = note(), b = box(); if (m) { m.textContent = t; m.classList.toggle("bad", !!bad); } if (b) b.classList.toggle("bad", !!bad); draw(); };
  const typed = () => box().value.trim(), kept = () => typed() === (myName() || "");
  function draw() { const s = save(), b = box(); if (!s || !b) return; const k = kept(); s.innerHTML = k ? CHECK + "SAVED" : "SAVE"; s.classList.toggle("saved", k); }
  const run = fn => (busy = fn().catch(() => {}));
  // Taken or not allowed turns the box red and says why. A refused name gets a nudge to rethink it; a second, different try at one gets a made up name instead.
  async function submit() {
    const b = box(); if (!b || kept()) return draw();
    const name = typed(); if (name === tried) return; tried = name;   // leaving the box to press SAVE asks once, not twice
    const at = ++seq, r = await setName(name); if (at !== seq) return;
    if (r.refused && refused && refused !== name.toLowerCase()) {
      const n = await randomName(); if (at !== seq) return;
      b.value = n; tried = refused = ""; taken = false; const k = await setName(n); say(k.ok ? "You are now " + n + "." : k.msg, !k.ok); return;
    }
    refused = r.refused ? name.toLowerCase() : r.ok ? "" : refused; taken = !!r.taken; if (r.ok) tried = "";
    say(r.ok ? "You are now " + name + "." : r.msg, !r.ok);
  }
  // The screen is closing on a name that did not go through. Taken: you get another one made up. Not allowed: it goes back to what you had.
  async function settle() {
    const b = box(); if (!b || kept()) return; ++seq; tried = "";
    if (taken) { const was = typed(), n = await randomName(); b.value = n; await setName(n); taken = false; say(was + " was taken, so you are " + n + ".", false); }
    else { b.value = myName() || (await ensureName()); say("Kept " + b.value + ".", false); }
  }
  return {
    show() { return ensureName().then(n => { const b = box(); if (b && document.activeElement !== b) b.value = n; draw(); }); },
    typing() { ++seq; tried = ""; taken = false; say(NAME_NOTE, false); },
    save() { run(submit); },   // SAVE, Enter, or leaving the box
    roll() { ++seq; tried = ""; run(async () => { const n = await randomName(); box().value = n; taken = false; const r = await setName(n); say(r.ok ? "You are now " + n + "." : r.msg, !r.ok); }); },
    // before the screen goes away: save what was just typed, or put things right if it cannot be
    done() { return run(async () => { const b = box(); if (!b || kept()) return; if (typed() === tried) await busy; else await submit(); await settle(); }); },
  };
}
