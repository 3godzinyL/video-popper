/**
 * Testy jednostkowe: ustawienia (shared/settings.js) — normalizacja,
 * walidacja domen, dopasowanie hostname.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const Settings = require('../../shared/settings.js');

test('domyślne ustawienia', () => {
  const s = Settings.normalizeSettings(null);
  assert.deepEqual(s, { enabled: true, position: 'top-right', disabledHosts: [] });
  assert.deepEqual(Settings.DEFAULT_SETTINGS.position, 'top-right');
});

test('normalizacja odrzuca niepoprawne wartości', () => {
  const s = Settings.normalizeSettings({
    enabled: 'yes',
    position: 'center',
    disabledHosts: 'nie-tablica'
  });
  assert.equal(s.enabled, true);
  assert.equal(s.position, 'top-right');
  assert.deepEqual(s.disabledHosts, []);
});

test('normalizacja przyjmuje poprawne wartości', () => {
  const s = Settings.normalizeSettings({
    enabled: false,
    position: 'bottom-left',
    disabledHosts: ['Example.COM', 'example.com', 'sub.site.org']
  });
  assert.equal(s.enabled, false);
  assert.equal(s.position, 'bottom-left');
  assert.deepEqual(s.disabledHosts, ['example.com', 'sub.site.org']);
});

test('wszystkie cztery pozycje są obsługiwane', () => {
  for (const pos of ['top-right', 'top-left', 'bottom-right', 'bottom-left']) {
    assert.equal(Settings.normalizeSettings({ position: pos }).position, pos);
  }
  assert.deepEqual(Settings.POSITIONS.slice().sort(), ['bottom-left', 'bottom-right', 'top-left', 'top-right']);
});

test('normalizeHostEntry — różne formy zapisu domeny', () => {
  assert.equal(Settings.normalizeHostEntry('Example.COM'), 'example.com');
  assert.equal(Settings.normalizeHostEntry('  https://example.com/path?q=1 '), 'example.com');
  assert.equal(Settings.normalizeHostEntry('*.example.com'), 'example.com');
  assert.equal(Settings.normalizeHostEntry('example.com:8080'), 'example.com');
  assert.equal(Settings.normalizeHostEntry('example.com.'), 'example.com');
  assert.equal(Settings.normalizeHostEntry('localhost'), 'localhost');
  assert.equal(Settings.normalizeHostEntry('sub.domain.co.uk'), 'sub.domain.co.uk');
});

test('normalizeHostEntry — wpisy niepoprawne', () => {
  assert.equal(Settings.normalizeHostEntry(''), null);
  assert.equal(Settings.normalizeHostEntry('   '), null);
  assert.equal(Settings.normalizeHostEntry('nie domena'), null);
  assert.equal(Settings.normalizeHostEntry('-bad.com'), null);
  assert.equal(Settings.normalizeHostEntry('nodot'), null);
  assert.equal(Settings.normalizeHostEntry('http://'), null);
  assert.equal(Settings.normalizeHostEntry(null), null);
  assert.equal(Settings.normalizeHostEntry(123), null);
});

test('parseHostList — lista z błędami i duplikatami', () => {
  const parsed = Settings.parseHostList('example.com\n\nZŁA DOMENA\nexample.com\nhttps://foo.bar/x\n');
  assert.deepEqual(parsed.hosts, ['example.com', 'foo.bar']);
  assert.deepEqual(parsed.invalid, ['ZŁA DOMENA']);
});

test('isHostDisabled — dopasowanie dokładne i subdomen', () => {
  const list = ['example.com', 'tv.pl'];
  assert.equal(Settings.isHostDisabled('example.com', list), true);
  assert.equal(Settings.isHostDisabled('www.example.com', list), true);
  assert.equal(Settings.isHostDisabled('deep.sub.example.com', list), true);
  assert.equal(Settings.isHostDisabled('EXAMPLE.COM', list), true);
  assert.equal(Settings.isHostDisabled('notexample.com', list), false);
  assert.equal(Settings.isHostDisabled('example.com.evil.org', list), false);
  assert.equal(Settings.isHostDisabled('tv.pl', list), true);
  assert.equal(Settings.isHostDisabled('pilotv.pl', list), false);
  assert.equal(Settings.isHostDisabled('', list), false);
  assert.equal(Settings.isHostDisabled('example.com', null), false);
});
