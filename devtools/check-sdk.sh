#!/usr/bin/env bash
# Проверка содержимого поставки без изменений в обоих репозиториях.
set -euo pipefail
cd "$(dirname "$0")/.."
sdk=sdk/arduino/IotDevice
standalone=${1:-../IotDevice}
for path in library.properties library.json LICENSE README.md src examples test; do
  diff -qr --exclude=build "$sdk/$path" "$standalone/$path"
done
node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = name => readFileSync('sdk/arduino/IotDevice/' + name, 'utf8');
const {version} = JSON.parse(read('library.json'));
assert.equal(read('library.properties').match(/^version=(.+)$/m)?.[1], version);
console.log('IotDevice ' + version + ': обе поставки совпадают');
JS
