// The native inset WebView shrinks for IME. No second keyboard bottom offset.
exports.keyboardOpen = (baseline, height, editing) => editing && baseline - height > 120;
exports.install = function install(win, doc) {
  let baseline = win.innerHeight;
  const height = () => Math.min(win.innerHeight, win.visualViewport?.height || win.innerHeight);
  function editing() {
    let active = doc.activeElement;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    return /^(INPUT|TEXTAREA)$/.test(active?.tagName || '');
  }
  function update() {
    const current = height(), focused = editing();
    if (!focused || current > baseline) baseline = current;
    doc.documentElement.classList.toggle('forest-keyboard-open', exports.keyboardOpen(baseline, current, focused));
  }
  win.addEventListener('resize', update);
  win.visualViewport?.addEventListener('resize', update);
  doc.addEventListener('focusin', update);
  doc.addEventListener('focusout', () => win.setTimeout(update, 0));
};
