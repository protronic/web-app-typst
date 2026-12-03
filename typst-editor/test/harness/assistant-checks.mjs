// Browser checks for the assistant (issue #7), run by run-harness.mjs.
//
// The page is opened with ?aiUrl=/llm; the gateway is the mock the dev server
// answers under /llm (mock-gateway.ts). No real model is called. The mock
// reports what arrived, so the test can compare the review dialog with the
// request and see a cut connection.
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

async function gateway(method = 'GET', body) {
  const response = await fetch(`${BASE}/llm/__mock`, {
    method,
    headers: {'Content-Type': 'application/json'},
    body: body ? JSON.stringify(body) : undefined,
  });
  return response.json();
}

const sent = (state) => state.log.filter((entry) => entry.path === '/v1/messages');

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
  await gateway('DELETE');
  await openEditor('');
  await page.waitForTimeout(500);
  check((await page.locator('button[aria-label="Assistent"]').count()) === 0, 'without aiUrl there should be no assistant button');
  check((await gateway()).log.length === 0, 'without aiUrl the gateway should not be asked');

  // A2. With the option the targets come from the gateway, with the user's
  // token and without an API key; the first one is the default.
  await openEditor('?aiUrl=/llm');
  await page.waitForSelector('button[aria-label="Assistent"]', {timeout: 10000});
  // What the server offers is asked once: the targets, then the Mistral services.
  let state = await gateway();
  for (let tries = 0; tries < 50 && state.log.length < 2; tries++) {
    await page.waitForTimeout(100);
    state = await gateway();
  }
  check(
    state.log.map((entry) => `${entry.method} ${entry.path}`).join() === 'GET /v1/models,GET /mistral/v1/services' &&
      state.log.every((entry) => entry.authorization === 'Bearer harness-token' && entry.apiKey === null && entry.body === null),
    `opening the editor should only ask what is offered, with the token: ${JSON.stringify(state.log)}`,
  );
  await page.click('button[aria-label="Assistent"]');
  await page.waitForSelector('.ai-panel');
  const targets = await page.$$eval(`${ai('target')} option`, (options) => options.map((option) => option.value));
  check(targets.join() === 'mistral,claude,lokal', `targets should be those of the gateway, got ${targets}`);
  check((await page.inputValue(ai('target'))) === 'mistral', 'the first target should be the default');
  check((await page.textContent(ai('place'))).includes('EU'), 'mistral should be named as EU provider');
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
  check((await page.textContent(ai('review-place'))).includes('Mistral (EU)'), 'the dialog should say where the data goes');
  check((await page.inputValue(ai('system'))).includes('Typst-Kurzreferenz'), 'the dialog should show the system prompt');
  check(
    (await page.getAttribute(ai('system'), 'readonly')) !== null,
    'the system prompt should be read-only',
  );
  check(/\d Zeichen Text,\s+etwa [\d.]+ Tokens\s+\(geschätzt\)/.test(await page.textContent(ai('size'))), 'the dialog should show the size in characters and tokens');
  await page.click(ai('cancel'));
  await page.waitForSelector(ai('review'), {state: 'detached'});
  await page.waitForTimeout(300);
  state = await gateway();
  check(state.log.length === 2, 'after "Abbrechen" nothing should have been sent');
  check((await docText()) === original, 'cancelling the dialog should leave the document unchanged');

  // A4. Edited instruction and excerpt, another target, hints, token count;
  // the request is exactly what the dialog shows. Claude.
  await review('umformulieren');
  const instruction = `${await page.inputValue(ai('instruction'))} Bitte förmlich.`;
  const excerpt = `${LINE} Kontakt: max@example.org, Tel. 0221 1234567`;
  await page.fill(ai('instruction'), instruction);
  await page.fill(ai('excerpt'), excerpt);
  await page.selectOption(ai('review-target'), 'claude');
  check((await page.textContent(ai('review-place'))).includes('Claude (USA)'), 'claude should be named as US provider');
  // Contact data is no reason for a hint (documents meant for publication).
  const hints = (await page.locator(ai('hints')).count()) ? await page.textContent(ai('hints')) : '';
  check(!hints.includes('max@example.org') && !hints.includes('0221 1234567'), `no hints on mail and phone, got "${hints}"`);
  await page.click(ai('count'));
  await page.waitForFunction(
    (selector) => document.querySelector(selector)?.textContent.includes('vom Gateway gezählt'),
    ai('size'),
  );
  state = await gateway();
  check(
    state.log.at(-1).path === '/v1/messages/count_tokens' && sent(state).length === 0,
    'counting tokens should use count_tokens and send no message',
  );
  await page.click(`${ai('review')} details:has(${ai('request')}) summary`);
  await screenshot('assistent-anfrage-pruefen');
  const shown = {
    request: await page.textContent(ai('request')),
    system: await page.inputValue(ai('system')),
  };
  await gateway('POST', {text: 'Gern.\n<vorschlag>\nDer Text ist kurz.\n</vorschlag>'});
  await page.click(ai('send'));
  await page.waitForSelector(ai('apply'), {timeout: 30000});
  state = await gateway();
  const request = sent(state)[0];
  check(sent(state).length === 1, `"Senden" should send one request, got ${sent(state).length}`);
  check(
    stable(JSON.parse(shown.request)) === stable(request?.body),
    `the request should be what the dialog showed:\n${shown.request}\n${JSON.stringify(request?.body)}`,
  );
  check(request?.body.model === 'claude' && request?.body.stream === true, 'the request should stream from the chosen target');
  check(request?.body.system === shown.system, 'the system prompt should be sent as shown');
  const message = request?.body.messages?.[0]?.content ?? '';
  check(
    request?.body.messages.length === 1 && message.includes(instruction) && message.includes(excerpt),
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
  check(
    (await page.evaluate(() => window.localStorage.getItem('typst-editor.aiTarget'))) === 'claude' &&
      (await page.inputValue(ai('target'))) === 'claude',
    'the chosen target should be remembered',
  );

  // A6. The same with Mistral; "Verwerfen" changes nothing.
  await page.selectOption(ai('target'), 'mistral');
  await review('kuerzen');
  await page.click(ai('send'));
  await page.waitForSelector(ai('apply'), {timeout: 30000});
  state = await gateway();
  check(sent(state).at(-1).body.model === 'mistral', 'the quick action should go to mistral');
  await page.click(ai('discard'));
  check((await page.locator(ai('result')).count()) === 0, '"Verwerfen" should remove the suggestion');
  check((await docText()) === original, '"Verwerfen" should leave the document unchanged');

  // A7. The answer appears as it arrives; "Abbrechen" cuts the connection
  // (the gateway sees it) and leaves the document alone.
  await gateway('POST', {text: `<vorschlag>\n${'Ein langer Satz ohne Ende. '.repeat(40)}\n</vorschlag>`, delay: 250});
  await review('korrigieren');
  await page.click(ai('send'));
  await page.waitForFunction(
    (selector) => (document.querySelector(selector)?.textContent.length ?? 0) > 20,
    ai('stream'),
    {timeout: 15000},
  );
  state = await gateway();
  check(
    !sent(state).at(-1).completed && !sent(state).at(-1).aborted,
    'the answer should be shown while the gateway is still sending',
  );
  await page.click(ai('abort'));
  let aborted = false;
  for (let attempt = 0; attempt < 40 && !aborted; attempt++) {
    await page.waitForTimeout(100);
    aborted = sent(await gateway()).at(-1).aborted;
  }
  check(aborted, '"Abbrechen" should cut the connection to the gateway');
  check((await page.locator(`${ai('running')}, ${ai('result')}`).count()) === 0, 'an aborted request should leave no answer');
  check((await page.textContent(ai('notice'))).includes('Abgebrochen'), 'aborting should be confirmed');
  check((await docText()) === original, 'aborting should leave the document unchanged');

  // A8. A suggestion that does not compile is shown with a warning;
  // "Nachbessern" opens the review dialog with the compiler message and
  // sends nothing by itself. "Bearbeiten" changes the suggestion first.
  await gateway('POST', {text: '<vorschlag>\n#gibtesnicht\n</vorschlag>', delay: 15});
  await review('uebersetzen');
  await page.click(ai('send'));
  await page.waitForSelector(ai('compile-warning'), {timeout: 30000});
  check(
    (await page.textContent(ai('compile-warning'))).includes('unknown variable: gibtesnicht'),
    'the warning should carry the compiler message',
  );
  const before = sent(await gateway()).length;
  await page.click(ai('refine'));
  await page.waitForSelector(ai('review'));
  check(
    (await page.inputValue(ai('instruction'))).includes('unknown variable: gibtesnicht'),
    '"Nachbessern" should start with the compiler message',
  );
  check((await page.inputValue(ai('previous'))) === '#gibtesnicht', '"Nachbessern" should show the suggestion so far');
  check((await page.textContent(ai('request'))).includes('<bisher>'), 'the suggestion so far should be part of the shown request');
  await page.waitForTimeout(300);
  check(sent(await gateway()).length === before, '"Nachbessern" should send nothing before "Senden"');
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

  // A9. Answers of the gateway other than success get a clear message.
  for (const [status, words] of [
    [429, 'Anfragelimit'],
    [401, 'Sitzung ist abgelaufen'],
    [400, 'lehnt die Anfrage ab'],
    [503, 'nicht erreichbar'],
  ]) {
    await gateway('POST', {status});
    await review('korrigieren');
    await page.click(ai('send'));
    await page.waitForSelector(`${ai('notice')}.error`, {timeout: 15000});
    const notice = await page.textContent(ai('notice'));
    check(notice.includes(words), `status ${status} should be explained, got "${notice}"`);
  }
  check(sent(await gateway()).length === before + 4, 'a failed request should not be repeated by itself');

  // A10. stop_reason: a cut-off answer and a refusal are reported.
  await gateway('POST', {status: 0, stopReason: 'max_tokens', text: '<vorschlag>\nHalber Sa'});
  await review('korrigieren');
  await page.click(ai('send'));
  await page.waitForSelector(ai('stop-warning'), {timeout: 15000});
  check((await page.textContent(ai('stop-warning'))).includes('abgeschnitten'), 'a cut-off answer should be reported');
  check((await page.textContent(ai('after'))).includes('Halber Sa'), 'the cut-off suggestion should still be shown');
  await page.click(ai('discard'));
  await gateway('POST', {stopReason: 'refusal', text: ''});
  await review('korrigieren');
  await page.click(ai('send'));
  await page.waitForSelector(ai('stop-warning'), {timeout: 15000});
  check((await page.textContent(ai('stop-warning'))).includes('abgelehnt'), 'a refusal should be reported');
  check((await page.locator(ai('apply')).count()) === 0, 'a refusal should offer nothing to take over');
  await page.click(ai('discard'));

  // A11. "Fehler beheben": the diagnostics of the compiler and the section
  // with the error go along; each message can be left out, and the excerpt
  // switches to the whole document.
  await gateway('POST', {stopReason: 'end_turn', text: 'Antwort.'});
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
  await gateway('POST', {text: '<vorschlag>\n#table(columns: 3, [Schraube], [Drehmoment], [Werkzeug])\n</vorschlag>'});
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
  await gateway('POST', {text: '<vorschlag>\n== Montage\n*Wichtig:* Deckel aufsetzen.\n</vorschlag>'});
  await page.click(ai('send'));
  await page.waitForSelector(ai('result'), {timeout: 15000});
  const convertRequest = sent(await gateway()).at(-1).body.messages[0].content;
  check(
    convertRequest.includes('Typst-Quelltext') && convertRequest.includes('**Wichtig:** Deckel aufsetzen.'),
    'the pasted content should be sent with the conversion instruction',
  );
  check((await docText()) === beforeConvert, 'the conversion should not change the document before "Übernehmen"');
  await page.click(ai('discard'));

  // A12b. Images of the excerpt go along only when ticked in the dialog.
  await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 40;
    canvas.height = 30;
    canvas.getContext('2d').fillRect(5, 5, 20, 10);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    window.__files.set('/bilder/foto.png', await blob.arrayBuffer());
  });
  await review('korrigieren');
  await page.fill(ai('excerpt'), '#image("bilder/foto.png")\n#image("bilder/logo.svg")');
  await page.waitForSelector(ai('images'));
  const offered = await page.textContent(ai('images'));
  check(offered.includes('bilder/foto.png') && !offered.includes('logo.svg'), `raster images of the excerpt should be offered, got "${offered}"`);
  check(!(await page.textContent(ai('request'))).includes('"image"'), 'an image should not go along unasked');
  await page.check(`${ai('images')} input`);
  await page.waitForFunction((selector) => document.querySelector(selector)?.textContent.includes('"image"'), ai('request'));
  check((await page.textContent(ai('hints'))).includes('bilder/foto.png'), 'the hints should name the image that goes along');
  await gateway('POST', {text: 'Antwort.'});
  await page.click(ai('send'));
  await page.waitForSelector(ai('result'), {timeout: 15000});
  const withImage = sent(await gateway()).at(-1).body.messages[0].content;
  check(
    Array.isArray(withImage) &&
      withImage[0]?.type === 'image' &&
      withImage[0].source.media_type === 'image/png' &&
      withImage[0].source.data.length > 50 &&
      withImage[1]?.type === 'text',
    `the ticked image should be sent with the text, got ${JSON.stringify(withImage).slice(0, 200)}`,
  );
  await page.click(ai('discard'));

  // A12c. A file from OpenCloud as context: the file dialog opens only on
  // the button, the chosen file is shown, editable and can be left out; the
  // request carries exactly what the dialog shows. Images and PDFs go along
  // as blocks of their own.
  await page.evaluate(() => {
    window.__files.set('/alt/anleitung.md', '# Montage\n\n1. Deckel **fest** aufsetzen.\n');
    window.__files.set('/alt/pruefung.pdf', new TextEncoder().encode('%PDF-1.4 harness').buffer);
    window.__files.set('/alt/brief.doc', 'binär');
  });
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
      return text.includes('"document"') && text.includes('"image"');
    },
    ai('request'),
  );
  check(
    /brief\.doc\s+\(dieses Format kann nicht mitgesendet werden\)/.test(await page.textContent(ai('files'))),
    'a format that cannot be read should be named and not sent',
  );
  check(
    (await page.textContent(ai('hints'))).includes('PDF-Dateien') === ((await page.inputValue(ai('review-target'))) !== 'claude'),
    'a PDF for a target other than Claude should get a hint',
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
  const sentBefore = sent(await gateway()).length;
  await gateway('POST', {text: 'Antwort.'});
  await page.click(ai('send'));
  await page.waitForSelector(ai('result'), {timeout: 15000});
  state = await gateway();
  const withFiles = sent(state).at(-1).body;
  const fileBlocks = withFiles.messages[0].content;
  check(sent(state).length === sentBefore + 1, 'files should go along with the one request of "Senden"');
  check(
    Array.isArray(fileBlocks) &&
      fileBlocks.map((block) => block.type).join() === 'image,document,text' &&
      fileBlocks[1].source.media_type === 'application/pdf' &&
      atob(fileBlocks[1].source.data) === '%PDF-1.4 harness' &&
      fileBlocks[2].text.includes('<datei name="anleitung.md">\n# Montage\n\n1. Deckel aufsetzen, Kontakt: lager@example.org\n\n</datei>') &&
      !JSON.stringify(withFiles).includes('brief.doc'),
    `the request should carry the files as shown, got ${JSON.stringify(fileBlocks).slice(0, 400)}`,
  );
  const shortened = (key, value) =>
    key === 'data' && typeof value === 'string' ? `(Dateidaten, ${value.length} Zeichen Base64)` : value;
  check(
    stable(JSON.parse(shownWithFiles)) === stable(JSON.parse(JSON.stringify(withFiles, shortened))),
    'with files the request should be what the dialog showed',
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
  check(sent(await gateway()).length === sentBefore + 1, 'choosing a file should send nothing');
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
  const wordSentBefore = sent(await gateway()).length;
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
  const shownWord = JSON.parse(await page.textContent(ai('request'))).messages[0].content;
  check(
    typeof shownWord === 'string' &&
      shownWord.includes('Prüfschritt Drehmoment') &&
      shownWord.includes('Kontext zur Art des Dokuments:\nDas Dokument ist eine Prüfanweisung') &&
      shownWord.includes('Zusatz zum Kontext.') &&
      shownWord.includes('<datei name="alt.docx">\n# Altes Dokument\nDeckel abnehmen.\n</datei>') &&
      shownWord.includes('<datei name="alt.odt">\n## Prüfung'),
    `the request should carry the context and the edited text of the Word file, got ${shownWord}`,
  );
  check(sent(await gateway()).length === wordSentBefore, 'reading a Word file should send nothing');
  await screenshot('assistent-dateien');
  await gateway('POST', {text: '<vorschlag>\n= Prüfung\n</vorschlag>'});
  await page.click(ai('send'));
  await page.waitForSelector(ai('result'), {timeout: 15000});
  check(sent(await gateway()).at(-1).body.messages[0].content === shownWord, 'the request should be what the dialog showed');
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
  // gateway on the click, in Mistral's own format and with the user's token.
  // Its text then goes along in place of the file, whatever the target; the
  // images of the PDF can be put into bilder/.
  const PDF = '%PDF-1.4 kurz';
  await page.evaluate((content) => {
    window.__files.set('/alt/kurzanleitung.pdf', new TextEncoder().encode(content).buffer);
    window.__pick = '/alt/kurzanleitung.pdf';
  }, PDF);
  const ocrCalls = async () => (await gateway()).log.filter((entry) => entry.path === '/v1/ocr');
  await page.click('.cm-content');
  await page.keyboard.press('Control+End');
  await page.click('[data-action="datei-umwandeln"]');
  await page.waitForSelector(ai('read-file'));
  check(
    (await ocrCalls()).length === 0 && (await page.textContent(ai('request'))).includes('"document"'),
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
    !readRequest.includes('"document"') && readRequest.includes('<datei name=\\"kurzanleitung.pdf\\">\\n# Kurzanleitung'),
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
    readRequest.includes('"document"') && !readRequest.includes('# Kurzanleitung') && (await page.locator(ai('file-text')).count()) === 0,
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
    !(await page.textContent(ai('request'))).includes('"image"'),
    'a scan that was read should go along as text, not as image',
  );
  await page.click(ai('cancel'));
  await page.evaluate(() => (window.__pick = undefined));

  // A12g. Web search: offered for Mistral only and off unless asked for. With
  // it the request goes to Mistral's conversations API through the Mistral
  // services of the server, exactly as the dialog shows it; the answer names
  // its sources.
  const searches = async () => (await gateway()).log.filter((entry) => entry.path === '/mistral/v1/conversations');
  await page.fill(ai('prompt'), '');
  await review('korrigieren');
  await page.selectOption(ai('review-target'), 'mistral');
  check(
    (await page.locator(ai('search')).count()) === 1 && !(await page.isChecked(ai('search'))),
    'web search should be offered for Mistral and be off',
  );
  check((await page.textContent(ai('request'))).includes('"messages"'), 'without web search the request should be the usual one');
  await page.selectOption(ai('review-target'), 'claude');
  check((await page.locator(ai('search')).count()) === 0, 'web search should not be offered for another target');
  await page.click(ai('cancel'));
  // The quick action starts with Mistral and the search switched on.
  await page.selectOption(ai('target'), 'claude');
  await page.fill(ai('prompt'), 'Anzugsdrehmoment für Schrauben M4');
  await page.click('.cm-content');
  await page.keyboard.press('Control+End');
  await page.click('[data-action="recherche"]');
  await page.waitForSelector(ai('review'));
  check(
    (await page.inputValue(ai('review-target'))) === 'mistral' && (await page.isChecked(ai('search'))),
    '"Im Internet recherchieren" should start with Mistral and the search on',
  );
  check((await page.locator(ai('count')).count()) === 0, 'the token count of the gateway does not apply to a search request');
  const shownSearch = JSON.parse(await page.textContent(ai('request')));
  check(
    shownSearch.tools.length === 1 &&
      shownSearch.tools[0].type === 'web_search' &&
      shownSearch.store === false &&
      shownSearch.stream === true &&
      shownSearch.instructions.includes('Typst-Kurzreferenz') &&
      shownSearch.inputs[0].role === 'user' &&
      shownSearch.inputs[0].content.includes('Anzugsdrehmoment für Schrauben M4') &&
      shownSearch.completion_args.max_tokens === 8192 &&
      shownSearch.messages === undefined,
    `the dialog should show the request in Mistral's format, got ${JSON.stringify(shownSearch).slice(0, 400)}`,
  );
  check((await searches()).length === 0, 'nothing should be sent to Mistral before "Senden"');
  const messagesBefore = sent(await gateway()).length;
  await gateway('POST', {text: 'Laut Hersteller gilt:\n<vorschlag>\nM4: 2,5 Nm #footnote[#link("https://example.org/drehmoment")[Drehmomente]]\n</vorschlag>', delay: 30});
  await page.click(ai('send'));
  await page.waitForSelector(ai('searching'), {timeout: 10000});
  check((await page.textContent(ai('searching'))).includes('Anzugsdrehmoment M4'), 'the running answer should name what is searched for');
  await page.waitForSelector(ai('apply'), {timeout: 30000});
  const searched = await searches();
  check(
    searched.length === 1 &&
      searched[0].authorization === 'Bearer harness-token' &&
      searched[0].apiKey === null &&
      stable(searched[0].body) === stable(shownSearch),
    `the search request should go out once, with the token and as shown, got ${JSON.stringify(searched).slice(0, 300)}`,
  );
  check(sent(await gateway()).length === messagesBefore, 'a search request should not go to the gateway as well');
  const sourceLinks = await page.$$eval(`${ai('sources')} a`, (links) =>
    links.map((link) => `${link.textContent}|${link.href}|${link.target}|${link.rel}`),
  );
  check(
    sourceLinks.join() === 'Drehmomente für Schrauben|https://example.org/drehmoment|_blank|noopener noreferrer',
    `the answer should list its sources as links, got ${sourceLinks}`,
  );
  check((await page.textContent(ai('note'))).includes('Laut Hersteller'), 'the note of the answer should be shown');
  check((await page.locator(ai('stop-warning')).count()) === 0, 'a complete answer of a search should carry no warning');
  check((await page.textContent(ai('diff'))).includes('M4: 2,5 Nm'), 'the suggestion of a search should be offered like any other');
  const searchEntry = await page.locator(ai('log-entry')).first().textContent();
  check(searchEntry.includes('Anfrage mit Websuche') && searchEntry.includes('web_search'), 'the log should list the search request');
  await page.click(ai('discard'));
  // Switched off in the dialog, the same action is a usual request to the gateway.
  await page.click('[data-action="recherche"]');
  await page.waitForSelector(ai('review'));
  await page.uncheck(ai('search'));
  check(
    (await page.textContent(ai('request'))).includes('"messages"') && (await page.locator(ai('count')).count()) === 1,
    'without the switch the request should be the usual one',
  );
  await page.check(ai('search'));
  // "Abbrechen" while Mistral answers cuts the connection.
  await gateway('POST', {text: 'x'.repeat(600), delay: 60});
  await page.click(ai('send'));
  await page.waitForSelector(ai('abort'));
  await page.waitForTimeout(400);
  await page.click(ai('abort'));
  await page.waitForTimeout(400);
  check((await searches()).at(-1).aborted === true, 'aborting a search should cut the connection');
  // An answer of Mistral other than success gets a clear message.
  await gateway('POST', {status: 422, delay: 15});
  await page.click('[data-action="recherche"]');
  await page.waitForSelector(ai('review'));
  await page.click(ai('send'));
  await page.waitForFunction(
    (selector) => document.querySelector(selector)?.textContent.includes('Mistral lehnt die Anfrage ab (Status 422)'),
    ai('notice'),
    {timeout: 15000},
  );
  await gateway('POST', {status: 0, text: 'Antwort des nachgebildeten Gateways.'});
  await page.fill(ai('prompt'), '');
  await page.selectOption(ai('target'), 'mistral');

  // A13. The log lists every request of the session with its exact text.
  state = await gateway();
  const posts = state.log.filter((entry) => entry.method === 'POST').length;
  const entries = await page.$$eval(ai('log-entry'), (items) => items.map((item) => item.textContent));
  check(entries.length === posts, `the log should list every request: ${entries.length} entries, ${posts} requests`);
  check(
    entries.some((entry) => entry.includes('Claude') && entry.includes('Bitte förmlich.') && entry.includes('max@example.org')),
    'the log should show the sent text and the target',
  );
  check(entries.some((entry) => entry.includes('abgebrochen')), 'the log should mark the aborted request');

  const errors = await page.evaluate(() => window.__harness.errors);
  check(errors.length === 0, `assistant page errors: ${errors.join(' | ')}`);

  // A14. The target is remembered across openings of the editor.
  await page.selectOption(ai('target'), 'lokal');
  await openEditor('?aiUrl=/llm');
  await page.click('button[aria-label="Assistent"]');
  check((await page.inputValue(ai('target'))) === 'lokal', 'the target should be remembered for the next opening');
  check((await page.textContent(ai('place'))).includes('im Haus'), 'lokal should be named as in-house');
  check((await page.locator(ai('log-entry')).count()) === 0, 'the log should not outlive the session');

  // A14a. Without the document service in the list of the gateway there is
  // no "Text auslesen"; a PDF stays an attachment. Without the Mistral
  // services there is no web search.
  await gateway('POST', {models: ['mistral'], services: []});
  await openEditor('?aiUrl=/llm');
  await page.click('button[aria-label="Assistent"]');
  await page.evaluate(() => {
    window.__files.set('/alt/kurzanleitung.pdf', new TextEncoder().encode('%PDF-1.4 kurz').buffer);
    window.__pick = '/alt/kurzanleitung.pdf';
  });
  await page.click('.cm-content');
  await page.click('[data-action="datei-umwandeln"]');
  await page.waitForFunction((selector) => document.querySelector(selector)?.textContent.includes('1 PDF'), ai('size'));
  check((await page.locator(ai('read-file')).count()) === 0, 'without the document service "Text auslesen" should not be offered');
  check(
    (await page.locator('[data-action="recherche"]').count()) === 0 && (await page.locator(ai('search')).count()) === 0,
    'without the Mistral services web search should not be offered',
  );
  await page.click(ai('cancel'));

  // A15. A gateway that offers nothing: no assistant.
  await gateway('POST', {models: []});
  await openEditor('?aiUrl=/llm');
  await page.waitForTimeout(500);
  check((await page.locator('button[aria-label="Assistent"]').count()) === 0, 'without targets there should be no assistant');

  await gateway('DELETE');
  await context.close();
}
