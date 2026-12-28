export function previewActions(actions, devices) {
  const errors = [], lines = [];
  for (const [i, action] of (actions || []).entries()) {
    const prefix = `Шаг ${i + 1}`;
    if (action.type === 'set') {
      const device = devices.get(action.device_id), spec = device?.meta?.props?.[action.property];
      if (!device || !spec?.settable) { errors.push(`${prefix}: выберите доступное управляемое свойство`); continue; }
      const value = action.value;
      if (['integer', 'float'].includes(spec.type) && ((typeof value === 'string' && !value.trim()) || value == null || !Number.isFinite(Number(value)) || (spec.type === 'integer' && !Number.isInteger(Number(value))) || (spec.min != null && Number(value) < spec.min) || (spec.max != null && Number(value) > spec.max)))
        errors.push(`${prefix}: число вне допустимого диапазона`);
      if (spec.type === 'boolean' && ![true, false, 'true', 'false'].includes(value)) errors.push(`${prefix}: требуется вкл/выкл`);
      if (Array.isArray(spec.enum) && !spec.enum.includes(value)) errors.push(`${prefix}: значение отсутствует в списке`);
      lines.push(`${prefix}: ${device.name} · ${action.property} → ${String(value)}`);
    } else if (action.type === 'delay') {
      if (!Number.isInteger(action.seconds) || action.seconds < 1 || action.seconds > 3600) errors.push(`${prefix}: ожидание от 1 до 3600 секунд`);
      lines.push(`${prefix}: ожидание ${action.seconds} с`);
    } else if (action.type === 'notify') {
      if (!action.message?.trim()) errors.push(`${prefix}: введите текст уведомления`);
      lines.push(`${prefix}: уведомление — ${action.message || ''}`);
    } else errors.push(`${prefix}: неизвестное действие`);
  }
  if (!actions?.length) errors.push('Добавьте хотя бы одно действие');
  return { errors, lines };
}
