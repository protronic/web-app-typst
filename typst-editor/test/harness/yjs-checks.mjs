// Browser checks for editing together (issue #38), run by run-harness.mjs.
//
// The page is opened with ?yjs=1: main.ts hands the editor a hydrated Y.Doc
// and an Awareness, as the Yjs session of the AppWrapper does, and keeps a
// second pair for another person in the room (window.__yjs). Updates are
// passed on in both directions; no server is involved.
const BASE = 'http://localhost:5301';

async function mock(method, body) {
  await fetch(`${BASE}/llm/__mock`, {
    method,
    headers: {'Content-Type': 'application/json'},
    body: body ? JSON.stringify(body) : undefined,
  });
}

export async function checkYjs(browser, check) {
  const context = await browser.newContext({viewport: {width: 1400, height: 1000}});
  const page = await context.newPage();
  const docText = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.cm-content .cm-line')].map((line) => line.textContent).join('\n'),
    );
  const peerText = () => page.evaluate(() => window.__yjs.peerText());
  const previewShows = (text) =>
    page.waitForFunction(
      (wanted) =>
        document
          .querySelector('.typst-preview')
          ?.shadowRoot?.textContent?.replace(/\s+/g, ' ')
          .includes(wanted),
      text,
      {timeout: 30000},
    );
  const typeAtEnd = async (text) => {
    await page.click('.cm-content');
    await page.keyboard.press('Control+End');
    await page.keyboard.type(text);
  };

  await mock('DELETE');
  await page.goto(`${BASE}/?yjs=1&aiUrl=/llm`, {waitUntil: 'networkidle'});
  await page.waitForSelector('.typst-preview svg', {timeout: 60000});

  // Y1. The adapter: plain text in, plain text out, all on one Y.Text.
  const adapter = await page.evaluate(() => window.__yjs.adapter('= Titel\n\nText mit Ümlaut.\n'));
  check(
    adapter.before === false &&
      adapter.hydrated === true &&
      adapter.serialized === '= Titel\n\nText mit Ümlaut.\n' &&
      adapter.afterReset === false &&
      adapter.emptied === '' &&
      adapter.rehydrated === 'neu',
    `the adapter should hydrate once, serialize the text and reset: ${JSON.stringify(adapter)}`,
  );
  const emptyFile = await page.evaluate(() => window.__yjs.adapter(''));
  check(
    emptyFile.hydrated === true && emptyFile.serialized === '',
    `an empty file should count as hydrated, so nobody fills the room a second time: ${JSON.stringify(emptyFile)}`,
  );

  // Y2. The editor starts with the shared document, existing ones for reading.
  await previewShows('Testdokument');
  await page.click('button:has-text("Bearbeiten")');
  await page.waitForSelector('.cm-content', {timeout: 20000});
  const start = await docText();
  check(start.includes('= Testdokument'), 'the editor should show the text of the shared document');
  check(start.trimEnd() === (await peerText()).trimEnd(), 'both sides should start with the same text');

  // Y3. Own input reaches the other side and the preview; the content goes
  // to the wrapper through the session, not through update:currentContent.
  const OWN = 'Eigene Eingabe im Editor.';
  await typeAtEnd(`\n${OWN}`);
  check((await peerText()).endsWith(OWN), 'own input should arrive on the other side');
  await previewShows(OWN);
  check(
    (await page.evaluate(() => window.__yjs.reported())) === (await peerText()),
    'the serialized document should be the common text',
  );
  await page.waitForTimeout(1000);
  check(
    (await page.evaluate(() => window.__harness.emitted.length)) === 0,
    'with a Yjs session the editor should not emit update:currentContent',
  );
  check(
    !(await page.textContent('.typst-editor')).includes('Änderungen ausstehend'),
    'the pending mark should go away again with a Yjs session',
  );

  // Y4. Input of the other side appears in the editor and in the preview.
  // The pause closes the undo step of the own input above.
  const THEIRS = 'Zeile der anderen Person.';
  await page.evaluate((text) => window.__yjs.peerInsert(`\n\n${text}`), THEIRS);
  await page.waitForFunction(
    (wanted) => document.querySelector('.cm-content')?.textContent?.includes(wanted),
    THEIRS,
    {timeout: 5000},
  );
  await previewShows(THEIRS);
  await previewShows(OWN);

  // Y5. The cursor of the other person with their name.
  await page.evaluate(() => window.__yjs.peerCursor('Kim Kollegin', '#b3261e', 20));
  await page.waitForSelector('.cm-ySelectionCaret', {timeout: 5000});
  check(
    (await page.textContent('.cm-ySelectionCaret .cm-ySelectionInfo')) === 'Kim Kollegin',
    'the cursor of the other person should carry their name',
  );
  if (process.env.HARNESS_SCREENSHOTS) {
    await page.hover('.cm-ySelectionCaret');
    await page.screenshot({path: `${process.env.HARNESS_SCREENSHOTS}/yjs-fremder-cursor.png`});
  }

  // Y6. Undo takes back the own input only, with the button and the keyboard.
  await page.click('button[title="Rückgängig"]');
  let text = await docText();
  check(!text.includes(OWN) && text.includes(THEIRS), `undo should take back the own input only, got "${text.slice(-80)}"`);
  check(!(await peerText()).includes(OWN), 'the other side should see the undo');
  await page.click('button[title="Wiederholen"]');
  text = await docText();
  check(text.includes(OWN) && text.includes(THEIRS), 'redo should bring the own input back');
  await page.click('.cm-content');
  await page.keyboard.press('Control+z');
  text = await docText();
  check(!text.includes(OWN) && text.includes(THEIRS), 'Ctrl+Z should take back the own input only');
  await page.keyboard.press('Control+y');
  check((await docText()).includes(OWN), 'Ctrl+Y should bring the own input back');
  // Nothing of one's own left to undo: the text of the other person stays.
  for (let i = 0; i < 5; i++) await page.click('button[title="Rückgängig"]');
  text = await docText();
  check(text.includes(THEIRS) && !text.includes(OWN), 'undo should never take back the input of the other person');
  await page.click('button[title="Wiederholen"]');
  check((await docText()).includes(OWN), 'redo should still work after undoing everything');

  // Y7. A suggestion of the assistant is one undo step of its own, also
  // right next to typed text.
  const LINE = 'Der Text ist sehr lang und umstaendlich.';
  await typeAtEnd(`\n${LINE}`);
  const beforeSuggestion = await docText();
  await page.click('button[aria-label="Assistent"]');
  await page.waitForSelector('.ai-panel');
  await page.click('.cm-content');
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Shift+Home');
  await mock('POST', {text: '<vorschlag>\nDer Text ist kurz.\n</vorschlag>'});
  await page.click('[data-action="umformulieren"]');
  await page.waitForSelector('[data-ai="review"]');
  await page.click('[data-ai="send"]');
  await page.waitForSelector('[data-ai="apply"]', {timeout: 30000});
  await page.click('[data-ai="apply"]');
  await page.keyboard.press('End');
  await page.keyboard.type(' Nachsatz.');
  text = await docText();
  check(text.endsWith('Der Text ist kurz. Nachsatz.') && !text.includes(LINE), `the suggestion should replace the selection, got "${text.slice(-60)}"`);
  check((await peerText()).endsWith('Der Text ist kurz. Nachsatz.'), 'the suggestion should arrive on the other side');
  await page.click('button[title="Rückgängig"]');
  check((await docText()).endsWith('Der Text ist kurz.'), 'the first undo should take back what was typed after the suggestion');
  await page.click('button[title="Rückgängig"]');
  check((await docText()) === beforeSuggestion, 'one more undo should take the suggestion back completely, and nothing else');
  check((await docText()).includes(THEIRS), 'the text of the other person should still be there');

  // Y8. Saving goes through the wrapper as before.
  const saves = await page.evaluate(() => window.__harness.saves);
  await page.click('button[title="In OpenCloud speichern"]');
  await page.waitForFunction((count) => window.__harness.saves > count, saves, {timeout: 10000});

  // Y9. The session replaces the shared document (stale room): the editor
  // shows the new one and stays connected.
  await page.evaluate(() => window.__yjs.replace('= Neuer Raum\n'));
  await page.waitForFunction(() => document.querySelector('.cm-content')?.textContent?.includes('Neuer Raum'), null, {
    timeout: 5000,
  });
  check(!(await docText()).includes('Testdokument'), 'the editor should show the new shared document only');
  await typeAtEnd('\nWeiter im neuen Raum.');
  check((await peerText()).endsWith('Weiter im neuen Raum.'), 'input should reach the new shared document');
  await previewShows('Weiter im neuen Raum.');
  await page.evaluate(() => window.__yjs.peerInsert('\n\nAntwort im neuen Raum.'));
  await previewShows('Antwort im neuen Raum.');
  await page.click('button[title="Rückgängig"]');
  text = await docText();
  check(
    !text.includes('Weiter im neuen Raum.') && text.includes('Antwort im neuen Raum.'),
    'undo should work on the new shared document',
  );

  check(
    (await page.evaluate(() => window.__harness.emitted.length)) === 0,
    'with a Yjs session nothing should be emitted as update:currentContent',
  );
  const errors = await page.evaluate(() => window.__harness.errors);
  check(errors.length === 0, `page errors with a Yjs session: ${errors.join(' | ')}`);
  await mock('DELETE');
  await context.close();
}
