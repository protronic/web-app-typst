// Browser checks for the assistant (issue #7), run by run-harness.mjs.
//
// The page is opened with ?aiUrl=/llm; the Mistral services of the server are
// the mock the dev server answers under /llm/mistral (mock-gateway.ts). No
// real model is called. The mock reports what arrived, so the test can
// compare the review dialog with the request and see a cut connection.
import {deflateRawSync} from 'node:zlib';

const BASE = 'http://localhost:5301';

/** A ZIP archive with one deflated file, as Base64 (stands for a .docx). */
function zipBase64(name, content) {
  const data = Buffer.from(content);
  const packed = deflateRawSync(data);
  const file = Buffer.from(name);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(packed.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(file.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(packed.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(file.length, 28);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + file.length, 12);
  end.writeUInt32LE(local.length + file.length + packed.length, 16);
  return Buffer.concat([local, file, packed, central, file, end]).toString('base64');
}

// word/document.xml of a small Word file: heading, a paragraph in two runs
// with an entity, a table row.
const DOCX_XML =
  '<w:document><w:body>' +
  '<w:p><w:pPr><w:pStyle w:val="berschrift1"/></w:pPr><w:r><w:t>Altes Dokument</w:t></w:r></w:p>' +
  '<w:p><w:r><w:t xml:space="preserve">Deckel &amp; </w:t></w:r><w:r><w:t>Boden verschrauben.</w:t></w:r></w:p>' +
  '<w:tbl><w:tr><w:tc><w:tcPr/><w:p><w:r><w:t>Schraube</w:t></w:r></w:p></w:tc>' +
  '<w:tc><w:p><w:r><w:t>5 Nm</w:t></w:r></w:p></w:tc></w:tr></w:tbl>' +
  '</w:body></w:document>';

// content.xml of a small OpenDocument text: heading, list item, table row.
const ODT_XML =
  '<office:document-content><office:body><office:text>' +
  '<text:h text:style-name="H2" text:outline-level="2">Prüfung</text:h>' +
  '<text:list><text:list-item><text:p>Spannung <text:span>messen</text:span></text:p></text:list-item></text:list>' +
  '<table:table><table:table-row><table:table-cell><text:p>U</text:p></table:table-cell>' +
  '<table:table-cell><text:p>24 V</text:p></table:table-cell></table:table-row></table:table>' +
  '</office:text></office:body></office:document-content>';

/** The mocked server: POST sets how it answers, GET returns what arrived, DELETE resets both. */
async function mock(method = 'GET', body) {
  const response = await fetch(`${BASE}/llm/__mock`, {
    method,
    headers: {'Content-Type': 'application/json'},
    body: body ? JSON.stringify(body) : undefined,
  });
  return response.json();
}

/** The chat completions that arrived, the requests of "Senden" without web search. */
const sent = (state) => state.log.filter((entry) => entry.path === '/mistral/v1/chat/completions');

/** JSON with sorted keys, to compare two requests. */
function stable(value) {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stable(value[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

export async function checkAssistant(browser, check) {
  const context = await browser.newContext({viewport: {width: 1400, height: 1000}});
  const page = await context.newPage();
  const ai = (name) => `[data-ai="${name}"]`;
  const docText = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.cm-content .cm-line')].map((line) => line.textContent).join('\n'),
    );
  const openEditor = async (query) => {
    await page.goto(`${BASE}/${query}`, {waitUntil: 'networkidle'});
    await page.waitForSelector('.typst-preview svg', {timeout: 60000});
    await page.click('button:has-text("Bearbeiten")');
    await page.waitForSelector('.cm-content', {timeout: 20000});
  };
  const selectLastLine = async () => {
    await page.click('.cm-content');
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Shift+Home');
  };
  /** Quick action on the last line, up to the open review dialog. */
  const review = async (action) => {
    await selectLastLine();
    await page.click(`[data-action="${action}"]`);
    await page.waitForSelector(ai('review'));
  };
  const screenshot = async (name) => {
    if (!process.env.HARNESS_SCREENSHOTS) return;
    await page.waitForTimeout(300);
    await page.screenshot({path: `${process.env.HARNESS_SCREENSHOTS}/${name}.png`});
  };

  // A1. Without the app option there is no assistant and no request.
  await mock('DELETE');
  await openEditor('');
  await page.waitForTimeout(500);
  check((await page.locator('button[aria-label="Assistent"]').count()) === 0, 'without aiUrl there should be no assistant button');
  check((await mock()).log.length === 0, 'without aiUrl the server should not be asked');

  // A2. With the option the editor asks once what the server offers, with the
  // user's token and without content: the only request without a click.
  await openEditor('?aiUrl=/llm');
  await page.waitForSelector('button[aria-label="Assistent"]', {timeout: 10000});
  await page.waitForTimeout(500);
  let state = await mock();
  check(
    state.log.map((entry) => `${entry.method} ${entry.path}`).join() === 'GET /mistral/v1/services' &&
      state.log.every((entry) => entry.authorization === 'Bearer harness-token' && entry.apiKey === null && entry.body === null),
    `opening the editor should ask once what is offered, with the token: ${JSON.stringify(state.log)}`,
  );
  await page.click('button[aria-label="Assistent"]');
  await page.waitForSelector('.ai-panel');
  const place = await page.textContent(ai('place'));
  check(
    place.includes('Mistral (EU)') && place.includes('Modell: mistral-large-latest'),
    `the panel should say where the data goes and name the model of the server, got "${place}"`,
  );
  check(
    (await page.locator(ai('model')).count()) === 0,
    'a server that lists no models to pick should get no choice of model',
  );
  // The tests and the panel address a quick action by its id.
  const actionIds = await page.$$eval('[data-action]', (buttons) => buttons.map((button) => button.dataset.action));
  check(new Set(actionIds).size === actionIds.length, `quick actions should have distinct ids, got ${actionIds}`);

  await page.click('.cm-content');
  await page.keyboard.press('Control+End');
  const LINE = 'Der Text ist sehr lang und umstaendlich.';
  await page.keyboard.type(`\n${LINE}`);
  const original = await docText();

  // A3. A quick action opens the review dialog; "Abbrechen" sends nothing.
  await review('umformulieren');
  check((await page.inputValue(ai('excerpt'))) === LINE, 'the excerpt should be the selection');
  check((await page.inputValue(ai('instruction'))).length > 10, 'the quick action should fill the instruction');
  const reviewPlace = await page.textContent(ai('review-place'));
  check(
    reviewPlace.includes('Mistral (EU)') && reviewPlace.includes('Modell: mistral-large-latest'),
    `the dialog should say where the data goes, got "${reviewPlace}"`,
  );
  check((await page.inputValue(ai('system'))).includes('Typst-Kurzreferenz'), 'the dialog should show the system prompt');
  check(
    (await page.getAttribute(ai('system'), 'readonly')) !== null,
    'the system prompt should be read-only',
  );
  check(/\d Zeichen Text,\s+etwa [\d.]+ Tokens\s+\(geschätzt\)/.test(await page.textContent(ai('size'))), 'the dialog should show the size in characters and tokens');
  check(!(await page.textContent(ai('size'))).includes('begrenzt'), 'without a limit of the server the dialog should name none');
  await page.click(ai('cancel'));
  await page.waitForSelector(ai('review'), {state: 'detached'});
  await page.waitForTimeout(300);
  state = await mock();
  check(state.log.length === 1, 'after "Abbrechen" nothing should have been sent');
  check((await docText()) === original, 'cancelling the dialog should leave the document unchanged');

  // A4. Edited instruction and excerpt, hints; the request is exactly what
  // the dialog shows: a streamed chat completion in Mistral's format.
  await review('umformulieren');
  const instruction = `${await page.inputValue(ai('instruction'))} Bitte förmlich.`;
  const excerpt = `${LINE} Kontakt: max@example.org, Tel. 0221 1234567`;
  await page.fill(ai('instruction'), instruction);
  await page.fill(ai('excerpt'), excerpt);
  // Contact data is no reason for a hint (documents meant for publication).
  const hints = (await page.locator(ai('hints')).count()) ? await page.textContent(ai('hints')) : '';
  check(!hints.includes('max@example.org') && !hints.includes('0221 1234567'), `no hints on mail and phone, got "${hints}"`);
  await page.click(`${ai('review')} details:has(${ai('request')}) summary`);
  await screenshot('assistent-anfrage-pruefen');
  const shown = {
    request: await page.textContent(ai('request')),
    system: await page.inputValue(ai('system')),
  };
  await page.waitForTimeout(300);
  check((await mock()).log.length === 1, 'editing the dialog should send nothing');
  await mock('POST', {text: 'Gern.\n<vorschlag>\nDer Text ist kurz.\n</vorschlag>'});
  await page.click(ai('send'));
  await page.waitForSelector(ai('apply'), {timeout: 30000});
  state = await mock();
  const request = sent(state)[0];
  check(
    sent(state).length === 1 && state.log.length === 2,
    `"Senden" should send one request, got ${state.log.slice(1).map((entry) => entry.path)}`,
  );
  check(
    stable(JSON.parse(shown.request)) === stable(request?.body),
    `the request should be what the dialog showed:\n${shown.request}\n${JSON.stringify(request?.body)}`,
  );
  check(
    request?.body.model === 'mistral' && request?.body.stream === true && request?.body.max_tokens === undefined,
    'the request should be a streamed chat completion and set no limit for the answer itself',
  );
  const [system, message] = request?.body.messages ?? [];
  check(system?.role === 'system' && system.content === shown.system, 'the system prompt should be sent as shown');
  check(
    request?.body.messages.length === 2 &&
      message?.role === 'user' &&
      message.content.includes(instruction) &&
      message.content.includes(excerpt),
    'the message should carry the edited instruction and excerpt',
  );
  check(
    request?.authorization === 'Bearer harness-token' && request?.apiKey === null,
    'the request should carry the token and no API key',
  );
  const pageSecrets = await page.evaluate(() =>
    JSON.stringify({...window.localStorage, ...window.sessionStorage}).match(/sk-|api[_-]?key/i),
  );
  check(!pageSecrets, 'the browser should hold no API key');

  // A5. The suggestion is shown before and after; nothing changes without
  // "Übernehmen", and one undo takes it back completely.
  check((await page.textContent(ai('before'))).includes(LINE), 'the before view should show the text of the document');
  check((await page.textContent(ai('after'))).trim() === 'Der Text ist kurz.', 'the after view should show the suggestion');
  check((await page.textContent(ai('note'))) === 'Gern.', 'remarks of the model should be shown next to the suggestion');
  check((await docText()) === original, 'without "Übernehmen" the document should be unchanged');
  await screenshot('assistent-vorschlag');
  await page.click(ai('apply'));
  let text = await docText();
  check(text.includes('Der Text ist kurz.') && !text.includes(LINE), 'taking over should replace the selection');
  await page.click('button[title="Rückgängig"]');
  check((await docText()) === original, 'one undo should take the suggestion back completely');

  // A6. Another quick action is one more request; "Verwerfen" changes nothing.
  await review('kuerzen');
  await page.click(ai('send'));
  await page.waitForSelector(ai('apply'), {timeout: 30000});
  state = await mock();
  check(
    sent(state).length === 2 && sent(state).at(-1).body.messages[1].content.includes('Kürze den Text'),
    'the quick action should send its own request',
  );
  await page.click(ai('discard'));
  check((await page.locator(ai('result')).count()) === 0, '"Verwerfen" should remove the suggestion');
  check((await docText()) === original, '"Verwerfen" should leave the document unchanged');

  // A7. The answer appears as it arrives; "Abbrechen" cuts the connection
  // (the server sees it) and leaves the document alone.
  await mock('POST', {text: `<vorschlag>\n${'Ein langer Satz ohne Ende. '.repeat(40)}\n</vorschlag>`, delay: 250});
  await review('korrigieren');
  await page.click(ai('send'));
  await page.waitForFunction(
    (selector) => (document.querySelector(selector)?.textContent.length ?? 0) > 20,
    ai('stream'),
    {timeout: 15000},
  );
  state = await mock();
  check(
    !sent(state).at(-1).completed && !sent(state).at(-1).aborted,
    'the answer should be shown while the server is still sending',
  );
  await page.click(ai('abort'));
  let aborted = false;
  for (let attempt = 0; attempt < 40 && !aborted; attempt++) {
    await page.waitForTimeout(100);
    aborted = sent(await mock()).at(-1).aborted;
  }
  check(aborted, '"Abbrechen" should cut the connection to the server');
  check((await page.locator(`${ai('running')}, ${ai('result')}`).count()) === 0, 'an aborted request should leave no answer');
  check((await page.textContent(ai('notice'))).includes('Abgebrochen'), 'aborting should be confirmed');
  check((await docText()) === original, 'aborting should leave the document unchanged');

  // A8. A suggestion that does not compile is shown with a warning;
  // "Nachbessern" opens the review dialog with the compiler message and
  // sends nothing by itself. "Bearbeiten" changes the suggestion first.
  await mock('POST', {text: '<vorschlag>\n#gibtesnicht\n</vorschlag>', delay: 15});
  await review('uebersetzen');
  await page.click(ai('send'));
  await page.waitForSelector(ai('compile-warning'), {timeout: 30000});
  check(
    (await page.textContent(ai('compile-warning'))).includes('unknown variable: gibtesnicht'),
    'the warning should carry the compiler message',
  );
  const before = sent(await mock()).length;
  await page.click(ai('refine'));
  await page.waitForSelector(ai('review'));
  check(
    (await page.inputValue(ai('instruction'))).includes('unknown variable: gibtesnicht'),
    '"Nachbessern" should start with the compiler message',
  );
  check((await page.inputValue(ai('previous'))) === '#gibtesnicht', '"Nachbessern" should show the suggestion so far');
  check((await page.textContent(ai('request'))).includes('<bisher>'), 'the suggestion so far should be part of the shown request');
  await page.waitForTimeout(300);
  check(sent(await mock()).length === before, '"Nachbessern" should send nothing before "Senden"');
  await page.click(ai('cancel'));
  await page.click(ai('edit'));
  await page.fill(ai('proposal-edit'), 'Der Text ist bearbeitet.');
  await page.click(ai('edit'));
  await page.waitForSelector(ai('compile-warning'), {state: 'detached', timeout: 30000});
  check((await docText()) === original, 'checking a suggestion should leave the document unchanged');
  await page.click(ai('apply'));
  text = await docText();
  check(text.includes('Der Text ist bearbeitet.') && !text.includes(LINE), 'the edited suggestion should be taken over');
  await page.click('button[title="Rückgängig"]');
  check((await docText()) === original, 'undo should take the edited suggestion back');

  // A9. Answers of the server other than success get a clear message, with
  // what Mistral says about a request it refuses.
  const failures = [
    [429, 'Anfragelimit'],
    [401, 'Sitzung ist abgelaufen'],
    [422, 'Mistral lehnt die Anfrage ab (Status 422): mock status 422'],
    [400, 'Mistral lehnt die Anfrage ab (Status 400): mock status 400'],
    [503, 'Mistral ist gerade nicht erreichbar (Status 503)'],
  ];
  for (const [status, words] of failures) {
    await mock('POST', {status});
    await review('korrigieren');
    await page.click(ai('send'));
    await page.waitForSelector(`${ai('notice')}.error`, {timeout: 15000});
    const notice = await page.textContent(ai('notice'));
    check(notice.includes(words), `status ${status} should be explained, got "${notice}"`);
  }
  check(sent(await mock()).length === before + failures.length, 'a failed request should not be repeated by itself');

  // A10. finish_reason: an answer that was cut off, or that ended in another
  // way than normally, is reported.
  await mock('POST', {status: 0, finishReason: 'length', text: '<vorschlag>\nHalber Sa'});
  await review('korrigieren');
  await page.click(ai('send'));
  await page.waitForSelector(ai('stop-warning'), {timeout: 15000});
  check((await page.textContent(ai('stop-warning'))).includes('abgeschnitten'), 'a cut-off answer should be reported');
  check((await page.textContent(ai('after'))).includes('Halber Sa'), 'the cut-off suggestion should still be shown');
  await page.click(ai('discard'));
  for (const [finishReason, words] of [
    ['model_length', 'zu groß'],
    ['error', 'endete unerwartet (error)'],
  ]) {
    await mock('POST', {finishReason, text: ''});
    await review('korrigieren');
    await page.click(ai('send'));
    await page.waitForSelector(ai('stop-warning'), {timeout: 15000});
    const warning = await page.textContent(ai('stop-warning'));
    check(warning.includes(words), `the finish reason ${finishReason} should be reported, got "${warning}"`);
    check((await page.locator(ai('apply')).count()) === 0, 'an empty answer should offer nothing to take over');
    await page.click(ai('discard'));
  }

  // A11. "Fehler beheben": the diagnostics of the compiler and the section
  // with the error go along; each message can be left out, and the excerpt
  // switches to the whole document.
  await mock('POST', {finishReason: 'stop', text: 'Antwort.'});
  await page.click('.cm-content');
  await page.keyboard.press('Control+End');
  await page.keyboard.type('\n#kaputt');
  await page.waitForSelector('.status-hint.error', {timeout: 30000});
  await page.click('[data-action="fehler"]');
  await page.waitForSelector(ai('review'));
  check(
    (await page.textContent(ai('diagnostics'))).includes('unknown variable: kaputt'),
    'the compiler messages should be listed in the dialog',
  );
  const section = await page.inputValue(ai('excerpt'));
  check(
    section.startsWith('= Testdokument') && section.includes('#kaputt'),
    'without a selection the section with the error should go along',
  );
  check((await page.textContent(ai('request'))).includes('unknown variable: kaputt'), 'the compiler messages should be part of the request');
  for (const box of await page.locator(`${ai('diagnostics')} input`).all()) await box.uncheck();
  check(!(await page.textContent(ai('request'))).includes('unknown variable'), 'a message left out should not be sent');
  await page.check(`${ai('review')} input[type="radio"][value="document"]`);
  check((await page.inputValue(ai('excerpt'))).startsWith('#set page'), 'the excerpt should switch to the whole document');
  await page.check(`${ai('review')} input[type="radio"][value="none"]`);
  check(
    (await page.locator(ai('excerpt')).count()) === 0 && !(await page.textContent(ai('request'))).includes('#kaputt'),
    'without an excerpt no text of the document should go along',
  );
  await page.click(ai('cancel'));

  // A12. "Typst erzeugen" takes the description from the input field and
  // inserts at the cursor.
  await page.fill(ai('prompt'), 'Schraube, Drehmoment, Werkzeug');
  await mock('POST', {text: '<vorschlag>\n#table(columns: 3, [Schraube], [Drehmoment], [Werkzeug])\n</vorschlag>'});
  await page.click('[data-action="tabelle"]');
  await page.waitForSelector(ai('review'));
  check(
    (await page.inputValue(ai('instruction'))).endsWith('Schraube, Drehmoment, Werkzeug'),
    'the description should become part of the instruction',
  );
  await page.click(ai('cancel'));

  // A12a. "In Typst umwandeln" converts content pasted from another document:
  // the selection goes along and the suggestion replaces it after "Übernehmen".
  await page.fill(ai('prompt'), '');
  const beforeConvert = await docText();
  await review('umwandeln');
  check((await page.inputValue(ai('instruction'))).includes('Typst-Quelltext'), 'the conversion should fill the instruction');
  check((await page.inputValue(ai('excerpt'))) === '#kaputt', 'the selection should go along for the conversion');
  await page.fill(ai('excerpt'), '# Montage\n**Wichtig:** Deckel aufsetzen.');
  await mock('POST', {text: '<vorschlag>\n== Montage\n*Wichtig:* Deckel aufsetzen.\n</vorschlag>'});
  await page.click(ai('send'));
  await page.waitForSelector(ai('result'), {timeout: 15000});
  const convertRequest = sent(await mock()).at(-1).body.messages[1].content;
  check(
    convertRequest.includes('Typst-Quelltext') && convertRequest.includes('**Wichtig:** Deckel aufsetzen.'),
    'the pasted content should be sent with the conversion instruction',
  );
  check((await docText()) === beforeConvert, 'the conversion should not change the document before "Übernehmen"');
  await page.click(ai('discard'));

  // A12b. Images as context. Without raster images in bilder/ (the space
  // starts with logo.svg only) the dialog offers none.
  await review('korrigieren');
  check((await page.locator(ai('more-images')).count()) === 0, 'without images in bilder/ there should be no choice of further images');
  await page.click(ai('cancel'));
  // Images of the excerpt are ticked from the start; the other images of
  // bilder/ can be ticked and go along with their name, the small copy where
  // there is one. Above eight images (Mistral's limit) the dialog warns.
  await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 40;
    canvas.height = 30;
    canvas.getContext('2d').fillRect(5, 5, 20, 10);
    const bytes = async (type) => (await new Promise((resolve) => canvas.toBlob(resolve, type))).arrayBuffer();
    const png = await bytes('image/png');
    const jpeg = await bytes('image/jpeg');
    window.__files.set('/bilder/foto.png', png);
    window.__files.set('/bilder/werkzeug.jpg', jpeg);
    window.__files.set('/bilder/werkzeug-klein.jpg', jpeg);
    for (let index = 1; index <= 8; index++) window.__files.set(`/bilder/reihe-${index}.png`, png);
  });
  await page.click('button[aria-label="Bilderliste neu laden"]');
  await page.waitForSelector('.image-tile[data-name="werkzeug.jpg"]');
  const imageCount = async () => ((await page.textContent(ai('request'))).match(/"type":\s*"image_url"/g) ?? []).length;
  const waitForImages = (count) =>
    page.waitForFunction(
      ([selector, wanted]) => (document.querySelector(selector)?.textContent.match(/"type":\s*"image_url"/g) ?? []).length === wanted,
      [ai('request'), count],
    );
  const imageReads = () => page.evaluate(() => window.__harness.reads.filter((path) => path.startsWith('/bilder/') && !path.endsWith('.svg')));
  const more = (name) => page.locator(`${ai('more-images')} label`, {hasText: name}).locator('input');
  await review('korrigieren');
  check((await imageCount()) === 0 && (await imageReads()).length === 0, 'without an image in the excerpt none should be read or go along');
  await page.fill(ai('excerpt'), '#image("bilder/foto.png")\n#image("bilder/logo.svg")');
  await page.waitForSelector(ai('images'));
  const offered = await page.textContent(ai('images'));
  check(offered.includes('bilder/foto.png') && !offered.includes('logo.svg'), `raster images of the excerpt should be offered, got "${offered}"`);
  await waitForImages(1);
  check(await page.isChecked(`${ai('images')} input`), 'the image of the excerpt should be ticked from the start');
  check((await page.textContent(ai('hints'))).includes('bilder/foto.png'), 'the hints should name the image that goes along');
  const further = (await page.textContent(ai('more-images'))).replace(/\s+/g, ' ');
  check(
    further.includes('Weitere Bilder aus bilder/') &&
      further.includes('werkzeug.jpg') &&
      further.includes('reihe-8.png') &&
      !further.includes('foto.png') &&
      !further.includes('logo.svg') &&
      !further.includes('werkzeug-klein.jpg ('),
    `the other raster images of bilder/ should be offered, small copies behind their original, got "${further}"`,
  );
  check(
    (await page.locator(`${ai('more-images')} label`).count()) === 9 &&
      (await page.locator(`${ai('more-images')} label img`).count()) === 9 &&
      (await page.locator(`${ai('more-images')} input:checked`).count()) === 0,
    'each further image should show a thumbnail and not be ticked',
  );
  check(!(await imageReads()).some((path) => !path.endsWith('/foto.png')), 'a further image should not be read before it is ticked');
  await more('werkzeug.jpg').check();
  await waitForImages(2);
  check(
    /und 2 Bilder \(\d+ kB\)/.test(await page.textContent(ai('size'))) &&
      (await page.textContent(ai('hints'))).includes('2 Bilder gehen mit: bilder/foto.png, bilder/werkzeug-klein.jpg'),
    'size and hints should count the further image',
  );
  await screenshot('assistent-weitere-bilder');
  await mock('POST', {text: 'Antwort.'});
  await page.click(ai('send'));
  await page.waitForSelector(ai('result'), {timeout: 15000});
  const withImage = sent(await mock()).at(-1).body.messages[1].content;
  check(
    Array.isArray(withImage) &&
      withImage.map((chunk) => chunk.type).join() === 'image_url,text,image_url,text' &&
      /^data:image\/png;base64,.{50,}$/.test(withImage[0].image_url) &&
      withImage[1].text === 'bilder/werkzeug-klein.jpg:' &&
      /^data:image\/jpeg;base64,.{50,}$/.test(withImage[2].image_url),
    `the image of the excerpt and the ticked further image, after its name, should be sent, got ${JSON.stringify(withImage).slice(0, 300)}`,
  );
  check(
    withImage[3].text.includes('Mitgesendete Bilder aus dem Ordner bilder/') &&
      withImage[3].text.includes('image("bilder/…")') &&
      withImage[3].text.includes('- bilder/werkzeug-klein.jpg') &&
      !withImage[3].text.includes('reihe-1.png'),
    'the message should say where the further image lies and how to use it',
  );
  const readForImages = await imageReads();
  check(
    readForImages.includes('/bilder/werkzeug-klein.jpg') && !readForImages.includes('/bilder/werkzeug.jpg') && readForImages.length === 2,
    `the small copy should be read in place of the photo, and no image that is not ticked, got ${readForImages.join()}`,
  );
  await page.click(ai('discard'));

  // An image of the excerpt that is unticked stays out; many images raise a hint.
  await review('korrigieren');
  await page.fill(ai('excerpt'), '#image("bilder/foto.png")');
  await waitForImages(1);
  await page.uncheck(`${ai('images')} input`);
  await waitForImages(0);
  for (const box of await page.locator(`${ai('more-images')} input`).all()) await box.check();
  await waitForImages(9);
  const manyHints = await page.textContent(ai('hints'));
  check(
    manyHints.includes('Zu viele Bilder: 9') && manyHints.includes('höchstens 8'),
    `more than eight images should raise a hint, got "${manyHints}"`,
  );
  await more('reihe-8.png').uncheck();
  await waitForImages(8);
  check(!(await page.textContent(ai('hints'))).includes('Zu viele Bilder'), 'eight images should raise no hint');
  const shownChunks = JSON.parse(await page.textContent(ai('request'))).messages[1].content;
  await mock('POST', {text: 'Antwort.'});
  await page.click(ai('send'));
  await page.waitForSelector(ai('result'), {timeout: 15000});
  const withMany = sent(await mock()).at(-1).body.messages[1].content;
  const texts = (chunks) => chunks.filter((chunk) => chunk.type === 'text').map((chunk) => chunk.text);
  check(
    withMany.filter((chunk) => chunk.type === 'image_url').length === 8 &&
      withMany.every((chunk, index) => chunk.type !== 'image_url' || /^bilder\/(werkzeug-klein\.jpg|reihe-[1-7]\.png):$/.test(withMany[index - 1]?.text)) &&
      !withMany.at(-1).text.includes('- bilder/foto.png') &&
      !withMany.at(-1).text.includes('reihe-8.png'),
    `the unticked images should not be sent, got ${JSON.stringify(texts(withMany)).slice(0, 400)}`,
  );
  check(
    shownChunks.map((chunk) => chunk.type).join() === withMany.map((chunk) => chunk.type).join() &&
      texts(shownChunks).join('\n') === texts(withMany).join('\n'),
    'the request should carry exactly what the dialog showed',
  );
  await page.click(ai('discard'));

  // A12c. A file from OpenCloud as context: the file dialog opens only on
  // the button, the chosen file is shown, editable and can be left out; the
  // request carries exactly what the dialog shows. Images and PDFs go along
  // as chunks of their own, as data URLs.
  const PDF_ATTACHED = `%PDF-1.4 harness ${'x'.repeat(300)}`;
  await page.evaluate((pdf) => {
    window.__files.set('/alt/anleitung.md', '# Montage\n\n1. Deckel **fest** aufsetzen.\n');
    window.__files.set('/alt/pruefung.pdf', new TextEncoder().encode(pdf).buffer);
    window.__files.set('/alt/brief.doc', 'binär');
  }, PDF_ATTACHED);
  const picks = () => page.evaluate(() => window.__harness.picks.length);
  await review('korrigieren');
  check((await picks()) === 0, 'the file dialog should not open by itself');
  check((await page.locator(ai('file')).count()) === 0, 'no file should go along unasked');
  await page.click(ai('add-file'));
  check((await picks()) === 1 && (await page.locator(ai('file')).count()) === 0, 'closing the file dialog should add nothing');
  await page.evaluate(() => (window.__pick = '/alt/anleitung.md'));
  await page.click(ai('add-file'));
  await page.waitForSelector(ai('file-text'));
  check((await page.inputValue(ai('file-text'))).startsWith('# Montage'), 'the content of the chosen file should be shown');
  check((await page.textContent(ai('hints'))).includes('anleitung.md'), 'the hints should name the file that goes along');
  await page.fill(ai('file-text'), '# Montage\n\n1. Deckel aufsetzen, Kontakt: lager@example.org\n');
  await page.uncheck(`${ai('file')} input`);
  check(!(await page.textContent(ai('request'))).includes('lager@example.org'), 'a file left out should not be sent');
  await page.check(`${ai('file')} input`);
  for (const path of ['/alt/pruefung.pdf', '/bilder/foto.png', '/alt/brief.doc']) {
    await page.evaluate((chosen) => (window.__pick = chosen), path);
    await page.click(ai('add-file'));
  }
  await page.waitForFunction(
    (selector) => {
      const text = document.querySelector(selector)?.textContent ?? '';
      return text.includes('"document_url"') && text.includes('"image_url"');
    },
    ai('request'),
  );
  check(
    /brief\.doc\s+\(dieses Format kann nicht mitgesendet werden\)/.test(await page.textContent(ai('files'))),
    'a format that cannot be read should be named and not sent',
  );
  const pdfHints = await page.textContent(ai('hints'));
  check(
    pdfHints.includes('PDF-Dateien') && pdfHints.includes('Text auslesen'),
    `a PDF as attachment should get a hint that names "Text auslesen", got "${pdfHints}"`,
  );
  check(
    (await page.inputValue(ai('file-mode'))) === '' && !(await page.textContent(ai('request'))).includes('Vorgabe für die mitgesendeten Dateien'),
    'files as context should carry no conversion mode unasked',
  );
  check(
    /Zeichen Text\s+und 1 PDF und 1 Bild \(\d+ kB\)/.test(await page.textContent(ai('size'))),
    `the size should name the attachments apart from the text, got "${await page.textContent(ai('size'))}"`,
  );
  const shownWithFiles = await page.textContent(ai('request'));
  const sentBefore = sent(await mock()).length;
  await mock('POST', {text: 'Antwort.'});
  await page.click(ai('send'));
  await page.waitForSelector(ai('result'), {timeout: 15000});
  state = await mock();
  const withFiles = sent(state).at(-1).body;
  const fileChunks = withFiles.messages[1].content;
  check(sent(state).length === sentBefore + 1, 'files should go along with the one request of "Senden"');
  check(
    Array.isArray(fileChunks) &&
      fileChunks.map((chunk) => chunk.type).join() === 'image_url,document_url,text' &&
      fileChunks[0].image_url.startsWith('data:image/png;base64,') &&
      fileChunks[1].document_url === `data:application/pdf;base64,${Buffer.from(PDF_ATTACHED).toString('base64')}` &&
      fileChunks[1].document_name === 'pruefung.pdf' &&
      fileChunks[2].text.includes('<datei name="anleitung.md">\n# Montage\n\n1. Deckel aufsetzen, Kontakt: lager@example.org\n\n</datei>') &&
      !JSON.stringify(withFiles).includes('brief.doc'),
    `the request should carry the files as shown, got ${JSON.stringify(fileChunks).slice(0, 400)}`,
  );
  // The dialog shortens the data of a file the way requestText does.
  const shortened = (_key, value) => {
    const dataUrl = typeof value === 'string' ? /^(data:[^;,]+;base64,)(.{200,})$/s.exec(value) : null;
    return dataUrl ? `${dataUrl[1]}(Dateidaten, ${dataUrl[2].length} Zeichen Base64)` : value;
  };
  check(
    shownWithFiles.includes('"data:application/pdf;base64,(Dateidaten, ') &&
      stable(JSON.parse(shownWithFiles)) === stable(JSON.parse(JSON.stringify(withFiles, shortened))),
    'with files the request should be what the dialog showed, the data of the files shortened',
  );
  await page.click(ai('discard'));

  // A12d. "Datei nach Typst umwandeln" starts with the file dialog and
  // inserts at the cursor; still nothing is sent before "Senden".
  await page.evaluate(() => (window.__pick = '/alt/anleitung.md'));
  await page.click('.cm-content');
  await page.keyboard.press('Control+End');
  await page.click('[data-action="datei-umwandeln"]');
  await page.waitForSelector(ai('file-text'));
  check(
    (await page.locator(ai('excerpt')).count()) === 0 && (await page.textContent(ai('request'))).includes('# Montage'),
    'converting a file should take the file along and no excerpt',
  );
  await page.waitForTimeout(300);
  check(sent(await mock()).length === sentBefore + 1, 'choosing a file should send nothing');
  // The conversion starts with "Formatierung erhalten"; the mode is a block
  // of the request, its text can be edited, and it goes only with a file.
  const modeBlock = 'Vorgabe für die mitgesendeten Dateien:';
  check((await page.inputValue(ai('file-mode'))) === 'erhalten', 'converting a file should start with "Formatierung erhalten"');
  check(
    (await page.textContent(ai('request'))).includes(`${modeBlock}\\nErhalte Aufbau und Formatierung`),
    'the conversion mode should be part of the shown request',
  );
  await page.selectOption(ai('file-mode'), 'text');
  check((await page.inputValue(ai('file-mode-text'))).startsWith('Übernimm nur den Text'), 'another mode should bring its text');
  await page.fill(ai('file-mode-text'), 'Nur die Überschriften übernehmen.');
  check(
    (await page.textContent(ai('request'))).includes(`${modeBlock}\\nNur die Überschriften übernehmen.`) &&
      !(await page.textContent(ai('request'))).includes('Erhalte Aufbau'),
    'the edited mode should replace the first one in the request',
  );
  await page.selectOption(ai('file-mode'), 'verbessern');
  check((await page.textContent(ai('request'))).includes('verbessere dabei die Form'), '"Verbessern" should bring its text');
  await page.uncheck(`${ai('file')} input`);
  check(!(await page.textContent(ai('request'))).includes(modeBlock), 'without a file no conversion mode should go along');
  await page.check(`${ai('file')} input`);
  await page.selectOption(ai('file-mode'), '');
  check(
    (await page.locator(ai('file-mode-text')).count()) === 0 && !(await page.textContent(ai('request'))).includes(modeBlock),
    '"Ohne Vorgabe" should add nothing',
  );
  // A PDF is an attachment: its data counts neither as text nor as tokens,
  // and it is no reason for the warning about a very large request.
  await page.evaluate(() => {
    window.__files.set('/alt/kurzanleitung.pdf', new Uint8Array(200_000).fill(37).buffer);
    window.__pick = '/alt/kurzanleitung.pdf';
  });
  const textSize = async () => Number(/Umfang: ([\d.]+) Zeichen Text/.exec(await page.textContent(ai('size')))?.[1].replaceAll('.', ''));
  const sizeBefore = await textSize();
  await page.click(ai('add-file'));
  await page.waitForFunction((selector) => document.querySelector(selector)?.textContent.includes('1 PDF'), ai('size'));
  const sizeLine = (await page.textContent(ai('size'))).replace(/\s+/g, ' ');
  check((await textSize()) === sizeBefore, `a PDF should not add to the characters of text: ${sizeBefore} -> ${await textSize()}`);
  check(
    sizeLine.includes('1 PDF (195 kB)') && sizeLine.includes('ohne die Anhänge') && !/etwa \d{2,3}\.\d{3} Tokens/.test(sizeLine),
    `the size should name the PDF and estimate the text only, got "${sizeLine}"`,
  );
  check(
    !(await page.textContent(ai('hints'))).includes('Sehr großer Umfang'),
    'a PDF of 200 kB should not count as a very large request',
  );
  await page.click(ai('cancel'));

  // A12e. "Mit Datei als Vorlage schreiben" starts with the file dialog too. A
  // Word file goes along with its text, editable like a text file; the kind
  // of document adds its context, which can be edited and is remembered.
  await page.evaluate(
    ({docx, odt}) => {
      const bytes = (base64) => Uint8Array.from(atob(base64), (char) => char.charCodeAt(0)).buffer;
      window.__files.set('/alt/alt.docx', bytes(docx));
      window.__files.set('/alt/alt.odt', bytes(odt));
      window.__pick = '/alt/alt.docx';
    },
    {docx: zipBase64('word/document.xml', DOCX_XML), odt: zipBase64('content.xml', ODT_XML)},
  );
  const kinds = await page.$$eval(`${ai('kind')} option`, (options) => options.map((option) => option.value));
  check(
    ['arbeitsanweisung', 'pruefanweisung', 'praesentation'].every((kind) => kinds.includes(kind)),
    `the kinds of document should include instructions and presentations, got ${kinds}`,
  );
  await page.selectOption(ai('kind'), 'pruefanweisung');
  await page.fill(ai('prompt'), 'Prüfschritt Drehmoment');
  await page.click('.cm-content');
  await page.keyboard.press('Control+End');
  const wordSentBefore = sent(await mock()).length;
  await page.click('[data-action="datei-vorlage"]');
  await page.waitForSelector(ai('file-text'));
  check(
    (await page.inputValue(ai('file-text'))) === '# Altes Dokument\nDeckel & Boden verschrauben.\n| Schraube | 5 Nm |',
    `a Word file should go along with its text, got ${JSON.stringify(await page.inputValue(ai('file-text')))}`,
  );
  check((await page.textContent(ai('files'))).includes('nur der Text'), 'the dialog should say that only the text goes along');
  check((await page.inputValue(ai('context'))).includes('Prüfanweisung'), 'the chosen kind of document should fill the context');
  await page.fill(ai('context'), `${await page.inputValue(ai('context'))} Zusatz zum Kontext.`);
  await page.fill(ai('file-text'), '# Altes Dokument\nDeckel abnehmen.');
  await page.evaluate(() => (window.__pick = '/alt/alt.odt'));
  await page.click(ai('add-file'));
  await page.locator(ai('file-text')).nth(1).waitFor();
  check(
    (await page.locator(ai('file-text')).nth(1).inputValue()) === '## Prüfung\n- Spannung messen\n| U | 24 V |',
    `an OpenDocument file should go along with its text, got ${JSON.stringify(await page.locator(ai('file-text')).nth(1).inputValue())}`,
  );
  const shownWord = JSON.parse(await page.textContent(ai('request'))).messages[1].content;
  check(
    typeof shownWord === 'string' &&
      shownWord.includes('Prüfschritt Drehmoment') &&
      shownWord.includes('Kontext zur Art des Dokuments:\nDas Dokument ist eine Prüfanweisung') &&
      shownWord.includes('Zusatz zum Kontext.') &&
      shownWord.includes('<datei name="alt.docx">\n# Altes Dokument\nDeckel abnehmen.\n</datei>') &&
      shownWord.includes('<datei name="alt.odt">\n## Prüfung'),
    `the request should carry the context and the edited text of the Word file, got ${shownWord}`,
  );
  check(sent(await mock()).length === wordSentBefore, 'reading a Word file should send nothing');
  await screenshot('assistent-dateien');
  await mock('POST', {text: '<vorschlag>\n= Prüfung\n</vorschlag>'});
  await page.click(ai('send'));
  await page.waitForSelector(ai('result'), {timeout: 15000});
  check(sent(await mock()).at(-1).body.messages[1].content === shownWord, 'the request should be what the dialog showed');
  check(
    (await page.evaluate(() => window.localStorage.getItem('typst-editor.aiDocumentKind'))) === 'pruefanweisung',
    'the kind of document should be remembered',
  );
  await page.click(ai('discard'));
  // Without a kind of document no context goes along.
  await page.selectOption(ai('kind'), '');
  await page.fill(ai('prompt'), '');
  await review('korrigieren');
  check(
    (await page.locator(ai('context')).count()) === 0 && !(await page.textContent(ai('request'))).includes('Kontext zur Art'),
    'without a kind of document no context should go along',
  );
  await page.click(ai('cancel'));
  await page.evaluate(() => (window.__pick = undefined));

  // A12f. Mistral's document service: "Text auslesen" sends a PDF to the
  // server on the click, in Mistral's own format and with the user's token.
  // Its text then goes along in place of the file; the images of the PDF can
  // be put into bilder/.
  const PDF = '%PDF-1.4 kurz';
  await page.evaluate((content) => {
    window.__files.set('/alt/kurzanleitung.pdf', new TextEncoder().encode(content).buffer);
    window.__pick = '/alt/kurzanleitung.pdf';
  }, PDF);
  const ocrCalls = async () => (await mock()).log.filter((entry) => entry.path === '/mistral/v1/ocr');
  await page.click('.cm-content');
  await page.keyboard.press('Control+End');
  await page.click('[data-action="datei-umwandeln"]');
  await page.waitForSelector(ai('read-file'));
  check(
    (await ocrCalls()).length === 0 && (await page.textContent(ai('request'))).includes('"document_url"'),
    'before "Text auslesen" the PDF should be an attachment and nothing should be read',
  );
  const uploadsBefore = await page.evaluate(() => window.__harness.uploads.length);
  await page.click(ai('read-file'));
  await page.waitForSelector(ai('file-text'));
  const ocr = await ocrCalls();
  check(
    ocr.length === 1 &&
      ocr[0].authorization === 'Bearer harness-token' &&
      ocr[0].apiKey === null &&
      ocr[0].body.model === 'mistral-ocr' &&
      ocr[0].body.document.type === 'document_url' &&
      ocr[0].body.document.document_url === `data:application/pdf;base64,${Buffer.from(PDF).toString('base64')}` &&
      ocr[0].body.include_image_base64 === true,
    `"Text auslesen" should send the PDF once, in Mistral's format and with the token, got ${JSON.stringify(ocr).slice(0, 400)}`,
  );
  const readText = await page.inputValue(ai('file-text'));
  check(
    readText.startsWith('# Kurzanleitung') && readText.includes('| Pin | Signal |') && readText.includes('## Anschluss'),
    `the text of both pages should be shown, got ${JSON.stringify(readText)}`,
  );
  check(
    /Text ausgelesen, 2 Seiten, 1 Bild\)/.test((await page.textContent(ai('file'))).replace(/\s+/g, ' ')),
    `the file should say what was read, got "${(await page.textContent(ai('file'))).replace(/\s+/g, ' ')}"`,
  );
  let readRequest = await page.textContent(ai('request'));
  check(
    !readRequest.includes('"document_url"') && readRequest.includes('<datei name=\\"kurzanleitung.pdf\\">\\n# Kurzanleitung'),
    'after "Text auslesen" the text should go along and the PDF should not',
  );
  check(!(await page.textContent(ai('hints'))).includes('PDF-Dateien'), 'a PDF that goes as text needs no hint about PDF');
  check(!(await page.textContent(ai('size'))).includes('PDF'), 'a PDF that goes as text is no attachment');
  // The images of the PDF: stored in bilder/ on the click, their names written into the text.
  await page.click(ai('save-images'));
  await page.waitForFunction(
    (selector) => document.querySelector(selector)?.value.includes('![img-0.jpeg](bilder/kurzanleitung-1.jpeg)'),
    ai('file-text'),
  );
  const stored = await page.evaluate((from) => window.__harness.uploads.slice(from), uploadsBefore);
  check(
    stored.length === 1 && stored[0].path === '/bilder/kurzanleitung-1.jpeg' && stored[0].size > 100,
    `the image of the PDF should be stored in bilder/, got ${JSON.stringify(stored)}`,
  );
  check(
    (await page.locator(ai('save-images')).count()) === 0 && (await page.textContent(ai('file'))).includes('in bilder/'),
    'stored images should be named as stored and not be offered again',
  );
  check((await ocrCalls()).length === 1, 'storing the images should not read the file again');
  const readEntry = await page.locator(ai('log-entry')).first().textContent();
  check(
    readEntry.includes('mistral-ocr') && readEntry.includes('Text auslesen') && readEntry.includes('2 Seiten') && readEntry.includes('Dateidaten') && readEntry.length < 800,
    `the log should list the reading with the data of the file shortened, got ${readEntry.length} characters`,
  );
  // Back to the attachment.
  await page.click(ai('unread-file'));
  readRequest = await page.textContent(ai('request'));
  check(
    readRequest.includes('"document_url"') && !readRequest.includes('# Kurzanleitung') && (await page.locator(ai('file-text')).count()) === 0,
    '"Wieder als Anhang senden" should send the PDF itself again',
  );
  // A scan (an image) is read the same way, as image_url.
  await page.evaluate(() => (window.__pick = '/bilder/foto.png'));
  await page.click(ai('add-file'));
  await page.locator(ai('read-file')).nth(1).waitFor();
  await page.locator(ai('read-file')).nth(1).click();
  await page.waitForSelector(ai('file-text'));
  const scan = (await ocrCalls()).at(-1).body.document;
  check(
    scan.type === 'image_url' && String(scan.image_url).startsWith('data:image/png;base64,'),
    `a scan should be read as image, got ${JSON.stringify(scan).slice(0, 120)}`,
  );
  check(
    !(await page.textContent(ai('request'))).includes('"image_url"'),
    'a scan that was read should go along as text, not as image',
  );
  await page.click(ai('cancel'));
  await page.evaluate(() => (window.__pick = undefined));

  // A12g. Research on the web as context, where the server offers it. The
  // mocked server is an older one here, without a search of its own
  // (`search`, see A17a): the research falls back to Mistral's web search.
  // "Recherchieren" sends only the search terms, on the click, to the
  // server's search model; the result comes into the dialog as Markdown with
  // its sources, editable, and goes along with "Senden" to the picked model
  // as <recherche>. Nothing else goes to the research.
  const searches = async () => (await mock()).log.filter((entry) => entry.path === '/mistral/v1/conversations');
  await page.fill(ai('prompt'), '');
  await review('korrigieren');
  check(
    (await page.locator(ai('research')).count()) === 1 &&
      (await page.inputValue(ai('research-query'))) === '' &&
      (await page.locator(ai('research-text')).count()) === 0 &&
      (await page.isDisabled(ai('research-start'))),
    'the research should be offered in the dialog, empty and without a result',
  );
  // Files and research share the context section, as the tabs "Datei" and "Web".
  check(
    (await page.getAttribute(ai('context-tab-file'), 'aria-selected')) === 'true' &&
      (await page.isVisible(ai('add-file'))) &&
      !(await page.isVisible(ai('research-query'))),
    'the context should start on the tab "Datei"',
  );
  await page.click(ai('context-tab-web'));
  check(
    (await page.getAttribute(ai('context-tab-web'), 'aria-selected')) === 'true' &&
      (await page.isVisible(ai('research-query'))) &&
      !(await page.isVisible(ai('add-file'))),
    'the tab "Web" should show the research instead of the files',
  );
  /** The user message of the request the dialog shows (the system prompt names <recherche> as well). */
  const shownMessage = async () => JSON.stringify(JSON.parse(await page.textContent(ai('request'))).messages[1].content);
  check(!(await shownMessage()).includes('<recherche>'), 'without research the request should carry none');
  await page.click(ai('cancel'));
  // The quick action opens the dialog at the research, the input field as search terms.
  await page.fill(ai('prompt'), 'Anzugsdrehmoment für Schrauben M4');
  await page.click('.cm-content');
  await page.keyboard.press('Control+End');
  await page.click('[data-action="recherche"]');
  await page.waitForSelector(ai('review'));
  check(
    (await page.inputValue(ai('research-query'))) === 'Anzugsdrehmoment für Schrauben M4' &&
      (await page.evaluate((selector) => document.activeElement === document.querySelector(selector), ai('research-query'))),
    '"Im Internet recherchieren" should open with the input as search terms, ready to edit',
  );
  check((await page.getAttribute(ai('context-tab-web'), 'aria-selected')) === 'true', 'the research action should open on the tab "Web"');
  check((await searches()).length === 0, 'nothing should be researched before "Recherchieren"');
  const chatBefore = sent(await mock()).length;
  await mock('POST', {text: 'M4, Festigkeitsklasse 8.8: 2,5 Nm.', delay: 30});
  await page.click(ai('research-start'));
  await page.waitForSelector(ai('searching'), {timeout: 10000});
  // The search terms arrive with the first event of the stream, after the hint itself.
  check(
    await page
      .waitForFunction(
        (selector) => document.querySelector(selector)?.textContent.includes('Anzugsdrehmoment M4'),
        ai('searching'),
        {timeout: 5000},
      )
      .then(() => true, () => false),
    'the running research should name what is searched for',
  );
  await page.waitForFunction(
    (selector) => document.querySelector(selector)?.textContent.includes('Neu recherchieren'),
    ai('research-start'),
    {timeout: 30000},
  );
  const searched = await searches();
  const researchBody = searched[0]?.body;
  check(
    searched.length === 1 &&
      searched[0].authorization === 'Bearer harness-token' &&
      searched[0].apiKey === null &&
      researchBody.inputs.length === 1 &&
      researchBody.inputs[0].content === 'Anzugsdrehmoment für Schrauben M4' &&
      researchBody.tools.length === 1 &&
      researchBody.tools[0].type === 'web_search' &&
      researchBody.store === false &&
      researchBody.instructions.includes('Quelle als Markdown-Link') &&
      !JSON.stringify(researchBody).includes('Typst-Kurzreferenz') &&
      !JSON.stringify(researchBody).includes('ausschnitt'),
    `only the search terms should go to the research, with the token, got ${JSON.stringify(searched).slice(0, 400)}`,
  );
  check(sent(await mock()).length === chatBefore, 'researching should send no chat request');
  const researchText = await page.inputValue(ai('research-text'));
  check(
    researchText === 'M4, Festigkeitsklasse 8.8: 2,5 Nm.\n\nQuellen:\n- [Drehmomente für Schrauben](https://example.org/drehmoment)',
    `the result should be Markdown with its sources, got ${JSON.stringify(researchText)}`,
  );
  check(
    (await page.isChecked(ai('research-include'))) &&
      (await page.textContent(`label:has(${ai('research-include')})`)).includes('1 Quelle'),
    'the result should be ticked to go along and name its sources',
  );
  check((await page.textContent(ai('context-tab-web'))).includes('(Ergebnis)'), 'the tab "Web" should say that a result goes along');
  await screenshot('assistent-kontext-web');
  const researchEntry = await page.locator(ai('log-entry')).first().textContent();
  check(
    researchEntry.includes('Recherche') && researchEntry.includes('web_search') && researchEntry.includes('1 Quelle'),
    'the log should list the research',
  );
  // Edited, the result goes along as edited, to the chat of the picked model.
  const editedResearch = `${researchText}\nGeprüft am Datenblatt.`;
  await page.fill(ai('research-text'), editedResearch);
  const shownChat = JSON.parse(await page.textContent(ai('request')));
  check(
    shownChat.messages?.[1]?.content.includes(`<recherche>\n${editedResearch}\n</recherche>`) &&
      shownChat.tools === undefined &&
      shownChat.messages[0].content.includes('<recherche>'),
    `the request should carry the edited result as <recherche>, got ${JSON.stringify(shownChat).slice(0, 300)}`,
  );
  await mock('POST', {
    text: 'Laut Recherche:\n<vorschlag>\nM4: 2,5 Nm #footnote[#link("https://example.org/drehmoment")[Drehmomente]]\n</vorschlag>',
    delay: 15,
  });
  await page.click(ai('send'));
  await page.waitForSelector(ai('apply'), {timeout: 30000});
  check(
    sent(await mock()).length === chatBefore + 1 && stable(sent(await mock()).at(-1).body) === stable(shownChat),
    '"Senden" should send the chat request the dialog showed, with the research',
  );
  check((await searches()).length === 1, '"Senden" should not research again');
  const sourceLinks = await page.$$eval(`${ai('sources')} a`, (links) =>
    links.map((link) => `${link.textContent}|${link.href}|${link.target}|${link.rel}`),
  );
  check(
    sourceLinks.join() === 'Drehmomente für Schrauben|https://example.org/drehmoment|_blank|noopener noreferrer',
    `the answer should list the sources of the research as links, got ${sourceLinks}`,
  );
  check((await page.textContent(ai('note'))).includes('Laut Recherche'), 'the note of the answer should be shown');
  check((await page.textContent(ai('diff'))).includes('M4: 2,5 Nm'), 'the suggestion should be offered like any other');
  await page.click(ai('discard'));
  // Unticked, the result stays out of the request.
  await page.click('[data-action="recherche"]');
  await page.waitForSelector(ai('review'));
  await mock('POST', {text: 'Kurz.', delay: 15});
  await page.click(ai('research-start'));
  await page.waitForSelector(ai('research-include'), {timeout: 30000});
  await page.waitForFunction((selector) => !document.querySelector(selector)?.disabled, ai('research-include'));
  await page.uncheck(ai('research-include'));
  check(!(await shownMessage()).includes('<recherche>'), 'an unticked result should not go along');
  // Images the result names: fetched through the server only on the click,
  // put into bilder/ and their names written into the result; one that cannot
  // be had stays as its address and says why.
  const imageCalls = async () => (await mock()).log.filter((entry) => entry.path === '/mistral/v1/web_image');
  await page.fill(ai('research-query'), 'Schraube M4 Maße');
  await mock('POST', {
    text: 'Schraube M4 [Norm](https://example.org/din)\n\n![Schraube M4](https://example.org/bilder/schraube.png) [Quelle](https://example.org/din)\n![Maßbild](https://example.org/fehlt.png)',
    delay: 5,
  });
  await page.click(ai('research-start'));
  await page.waitForSelector(ai('research-save-images'), {timeout: 30000});
  check(
    (await page.textContent(ai('research-save-images'))).includes('2 Bilder nach bilder/ legen') &&
      (await page.textContent(ai('research-images'))).includes('Nutzungsrechte'),
    'the images of the result should be offered for bilder/, with a note on the rights',
  );
  check((await imageCalls()).length === 0, 'no image should be fetched before the click');
  const uploadsBeforeWeb = await page.evaluate(() => window.__harness.uploads.length);
  await page.click(ai('research-save-images'));
  await page.waitForFunction(
    (selector) =>
      document.querySelectorAll(`${selector} li`).length === 2 &&
      !document.querySelector(`${selector} li[data-state="loading"]`),
    ai('research-image-list'),
    {timeout: 15000},
  );
  const webStored = await page.evaluate((from) => window.__harness.uploads.slice(from), uploadsBeforeWeb);
  const imageText = await page.inputValue(ai('research-text'));
  const imageList = (await page.textContent(ai('research-image-list'))).replace(/\s+/g, ' ');
  const fetchedImages = await imageCalls();
  check(
    webStored.length === 1 && webStored[0].path === '/bilder/Schraube-M4-Maße-1.png' && webStored[0].size > 50,
    `the image should be stored in bilder/, got ${JSON.stringify(webStored)}`,
  );
  check(
    imageText.includes('![Schraube M4](bilder/Schraube-M4-Maße-1.png) [Quelle](https://example.org/din)') &&
      imageText.includes('![Maßbild](https://example.org/fehlt.png)'),
    `the result should name the stored image and keep the address of the other, got ${JSON.stringify(imageText)}`,
  );
  check(
    imageList.includes('Schraube M4: bilder/Schraube-M4-Maße-1.png') &&
      imageList.includes('die Seite antwortet mit Status 404') &&
      (await page.locator(`${ai('research-image-list')} img`).count()) === 1,
    `the list should show the stored image with a thumbnail and why the other failed, got "${imageList}"`,
  );
  check(
    fetchedImages.length === 2 &&
      fetchedImages.every((call) => call.authorization === 'Bearer harness-token') &&
      fetchedImages.map((call) => call.body.url).join() === 'https://example.org/bilder/schraube.png,https://example.org/fehlt.png',
    `each image should be fetched once through the server, with the token, got ${JSON.stringify(fetchedImages).slice(0, 300)}`,
  );
  check(
    (await page.textContent(ai('research-save-images'))).includes('Bild nach bilder/ legen'),
    'the image that failed should be offered again',
  );
  check((await page.locator(ai('log-entry')).first().textContent()).includes('Bild aus dem Internet'), 'the log should list the fetched images');
  check((await shownMessage()).includes('bilder/Schraube-M4-Maße-1.png'), 'the request should carry the result with the stored image');
  await screenshot('assistent-recherche-bilder');
  // "Abbrechen" during the research cuts the connection and drops the partial result; the dialog stays.
  await mock('POST', {text: 'x'.repeat(600), delay: 60});
  await page.click(ai('research-start'));
  await page.waitForSelector(ai('research-abort'));
  await page.waitForTimeout(400);
  await page.click(ai('research-abort'));
  await page.waitForTimeout(400);
  check((await searches()).at(-1).aborted === true, 'aborting the research should cut the connection');
  check(
    (await page.locator(ai('review')).count()) === 1 && (await page.locator(ai('research-text')).count()) === 0,
    'after aborting the dialog should stay, without a result',
  );
  // An answer of Mistral other than success is reported in the dialog.
  await mock('POST', {status: 422, delay: 15});
  await page.click(ai('research-start'));
  await page.waitForFunction(
    (selector) => document.querySelector(selector)?.textContent.includes('Mistral lehnt die Suchanfrage ab (Status 422)'),
    ai('draft-error'),
    {timeout: 15000},
  );
  await page.click(ai('cancel'));
  await mock('POST', {status: 0, text: 'Antwort.'});
  await page.fill(ai('prompt'), '');

  // A12h. Screenshots and formatting wishes as context. A screenshot is
  // pasted (Ctrl+V anywhere in the dialog), dropped or taken of the screen;
  // it stays in the browser and goes along ticked with "Senden", after its
  // name, as content or as model for the formatting. "Nach bilder/ legen"
  // stores it at once. Formatting wishes go along like the instruction.
  await review('korrigieren');
  const tabNames = await page.$$eval(`${ai('context-sources')} [role="tab"]`, (tabs) => tabs.map((tab) => tab.dataset.ai).join());
  check(
    tabNames === 'context-tab-file,context-tab-web,context-tab-shot,context-tab-format',
    'the context should offer the tabs "Datei", "Web", "Screenshot" and "Formatierung"',
  );
  await page.click(ai('context-tab-shot'));
  check(
    (await page.isVisible(ai('shot-drop'))) && !(await page.isVisible(ai('add-file'))) && (await page.locator(ai('shot')).count()) === 0,
    'the tab "Screenshot" should show the place to paste, without screenshots yet',
  );
  /** Puts a PNG of the given size and colour into a DataTransfer, with text if asked. */
  const transfer = (width, height, colour, text) =>
    page.evaluateHandle(
      async ([width, height, colour, text]) => {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d');
        context.fillStyle = colour;
        context.fillRect(0, 0, width, height);
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
        const data = new DataTransfer();
        data.items.add(new File([blob], 'image.png', {type: 'image/png'}));
        if (text) data.setData('text/plain', text);
        return data;
      },
      [width, height, colour, text],
    );
  const paste = async (selector, data) =>
    page.evaluate(
      ([selector, data]) =>
        document.querySelector(selector).dispatchEvent(new ClipboardEvent('paste', {clipboardData: data, bubbles: true, cancelable: true})),
      [selector, data],
    );
  const shotsSettled = (count) =>
    page.waitForFunction(
      ([selector, count]) => {
        const shots = document.querySelectorAll(selector);
        return shots.length === count && [...shots].every((shot) => !shot.textContent.includes('wird gelesen'));
      },
      [ai('shot'), count],
      {timeout: 10000},
    );
  // Ctrl+V on the instruction (no text in the clipboard): the image becomes a screenshot.
  await page.click(ai('context-tab-format'));
  await paste(ai('instruction'), await transfer(640, 400, '#3366cc'));
  await shotsSettled(1);
  check(
    (await page.getAttribute(ai('context-tab-shot'), 'aria-selected')) === 'true' &&
      (await page.textContent(ai('context-tab-shot'))).includes('(1)') &&
      (await page.textContent(ai('shot'))).includes('Screenshot 1') &&
      (await page.textContent(ai('shot'))).includes('640 × 400 Pixel') &&
      (await page.isChecked(`${ai('shot')} input[type="checkbox"]`)),
    `a pasted image should become "Screenshot 1", ticked, and show its tab, got "${(await page.textContent(ai('shot'))).replace(/\s+/g, ' ')}"`,
  );
  // Pasted into a text field together with text (as from Word), it stays text.
  const instructionBefore = await page.inputValue(ai('instruction'));
  await paste(ai('instruction'), await transfer(20, 20, '#000000', 'Text aus Word'));
  await page.waitForTimeout(200);
  check((await page.locator(ai('shot')).count()) === 1, 'text with an image pasted into a text field should not become a screenshot');
  await page.fill(ai('instruction'), instructionBefore);
  // Dropped onto the place to paste.
  await page.evaluate(
    ([selector, data]) => document.querySelector(selector).dispatchEvent(new DragEvent('drop', {dataTransfer: data, bubbles: true, cancelable: true})),
    [ai('shot-drop'), await transfer(300, 200, '#cc3333')],
  );
  await shotsSettled(2);
  await page.locator(ai('shot-use')).nth(1).selectOption('vorbild');
  let shotChat = JSON.parse(await page.textContent(ai('request')));
  let chunks = shotChat.messages[1].content;
  const textOf = (content) => (typeof content === 'string' ? content : content.find((chunk, index) => index === content.length - 1).text);
  check(
    Array.isArray(chunks) &&
      chunks[0].type === 'text' && chunks[0].text === 'Screenshot 1:' &&
      chunks[1].type === 'image_url' && chunks[1].image_url.startsWith('data:image/png;base64,') &&
      chunks[2].text === 'Screenshot 2:' && chunks[3].type === 'image_url' &&
      textOf(chunks).includes('Mitgesendete Screenshots') &&
      textOf(chunks).includes('- Screenshot 1: zeigt Inhalt, der übernommen werden soll') &&
      textOf(chunks).includes('- Screenshot 2: Vorbild für die Formatierung'),
    `each screenshot should go along after its name, with what it is for, got ${JSON.stringify(chunks).slice(0, 500)}`,
  );
  check(shotChat.messages[0].content.includes('Vorbild für die Formatierung'), 'the system prompt should say how to use a model for the formatting');
  check((await page.textContent(ai('hints'))).includes('2 Screenshots gehen mit'), 'the hints should name the screenshots that go along');
  // Taken of the screen: the browser asks which; one picture is taken and the capture ends.
  check((await page.locator(ai('shot-capture')).count()) === 1, 'the dialog should offer to take a picture of the screen');
  await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 800;
    canvas.height = 600;
    const context = canvas.getContext('2d');
    const paint = () => {
      context.fillStyle = '#33aa55';
      context.fillRect(0, 0, 800, 600);
    };
    paint();
    window.__captureTimer = setInterval(paint, 50);
    navigator.mediaDevices.getDisplayMedia = async () => {
      const stream = canvas.captureStream(20);
      window.__captureStream = stream;
      return stream;
    };
  });
  await page.click(ai('shot-capture'));
  await shotsSettled(3);
  check(
    (await page.locator(ai('shot')).nth(2).textContent()).includes('800 × 600 Pixel') &&
      (await page.evaluate(() => window.__captureStream.getTracks().every((track) => track.readyState === 'ended'))),
    `a picture of the screen should become a screenshot and the capture should end, got "${(await page.locator(ai('shot')).nth(2).textContent()).replace(/\s+/g, ' ')}"`,
  );
  await page.evaluate(() => clearInterval(window.__captureTimer));
  await page.locator(ai('shot-remove')).nth(2).click();
  check((await page.locator(ai('shot')).count()) === 2, '"Entfernen" should take the screenshot out');
  // Stored in bilder/ at once; the request names it there.
  const uploadsBeforeShot = await page.evaluate(() => window.__harness.uploads.length);
  await page.locator(ai('shot-save')).first().click();
  await page.waitForSelector(ai('shot-stored'), {timeout: 10000});
  const shotStored = await page.evaluate((from) => window.__harness.uploads.slice(from), uploadsBeforeShot);
  check(
    shotStored.length === 1 && shotStored[0].path === '/bilder/screenshot-1.png' && shotStored[0].size > 100 &&
      (await page.textContent(ai('shot-stored'))).includes('bilder/screenshot-1.png'),
    `"Nach bilder/ legen" should store the screenshot, got ${JSON.stringify(shotStored)}`,
  );
  check(
    textOf(JSON.parse(await page.textContent(ai('request'))).messages[1].content).includes('- Screenshot 1: zeigt Inhalt, der übernommen werden soll; liegt als bilder/screenshot-1.png im Space'),
    'the request should say where the stored screenshot lies',
  );
  // Unticked, a screenshot stays out.
  await page.locator(`${ai('shot')} input[type="checkbox"]`).nth(1).uncheck();
  chunks = JSON.parse(await page.textContent(ai('request'))).messages[1].content;
  check(
    chunks.filter((chunk) => chunk.type === 'image_url').length === 1 && !textOf(chunks).includes('Screenshot 2'),
    'an unticked screenshot should not go along',
  );
  await screenshot('assistent-kontext-screenshot');
  // Formatting wishes: the buttons add a line or take it out again; the text stays editable.
  await page.click(ai('context-tab-format'));
  await page.click(`${ai('format')} [data-wish="tabelle"]`);
  await page.click(`${ai('format')} [data-wish="schritte"]`);
  check(
    (await page.inputValue(ai('formatting'))) ===
      'Vergleichbare Angaben als Tabelle mit Kopfzeile.\nHandlungen als nummerierte Schritte, je Schritt eine Handlung.' &&
      (await page.getAttribute(`${ai('format')} [data-wish="tabelle"]`, 'aria-pressed')) === 'true' &&
      (await page.textContent(ai('context-tab-format'))).includes('(Wünsche)'),
    `the wishes should be added as lines, got ${JSON.stringify(await page.inputValue(ai('formatting')))}`,
  );
  await page.click(`${ai('format')} [data-wish="tabelle"]`);
  await page.fill(ai('formatting'), `${await page.inputValue(ai('formatting'))}\nWarnhinweise als Kasten.`);
  check(
    (await page.inputValue(ai('formatting'))) === 'Handlungen als nummerierte Schritte, je Schritt eine Handlung.\nWarnhinweise als Kasten.' &&
      (await page.getAttribute(`${ai('format')} [data-wish="tabelle"]`, 'aria-pressed')) === 'false',
    'a second click should take the wish out, and own text should stay',
  );
  shotChat = JSON.parse(await page.textContent(ai('request')));
  check(
    textOf(shotChat.messages[1].content).includes(
      'Formatierungswünsche:\nHandlungen als nummerierte Schritte, je Schritt eine Handlung.\nWarnhinweise als Kasten.',
    ),
    'the request should carry the formatting wishes',
  );
  await screenshot('assistent-kontext-formatierung');
  const chatBeforeShots = sent(await mock()).length;
  await mock('POST', {text: '<vorschlag>\nText\n</vorschlag>', delay: 15});
  await page.click(ai('send'));
  await page.waitForSelector(ai('apply'), {timeout: 30000});
  /** The body as the dialog shows it: the data of images shortened. */
  const shownBody = (body) =>
    JSON.parse(
      JSON.stringify(body, (_key, value) => {
        const dataUrl = typeof value === 'string' ? /^(data:[^;,]+;base64,)(.{200,})$/s.exec(value) : null;
        return dataUrl ? `${dataUrl[1]}(Dateidaten, ${dataUrl[2].length} Zeichen Base64)` : value;
      }),
    );
  state = await mock();
  check(
    sent(state).length === chatBeforeShots + 1 && stable(shownBody(sent(state).at(-1).body)) === stable(shotChat),
    '"Senden" should send the request the dialog showed, with screenshot and wishes',
  );
  await page.click(ai('discard'));
  await review('korrigieren');
  check(
    (await page.inputValue(ai('formatting'))) === '' && (await page.locator(ai('shot')).count()) === 0,
    'a new dialog should start without screenshots and wishes',
  );
  await page.click(ai('cancel'));
  await mock('POST', {status: 0, text: 'Antwort.'});

  // A13. The log lists every request of the session with its exact text.
  state = await mock();
  const posts = state.log.filter((entry) => entry.method === 'POST').length;
  const entries = await page.$$eval(ai('log-entry'), (items) => items.map((item) => item.textContent));
  check(entries.length === posts, `the log should list every request: ${entries.length} entries, ${posts} requests`);
  check(
    entries.some((entry) => entry.includes('Bitte förmlich.') && entry.includes('max@example.org')),
    'the log should show the sent text',
  );
  check(entries.some((entry) => entry.includes('abgebrochen')), 'the log should mark the aborted request');

  const errors = await page.evaluate(() => window.__harness.errors);
  check(errors.length === 0, `assistant page errors: ${errors.join(' | ')}`);

  // A14. Loaded again, the editor asks the server once again; the place line
  // names the model the server reports. The log does not outlive the session.
  await mock('DELETE');
  await mock('POST', {model: 'mistral-medium-latest', maxTokens: 4096});
  await openEditor('?aiUrl=/llm');
  await page.click('button[aria-label="Assistent"]');
  await page.waitForTimeout(300);
  state = await mock();
  check(
    state.log.map((entry) => `${entry.method} ${entry.path}`).join() === 'GET /mistral/v1/services',
    `loading the editor again should ask once what is offered, got ${JSON.stringify(state.log).slice(0, 300)}`,
  );
  check(
    (await page.textContent(ai('place'))).includes('Modell: mistral-medium-latest'),
    'the place line should name the model the server reports',
  );
  await page.click('.cm-content');
  await page.click('[data-action="korrigieren"]');
  await page.waitForSelector(ai('review'));
  check(
    (await page.textContent(ai('size'))).replace(/\s+/g, ' ').includes('Der Server begrenzt die Antwort auf 4.096 Tokens.'),
    `a limit of the server should be named in the dialog, got "${(await page.textContent(ai('size'))).replace(/\s+/g, ' ')}"`,
  );
  await page.click(ai('cancel'));
  check((await page.locator(ai('log-entry')).count()) === 0, 'the log should not outlive the session');

  // A14a. Without `ocr` in the services there is no "Text auslesen" and a
  // PDF stays an attachment; without `web_search` there is neither the switch
  // nor the research action. Without a name of the model the place line does
  // without it.
  await mock('POST', {services: ['chat'], model: ''});
  await openEditor('?aiUrl=/llm');
  await page.click('button[aria-label="Assistent"]');
  const placeWithoutModel = await page.textContent(ai('place'));
  check(
    placeWithoutModel.includes('Mistral (EU)') && !placeWithoutModel.includes('Modell'),
    `without a name of the model the place line should not name one, got "${placeWithoutModel}"`,
  );
  await page.evaluate(() => {
    window.__files.set('/alt/kurzanleitung.pdf', new TextEncoder().encode('%PDF-1.4 kurz').buffer);
    window.__pick = '/alt/kurzanleitung.pdf';
  });
  await page.click('.cm-content');
  await page.click('[data-action="datei-umwandeln"]');
  await page.waitForFunction((selector) => document.querySelector(selector)?.textContent.includes('1 PDF'), ai('size'));
  check((await page.locator(ai('read-file')).count()) === 0, 'without the document service "Text auslesen" should not be offered');
  const hintsWithoutOcr = await page.textContent(ai('hints'));
  check(
    hintsWithoutOcr.includes('PDF-Dateien') && !hintsWithoutOcr.includes('Text auslesen'),
    `without the document service the hint on PDFs should not name it, got "${hintsWithoutOcr}"`,
  );
  check(
    (await page.locator('[data-action="recherche"]').count()) === 0 && (await page.locator(ai('research')).count()) === 0,
    'without web search neither the research in the dialog nor the research action should be offered',
  );
  await page.click(ai('cancel'));

  // A15. A server that offers no chat: no assistant.
  await mock('POST', {services: ['ocr', 'web_search']});
  await openEditor('?aiUrl=/llm');
  await page.waitForTimeout(500);
  check(
    (await page.locator('button[aria-label="Assistent"]').count()) === 0,
    'without chat in the services there should be no assistant',
  );

  // A16. "Neu aus Vorlage" fills the new document from a file: the dialog
  // offers to pick one (OpenCloud's file dialog), and after "Anlegen" the new
  // document is open with the assistant's review dialog for "Datei in dieses
  // Dokument übertragen", the whole document as excerpt and the file attached,
  // without a second file dialog. Nothing is sent before "Senden"; the
  // suggestion replaces the document. Checked both ways a wrapper brings the
  // editor to the new document: the editor stays (resource and content are
  // swapped), or it is mounted anew as OpenCloud's AppWrapper does it.
  const TRANSFER = 'Übertrage den Inhalt der mitgesendeten Datei in dieses Dokument.';
  const FILLED = [
    '#import "/vorlagen/arbeitsanweisung.typ": *',
    '',
    '#show: anweisung.with(',
    '  art: "Arbeitsanweisung",',
    '  nummer: "AA-042",',
    '  titel: "Deckel montieren",',
    ')',
    '',
    '= Montage',
    '',
    '#schritt[Deckel aufsetzen][Deckel *fest* aufsetzen.]',
  ].join('\n');
  const fileRow = '.new-dialog-file';
  const pickButton = `${fileRow} button:has-text("Datei wählen")`;
  const newPath = '/aa-042-deckel-montieren/aa-042-deckel-montieren.typ';
  for (const wrapper of ['', '&wrapper=remount']) {
    const how = wrapper ? 'editor mounted anew' : 'editor kept';
    await mock('DELETE');
    await openEditor(`?aiUrl=/llm${wrapper}`);
    await page.waitForSelector('button[aria-label="Assistent"]', {timeout: 10000});
    // A panel that is open already belongs to the document that is left.
    if (!wrapper) await page.click('button[aria-label="Assistent"]');
    await page.evaluate(() => window.__files.set('/alt/anleitung.md', '# Montage\n\n1. Deckel **fest** aufsetzen.\n'));
    await page.click('button:has-text("Neu aus Vorlage")');
    await page.waitForSelector(fileRow);
    const rowText = (await page.textContent(fileRow)).replace(/\s+/g, ' ');
    check(
      rowText.includes('Inhalt aus vorhandener Datei übernehmen (KI)') &&
        rowText.includes('Nach dem Anlegen öffnet sich der Assistent mit der Anfrage zum Prüfen. Gesendet wird erst mit „Senden“.'),
      `with the assistant the dialog should offer to take the content from a file (${how}), got "${rowText}"`,
    );
    // The file dialog closed without a choice, a choice, "Entfernen", a choice again.
    await page.click(pickButton);
    check(
      (await picks()) === 1 && (await page.locator('.new-dialog-file-name').count()) === 0,
      'closing the file dialog should pick nothing',
    );
    check(
      (await page.evaluate(() => window.__harness.picks[0])).includes('docx') &&
        (await page.evaluate(() => window.__harness.picks[0])).includes('pdf'),
      'the file dialog should offer the file types the assistant reads',
    );
    await page.evaluate(() => (window.__pick = '/alt/anleitung.md'));
    await page.click(pickButton);
    check((await page.textContent('.new-dialog-file-name')) === 'anleitung.md', 'the picked file should be named in the dialog');
    await page.click(`${fileRow} button:has-text("Entfernen")`);
    check(
      (await page.locator('.new-dialog-file-name').count()) === 0 && (await page.locator(pickButton).count()) === 1,
      '"Entfernen" should clear the picked file',
    );
    await page.click(pickButton);
    await page.fill('.new-dialog input[name="nummer"]', 'AA-042');
    await page.fill('.new-dialog input[name="titel"]', 'Deckel montieren');
    await screenshot('neu-aus-vorlage-datei');
    await page.click('.new-dialog button:has-text("Anlegen")');
    await page.waitForFunction((path) => window.__harness.wikiNav.at(-1)?.to === path, newPath, {timeout: 10000});
    await page.waitForSelector(ai('review'), {timeout: 30000});
    await page.waitForSelector(ai('file-text'), {timeout: 10000});
    check((await page.locator('.new-dialog').count()) === 0, `the dialog should close after "Anlegen" (${how})`);
    check(
      (await page.locator('.editor-pane').isVisible()) && (await page.locator('.ai-panel').isVisible()),
      `the new document should be open for writing with the assistant panel (${how})`,
    );
    const created = await page.evaluate((path) => new TextDecoder().decode(window.__files.get(path)), newPath);
    check(
      created.includes('#import "/vorlagen/arbeitsanweisung.typ": *') && created.includes('nummer: "AA-042"') && (await docText()) === created,
      `the editor should show the new document (${how})`,
    );
    const transfer = await page.inputValue(ai('instruction'));
    check(
      transfer.startsWith(TRANSFER) && transfer === (await page.getAttribute('[data-action="datei-uebertragen"]', 'title')),
      `the review dialog should carry the instruction of "Datei in dieses Dokument übertragen" (${how}), got "${transfer}"`,
    );
    check(
      (await page.isChecked(`${ai('review')} input[type="radio"][value="document"]`)) && (await page.inputValue(ai('excerpt'))) === created,
      `the excerpt should be the whole new document (${how})`,
    );
    check(
      (await page.locator(ai('file')).count()) === 1 &&
        (await page.textContent(ai('file'))).includes('/alt/anleitung.md') &&
        (await page.isChecked(`${ai('file')} input`)) &&
        (await page.inputValue(ai('file-text'))).startsWith('# Montage'),
      `the picked file should be attached and read (${how})`,
    );
    check((await picks()) === 3, `the file dialog should not open again after "Anlegen" (${how}), opened ${await picks()} times`);
    await page.waitForTimeout(300);
    state = await mock();
    check(
      state.log.every((entry) => entry.method === 'GET' && entry.path === '/mistral/v1/services'),
      `nothing should be sent before "Senden" (${how}), got ${state.log.map((entry) => `${entry.method} ${entry.path}`)}`,
    );
    const shownTransfer = JSON.parse(await page.textContent(ai('request'))).messages[1].content;
    await mock('POST', {text: `Übertragen.\n<vorschlag>\n${FILLED}\n</vorschlag>`});
    await page.click(ai('send'));
    await page.waitForSelector(ai('apply'), {timeout: 30000});
    const transferred = sent(await mock());
    check(
      transferred.length === 1 &&
        transferred[0].body.messages[1].content === shownTransfer &&
        shownTransfer.startsWith(TRANSFER) &&
        shownTransfer.includes(`Das ganze Dokument:\n<ausschnitt>\n${created}\n</ausschnitt>`) &&
        shownTransfer.includes('<datei name="anleitung.md">\n# Montage'),
      `"Senden" should send the one request the dialog showed, with document and file (${how})`,
    );
    await page.waitForSelector(`${ai('apply')}:enabled`, {timeout: 30000});
    check(
      (await page.locator(ai('compile-warning')).count()) === 0,
      `the suggestion should compile in place of the new document (${how}): ${await page.locator(ai('compile-warning')).allTextContents()}`,
    );
    check((await docText()) === created, `without "Übernehmen" the new document should be unchanged (${how})`);
    await page.click(ai('apply'));
    check((await docText()) === FILLED, `taking over should replace the whole document (${how}), got "${(await docText()).slice(0, 200)}"`);
    await page.click('button[title="Rückgängig"]');
    check((await docText()) === created, `one undo should bring the document from the template back (${how})`);
    const transferErrors = await page.evaluate(() => window.__harness.errors);
    check(transferErrors.length === 0, `page errors after "Neu aus Vorlage" with a file (${how}): ${transferErrors.join(' | ')}`);
  }
  // The same action from the panel: it starts with the file dialog and takes
  // the whole document, whatever is selected (here the first line).
  await page.click('.cm-content');
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('Shift+End');
  await page.click('[data-action="datei-uebertragen"]');
  await page.waitForSelector(ai('file-text'));
  const wholeDocument = await page.inputValue(ai('excerpt'));
  check(
    (await picks()) === 4 &&
      (await page.isEnabled(`${ai('review')} input[type="radio"][value="selection"]`)) &&
      (await page.isChecked(`${ai('review')} input[type="radio"][value="document"]`)) &&
      wholeDocument.startsWith('// Arbeitsanweisung: Deckel montieren') &&
      wholeDocument.includes('= Arbeitsschritte'),
    `the quick action should start with the file dialog and the whole document, got "${wholeDocument.slice(0, 80)}"`,
  );
  await page.click(ai('cancel'));
  check(
    (await page.$$eval('[data-action]', (buttons) => buttons.map((button) => button.dataset.action)).then((ids) => ids[ids.indexOf('datei-umwandeln') + 1])) ===
      'datei-uebertragen',
    'the quick action should follow "Datei nach Typst umwandeln"',
  );

  // A17. A server that lists models to pick: the panel offers them, the
  // server's first is the default, the request names the picked one (in
  // chat and web search alike), and the choice is remembered in the browser.
  await mock('DELETE');
  await mock('POST', {
    model: 'zai-glm-5-4',
    models: [
      {id: 'zai-glm-5-4', effort: 'max'},
      {id: 'mistral-large-latest', effort: 'high'},
    ],
  });
  await page.evaluate(() => window.localStorage.removeItem('typst-editor.aiModel'));
  await openEditor('?aiUrl=/llm');
  await page.click('button[aria-label="Assistent"]');
  await page.waitForSelector('.ai-panel');
  const offeredModels = await page.$$eval(`${ai('model')} option`, (options) => options.map((option) => option.textContent.trim()));
  check(
    offeredModels.join(' | ') === 'zai-glm-5-4 (Denkaufwand max) | mistral-large-latest (Denkaufwand high)',
    `the panel should offer the models of the server, got ${offeredModels.join(' | ')}`,
  );
  check(
    (await page.inputValue(ai('model'))) === 'zai-glm-5-4' &&
      (await page.textContent(ai('place'))).includes('Modell: zai-glm-5-4 (Denkaufwand max)'),
    `the first model should be the default and named in the place line, got "${await page.textContent(ai('place'))}"`,
  );
  await screenshot('assistent-modellauswahl');
  await page.fill(ai('prompt'), '');
  await review('korrigieren');
  check(JSON.parse(await page.textContent(ai('request'))).model === 'zai-glm-5-4', 'the request should name the default model');
  await page.click(ai('cancel'));
  await page.selectOption(ai('model'), 'mistral-large-latest');
  check(
    (await page.textContent(ai('place'))).includes('Modell: mistral-large-latest (Denkaufwand high)'),
    'the place line should follow the choice',
  );
  await review('korrigieren');
  check(
    (await page.textContent(ai('review-place'))).includes('mistral-large-latest') &&
      JSON.parse(await page.textContent(ai('request'))).model === 'mistral-large-latest',
    'the dialog and the request should name the picked model',
  );
  await mock('POST', {text: 'Gern.\n<vorschlag>\nKorrigiert.\n</vorschlag>'});
  await page.click(ai('send'));
  await page.waitForSelector(ai('apply'), {timeout: 30000});
  check(sent(await mock()).at(-1)?.body.model === 'mistral-large-latest', 'the picked model should go to the server');
  await page.click(ai('discard'));
  // The research is no matter of the picked model: the server's search model
  // researches; its result goes along to the picked model.
  await page.fill(ai('prompt'), 'Anzugsdrehmoment für Schrauben M4');
  await page.click('.cm-content');
  await page.keyboard.press('Control+End');
  await page.click('[data-action="recherche"]');
  await page.waitForSelector(ai('review'));
  await mock('POST', {text: 'M4: 2,5 Nm.'});
  await page.click(ai('research-start'));
  await page.waitForSelector(ai('research-include'), {timeout: 30000});
  await page.waitForFunction((selector) => !document.querySelector(selector)?.disabled, ai('research-include'));
  const lastResearch = (await mock()).log.filter((entry) => entry.path === '/mistral/v1/conversations').at(-1);
  const pickedChat = JSON.parse(await page.textContent(ai('request')));
  check(
    lastResearch?.body.model === 'mistral' &&
      pickedChat.model === 'mistral-large-latest' &&
      pickedChat.messages[1].content.includes('<recherche>'),
    'the research should leave the model to the server, the chat with its result should name the picked model',
  );
  await page.click(ai('cancel'));
  // Loaded again, the choice is still there; a model the server no longer
  // lists falls back to its default, and the search model is named at the research.
  await openEditor('?aiUrl=/llm');
  await page.click('button[aria-label="Assistent"]');
  await page.waitForSelector('.ai-panel');
  check((await page.inputValue(ai('model'))) === 'mistral-large-latest', 'the choice of model should be remembered');
  await mock('POST', {
    models: [
      {id: 'zai-glm-5-4', effort: 'max'},
      {id: 'deepseek-v4-1-flash-1017', effort: ''},
    ],
    searchModel: 'mistral-large-latest',
  });
  await openEditor('?aiUrl=/llm');
  await page.click('button[aria-label="Assistent"]');
  await page.waitForSelector('.ai-panel');
  check(
    (await page.inputValue(ai('model'))) === 'zai-glm-5-4' &&
      (await page.$$eval(`${ai('model')} option`, (options) => options.map((option) => option.textContent.trim()))).includes(
        'deepseek-v4-1-flash-1017',
      ),
    'a remembered model the server no longer lists should give way to the default; a model without effort is named plainly',
  );
  await page.fill(ai('prompt'), 'Anzugsdrehmoment für Schrauben M4');
  await page.click('.cm-content');
  await page.keyboard.press('Control+End');
  await page.click('[data-action="recherche"]');
  await page.waitForSelector(ai('review'));
  check(
    (await page.textContent(ai('review-place'))).includes('Modell: zai-glm-5-4') &&
      (await page.textContent(ai('research'))).includes('Recherche: Mistral (EU)') &&
      (await page.textContent(ai('research'))).includes('Modell: mistral-large-latest'),
    `the dialog should name the picked model, the research the search model, got "${await page.textContent(ai('review-place'))}"`,
  );
  await screenshot('assistent-recherche');
  await page.click(ai('cancel'));
  const modelErrors = await page.evaluate(() => window.__harness.errors);
  check(modelErrors.length === 0, `page errors with a choice of model: ${modelErrors.join(' | ')}`);

  // A17a. A server with a search of its own (issue #48, service `search`):
  // "Recherchieren" asks `POST /v1/search` for hits, without a model and
  // without Mistral's conversations API, although `web_search` is offered
  // too. The hits come into the dialog as Markdown, each with title and
  // address as its source, and go along with "Senden" as <recherche>. (The
  // older server without `search` is A12g, a server without any search A14a.)
  const ownSearches = async () => (await mock()).log.filter((entry) => entry.path === '/mistral/v1/search');
  const conversations = async () => (await mock()).log.filter((entry) => entry.path === '/mistral/v1/conversations');
  const openResearch = async (terms) => {
    await page.fill(ai('prompt'), terms);
    await page.click('.cm-content');
    await page.keyboard.press('Control+End');
    await page.click('[data-action="recherche"]');
    await page.waitForSelector(ai('review'));
  };
  const draftError = (text) =>
    page.waitForFunction(([selector, part]) => document.querySelector(selector)?.textContent.includes(part), [ai('draft-error'), text], {
      timeout: 15000,
    });
  await mock('DELETE');
  await mock('POST', {services: ['chat', 'ocr', 'web_search', 'web_images', 'search'], searchModel: 'mistral-large-latest', searchDelay: 500});
  await openEditor('?aiUrl=/llm');
  await page.click('button[aria-label="Assistent"]');
  await page.waitForSelector('.ai-panel');
  await openResearch('Anzugsdrehmoment für Schrauben M4');
  const ownPlace = (await page.textContent(ai('research'))).replace(/\s+/g, ' ');
  check(
    (await page.inputValue(ai('research-query'))) === 'Anzugsdrehmoment für Schrauben M4' &&
      ownPlace.includes('Recherche: Suche des Servers, ohne Modell.') &&
      ownPlace.includes('sendet die Suchanfrage an die Suche des Servers') &&
      !ownPlace.includes('mistral-large-latest') &&
      !ownPlace.includes('berechnet Mistral'),
    `with a search of the server the dialog should say where the search terms go, got "${ownPlace}"`,
  );
  check((await ownSearches()).length === 0, 'nothing should be searched before "Recherchieren"');
  const chatBeforeOwn = sent(await mock()).length;
  await page.click(ai('research-start'));
  await page.waitForSelector(ai('searching'), {timeout: 10000});
  check(
    (await page.textContent(ai('searching'))).includes('Sucht im Internet: Anzugsdrehmoment für Schrauben M4'),
    'the running search should name the search terms',
  );
  await page.waitForSelector(ai('research-include'), {timeout: 30000});
  const ownSearched = await ownSearches();
  check(
    ownSearched.length === 1 &&
      ownSearched[0].authorization === 'Bearer harness-token' &&
      ownSearched[0].apiKey === null &&
      stable(ownSearched[0].body) === stable({query: 'Anzugsdrehmoment für Schrauben M4'}),
    `only the search terms should go to the search of the server, with the token, got ${JSON.stringify(ownSearched).slice(0, 400)}`,
  );
  check(
    (await conversations()).length === 0 && sent(await mock()).length === chatBeforeOwn,
    'with a search of the server neither the conversations API nor a chat request should be used for the research',
  );
  const hitsText = await page.inputValue(ai('research-text'));
  check(
    hitsText ===
      '- [Drehmomente für Schrauben](https://example.org/drehmoment): M4, Festigkeitsklasse 8.8: 2,5 Nm.\n' +
        '- [Schrauben Tabelle](https://example.com/tabelle?m=4): Anzugsmomente nach Norm.',
    `the hits should come as Markdown, each with title and address, got ${JSON.stringify(hitsText)}`,
  );
  check(
    (await page.isChecked(ai('research-include'))) &&
      (await page.textContent(`label:has(${ai('research-include')})`)).includes('2 Quellen') &&
      (await page.locator(ai('research-save-images')).count()) === 0,
    'the hits should be ticked to go along, with their number; no images are offered for them',
  );
  const ownEntry = await page.locator(ai('log-entry')).first().textContent();
  check(
    ownEntry.includes('Recherche') && ownEntry.includes('"query": "Anzugsdrehmoment für Schrauben M4"') && ownEntry.includes('2 Quellen'),
    `the log should list the search with exactly what was sent, got "${ownEntry}"`,
  );
  const ownChat = JSON.parse(await page.textContent(ai('request')));
  check(
    ownChat.messages?.[1]?.content.includes(`<recherche>\n${hitsText}\n</recherche>`),
    `the request should carry the hits as <recherche>, got ${JSON.stringify(ownChat).slice(0, 300)}`,
  );
  await mock('POST', {
    text: 'Laut Recherche:\n<vorschlag>\nM4: 2,5 Nm #footnote[#link("https://example.org/drehmoment")[Drehmomente]]\n</vorschlag>',
    delay: 15,
  });
  await page.click(ai('send'));
  await page.waitForSelector(ai('apply'), {timeout: 30000});
  check(
    sent(await mock()).length === chatBeforeOwn + 1 && stable(sent(await mock()).at(-1).body) === stable(ownChat),
    '"Senden" should send the chat request the dialog showed, with the hits',
  );
  check((await ownSearches()).length === 1, '"Senden" should not search again');
  const ownLinks = await page.$$eval(`${ai('sources')} a`, (links) =>
    links.map((link) => `${link.textContent}|${link.href}|${link.target}|${link.rel}`),
  );
  check(
    ownLinks.join() ===
      'Drehmomente für Schrauben|https://example.org/drehmoment|_blank|noopener noreferrer,' +
        'Schrauben Tabelle|https://example.com/tabelle?m=4|_blank|noopener noreferrer',
    `the answer should list the hits as links, got ${ownLinks}`,
  );
  check((await page.textContent(ai('note'))).includes('Laut Recherche'), 'the answer to the request with the hits should be shown');
  await screenshot('assistent-recherche-eigene-suche');
  await page.click(ai('discard'));
  // "Abbrechen" next to the search cuts the connection and drops it; the dialog stays.
  await mock('POST', {searchDelay: 5000});
  await openResearch('Anzugsdrehmoment für Schrauben M4');
  await page.click(ai('research-start'));
  await page.waitForSelector(ai('research-abort'));
  await page.waitForTimeout(300);
  await page.click(ai('research-abort'));
  await page.waitForTimeout(400);
  check((await ownSearches()).at(-1).aborted === true, 'aborting the search should cut the connection');
  check(
    (await page.locator(ai('review')).count()) === 1 &&
      (await page.locator(ai('research-text')).count()) === 0 &&
      (await page.locator(ai('searching')).count()) === 0 &&
      (await page.locator(ai('log-entry')).first().textContent()).includes('abgebrochen'),
    'after aborting the dialog should stay, without a result, the log naming the abort',
  );
  // "Abbrechen" of the dialog ends a running search as well.
  await page.click(ai('research-start'));
  await page.waitForSelector(ai('research-abort'));
  await page.waitForTimeout(300);
  await page.click(ai('cancel'));
  await page.waitForTimeout(400);
  check(
    (await ownSearches()).length === 3 && (await ownSearches()).at(-1).aborted === true && (await page.locator(ai('review')).count()) === 0,
    'closing the dialog should end a running search',
  );
  // What the search refuses is reported in the dialog, in words of the search, not of Mistral.
  await mock('POST', {searchDelay: 10, searchStatus: 429});
  await openResearch('Anzugsdrehmoment für Schrauben M4');
  await page.click(ai('research-start'));
  await draftError('Das Anfragelimit ist erreicht. Bitte in 30 Sekunden noch einmal versuchen.');
  await mock('POST', {searchStatus: 502});
  await page.click(ai('research-start'));
  await draftError('Die Suche des Servers ist gerade nicht erreichbar (Status 502)');
  await mock('POST', {searchStatus: 504});
  await page.click(ai('research-start'));
  await draftError('Die Suche des Servers hat zu lange gebraucht');
  check((await page.locator(ai('research-text')).count()) === 0, 'a failed search should leave no result');
  // Search terms the server would refuse as too long are not sent.
  await mock('POST', {searchStatus: 0});
  const ownBeforeLong = (await ownSearches()).length;
  await page.fill(ai('research-query'), 'x'.repeat(401));
  await page.click(ai('research-start'));
  await draftError('Die Suchanfrage ist zu lang (401 Zeichen, höchstens 400)');
  check((await ownSearches()).length === ownBeforeLong, 'search terms that are too long should not be sent');
  // No hits: said so, nothing to send along.
  await mock('POST', {searchResults: []});
  await page.fill(ai('research-query'), 'Anzugsdrehmoment M4');
  await page.click(ai('research-start'));
  await draftError('Die Suche hat keine Treffer geliefert');
  check(
    (await page.locator(ai('research-text')).count()) === 0 && !(await page.textContent(ai('request'))).includes('<recherche>\n'),
    'a search without hits should leave no result and nothing in the request',
  );
  await page.click(ai('cancel'));
  check((await conversations()).length === 0, 'with a search of the server the conversations API should never be asked');
  // A server with its own search only (Mistral's web search switched off) offers the research too.
  await mock('DELETE');
  await mock('POST', {services: ['chat', 'search']});
  await openEditor('?aiUrl=/llm');
  await page.click('button[aria-label="Assistent"]');
  await page.waitForSelector('.ai-panel');
  await openResearch('Anzugsdrehmoment M4');
  await page.click(ai('research-start'));
  await page.waitForSelector(ai('research-include'), {timeout: 30000});
  check(
    (await ownSearches()).length === 1 && (await page.inputValue(ai('research-text'))).includes('https://example.org/drehmoment'),
    'a server with only its own search should offer the research and use it',
  );
  await page.click(ai('cancel'));
  const ownSearchErrors = await page.evaluate(() => window.__harness.errors);
  check(ownSearchErrors.length === 0, `page errors with the search of the server: ${ownSearchErrors.join(' | ')}`);

  // A18. A server that delivers skills (issue #46): the panel offers them in
  // place of "Dokumentart" and "Umgang mit den Dateien". The list is asked for
  // when the assistant opens, the text of a skill when it is chosen; the text
  // stands in the review dialog, editable, and goes along as a block of its own.
  const SKILL_SERVICES = ['chat', 'ocr', 'web_search', 'web_images', 'skills'];
  const skillRequests = async () =>
    (await mock()).log.filter((entry) => entry.path.startsWith('/mistral/v1/skills')).map((entry) => entry.path.slice('/mistral/v1/'.length));
  const openAssistant = async () => {
    await openEditor('?aiUrl=/llm');
    await page.click('button[aria-label="Assistent"]');
    await page.waitForSelector('.ai-panel');
  };
  await mock('DELETE');
  await mock('POST', {services: SKILL_SERVICES});
  await page.evaluate(() => {
    window.localStorage.removeItem('typst-editor.aiSkill');
    window.localStorage.setItem('typst-editor.aiDocumentKind', 'pruefanweisung');
  });
  await openEditor('?aiUrl=/llm');
  await page.waitForSelector('button[aria-label="Assistent"]', {timeout: 10000});
  await page.waitForTimeout(500);
  check((await skillRequests()).length === 0, 'opening the editor should not ask for skills');
  await page.click('button[aria-label="Assistent"]');
  await page.waitForSelector(ai('skill'), {timeout: 10000});
  const offeredSkills = await page.$$eval(`${ai('skill')} option`, (options) => options.map((option) => option.value));
  check(
    offeredSkills.join() === ',pruefanweisung,dateien-formatierung-erhalten,dateien-nur-text',
    `the panel should offer the skills of the server and "Ohne Skill", got ${offeredSkills}`,
  );
  check(
    (await page.locator(ai('kind')).count()) === 0 && (await page.inputValue(ai('skill'))) === '',
    'with skills the kind of document should give way, and no skill should be chosen unasked',
  );
  state = await mock();
  check(
    (await skillRequests()).join() === 'skills' &&
      state.log.every((entry) => entry.authorization === 'Bearer harness-token' && entry.apiKey === null),
    `opening the assistant should ask for the list only, with the token, got ${await skillRequests()}`,
  );
  await page.selectOption(ai('skill'), 'pruefanweisung');
  check(
    (await page.textContent(ai('skill-description'))).includes('Gepflogenheiten einer Prüfanweisung'),
    'the panel should show the description of the chosen skill',
  );
  await page.fill(ai('prompt'), '');
  await review('korrigieren');
  await page.waitForSelector(ai('skill-text'));
  check((await skillRequests()).join() === 'skills,skills/pruefanweisung', `choosing a skill should ask for its text once, got ${await skillRequests()}`);
  check(
    (await page.inputValue(ai('review-skill'))) === 'pruefanweisung' &&
      (await page.inputValue(ai('skill-text'))).startsWith('# Prüfanweisung') &&
      (await page.locator(ai('review-kind')).count()) === 0,
    'the dialog should show the chosen skill with its text, and no kind of document',
  );
  const skillBlock = 'Skill „pruefanweisung“ (Anweisungen für diese Aufgabe):';
  let shownSkill = JSON.parse(await page.textContent(ai('request'))).messages[1].content;
  check(
    shownSkill.includes(`${skillBlock}\n# Prüfanweisung\n\nJeder Prüfschritt`) && !shownSkill.includes('Kontext zur Art des Dokuments'),
    `the skill should be a block of the request in place of the fixed context, got ${shownSkill}`,
  );
  await screenshot('assistent-skill');
  await page.fill(ai('skill-text'), 'Sollwerte nie schätzen.');
  shownSkill = JSON.parse(await page.textContent(ai('request'))).messages[1].content;
  check(
    shownSkill.includes(`${skillBlock}\nSollwerte nie schätzen.`) && !shownSkill.includes('Jeder Prüfschritt'),
    'the changed text of the skill should be in the shown request',
  );
  // A file brings no "Umgang mit den Dateien": the skills stand in for it.
  await page.evaluate(() => {
    window.__files.set('/alt/anleitung.md', '# Montage\n\n1. Deckel aufsetzen.\n');
    window.__pick = '/alt/anleitung.md';
  });
  await page.click(ai('add-file'));
  await page.waitForSelector(ai('file-text'));
  check((await page.locator(ai('file-mode')).count()) === 0, 'with skills there should be no fixed file mode');
  shownSkill = JSON.parse(await page.textContent(ai('request'))).messages[1].content;
  await mock('POST', {text: 'Gern.\n<vorschlag>\nKorrigiert.\n</vorschlag>'});
  await page.click(ai('send'));
  await page.waitForSelector(ai('apply'), {timeout: 30000});
  check(
    sent(await mock()).at(-1)?.body.messages[1].content === shownSkill && shownSkill.includes(`${skillBlock}\nSollwerte nie schätzen.`),
    'the request should carry the changed text of the skill, as the dialog showed it',
  );
  await page.click(ai('discard'));
  check(
    (await page.evaluate(() => window.localStorage.getItem('typst-editor.aiSkill'))) === 'pruefanweisung',
    'the chosen skill should be remembered',
  );
  // A new dialog starts with the text of the server again; "Ohne Skill" in
  // the dialog sends none and leaves the remembered choice.
  await review('korrigieren');
  await page.waitForSelector(ai('skill-text'));
  check((await page.inputValue(ai('skill-text'))).startsWith('# Prüfanweisung'), 'a new dialog should start with the text of the server');
  await page.selectOption(ai('review-skill'), '');
  check(
    (await page.locator(ai('skill-text')).count()) === 0 && !(await page.textContent(ai('request'))).includes('Skill „'),
    'without a skill no block should go along',
  );
  await page.click(ai('cancel'));
  check((await page.inputValue(ai('skill'))) === 'pruefanweisung', 'the choice in the dialog should not change the remembered skill');
  check((await skillRequests()).join() === 'skills,skills/pruefanweisung', 'a text that is loaded should not be asked for again');
  // Without a chosen skill "Datei nach Typst umwandeln" starts with the skill
  // that stands for "Formatierung erhalten".
  await page.selectOption(ai('skill'), '');
  await page.click('.cm-content');
  await page.keyboard.press('Control+End');
  await page.click('[data-action="datei-umwandeln"]');
  await page.waitForSelector(ai('skill-text'));
  check(
    (await page.inputValue(ai('review-skill'))) === 'dateien-formatierung-erhalten' &&
      (await page.textContent(ai('request'))).includes('Skill „dateien-formatierung-erhalten“'),
    'converting a file should start with the skill for keeping the formatting',
  );
  // A text that cannot be fetched: a hint, and the request goes without the skill.
  await mock('POST', {skillStatus: 503});
  await page.selectOption(ai('review-skill'), 'dateien-nur-text');
  await page.waitForSelector(ai('skill-error'));
  check(
    (await page.textContent(ai('skill-error'))).includes('konnte nicht geladen werden') &&
      (await page.locator(ai('skill-text')).count()) === 0 &&
      !(await page.textContent(ai('request'))).includes('Skill „') &&
      !(await page.isDisabled(ai('send'))),
    'a skill that cannot be fetched should show a hint and not block the request',
  );
  await mock('POST', {text: '<vorschlag>\n= Montage\n</vorschlag>'});
  await page.click(ai('send'));
  await page.waitForSelector(ai('apply'), {timeout: 30000});
  check(!sent(await mock()).at(-1)?.body.messages[1].content.includes('Skill „'), 'the request should go without the skill that failed');
  await page.click(ai('discard'));
  await page.evaluate(() => (window.__pick = undefined));
  // Loaded again the choice is still there; the list that cannot be fetched
  // shows a hint and leaves the fixed texts.
  await mock('POST', {skillStatus: 0});
  await page.selectOption(ai('skill'), 'pruefanweisung');
  await openAssistant();
  await page.waitForSelector(ai('skill'), {timeout: 10000});
  check((await page.inputValue(ai('skill'))) === 'pruefanweisung', 'the chosen skill should be there after loading again');
  await mock('POST', {skillsStatus: 500});
  await openAssistant();
  await page.waitForSelector(ai('skills-error'), {timeout: 10000});
  check(
    (await page.textContent(ai('skills-error'))).includes('Skills des Servers konnten nicht geladen werden') &&
      (await page.locator(ai('skill')).count()) === 0 &&
      (await page.inputValue(ai('kind'))) === 'pruefanweisung',
    'a list of skills that cannot be fetched should show a hint and leave the kind of document',
  );
  await review('korrigieren');
  check(
    (await page.inputValue(ai('context'))).includes('Prüfanweisung') &&
      (await page.textContent(ai('request'))).includes('Kontext zur Art des Dokuments') &&
      !(await page.isDisabled(ai('send'))),
    'without the list the fixed context should go along and the assistant should work',
  );
  await page.click(ai('cancel'));
  // A server without skills is not asked for them: the fixed texts as before.
  await mock('DELETE');
  await openAssistant();
  await page.waitForSelector(ai('kind'));
  await page.evaluate(() => (window.__pick = '/alt/anleitung.md'));
  await page.evaluate(() => window.__files.set('/alt/anleitung.md', '# Montage\n'));
  await page.click('.cm-content');
  await page.keyboard.press('Control+End');
  await page.click('[data-action="datei-umwandeln"]');
  await page.waitForSelector(ai('file-text'));
  check(
    (await page.locator(ai('skill')).count()) === 0 &&
      (await page.locator(ai('skills-error')).count()) === 0 &&
      (await page.locator(ai('review-skill')).count()) === 0 &&
      (await page.inputValue(ai('review-kind'))) === 'pruefanweisung' &&
      (await page.inputValue(ai('file-mode'))) === 'erhalten' &&
      (await skillRequests()).length === 0,
    'without skills at the server the kind of document and the file mode should be offered as before, and no skill asked for',
  );
  await page.click(ai('cancel'));
  await page.evaluate(() => {
    window.__pick = undefined;
    window.localStorage.removeItem('typst-editor.aiSkill');
    window.localStorage.removeItem('typst-editor.aiDocumentKind');
  });
  const skillErrors = await page.evaluate(() => window.__harness.errors);
  check(skillErrors.length === 0, `page errors with skills: ${skillErrors.join(' | ')}`);

  await mock('DELETE');
  await context.close();
}

