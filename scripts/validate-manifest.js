#!/usr/bin/env node
/**
 * Wyciągnij wideo — scripts/validate-manifest.js
 *
 * Walidacja paczki rozszerzenia (bez zależności):
 *  - poprawny JSON manifestu, wymagane pola MV3;
 *  - istnienie wszystkich ścieżek z manifestu;
 *  - minimalny zestaw uprawnień (tylko storage);
 *  - gecko.id (nie example.com), strict_min_version, data_collection_permissions;
 *  - ikony PNG o poprawnej sygnaturze i wymiarach;
 *  - parytet kluczy _locales pl/en i obecność wszystkich użytych kluczy;
 *  - brak plików deweloperskich wymaganych do działania.
 *
 * Użycie: node scripts/validate-manifest.js  (kod wyjścia 0 = OK)
 */
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.join(__dirname, '..');
const errors = [];
const warnings = [];
let checks = 0;

function ok(condition, message) {
  checks++;
  if (!condition) {
    errors.push(message);
  }
}

// --- Manifest ---------------------------------------------------------------
let manifest = null;
try {
  manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  checks++;
} catch (e) {
  errors.push('manifest.json nie jest poprawnym JSON: ' + e.message);
}

if (manifest) {
  ok(manifest.manifest_version === 3, 'manifest_version musi wynosić 3');
  ok(/^__MSG_\w+__$/.test(manifest.name || ''), 'name musi używać __MSG__');
  ok(/^__MSG_\w+__$/.test(manifest.description || ''), 'description musi używać __MSG__');
  ok(manifest.default_locale === 'pl', 'default_locale musi być "pl"');
  ok(/^\d+\.\d+\.\d+$/.test(manifest.version || ''), 'version musi mieć postać x.y.z');

  ok(!!(manifest.background && manifest.background.service_worker), 'brak background.service_worker');
  ok(!!(manifest.background && Array.isArray(manifest.background.scripts)), 'brak background.scripts (Firefox/Safari)');

  const perms = manifest.permissions || [];
  ok(JSON.stringify(perms) === JSON.stringify(['storage']), 'uprawnienia muszą być dokładnie ["storage"], jest: ' + JSON.stringify(perms));
  const forbidden = ['tabs', 'webRequest', 'cookies', 'history', 'downloads', 'activeTab', 'scripting', 'webNavigation'];
  for (const p of forbidden) {
    ok(!perms.includes(p), 'zabronione uprawnienie: ' + p);
  }
  ok(!manifest.host_permissions, 'host_permissions nie powinno istnieć');

  const gecko = manifest.browser_specific_settings && manifest.browser_specific_settings.gecko;
  ok(!!gecko, 'brak browser_specific_settings.gecko');
  if (gecko) {
    ok(typeof gecko.id === 'string' && gecko.id.length > 0, 'brak gecko.id');
    ok(!/example\.(com|org|net)/.test(gecko.id || ''), 'gecko.id nie może używać example.com');
    ok(gecko.strict_min_version === '153.0', 'gecko.strict_min_version musi wynosić 153.0');
    const dcp = gecko.data_collection_permissions;
    ok(!!dcp && Array.isArray(dcp.required) && dcp.required.includes('none'), 'data_collection_permissions.required musi zawierać "none"');
  }

  const cs = (manifest.content_scripts || [])[0];
  ok(!!cs, 'brak content_scripts');
  if (cs) {
    ok(cs.all_frames === true, 'content_scripts: all_frames musi być true');
    ok(cs.match_about_blank === true, 'content_scripts: match_about_blank musi być true');
    ok(cs.match_origin_as_fallback === true, 'content_scripts: match_origin_as_fallback musi być true');
    ok(cs.run_at === 'document_idle', 'content_scripts: run_at powinno być document_idle');
    const js = cs.js || [];
    ok(js[0] === 'shared/settings.js', 'shared/settings.js musi być pierwszy');
    ok(js[js.length - 1] === 'content/bootstrap.js', 'content/bootstrap.js musi być ostatni');
  }

  // Ścieżki.
  const paths = []
    .concat(Object.values(manifest.icons || {}))
    .concat(Object.values((manifest.action && manifest.action.default_icon) || {}))
    .concat(manifest.background ? [manifest.background.service_worker] : [])
    .concat((manifest.background && manifest.background.scripts) || [])
    .concat(cs ? cs.js || [] : [])
    .concat(manifest.options_ui ? [manifest.options_ui.page] : []);
  for (const p of paths) {
    ok(fs.existsSync(path.join(ROOT, p)), 'brak pliku: ' + p);
  }

  // Ikony PNG.
  const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  for (const [size, p] of Object.entries(manifest.icons || {})) {
    const filePath = path.join(ROOT, p);
    if (!fs.existsSync(filePath)) {
      continue; // już zaraportowane wyżej
    }
    const buf = fs.readFileSync(filePath);
    ok(buf.subarray(0, 8).equals(PNG_SIGNATURE), p + ': błędna sygnatura PNG');
    if (buf.length >= 24) {
      const width = buf.readUInt32BE(16);
      const height = buf.readUInt32BE(20);
      ok(width === Number(size) && height === Number(size), p + ': wymiary ' + width + 'x' + height + ' zamiast ' + size);
    }
  }

  // Lokalizacje.
  const locales = {};
  for (const locale of ['pl', 'en']) {
    const filePath = path.join(ROOT, '_locales', locale, 'messages.json');
    ok(fs.existsSync(filePath), 'brak _locales/' + locale + '/messages.json');
    if (fs.existsSync(filePath)) {
      try {
        locales[locale] = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        checks++;
      } catch (e) {
        errors.push('_locales/' + locale + '/messages.json: błędny JSON');
      }
    }
  }
  if (locales.pl && locales.en) {
    const plKeys = Object.keys(locales.pl).sort().join(',');
    const enKeys = Object.keys(locales.en).sort().join(',');
    ok(plKeys === enKeys, 'klucze PL i EN różnią się');
    const allSources = [
      JSON.stringify(manifest),
      fs.existsSync(path.join(ROOT, 'options', 'options.html'))
        ? fs.readFileSync(path.join(ROOT, 'options', 'options.html'), 'utf8')
        : ''
    ].join('\n');
    for (const m of allSources.matchAll(/__MSG_(\w+)__/g)) {
      ok(!!locales.pl[m[1]], 'brak klucza __MSG_' + m[1] + '__ w _locales/pl');
      ok(!!locales.en[m[1]], 'brak klucza __MSG_' + m[1] + '__ w _locales/en');
    }
  }
}

// --- Pliki wymagane poza manifestem ----------------------------------------
for (const required of ['background.js', 'README.md', 'PRIVACY.md']) {
  if (!fs.existsSync(path.join(ROOT, required))) {
    warnings.push('brak pliku (wymagany w dokumentacji): ' + required);
  }
}

// --- Wynik -------------------------------------------------------------------
console.log('Walidacja paczki „Wyciągnij wideo”');
console.log('Wykonane sprawdzenia: ' + checks);
if (warnings.length > 0) {
  console.log('\nOstrzeżenia (' + warnings.length + '):');
  for (const w of warnings) {
    console.log('  ! ' + w);
  }
}
if (errors.length > 0) {
  console.log('\nBŁĘDY (' + errors.length + '):');
  for (const e of errors) {
    console.log('  ✗ ' + e);
  }
  process.exit(1);
}
console.log('\nOK — manifest, ścieżki, uprawnienia, ikony i tłumaczenia poprawne.');
process.exit(0);
