// Guide checklists: ticks are kept in this browser (localStorage), one list per guide. Pages work without it.
for (const box of document.querySelectorAll('.checklist')) {
  const key = 'leonida-guide:' + box.dataset.guide, need = Number(box.dataset.need);
  const inputs = [...box.querySelectorAll('input[type=checkbox]')], clear = box.querySelector('[data-clear]');
  let done = new Set();
  try { done = new Set(JSON.parse(localStorage.getItem(key)) || []); } catch { /* storage blocked or damaged: start empty */ }
  const show = () => {
    const n = inputs.filter(i => i.checked).length;
    box.querySelector('.tally').textContent = need < inputs.length ? `${n} found, ${need} needed, ${inputs.length} in all` : `${n} of ${inputs.length}`;
    clear.hidden = !n;
  };
  const save = () => {
    try { localStorage.setItem(key, JSON.stringify(inputs.filter(i => i.checked).map(i => i.value))); } catch { /* ticks last for this visit only */ }
    show();
  };
  for (const i of inputs) { i.checked = done.has(i.value); i.onchange = save; }
  clear.onclick = () => { for (const i of inputs) i.checked = false; save(); };
  show();
}
