(function () {
  const api = window.__AGY_KEEL__;
  if (!api) return;

  const CHIP_ID = 'agy-keel-composer-chip';

  function findActiveConversationId() {
    const m = location.href.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
    return m ? m[0] : '';
  }

  function renderChip(state, boot) {
    const comp = boot?.config?.composer;
    if (!comp || (!comp.contextRing && !comp.speedStats)) {
      document.getElementById(CHIP_ID)?.remove();
      return;
    }
    const form = document.querySelector('form textarea, [contenteditable="true"]')?.closest('form, [class*="composer"], footer');
    if (!form) return;

    const convId = findActiveConversationId();
    const session = (state?.spotlight?.sessions || []).find(s => s.id === convId) || state?.spotlight?.sessions?.[0];
    const t = session?.telemetry;

    let chip = document.getElementById(CHIP_ID);
    if (!chip) {
      chip = document.createElement('button');
      chip.id = CHIP_ID;
      chip.type = 'button';
      chip.setAttribute('data-agy-ext-root', api.EXT_ROOT);
      chip.style.cssText = 'display:inline-flex;align-items:center;gap:8px;padding:3px 9px;border-radius:99px;border:1px solid var(--border,rgba(128,128,128,.2));background:var(--background,transparent);color:var(--muted-foreground,#64748b);font-size:11px;font-variant-numeric:tabular-nums;cursor:pointer;margin:4px 0 0 auto;';
      chip.addEventListener('click', () => api.openSidecarDrawer('/?tab=usage'));
      form.appendChild(chip);
    }

    const parts = [];
    if (comp.contextRing) {
      const pct = typeof t?.contextPercent === 'number' ? t.contextPercent : 0;
      const color = comp.indicatorTone === 'muted'
        ? 'currentColor'
        : pct >= 85 ? '#d93025' : pct >= 65 ? '#d97706' : '#2f75c3';
      const dash = `${Math.round((pct / 100) * 38)} 38`;
      parts.push(`<span style="display:inline-flex;align-items:center;gap:4px;"><svg width="14" height="14" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-opacity=".2" stroke-width="2"/><circle cx="8" cy="8" r="6" fill="none" stroke="${color}" stroke-width="2" stroke-dasharray="${dash}" transform="rotate(-90 8 8)"/></svg>${comp.compactIcons ? '' : `${pct}%`}</span>`);
    }
    if (comp.speedStats && typeof t?.avgTps === 'number') {
      const ttft = typeof t.avgTtftMs === 'number' ? ` · ${t.avgTtftMs < 1000 ? `${t.avgTtftMs}ms` : `${(t.avgTtftMs / 1000).toFixed(1)}s`}` : '';
      parts.push(`<span>${t.avgTps} tok/s${comp.compactIcons ? '' : ttft}</span>`);
    }
    if (comp.subagentSummary && Number(session?.subagents || 0) > 0) {
      parts.push(`<span>子代理 ${session.subagents}</span>`);
    }
    chip.innerHTML = parts.length ? parts.join('<span style="opacity:.35;">|</span>') : '<span>Keel 就绪</span>';
  }

  api.registerSlice('composer', {
    init(_api, boot, state) { renderChip(state, boot); },
    onState(state, boot) { renderChip(state, boot); },
    onTick(state, boot) { renderChip(state, boot); },
    dispose() { document.getElementById(CHIP_ID)?.remove(); }
  });
})();
