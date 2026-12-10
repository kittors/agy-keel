export function buildQuotaEvalExpr(allowForce: boolean): string {
  return `(async () => {
    try {
      const src = document.querySelector('[aria-label="Message input"],[data-agy-original-aria-label="Message input"]')
        || document.querySelector('a[href="/customizations"]')
        || document.querySelector('#root')?.firstElementChild
        || document.body?.firstElementChild;
      if (!src) return { ok: false, reason: 'no_source' };
      const fk = Object.keys(src).find(k => k.startsWith('__reactFiber$'));
      if (!fk) return { ok: false, reason: 'no_fiber' };
      const vals = [];
      for (let n = src[fk]; n; n = n.return) {
        if (n.tag === 10 && n.memoizedProps && n.memoizedProps.value !== undefined) vals.push(n.memoizedProps.value);
      }
      const st = vals.map(v => v && v.store).find(s => s && typeof s.getState === 'function');
      const us = st ? (st.getState() || {}).userStatus : null;
      const email = typeof us?.email === 'string' ? us.email : '';
      const name = typeof us?.name === 'string' ? us.name : '';
      const tier = us?.userTier ? {
        id: String(us.userTier.id || ''),
        name: String(us.userTier.name || ''),
        description: String(us.userTier.description || '')
      } : null;
      const svc = vals.find(v => v && typeof v.retrieveUserQuotaSummary === 'function');
      let rawGroups = [];
      if (svc) {
        const reply = await svc.retrieveUserQuotaSummary(${allowForce ? '{ forceRefresh: true }' : '{}'}).catch(() => null);
        rawGroups = reply?.response?.groups || reply?.groups || reply?.quotaGroups || reply?.userQuotaSummary?.groups || reply?.modelQuotaGroups || [];
      }
      const readFrac = b => {
        const raw = b?.remaining?.case === 'remainingFraction' ? b.remaining.value : b?.remainingFraction;
        return typeof raw === 'number' && Number.isFinite(raw) ? Math.max(0, Math.min(1, raw)) : null;
      };
      const readResetMs = (b, frac) => {
        if (frac != null && frac >= 1 && b?.description === '') return null;
        if (Number.isFinite(b?.resetTimeMs)) return b.resetTimeMs;
        const rt = b?.resetTime;
        if (rt && typeof rt === 'object' && rt.seconds != null) {
          return Number(rt.seconds) * 1000 + Math.floor((Number(rt.nanos) || 0) / 1e6);
        }
        if (typeof rt === 'string') {
          const p = Date.parse(rt);
          if (Number.isFinite(p)) return p;
        }
        return null;
      };
      const groups = (Array.isArray(rawGroups) ? rawGroups : []).filter(g => g && typeof g === 'object').map(g => ({
        displayName: String(g.displayName || ''),
        buckets: (Array.isArray(g.buckets) ? g.buckets : []).filter(b => b && b.disabled !== true).map(b => {
          const remainingFraction = readFrac(b);
          const bucketId = String(b.bucketId || '');
          return {
            bucketId,
            window: (b.window === 'weekly' || /weekly/i.test(bucketId)) ? 'weekly' : '5h',
            remainingFraction,
            resetTimeMs: readResetMs(b, remainingFraction)
          };
        })
      }));
      return { ok: true, email, name, userTier: tier, groups };
    } catch (e) {
      return { ok: false, reason: String(e && e.message || e) };
    }
  })()`;
}
