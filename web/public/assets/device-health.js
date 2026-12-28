// Display confidence is separate from the server's retained device state.
export function deviceHealth(device, live = 'offline', now = Date.now()) {
  const state = device?.state;
  if (state === 'new') return { code: 'new', tone: 'muted', label: 'Не привязано', detail: 'Устройство ещё не подключено к профилю' };
  if (state === 'init') return { code: 'init', tone: 'warn', label: 'Подключается', detail: 'Ожидается готовность устройства' };
  if (state === 'alert') return { code: 'unhealthy', tone: 'bad', label: 'Тревога', detail: 'Устройство сообщило о проблеме' };
  if (state === 'lost' || state === 'disconnected') return { code: 'offline', tone: 'bad', label: 'Нет связи', detail: 'Последнее состояние от сервера' };
  if (state === 'sleeping') return { code: 'sleeping', tone: 'muted', label: 'Спит', detail: 'Ожидается следующее пробуждение' };
  const seen = Date.parse(device?.last_seen);
  if (state !== 'ready' || !Number.isFinite(seen) || seen > now + 60000)
    return { code: 'unknown', tone: 'muted', label: 'Нет подтверждения', detail: 'Ожидается состояние устройства' };
  if (live !== 'online') return { code: 'unknown', tone: 'warn', label: 'Связь не подтверждена', detail: 'Панель не получает живые обновления; показаны сохранённые данные' };
  if (now - seen > 30 * 60000) return { code: 'stale', tone: 'warn', label: 'Данные устарели', detail: 'Обновлений не было более 30 минут; это не подтверждение отключения' };
  return { code: 'online', tone: 'ok', label: 'В сети', detail: 'Получены состояние и живое подключение панели' };
}
