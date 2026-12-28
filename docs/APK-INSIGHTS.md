# Проверка изменений по APK-наблюдениям

Устройства, мосты и главная отличают сохранённый ready от свежего подтверждения: нет MQTT-связи панели, отсутствующий timestamp и устаревшее показание не считаются online. Сценарии проверяют устройство/свойство/тип/диапазон/паузы до сохранения. Предпросмотр не запускает устройства. Черновик сохраняется по кнопке в sessionStorage текущего пользователя и восстанавливается явно; до четырёх избранных ID в localStorage определяют быстрые сценарии. Права на запуск по-прежнему проверяются сервером. Диагностика SDK синхронизирована с отдельным IotDevice.

## Проверено локально

- Node web suite: 19 passed, 1 skipped (OpenCV unavailable)
- Chrome mock-server flow: login, draft persistence across reload, restore, preflight passed
- Mirrored Arduino SDK files match separately tested IotDevice changes

## Границы проверки

- Live MQTT/device hardware, reboot and actual scenario execution not exercised
- Session draft disappears when tab/session is closed; it is not server storage

Декомпилированный проприетарный код, графика и звук не копировались. Изменения пока находятся в локальной feature-ветке; публикация и установка не выполнялись.
