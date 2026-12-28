// Local preferences never grant permission: the server list and ACL remain authoritative.
export function scenarioLocal(storage, user) {
  const prefix = `iot.scenarios.${encodeURIComponent(user || 'anonymous')}.`;
  const read = (key, fallback) => { try { return JSON.parse(storage.getItem(prefix + key)) ?? fallback; } catch { return fallback; } };
  return {
    favorites() { const ids = read('favorites', []); return Array.isArray(ids) ? ids.filter(x => typeof x === 'string').slice(0, 4) : []; },
    toggle(id) {
      const ids = this.favorites(), next = ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id];
      if (next.length > 4) throw new Error('Можно выбрать до четырёх быстрых сценариев');
      storage.setItem(prefix + 'favorites', JSON.stringify(next));
      return next;
    },
    saveDraft(id, value) { storage.setItem(prefix + 'draft.' + id, JSON.stringify(value)); },
    draft(id) {
      const d = read('draft.' + id, null);
      if (!d || typeof d.name !== 'string' || !d.trigger || !Array.isArray(d.actions) || !Array.isArray(d.conditions)) return null;
      return d;
    },
    clearDraft(id) { storage.removeItem(prefix + 'draft.' + id); },
  };
}
