// All connected controllers read as one. Chrome can list several devices as gamepads (a headset, a keyboard, a second pad), and the
// DualSense is not always the first, so every menu reads them together: a button is down if it is down on any pad, and each stick axis
// takes the largest push.
export function readPads() {
  const list = navigator.getGamepads ? navigator.getGamepads() : [], buttons = [], axes = [0, 0, 0, 0]; let any = false;
  for (const p of list) {
    if (!p || !p.connected) continue; any = true;
    p.buttons.forEach((b, i) => { if (b.pressed || b.value > 0.5) buttons[i] = true; });
    for (let i = 0; i < 4; i++) { const v = p.axes[i] || 0; if (Math.abs(v) > Math.abs(axes[i])) axes[i] = v; }
  }
  if (!any) return null;
  for (let i = 0; i < 17; i++) buttons[i] = !!buttons[i];
  return { buttons, axes };
}
