import test from 'node:test';
import assert from 'node:assert/strict';
import { connectionCapabilities } from '../src/device/capabilities.js';

const nav = { bluetooth: { requestDevice() { throw new Error('Must not request permission'); } }, requestMIDIAccess() { throw new Error('Must not request permission'); } };
const secure = { isSecureContext: true };

test('Bluetooth and MIDI support are independent and detection never requests permissions', () => {
  for (const [navigator, bluetooth, midi] of [[nav, true, true], [{ bluetooth: nav.bluetooth }, true, false], [{ requestMIDIAccess: nav.requestMIDIAccess }, false, true], [{}, false, false]]) {
    const result = connectionCapabilities({ navigator, host: secure });
    assert.equal(result.bluetooth.supported, bluetooth);
    assert.equal(result.midi.supported, midi);
    if (!bluetooth) assert.match(result.bluetooth.message, /Web Bluetooth/);
    if (!midi) assert.match(result.midi.message, /Web MIDI/);
  }
});

test('insecure pages report HTTPS even when APIs are missing', () => {
  const result = connectionCapabilities({ navigator: {}, host: { isSecureContext: false } });
  for (const method of Object.values(result)) {
    assert.equal(method.supported, false);
    assert.match(method.message, /HTTPS/);
  }
});

test('page permissions policy disables only the blocked connection method', () => {
  for (const policyName of ['permissionsPolicy', 'featurePolicy']) {
    const result = connectionCapabilities({ navigator: nav, host: { ...secure, document: { [policyName]: { allowsFeature: feature => feature !== 'bluetooth' } } } });
    assert.equal(result.bluetooth.supported, false);
    assert.match(result.bluetooth.message, /权限策略/);
    assert.equal(result.midi.supported, true);
  }
});

test('native Android does not require browser APIs or a secure origin', () => {
  for (const hasUsb of [true, false]) {
    const result = connectionCapabilities({ navigator: {}, host: { isSecureContext: false }, android: { hasUsb } });
    assert.equal(result.bluetooth.supported, true);
    assert.equal(result.midi.supported, hasUsb);
  }
});