/**
 * "Namen vorschlagen …" of the image strip (issue #52): the document service
 * reads the text of the chosen images, one chat request makes the names, the
 * dialog renames through "Umbenennen" (#51).
 */
export async function checkImageNames(browser, check) {
  const context = await browser.newContext({viewport: {width: 1400, height: 1000}});
  const page = await context.newPage();
  const dialog = '.names-dialog';
  const button = '.image-strip-names';
  const CAMERA = 'IMG_20261201_0941.png';
  const SCREEN = 'bildschirmfoto-2026-12-01-0941.png';
  const DIGITS = '20261202_101500.jpg';
  const NAMED = 'klemmen-alt.png';
  const STEP = `#schritt(bild: image("bilder/${CAMERA}", width: 1cm))[Klemmleiste X1 anschließen][Adern auflegen.]`;
  /** Opens the editor with four images in bilder/; the first one stands in a step. */
  const openEditor = async (query) => {
    await page.goto(`${BASE}/${query}`, {waitUntil: 'networkidle'});
    await page.waitForSelector('.typst-preview svg', {timeout: 60000});
    await page.click('button:has-text("Bearbeiten")');
    await page.waitForSelector('.cm-content', {timeout: 20000});
    await page.evaluate(
      async ([camera, screen, digits, named]) => {
        const canvas = document.createElement('canvas');
        canvas.width = 40;
        canvas.height = 30;
        canvas.getContext('2d').fillRect(5, 5, 20, 10);
        const bytes = async (type) => (await new Promise((resolve) => canvas.toBlob(resolve, type))).arrayBuffer();
        const png = await bytes('image/png');
        const jpeg = await bytes('image/jpeg');
        // Newest first in the strip: camera, screenshot, digits, named.
        const files = [[named, png], [`${digits.replace('.jpg', '')}-klein.jpg`, jpeg], [digits, jpeg], [screen, png], [camera, png]];
        files.forEach(([name, data], index) => {
          window.__files.set(`/bilder/${name}`, data);
          window.__mtimes.set(`/bilder/${name}`, 1000 + index);
        });
      },
      [CAMERA, SCREEN, DIGITS, NAMED],
    );
    await page.click('button[aria-label="Bilderliste neu laden"]');
    await page.waitForSelector(`.image-tile[data-name="${CAMERA}"]`);
    await page.click('.cm-content');
    await page.keyboard.press('Control+End');
    await page.keyboard.insertText(`\n#let schritt(bild: none, titel, body) = [#titel #bild #body]\n${STEP}\n`);
    await page.waitForSelector(`.image-tile.used[data-name="${CAMERA}"]`);
  };
  const editorText = () =>
    page.evaluate(() => [...document.querySelectorAll('.cm-content .cm-line')].map((line) => line.textContent).join('\n'));
  const bilder = () =>
    page.evaluate(() => [...window.__files.keys()].filter((path) => path.startsWith('/bilder/')).sort());
  const row = (name) => `${dialog} .names-row[data-name="${name}"]`;
  const requests = async (path) => (await mock()).log.filter((entry) => entry.path === path);
  const suggest = async () => {
    await page.click(`${dialog} button[type="submit"]`);
    await page.waitForSelector(`${dialog}[data-phase="result"]`, {timeout: 20000});
  };

  // N1. Without the document service there is no action, without write
  // permission neither.
  await mock('DELETE');
  await mock('POST', {services: ['chat', 'web_search']});
  await openEditor('?aiUrl=/llm');
  check((await page.$(button)) === null, 'without the service ocr the strip should not offer name suggestions');
  await mock('POST', {services: ['ocr']});
  await openEditor('?aiUrl=/llm');
  check((await page.$(button)) === null, 'without the service chat the strip should not offer name suggestions');
  await mock('DELETE');
  await page.goto(`${BASE}/?aiUrl=/llm&readonly=1`, {waitUntil: 'networkidle'});
  await page.waitForSelector('.typst-preview svg', {timeout: 60000});
  check((await page.$(button)) === null, 'a read-only document should not offer name suggestions');

  // N2. The dialog lists the raster images of the strip; those with a name
  // of a camera or a screenshot tool are chosen. Nothing is sent before the click.
  await openEditor('?aiUrl=/llm');
  await page.waitForSelector(button);
  await page.click(button);
  await page.waitForSelector(`${dialog}[data-phase="pick"]`);
  const listed = await page.$$eval(`${dialog} .names-row`, (rows) =>
    rows.map((entry) => [entry.getAttribute('data-name'), entry.querySelector('input').checked]),
  );
  check(
    JSON.stringify(listed) === JSON.stringify([[CAMERA, true], [SCREEN, true], [DIGITS, true], [NAMED, false]]),
    `the dialog should list the images and choose the cryptic names, got ${JSON.stringify(listed)}`,
  );
  check(
    (await requests('/mistral/v1/ocr')).length === 0 && (await requests('/mistral/v1/chat/completions')).length === 0,
    'opening the dialog should not send anything',
  );

  // N3. An error of the document service shows a notice and changes nothing.
  const sourceBefore = await editorText();
  const filesBefore = await bilder();
  await mock('POST', {ocrStatus: 503});
  await page.click(`${dialog} button[type="submit"]`);
  await page.waitForSelector(`${dialog} .new-dialog-error`, {timeout: 20000});
  check(
    (await page.textContent(`${dialog} .new-dialog-error`)).includes('Mistral ist gerade nicht erreichbar') &&
      (await page.getAttribute(dialog, 'data-phase')) === 'pick',
    `a failing document service should leave a notice, got "${await page.textContent(`${dialog} .new-dialog-error`)}"`,
  );
  check(
    (await requests('/mistral/v1/chat/completions')).length === 0,
    'after a failing document service nothing should go to the chat model',
  );
  // … and so does an error of the chat model, or an answer without names.
  await mock('POST', {ocrStatus: 0, status: 429, ocrTexts: ['X1 L1 N PE', 'Diagnose Status OK', '']});
  await page.click(`${dialog} button[type="submit"]`);
  await page.waitForSelector(`${dialog} .new-dialog-error`, {timeout: 20000});
  check(
    (await page.textContent(`${dialog} .new-dialog-error`)).includes('Das Anfragelimit ist erreicht'),
    `a failing chat request should leave a notice, got "${await page.textContent(`${dialog} .new-dialog-error`)}"`,
  );
  await mock('POST', {status: 0, text: 'Dazu fällt mir nichts ein.', ocrTexts: ['X1 L1 N PE', 'Diagnose Status OK', '']});
  await page.click(`${dialog} button[type="submit"]`);
  await page.waitForSelector(`${dialog} .new-dialog-error`, {timeout: 20000});
  check(
    (await page.textContent(`${dialog} .new-dialog-error`)).includes('keine Namensliste'),
    `an answer without names should leave a notice, got "${await page.textContent(`${dialog} .new-dialog-error`)}"`,
  );
  check(
    (await editorText()) === sourceBefore && JSON.stringify(await bilder()) === JSON.stringify(filesBefore),
    'a failing service must not rename anything or change the document',
  );

  // N4. Suggestions: one read per chosen image (in Mistral's format, the
  // small copy of a photo), then one chat request with names, texts and step
  // titles and without any image. The image without text that the document
  // does not use is not asked about and gets no suggestion.
  await mock('DELETE');
  await mock('POST', {
    ocrTexts: ['X1 L1 N PE', '![img-0.jpeg](img-0.jpeg)\n\nDiagnose Status OK', ''],
    text: `Gern:\n{"${CAMERA}": "Klemmleiste X1.png", "${SCREEN}": "klemmen-alt", "${DIGITS}": "erfunden"}`,
  });
  await suggest();
  const reads = await requests('/mistral/v1/ocr');
  check(
    reads.length === 3 &&
      reads.every(
        (entry) =>
          entry.authorization === 'Bearer harness-token' &&
          entry.body.document?.type === 'image_url' &&
          entry.body.include_image_base64 === false,
      ) &&
      reads[0].body.document.image_url.startsWith('data:image/png;base64,') &&
      reads[2].body.document.image_url.startsWith('data:image/jpeg;base64,'),
    `every chosen image should be read once by the document service, got ${JSON.stringify(reads).slice(0, 300)}`,
  );
  const smallRead = await page.evaluate(
    (digits) => window.__harness.reads.filter((path) => path.includes(digits.replace('.jpg', ''))),
    DIGITS,
  );
  check(
    smallRead.length > 0 && smallRead.every((path) => path === `/bilder/${DIGITS.replace('.jpg', '-klein.jpg')}`),
    `the small copy of a photo should be read, got ${JSON.stringify(smallRead)}`,
  );
  const chats = await requests('/mistral/v1/chat/completions');
  const asked = chats.length === 1 ? JSON.parse(chats[0].body.messages[1].content) : [];
  check(
    chats.length === 1 &&
      typeof chats[0].body.messages[1].content === 'string' &&
      !JSON.stringify(chats[0].body).includes('base64') &&
      JSON.stringify(asked) ===
        JSON.stringify([
          {datei: CAMERA, text: 'X1 L1 N PE', schritt: 'Klemmleiste X1 anschließen'},
          {datei: SCREEN, text: 'Diagnose Status OK', schritt: ''},
        ]),
    `one chat request should carry names, texts and step titles only, got ${JSON.stringify(chats.map((entry) => entry.body.messages?.[1])).slice(0, 400)}`,
  );
  const rows = await page.$$eval(`${dialog} .names-row`, (entries) =>
    entries.map((entry) => ({
      old: entry.getAttribute('data-name'),
      chosen: entry.querySelector('input[type="checkbox"]').checked,
      name: entry.querySelector('input[type="text"]').value,
      note: entry.querySelector('.names-note')?.textContent.trim() ?? '',
    })),
  );
  check(
    JSON.stringify(rows) ===
      JSON.stringify([
        {old: CAMERA, chosen: true, name: 'klemmleiste-x1', note: ''},
        // The suggested name is taken in bilder/: it gets a number.
        {old: SCREEN, chosen: true, name: 'klemmen-alt-2', note: ''},
        {old: DIGITS, chosen: false, name: '', note: 'kein lesbarer Text, im Dokument nicht verwendet'},
      ]),
    `the dialog should show old and new names side by side, got ${JSON.stringify(rows)}`,
  );
  if (process.env.HARNESS_SCREENSHOTS) await page.screenshot({path: `${process.env.HARNESS_SCREENSHOTS}/namen-vorschlagen.png`});

  // N5. A suggestion can be changed and deselected; a taken name blocks.
  await page.fill(`${row(SCREEN)} input[type="text"]`, 'klemmen-alt');
  check(
    (await page.textContent(`${row(SCREEN)} .names-note`)).includes('schon vergeben') &&
      (await page.isDisabled(`${dialog} button[type="submit"]`)),
    'a taken name should block "Übernehmen"',
  );
  await page.fill(`${row(SCREEN)} input[type="text"]`, 'Diagnose Anzeige');
  await page.fill(`${row(CAMERA)} input[type="text"]`, 'klemmleiste-x1-netz');
  await page.uncheck(`${row(SCREEN)} input[type="checkbox"]`);
  await page.click(`${dialog} button[type="submit"]:not([disabled])`);
  await page.waitForFunction((selector) => !document.querySelector(selector), dialog, {timeout: 10000});
  const filesAfter = await bilder();
  check(
    filesAfter.includes('/bilder/klemmleiste-x1-netz.png') &&
      !filesAfter.includes(`/bilder/${CAMERA}`) &&
      filesAfter.includes(`/bilder/${SCREEN}`) &&
      filesAfter.includes(`/bilder/${DIGITS}`) &&
      filesAfter.length === filesBefore.length,
    `only the chosen image should be renamed, to the changed suggestion, got ${JSON.stringify(filesAfter)}`,
  );
  check(
    (await editorText()) === sourceBefore.replace(`bilder/${CAMERA}`, 'bilder/klemmleiste-x1-netz.png'),
    'the reference in the document should follow the new name',
  );
  await page.waitForSelector('.image-tile.used[data-name="klemmleiste-x1-netz.png"]');
  check(
    (await page.textContent('.image-strip-notice')).includes('1 Bild umbenannt, 1 Verweis im Dokument angepasst'),
    'the strip should report the renamed images',
  );
  check(
    (await requests('/mistral/v1/ocr')).length === 3 && (await requests('/mistral/v1/chat/completions')).length === 1,
    'renaming should not send anything',
  );

  // N6. Several at once, the small copy goes along; a typed name for an image
  // without suggestion counts as well.
  await mock('POST', {
    ocrTexts: ['Diagnose Status OK', ''],
    text: `{"${SCREEN}": "diagnose-status"}`,
  });
  await page.click(button);
  await page.waitForSelector(`${dialog}[data-phase="pick"]`);
  check(
    JSON.stringify(
      await page.$$eval(`${dialog} .names-row`, (entries) =>
        entries.filter((entry) => entry.querySelector('input').checked).map((entry) => entry.getAttribute('data-name')),
      ),
    ) === JSON.stringify([SCREEN, DIGITS]),
    'a renamed image should not be chosen again',
  );
  await suggest();
  await page.fill(`${row(DIGITS)} input[type="text"]`, 'Gehäuse offen');
  check(await page.isChecked(`${row(DIGITS)} input[type="checkbox"]`), 'a typed name should choose its image');
  await page.click(`${dialog} button[type="submit"]:not([disabled])`);
  await page.waitForFunction((selector) => !document.querySelector(selector), dialog, {timeout: 10000});
  const filesAtEnd = await bilder();
  check(
    filesAtEnd.includes('/bilder/diagnose-status.png') &&
      filesAtEnd.includes('/bilder/Gehäuse-offen.jpg') &&
      filesAtEnd.includes('/bilder/Gehäuse-offen-klein.jpg') &&
      filesAtEnd.length === filesBefore.length,
    `all chosen images should be renamed with their small copies, got ${JSON.stringify(filesAtEnd)}`,
  );

  // N7. Closing the dialog while the names are asked for cuts the request.
  await mock('POST', {ocrTexts: ['Klemmen'], text: `{"${NAMED}": "${'x'.repeat(200)}"}`, delay: 250});
  await page.click(button);
  await page.waitForSelector(`${dialog}[data-phase="pick"]`);
  await page.check(`${row(NAMED)} input[type="checkbox"]`);
  await page.click(`${dialog} button[type="submit"]`);
  await page.waitForFunction(
    (selector) => document.querySelector(selector)?.textContent.includes('Namen werden vorgeschlagen'),
    `${dialog} .names-progress`,
    {timeout: 20000},
  );
  await page.click(`${dialog} .about-actions button[type="button"]`);
  await page.waitForFunction((selector) => !document.querySelector(selector), dialog);
  await page.waitForTimeout(600);
  check(
    (await requests('/mistral/v1/chat/completions')).at(-1)?.aborted === true,
    'closing the dialog should cut the running request',
  );
  check(JSON.stringify(await bilder()) === JSON.stringify(filesAtEnd), 'a closed dialog must not rename anything');

  const errors = await page.evaluate(() => window.__harness.errors);
  check(errors.length === 0, `page errors with name suggestions: ${errors.join(' | ')}`);

  await mock('DELETE');
  await context.close();
}
