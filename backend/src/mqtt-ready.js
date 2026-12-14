// EMQX может принять TCP-соединение до готовности HTTP-хуков.
// Для запуска OTA нужно подтверждение подписки на ответы устройств.
export function platformMqtt(client, yandexEnabled, log = console) {
  let readyStream;
  client.on('close', () => { readyStream = undefined; });
  client.on('connect', async () => {
    const stream = client.stream;
    try {
      const topics = { '$share/backend/dev/+/$ota': { qos: 1 } };
      if (yandexEnabled) topics['$share/yandex/dev/+/+'] = { qos: 0 };
      const granted = await client.subscribeAsync(topics);
      if (granted.length !== Object.keys(topics).length || granted.some(g => g.qos >= 128)) {
        throw new Error('subscription rejected');
      }
      if (client.connected && client.stream === stream) {
        readyStream = stream;
        log.log('mqtt connected');
      }
    } catch (error) {
      log.error('subscribe failed', error.message);
      // MQTT.js заново подключится через reconnectPeriod. Не закрывать новое соединение.
      if (client.stream === stream && !client.disconnecting) stream.destroy();
    }
  });
  return {
    get connected() { return client.connected && readyStream === client.stream; },
    publish: (topic, payload, opts) => client.publishAsync(topic, payload, opts),
  };
}
