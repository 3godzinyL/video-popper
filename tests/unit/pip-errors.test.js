/**
 * Testy jednostkowe: mapowanie błędów API PiP oraz audyt źródeł
 * (zakaz obchodzenia disablepictureinpicture i syntetycznych zdarzeń).
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PipController = require('../../content/pip-controller.js');

const CONTENT_DIR = path.join(__dirname, '..', '..', 'content');

test('mapPipErrorName — wszystkie znane wyjątki DOMException', () => {
  assert.equal(PipController.mapPipErrorName('NotAllowedError'), 'not-allowed');
  assert.equal(PipController.mapPipErrorName('NotSupportedError'), 'not-supported');
  assert.equal(PipController.mapPipErrorName('SecurityError'), 'blocked');
  assert.equal(PipController.mapPipErrorName('InvalidStateError'), 'invalid-state');
  assert.equal(PipController.mapPipErrorName('AbortError'), 'aborted');
  assert.equal(PipController.mapPipErrorName('TypeError'), 'failed');
  assert.equal(PipController.mapPipErrorName(undefined), 'failed');
});

test('classifyPipRequest — brak filmu', () => {
  assert.equal(PipController.classifyPipRequest(null, true), 'no-video');
  assert.equal(PipController.classifyPipRequest(undefined, true), 'no-video');
});

test('classifyPipRequest — API niedostępne', () => {
  assert.equal(PipController.classifyPipRequest({ readyState: 4 }, false), 'not-supported');
});

test('classifyPipRequest — strona blokuje PiP (disablePictureInPicture)', () => {
  assert.equal(
    PipController.classifyPipRequest({ readyState: 4, disablePictureInPicture: true }, true),
    'pip-blocked'
  );
});

test('classifyPipRequest — film bez metadanych', () => {
  assert.equal(PipController.classifyPipRequest({ readyState: 0 }, true), 'invalid-state');
});

test('classifyPipRequest — poprawny film przechodzi', () => {
  assert.equal(PipController.classifyPipRequest({ readyState: 4, disablePictureInPicture: false }, true), null);
  assert.equal(PipController.classifyPipRequest({ readyState: 1 }, true), null);
});

// ---------------------------------------------------------------------------
// Audyt źródeł — zabezpieczenie przed regresją.
// ---------------------------------------------------------------------------

function listContentFiles() {
  return fs
    .readdirSync(CONTENT_DIR)
    .filter((f) => f.endsWith('.js'))
    .map((f) => path.join(CONTENT_DIR, f));
}

test('audyt: żaden plik content scriptu nie MODYFIKUJE disablePictureInPicture', () => {
  for (const file of listContentFiles()) {
    const source = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(
      source,
      /disablePictureInPicture\s*=(?!=)/,
      file + ' nie może przypisywać disablePictureInPicture'
    );
    assert.doesNotMatch(
      source,
      /removeAttribute\(\s*['"]disablepictureinpicture['"]\s*\)/i,
      file + ' nie może usuwać atrybutu disablepictureinpicture'
    );
  }
});

test('audyt: nigdzie nie ma syntetycznego dispatchEvent na potrzeby PiP', () => {
  for (const file of listContentFiles()) {
    const source = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(source, /dispatchEvent\s*\(/, file + ' nie może używać dispatchEvent');
  }
});

test('audyt: requestPictureInPicture jest wywoływane tylko w pip-controller.js', () => {
  for (const file of listContentFiles()) {
    const source = fs.readFileSync(file, 'utf8');
    if (path.basename(file) === 'pip-controller.js') {
      assert.match(source, /\.requestPictureInPicture\(\)/);
    } else {
      assert.doesNotMatch(
        source,
        /\.requestPictureInPicture\(/,
        file + ' nie może wywoływać requestPictureInPicture bezpośrednio'
      );
    }
  }
});

test('audyt: brak monkey-patchingu attachShadow', () => {
  for (const file of listContentFiles()) {
    const source = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(source, /attachShadow\s*=/, file + ' nie może nadpisywać attachShadow');
    assert.doesNotMatch(source, /prototype\.attachShadow/, file + ' nie może modyfikować prototype.attachShadow');
  }
});

test('audyt: brak kodu zdalnego (fetch/XMLHttpRequest/import z URL) w content scripts i background', () => {
  const files = listContentFiles().concat([
    path.join(__dirname, '..', '..', 'background.js'),
    path.join(__dirname, '..', '..', 'shared', 'settings.js'),
    path.join(__dirname, '..', '..', 'options', 'options.js')
  ]);
  for (const file of files) {
    const source = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(source, /\bfetch\s*\(/, file + ' nie może używać fetch');
    assert.doesNotMatch(source, /XMLHttpRequest/, file + ' nie może używać XHR');
    assert.doesNotMatch(source, /import\s*\(\s*['"]https?:/, file + ' nie może importować zdalnego kodu');
    assert.doesNotMatch(source, /importScripts\(\s*['"]https?:/, file + ' nie może importować zdalnych skryptów');
  }
});
