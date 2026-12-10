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

  // Y10. The bar (#39): nothing for a local session without people, then
  // the connection as the session reports it and the people of the room.
  check(
    (await page.locator('.collab-status').count()) === 0,
    'a local session without people should show nothing about editing together',
  );
  const statusLabel = async (state) => {
    await page.waitForSelector(`[data-collab-status="${state}"]`, {timeout: 5000});
    return (await page.textContent('.collab-connection')).trim();
  };
  await page.evaluate(() => window.__yjs.setStatus('connecting'));
  check((await statusLabel('connecting')) === 'Verbindet …', 'the bar should say that the session is connecting');
  await page.evaluate(() => window.__yjs.setStatus('connected'));
  check((await statusLabel('connected')) === 'Verbunden', 'the bar should say that the session is connected');
  check((await page.locator('.collab-person').count()) === 0, 'nobody is known in the room yet');
  const people = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.collab-person')].map((el) => ({
        title: el.getAttribute('title'),
        text: el.textContent.trim(),
        color: getComputedStyle(el).backgroundColor,
      })),
    );
  const peopleCount = (count) =>
    page.waitForFunction((n) => document.querySelectorAll('.collab-person').length === n, count, {timeout: 5000});
  await page.evaluate(() => {
    window.__yjs.selfUser('Alex Autor', '#1565c0');
    window.__yjs.peerUser('Kim Kollegin', '#b3261e');
  });
  await peopleCount(2);
  let present = await people();
  check(
    present[0].title === 'Alex Autor (Sie)' && present[0].text === 'AA' && present[1].title === 'Kim Kollegin',
    `the bar should list the own user first, then the others: ${JSON.stringify(present)}`,
  );
  check(present[1].color === 'rgb(179, 38, 30)', `a person should carry their colour, got ${present[1].color}`);
  if (process.env.HARNESS_SCREENSHOTS) {
    await page.screenshot({path: `${process.env.HARNESS_SCREENSHOTS}/yjs-status-anwesende.png`});
  }
  await page.evaluate(() => window.__yjs.peerLeave());
  await peopleCount(1);
  await page.evaluate(() => window.__yjs.peerUser('Kim Kollegin', '#b3261e'));
  await peopleCount(2);

  // Y11. The own cursor is reported while editing, and withdrawn for reading.
  const peerSeesCursor = (wanted) =>
    page.waitForFunction((seen) => window.__yjs.peerSeesCursor() === seen, wanted, {timeout: 5000}).then(
      () => true,
      () => false,
    );
  await page.click('.cm-content');
  check(await peerSeesCursor(true), 'the others should see the own cursor while editing');
  await page.click('button[aria-label="Lesemodus"]');
  check(await peerSeesCursor(false), 'the reading mode should withdraw the own cursor');
  await page.evaluate(() => window.__yjs.peerInsert('\n\nWährend des Lesens ergänzt.'));
  await previewShows('Während des Lesens ergänzt.');
  check(await peerSeesCursor(false), 'input of the others should not bring the own cursor back while reading');
  await page.click('button[aria-label="Bearbeiten"]');
  await page.click('.cm-content');
  check(await peerSeesCursor(true), 'back in the editor the own cursor should be reported again');

  // Y12. The session takes the write permission away (locked for reload):
  // the editor still receives, sends nothing and reports no cursor.
  await page.evaluate(() => window.__yjs.setReadOnly(true));
  check(await peerSeesCursor(false), 'a read-only editor should withdraw its cursor');
  let sent = await page.evaluate(() => window.__yjs.ownUpdates());
  const beforeLock = await peerText();
  await page.click('.cm-content');
  await page.keyboard.type('Darf nicht ankommen.');
  await page.evaluate(() => window.__yjs.peerInsert('\n\nTrotz Sperre empfangen.'));
  await page.waitForFunction(
    () => document.querySelector('.cm-content')?.textContent?.includes('Trotz Sperre empfangen.'),
    null,
    {timeout: 5000},
  );
  check(
    (await page.evaluate(() => window.__yjs.ownUpdates())) === sent &&
      (await peerText()) === `${beforeLock}\n\nTrotz Sperre empfangen.`,
    'a read-only editor should receive changes and send none',
  );
  check(!(await peerSeesCursor(true)), 'a read-only editor should not report a cursor, also with the focus');
  await page.evaluate(() => window.__yjs.setReadOnly(false));
  await typeAtEnd('\nWieder mit Schreibrecht.');
  check((await peerText()).endsWith('Wieder mit Schreibrecht.'), 'with the write permission back, input should be sent again');

  // Y13. Wiki navigation in a wrapper that keeps the editor: the file the
  // link leads to has a room of its own (a second pair of Y.Doc).
  const SECOND = '= Zweite Seite\n\nInhalt der zweiten Seite.\n';
  await page.evaluate((content) => window.__files.set('/zweite-seite.typ', content), SECOND);
  await page.evaluate(() => {
    window.__yjs.peerCursor('Kim Kollegin', '#b3261e', 3);
    window.__yjs.peerInsert('\n\n#link("zweite-seite.typ")[Zur zweiten Seite]');
  });
  await previewShows('Zur zweiten Seite');
  await page.waitForSelector('.cm-ySelectionCaret', {timeout: 5000});
  await page.click('.cm-content');
  check(await peerSeesCursor(true), 'before leaving, the own cursor is in the first room');
  const firstRoom = await peerText();
  const navs = await page.evaluate(() => window.__harness.wikiNav.length);
  const link = await page.evaluate(() => {
    const shadow = document.querySelector('.typst-preview')?.shadowRoot;
    const hrefOf = (a) => a.getAttribute('href') ?? a.getAttribute('xlink:href') ?? '';
    const anchor = [...(shadow?.querySelectorAll('a') ?? [])].find((a) => hrefOf(a).includes('zweite-seite'));
    if (!anchor) return null;
    anchor.scrollIntoView({block: 'center'});
    const rect = anchor.getBoundingClientRect();
    return {x: rect.x + rect.width / 2, y: rect.y + rect.height / 2};
  });
  check(link !== null, 'the preview should contain the wiki link');
  if (link) await page.mouse.click(link.x, link.y);
  await page.waitForFunction((count) => window.__harness.wikiNav.length > count, navs, {timeout: 5000});
  await previewShows('Inhalt der zweiten Seite.');
  check(!(await page.locator('.editor-pane').isVisible()), 'the existing page should open for reading, also with a session');
  check(
    (await page.evaluate(() => window.__yjs.previousText())) === firstRoom,
    'the document of the first room should stay as it was',
  );
  check((await peerText()) === SECOND, `the second room should hold the second file only, got "${await peerText()}"`);
  check(
    (await page.evaluate(() => window.__yjs.ownUpdates())) === 0,
    'opening the second document should write nothing into it',
  );
  check(
    !(await page.evaluate(() => window.__yjs.previousCursor())),
    'the own cursor should be withdrawn from the room that was left',
  );
  await page.click('button[aria-label="Bearbeiten"]');
  await page.waitForSelector('.cm-content', {timeout: 20000});
  check((await docText()).trimEnd() === SECOND.trimEnd(), `the editor should show the second document only, got "${await docText()}"`);
  check(
    (await page.locator('.cm-ySelectionCaret').count()) === 0,
    'the cursor of a person in the first room should not appear in the second',
  );
  check((await page.locator('.collab-person').count()) === 0, 'the people of the first room should not be listed in the second');
  // Undo history apart: nothing of the first document can be taken back here.
  for (let i = 0; i < 3; i++) await page.click('button[title="Rückgängig"]');
  check((await peerText()) === SECOND, 'undo should not reach into the history of the first document');
  await typeAtEnd('\nEingabe im zweiten Raum.');
  check((await peerText()).endsWith('Eingabe im zweiten Raum.'), 'input should reach the second room');
  check(await peerSeesCursor(true), 'the own cursor should be reported in the second room');
  check(
    (await page.evaluate(() => window.__yjs.previousText())) === firstRoom,
    'input in the second document should not reach the first',
  );
  await page.click('button[title="Rückgängig"]');
  check((await peerText()) === SECOND, 'undo should take back the input in the second document');

  // Y14. The connection breaks: the bar says so, typing and saving go on.
  await page.evaluate(() => window.__yjs.disconnect());
  check((await statusLabel('disconnected')) === 'Getrennt', 'the bar should say that the connection is gone');
  check(
    (await page.getAttribute('.collab-connection', 'title')).includes('speichert wie gewohnt'),
    'the hint should say that saving goes on',
  );
  const OFFLINE = 'Getippt ohne Verbindung.';
  await typeAtEnd(`\n${OFFLINE}`);
  check((await docText()).endsWith(OFFLINE), 'typing should go on without the connection');
  check(!(await peerText()).includes(OFFLINE), 'without the connection nothing reaches the other side');
  check(
    (await page.evaluate(() => window.__yjs.reported())).endsWith(OFFLINE),
    'the session should still report the content for saving',
  );
  await previewShows(OFFLINE);
  const savesOffline = await page.evaluate(() => window.__harness.saves);
  await page.click('button[title="In OpenCloud speichern"]');
  await page.waitForFunction((count) => window.__harness.saves > count, savesOffline, {timeout: 10000});
  if (process.env.HARNESS_SCREENSHOTS) {
    await page.screenshot({path: `${process.env.HARNESS_SCREENSHOTS}/yjs-getrennt.png`});
  }

  check(
    (await page.evaluate(() => window.__harness.emitted.length)) === 0,
    'with a Yjs session nothing should be emitted as update:currentContent',
  );
  const errors = await page.evaluate(() => window.__harness.errors);
  check(errors.length === 0, `page errors with a Yjs session: ${errors.join(' | ')}`);

  // Y15. A read-only file (share without write permission): it follows the
  // shared document and gives nothing to it, neither text nor cursor.
  await page.goto(`${BASE}/?yjs=1&readonly=1`, {waitUntil: 'networkidle'});
  await page.waitForSelector('.typst-preview svg', {timeout: 60000});
  await previewShows('Testdokument');
  await page.evaluate(() => {
    window.__yjs.setStatus('connected');
    window.__yjs.selfUser('Lea Leserin', '#2e7d32');
    window.__yjs.peerCursor('Kim Kollegin', '#b3261e', 5);
  });
  await page.evaluate(() => window.__yjs.peerInsert('\n\nNachtrag für die Leserin.'));
  await previewShows('Nachtrag für die Leserin.');
  await page.waitForFunction(() => document.querySelectorAll('.collab-person').length === 2, null, {timeout: 5000});
  check((await page.textContent('.collab-connection')).trim() === 'Verbunden', 'a reader should see the connection too');
  check((await page.textContent('.typst-editor')).includes('Schreibgeschützt'), 'the file should be marked read-only');
  check(
    (await page.evaluate(() => window.__yjs.ownUpdates())) === 0,
    'a read-only editor should write nothing into the shared document',
  );
  check(
    !(await page.evaluate(() => window.__yjs.peerSeesCursor())),
    'a read-only editor should report no cursor',
  );
  check(
    (await page.evaluate(() => window.__harness.emitted.length)) === 0,
    'a read-only editor should emit no content',
  );
  const readerErrors = await page.evaluate(() => window.__harness.errors);
  check(readerErrors.length === 0, `page errors of the read-only session: ${readerErrors.join(' | ')}`);

  // Y16. Wiki navigation as OpenCloud's AppWrapper does it: a new editor is
  // mounted for the next file and its room.
  await page.goto(`${BASE}/?yjs=1&wrapper=remount`, {waitUntil: 'networkidle'});
  await page.waitForSelector('.typst-preview svg', {timeout: 60000});
  await previewShows('Testdokument');
  const firstFile = await peerText();
  await page.evaluate((content) => window.__files.set('/zweite-seite.typ', content), SECOND);
  const remountLink = await page.evaluate(() => {
    const shadow = document.querySelector('.typst-preview')?.shadowRoot;
    const hrefOf = (a) => a.getAttribute('href') ?? a.getAttribute('xlink:href') ?? '';
    const anchor = [...(shadow?.querySelectorAll('a') ?? [])].find((a) => hrefOf(a).includes('zweite-seite'));
    if (!anchor) return null;
    anchor.scrollIntoView({block: 'center'});
    const rect = anchor.getBoundingClientRect();
    return {x: rect.x + rect.width / 2, y: rect.y + rect.height / 2};
  });
  check(remountLink !== null, 'the test document should contain the wiki link');
  if (remountLink) await page.mouse.click(remountLink.x, remountLink.y);
  await previewShows('Inhalt der zweiten Seite.');
  check((await peerText()) === SECOND, 'the new editor should leave the second document as it is');
  check(
    (await page.evaluate(() => window.__yjs.previousText())) === firstFile,
    'the first document should stay as it was after the change of editor',
  );
  await page.click('button[aria-label="Bearbeiten"]');
  await typeAtEnd('\nIm neuen Editor getippt.');
  check((await peerText()).endsWith('Im neuen Editor getippt.'), 'the new editor should be bound to the second room');
  check(
    (await page.evaluate(() => window.__yjs.previousText())) === firstFile,
    'input in the new editor should not reach the first document',
  );
  const remountErrors = await page.evaluate(() => window.__harness.errors);
  check(remountErrors.length === 0, `page errors after the change of editor: ${remountErrors.join(' | ')}`);

  await mock('DELETE');
  await context.close();
}
