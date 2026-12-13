// Kör hela appen i jsdom mot den byggda filen — samma artefakt som telefonen
// får. Testar instruktörens verkliga arbetsgång: tiderna för hela linjen
// först, poängen efteråt.
import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';

const FIL = path.join(import.meta.dirname, '..', 'docs', 'index.html');
let dom, doc, win;

const PERSONER = [
  { id: 'p1', namn: 'Ek, Anna', forband: '1. plut', skapad: '' },
  { id: 'p2', namn: 'Berg, Bo', forband: '1. plut', skapad: '' },
  { id: 'p3', namn: 'Craf, Cia', forband: '2. plut', skapad: '' },
];

/**
 * Startar appen med ett register som redan finns — precis som en telefon som
 * använts förut. Datat måste ligga i localStorage INNAN skripten kör: appen
 * läser lagret en gång vid start och håller det i minnet därefter.
 */
function starta(personer = PERSONER) {
  dom = new JSDOM(fs.readFileSync(FIL, 'utf8'), {
    runScripts: 'dangerously',
    url: 'https://exempel.test/',
    pretendToBeVisual: true,
    beforeParse(window) {
      // Frågorna om kort tid och noll träffar besvaras ja, utom i prov som säger annat.
      window.confirm = () => true;
      window.localStorage.setItem('fm-kompetensprov', JSON.stringify({
        version: 1, personer, omgangar: [], resultat: [],
      }));
    },
  });
  win = dom.window;
  doc = win.document;
}

/** Hittar en knapp på synlig text. Gränssnittet är på svenska och testet ska
 *  gå sönder om texten ändras till något obegripligt. */
function knapp(text, rot = doc) {
  const alla = [...rot.querySelectorAll('button')];
  const traff = alla.find((b) => b.textContent.replace(/\s+/g, ' ').trim().includes(text));
  if (!traff) {
    throw new Error(`Ingen knapp med texten "${text}". Fanns: ` +
      alla.map((b) => JSON.stringify(b.textContent.replace(/\s+/g, ' ').trim())).join(', '));
  }
  return traff;
}

function klicka(text, rot = doc) {
  knapp(text, rot).click();
}

/** Hemknappen bär en ritad ikon och alltså ingen text — den hämtas på id. */
function hem() {
  doc.querySelector('#hem').click();
}

/** Vallistans huvudknapp — "Registrera … för första skytt" i början av en
 *  omgång, "Nästa som saknar …" därefter. Proven bryr sig om vad den GÖR;
 *  orden provas för sig. */
function nastaIListan() {
  doc.querySelector('#bottenrad .knapp.primar').click();
}

function rader() {
  return [...doc.querySelectorAll('#app .skyttrad')];
}

/** Bockar i alla skyttar. Listan ritas om vid varje klick, så raderna måste
 *  hämtas på nytt mellan trycken — precis som ett finger gör på riktigt. */
function bockaIAlla() {
  for (let i = 0; i < rader().length; i++) {
    const rad = rader()[i];
    if (!rad.className.includes('klar')) rad.click();
  }
}

function lagret() {
  return JSON.parse(win.localStorage.getItem('fm-kompetensprov'));
}

/** Knappar in en tid på sifferknappsatsen, tecken för tecken. */
function knappaTid(text) {
  for (const tecken of text) klicka(tecken === ',' ? ',' : tecken, doc.querySelector('.knappsats'));
}

/** Håller in en rad tills soptunnan läggs fram. Ett dy skilt från noll är en
 *  skrollning, och ska inte ge någon soptunna. */
async function hall(rad, dy = 0) {
  const peka = (typ, y) => rad.dispatchEvent(
    new win.MouseEvent(typ, { bubbles: true, clientX: 50, clientY: y }));
  peka('pointerdown', 100);
  peka('pointermove', 100 + dy);
  await new Promise((r) => setTimeout(r, 600));
  peka('pointerup', 100 + dy);
}

/** Soptunnan som långtrycket lade fram, om någon ligger framme. */
function soptunna() {
  return doc.querySelector('[data-soptunna]');
}

/** Trycker n gånger på en zonknapp. */
function knappaZon(bokstav, antal) {
  const z = [...doc.querySelectorAll('.zonknapp')].find((b) => b.dataset.zon === bokstav);
  assert.ok(z, `zonknapp ${bokstav} saknas`);
  for (let i = 0; i < antal; i++) z.click();
  return z;
}

beforeEach(() => { starta(); });

test('startsidan visar att inget finns ännu', () => {
  assert.match(doc.querySelector('#app').textContent, /Inga omgångar ännu/);
  assert.ok(knapp('Ny omgång'));
});

test('en omgång läggs upp med valda deltagare i skjutordning', () => {
  klicka('+ Ny omgång');
  assert.equal(rader().length, 3, 'alla tre skyttarna ska gå att bocka i');
  doc.querySelector('#plats').value = 'Hätilä';
  doc.querySelector('#instruktor').value = 'S. Eriksson';
  rader()[0].click();   // Berg (sorteras på namn)
  rader()[1].click();   // Craf
  klicka('Starta omgången');

  const d = lagret();
  assert.equal(d.omgangar.length, 1);
  assert.equal(d.omgangar[0].deltagare.length, 2);
  assert.equal(d.omgangar[0].plats, 'Hätilä', 'texten ska överleva ibockningen');
  assert.equal(d.omgangar[0].instruktor, 'S. Eriksson');
  assert.equal(d.omgangar[0].gren, 'pist');
});

test('en omgång kan sparas utan att startas och plockas fram sedan', () => {
  klicka('+ Ny omgång');
  doc.querySelector('#plats').value = 'Hätilä';
  bockaIAlla();
  klicka('Spara utan att starta');

  // Sparad, men appen ska ha lämnat oss på startsidan i stället för i omgången
  const d = lagret();
  assert.equal(d.omgangar.length, 1, 'omgången ska ha skapats');
  assert.equal(d.omgangar[0].deltagare.length, 3, 'skjutordningen följer med');
  assert.equal(d.omgangar[0].plats, 'Hätilä');
  assert.equal(d.resultat.length, 0, 'ingenting får ha börjat');
  assert.match(doc.querySelector('#app').textContent, /Omgångar/);
  assert.equal(rader().length, 1, 'startsidan visar den sparade omgången');
  assert.match(rader()[0].textContent, /ej påbörjad/,
    'en omgång utan resultat ska inte se ut som ett skjutlag där ingen klarade sig');
  assert.doesNotMatch(rader()[0].textContent, /godkända/);

  // Formuläret får inte ligga kvar i historiken: ett tryck på bakåt och sedan
  // på Spara igen skulle ge en dubblett av omgången.
  assert.equal(win.history.state.namn, 'start');
  assert.equal(win.history.length, 2,
    'startsidan ska ha ERSATT formuläret i historiken, inte lagts ovanpå');

  // Och den öppnas som vilken omgång som helst, i tidläget
  rader()[0].click();
  nastaIListan();
  assert.match(doc.querySelector('#underrubrik').textContent, /Tid/);
  knappaTid('11,20');
  klicka('Spara & nästa skytt');
  assert.equal(lagret().omgangar.length, 1, 'fortfarande bara en omgång');

  hem();
  assert.match(rader()[0].textContent, /godkända/, 'nu är den påbörjad');
});

test('en omgång kan sparas tom och fyllas på när linjen står där', () => {
  klicka('+ Ny omgång');
  assert.ok(knapp('Starta omgången').disabled, 'utan deltagare finns inget att starta');
  klicka('Spara utan att starta');
  assert.equal(lagret().omgangar[0].deltagare.length, 0);

  rader()[0].click();
  assert.match(doc.querySelector('#app').textContent, /Inga deltagare i omgången/);
  nastaIListan();
  assert.match(doc.body.textContent, /Inga deltagare ännu/,
    'huvudknappen ska säga vad som saknas, inte "alla har en tid"');

  klicka('+ Lägg till skytt');
  rader()[0].click();          // ur registret, hamnar på tavla 1
  assert.equal(lagret().omgangar[0].deltagare.length, 1);
  nastaIListan();
  assert.equal(doc.querySelector('#rubrik .nr').textContent, '1.');
});

/** Klistrar in i importrutan — värdet plus den input-händelse ett riktigt
 *  inklistrande utlöser, som är det granskningen lyssnar på. */
function klistraIn(text) {
  const falt = doc.querySelector('#importtext');
  falt.value = text;
  falt.dispatchEvent(new win.Event('input', { bubbles: true }));
  return falt;
}

test('en lista klistras in, granskas och läggs till i registret', () => {
  starta([]);                                   // tomt register
  klicka('Lägg till & hantera skyttar');
  klicka('Importera lista');
  klistraIn('Ek, Anna\nBerg, Bo; 1. plut\nCraf, Cia; 2. plut; CiaCra05');

  // Granskningen ska stå framme INNAN något skrivs, och knappen räkna
  const granskning = doc.querySelector('#granskning').textContent;
  assert.match(granskning, /Ek, Anna/);
  assert.match(granskning, /CiaCra05/);
  assert.equal(lagret().personer.length, 0, 'granskningen får inte skriva något');

  klicka('Lägg till 3 skyttar');
  const p = lagret().personer;
  assert.equal(p.length, 3);
  assert.deepEqual(p.map((x) => x.namn).sort(), ['Berg, Bo', 'Craf, Cia', 'Ek, Anna']);
  assert.equal(p.find((x) => x.namn === 'Craf, Cia').forband, '2. plut');
  assert.equal(p.find((x) => x.namn === 'Craf, Cia').fmid, 'CiaCra05');
  assert.equal(p.find((x) => x.namn === 'Ek, Anna').forband, '', 'bara namn är tillåtet');
  assert.match(doc.querySelector('#app').textContent, /Berg, Bo/,
    'appen ska ha gått tillbaka till registret där de nu står');
});

test('samma lista två gånger ger inte registret i dubbel upplaga', () => {
  klicka('Lägg till & hantera skyttar');
  klicka('Importera lista');
  // PERSONER-registret finns redan; Ek och Berg är alltså dubbletter
  klistraIn('Ek, Anna\nBerg, Bo\nDahl, Dan');

  const granskning = doc.querySelector('#granskning').textContent;
  assert.match(granskning, /2 rader hoppas över/);
  assert.match(granskning, /Ek, Anna/);

  klicka('Lägg till 1 skytt');
  assert.equal(lagret().personer.length, 4, 'bara Dahl ska ha tillkommit');
  assert.equal(lagret().personer.filter((p) => p.namn === 'Ek, Anna').length, 1);
});

test('en lista där allt redan finns går inte att lägga till', () => {
  klicka('Lägg till & hantera skyttar');
  klicka('Importera lista');
  klistraIn('Ek, Anna\nBerg, Bo');
  const knappen = doc.querySelector('#bottenrad .knapp.primar');
  assert.ok(knappen.disabled, 'ingenting att lägga till ska betyda en död knapp');
  assert.match(doc.querySelector('#granskning').textContent, /Ingenting/);

  klistraIn('Dahl, Dan');
  assert.ok(!knappen.disabled, 'och den ska vakna när något nytt kommer in');
});

test('rader utan namn pekas ut med radnummer i stället för att tigas ihjäl', () => {
  starta([]);
  klicka('Lägg till & hantera skyttar');
  klicka('Importera lista');
  klistraIn('Ek, Anna\n;1. plut\nBerg, Bo');
  assert.match(doc.querySelector('#granskning').textContent, /1 rad utan namn/);
  assert.match(doc.querySelector('#granskning').textContent, /rad 2/);

  klicka('Lägg till 2 skyttar');
  assert.equal(lagret().personer.length, 2, 'de dugliga raderna ska in ändå');
});

test('Rensa tömmer rutan och granskningen med den', () => {
  klicka('Lägg till & hantera skyttar');
  klicka('Importera lista');
  klistraIn('Dahl, Dan');
  assert.match(doc.querySelector('#granskning').textContent, /Dahl, Dan/);
  klicka('Rensa');
  assert.equal(doc.querySelector('#importtext').value, '');
  assert.equal(doc.querySelector('#granskning').textContent.trim(), '');
  assert.ok(doc.querySelector('#bottenrad .knapp.primar').disabled);
});

test('importerade skyttar går direkt att bocka i en omgång', () => {
  starta([]);
  klicka('Lägg till & hantera skyttar');
  klicka('Importera lista');
  klistraIn('1. Ek, Anna\n2. Berg, Bo');
  klicka('Lägg till 2 skyttar');

  klicka('+ Ny omgång');
  assert.equal(rader().length, 2, 'de ska stå i ibockningslistan');
  bockaIAlla();
  klicka('Starta omgången');
  assert.equal(lagret().omgangar[0].deltagare.length, 2);
});

test('en fil läses in i telefonen och hamnar i samma ruta som en inklistring', async () => {
  starta([]);
  klicka('Lägg till & hantera skyttar');
  klicka('Importera lista');

  // Filväljaren går inte att öppna från ett prov; filen läggs i stället direkt
  // på fältet, vilket är precis vad väljaren gör när användaren valt.
  const fil = new win.File(['Ek, Anna;1. plut\nBerg, Bo'], 'skjutlag.csv', { type: 'text/csv' });
  const valjare = doc.querySelector('#importfil');
  Object.defineProperty(valjare, 'files', { value: [fil], configurable: true });
  valjare.dispatchEvent(new win.Event('change', { bubbles: true }));
  // FileReader är asynkron — texten är inte framme förrän den läst klart
  await new Promise((r) => setTimeout(r, 50));

  assert.match(doc.querySelector('#importtext').value, /Ek, Anna/);
  assert.match(doc.querySelector('#granskning').textContent, /1\. plut/,
    'granskningen ska ha uppdaterats av inläsningen, inte bara fältet');
  klicka('Lägg till 2 skyttar');
  assert.equal(lagret().personer.length, 2);
});

// --- ett tryck i ett fält är inte ett tryck på en knapp ----------------------

test('ett tryck i formulärets fält ritar inte om det', () => {
  // body bar en gång data-vy med vyns namn, och varje klick på sidan
  // matchade då navigeringsknapparnas [data-vy] — formuläret ritades om och
  // det ifyllda försvann innan tangentbordet hann upp.
  starta();
  klicka('+ Ny omgång');
  klicka('Craf, Cia');
  for (const id of ['gren', 'datum', 'plats', 'instruktor']) {
    const falt = doc.querySelector('#' + id);
    falt.click();
    assert.equal(doc.querySelector('#' + id), falt, `trycket i #${id} ritade om formuläret`);
  }
  doc.querySelector('#plats').value = 'Hätilä';
  doc.querySelector('#app h2').click();          // ett tryck på tom yta
  assert.equal(doc.querySelector('#plats').value, 'Hätilä');
  assert.match(knapp('Starta omgången').textContent, /1 skytt/,
    'ibockningen får inte nollas av ett tryck bredvid');
});

// --- uppgifterna i en befintlig omgång går att rätta -------------------------

test('instruktör, plats och datum går att ändra i en befintlig omgång', () => {
  starta();
  klicka('+ Ny omgång');
  doc.querySelector('#plats').value = 'Hätilä';
  doc.querySelector('#instruktor').value = 'A. Andersson';
  klicka('Ek, Anna');
  klicka('Starta omgången');

  klicka('Ändra uppgifter');
  assert.equal(doc.querySelector('#instruktor').value, 'A. Andersson', 'formuläret visar det sparade');
  doc.querySelector('#instruktor').value = ' S. Eriksson ';
  doc.querySelector('#plats').value = 'Kungsängen';
  doc.querySelector('#datum').value = '2026-12-20';
  klicka('Spara');

  const o = lagret().omgangar[0];
  assert.equal(o.instruktor, 'S. Eriksson');
  assert.equal(o.plats, 'Kungsängen');
  assert.equal(o.datum, '2026-12-20');
  assert.ok(knapp('Ändra uppgifter'), 'tillbaka i vallistan');
});

test('utan datum sparas ingenting', () => {
  starta();
  klicka('+ Ny omgång');
  klicka('Ek, Anna');
  klicka('Starta omgången');
  const fore = lagret().omgangar[0].datum;
  klicka('Ändra uppgifter');
  doc.querySelector('#datum').value = '';
  klicka('Spara');
  assert.equal(lagret().omgangar[0].datum, fore);
  assert.ok(doc.querySelector('#datum'), 'formuläret står kvar');
});

test('provet byts fritt utan resultat, men bara mellan AK 50 och 30 m med', () => {
  starta();
  klicka('+ Ny omgång');
  klicka('Ek, Anna');
  klicka('Starta omgången');
  klicka('Ändra uppgifter');
  const grenar = () => [...doc.querySelectorAll('#gren option')].map((x) => x.value);
  assert.deepEqual(grenar(), ['pist', 'ak', 'ak30'], 'ingenting inknappat: alla prov');
  doc.querySelector('#gren').value = 'ak';
  klicka('Spara');
  assert.equal(lagret().omgangar[0].gren, 'ak');

  // Ett påbörjat försök räcker för att pistolen ska försvinna ur valet.
  nastaIListan();
  klicka('1');
  klicka('Spara & tillbaka');
  klicka('Ändra uppgifter');
  assert.deepEqual(grenar(), ['ak', 'ak30']);
});

// --- importen inifrån en omgång: listans ordning ÄR skjutordningen ---------

test('en lista importerad i en omgång bockar i skyttarna i listans ordning', () => {
  starta([]);
  klicka('+ Ny omgång');
  doc.querySelector('#plats').value = 'Hätilä';
  doc.querySelector('#instruktor').value = 'S. Eriksson';
  klicka('Importera lista');
  // Baklänges mot bokstavsordningen, så att provet visar att det är LISTANS
  // ordning som gäller och inte registrets sortering
  klistraIn('Craf, Cia\nBerg, Bo\nEk, Anna');
  klicka('Lägg till 3 skyttar i omgången');

  // Tillbaka i omgången, med det ifyllda kvar
  assert.equal(doc.querySelector('#plats').value, 'Hätilä',
    'den halvt ifyllda omgången får inte tappas av en avstickare till importen');
  assert.equal(doc.querySelector('#instruktor').value, 'S. Eriksson');

  klicka('Starta omgången');
  const namn = lagret().omgangar[0].deltagare.map((id) =>
    lagret().personer.find((p) => p.id === id).namn);
  assert.deepEqual(namn, ['Craf, Cia', 'Berg, Bo', 'Ek, Anna'],
    'tavla 1 ska vara den som stod först i listan');
});

test('kända skyttar bockas i utan att skapas en gång till', () => {
  klicka('+ Ny omgång');
  klicka('Importera lista');
  // Ek och Berg finns i registret, Dahl gör det inte
  klistraIn('Ek, Anna\nDahl, Dan\nBerg, Bo');
  assert.match(doc.querySelector('#granskning').textContent,
    /2 rader står redan i registret och bockas bara i/);

  klicka('Lägg till 3 skyttar i omgången');
  assert.equal(lagret().personer.length, 4, 'bara Dahl ska ha tillkommit');

  klicka('Starta omgången');
  const namn = lagret().omgangar[0].deltagare.map((id) =>
    lagret().personer.find((p) => p.id === id).namn);
  assert.deepEqual(namn, ['Ek, Anna', 'Dahl, Dan', 'Berg, Bo']);
});

test('en lista med bara kända namn går att bocka i, till skillnad från i registret', () => {
  klicka('+ Ny omgång');
  klicka('Importera lista');
  klistraIn('Ek, Anna\nBerg, Bo');
  const knappen = () => doc.querySelector('#bottenrad .knapp.primar');
  assert.ok(!knappen().disabled,
    'inget nytt att skapa, men allt att bocka i — knappen ska leva');
  assert.match(knappen().textContent, /2 skyttar i omgången/);
});

test('den som redan är ibockad behåller sin tavla när importen körs', () => {
  klicka('+ Ny omgång');
  rader()[0].click();                       // Berg först, för hand
  klicka('Importera lista');
  klistraIn('Craf, Cia\nBerg, Bo');
  klicka('Lägg till 2 skyttar i omgången');

  klicka('Starta omgången');
  const namn = lagret().omgangar[0].deltagare.map((id) =>
    lagret().personer.find((p) => p.id === id).namn);
  assert.deepEqual(namn, ['Berg, Bo', 'Craf, Cia'],
    'Berg satt redan på tavla 1 och ska inte flyttas av importen');
});

test('Tillbaka till omgången lämnar den ifyllda omgången orörd', () => {
  klicka('+ Ny omgång');
  doc.querySelector('#plats').value = 'Hätilä';
  rader()[0].click();
  klicka('Importera lista');
  klistraIn('Dahl, Dan');
  klicka('Tillbaka till omgången');

  assert.equal(doc.querySelector('#plats').value, 'Hätilä');
  assert.equal(lagret().personer.length, 3, 'inget får ha skapats på vägen');
  assert.match(knapp('Starta omgången').textContent, /\(1 skytt\)/,
    'ibockningen ska stå kvar');
});

test('pilarna vid namnet stegar en tavla åt vardera hållet', () => {
  klicka('+ Ny omgång');
  bockaIAlla();
  klicka('Starta omgången');
  nastaIListan();

  const bak = () => doc.querySelector('#stegabak');
  const fram = () => doc.querySelector('#stegafram');
  const tavla = () => doc.querySelector('#rubrik .nr').textContent;

  assert.equal(tavla(), '1.', 'tidfönstret öppnar på första tavlan');
  assert.equal(bak().hidden, false, 'pilarna hör hemma i tidfönstret');
  assert.ok(bak().disabled, 'bakåt från första tavlan finns ingenstans att gå');
  assert.ok(!fram().disabled);

  // Framåt, knappa in en tid, och tillbaka igen — tiden ska ha följt med
  fram().click();
  assert.equal(tavla(), '2.');
  knappaTid('9,80');
  bak().click();
  assert.equal(tavla(), '1.', 'stegningen går tillbaka en tavla');
  assert.equal(lagret().resultat.find((r) => r.tid === 9.8).tid, 9.8,
    'den påbörjade tiden sparas på vägen, som när hemknappen trycks');
  assert.equal(doc.querySelector('.tidvisning').textContent.trim(), '0,00 s',
    'och tavla 1 står kvar utan tid');

  // Hela vägen ut till sista tavlan, där framåtpilen slocknar
  fram().click();
  fram().click();
  assert.equal(tavla(), '3.');
  assert.ok(fram().disabled, 'sista tavlan har ingen nästa');
  assert.ok(!bak().disabled);

  hem();
  assert.equal(bak().hidden, true, 'pilarna syns inte utanför tidfönstret');
});

test('tidssvepet går genom hela linjen utan omvägar', () => {
  klicka('+ Ny omgång');
  bockaIAlla();
  klicka('Starta omgången');
  assert.equal(rader().length, 3, 'vallistan visar alla tre');

  nastaIListan();
  const forsta = doc.querySelector('#rubrik').textContent;
  knappaTid('11,20');
  assert.match(doc.querySelector('.tidvisning').textContent, /11,20/);
  klicka('Spara & nästa skytt');

  const andra = doc.querySelector('#rubrik').textContent;
  assert.notEqual(andra, forsta, 'appen ska ha gått vidare till nästa skytt');
  knappaTid('9,80');
  klicka('Spara & nästa skytt');
  knappaTid('14,05');
  // Sista tiden: knappen leder vidare till poängsteget i stället
  klicka('Spara & börja med poängen');
  assert.match(doc.body.textContent, /Alla har en tid/);
  assert.match(doc.querySelector('#underrubrik').textContent, /Poäng · försök 1/);

  const tider = lagret().resultat.map((r) => r.tid).sort((a, b) => a - b);
  assert.deepEqual(tider, [9.8, 11.2, 14.05]);
  assert.equal(lagret().resultat.filter((r) => r.registrerad).length, 0,
    'inget får vara registrerat förrän poängen är inne');
});

test('poängsvepet börjar om från första skytten och räknar kvoten', () => {
  klicka('+ Ny omgång');
  bockaIAlla();
  klicka('Starta omgången');
  // Tider på alla tre
  for (const tid of ['11,20', '9,80', '14,05']) {
    nastaIListan();
    knappaTid(tid);
    klicka('Spara & tillbaka');
  }

  klicka('POÄNG');
  nastaIListan();
  const forstaIPoang = doc.querySelector('#rubrik').textContent;
  assert.match(doc.querySelector('#underrubrik').textContent, /Poäng · försök 1/);

  // Pistol: fyra i kroppen, två i huvudet
  knappaZon('B', 4);
  knappaZon('A', 2);
  assert.equal(doc.querySelector('#poangsumma').textContent, '26 p');
  // 26 p på 11,20 s → 2,32
  assert.equal(doc.querySelector('#pkvarde').textContent, '2,32');
  assert.ok(doc.querySelector('#pkvarde').classList.contains('g'), 'godkänt ska visas grönt');
  assert.equal(doc.querySelector('#brister').textContent, '');

  klicka('Registrera');
  assert.match(doc.body.textContent, /GODKÄND/);
  assert.notEqual(doc.querySelector('#rubrik').textContent, forstaIPoang,
    'nästa skytt som väntar på poäng ska öppnas direkt');

  const klart = lagret().resultat.filter((r) => r.registrerad);
  assert.equal(klart.length, 1);
  assert.deepEqual(klart[0].traffar, { B: 4, A: 2 });
});

test('knappen bär skyttens förnamn, inte efternamnet med kommat kvar', () => {
  klicka('+ Ny omgång');
  bockaIAlla();
  klicka('Starta omgången');
  nastaIListan();
  // Registret skrivs "Efternamn, Förnamn". Ett naivt split(' ')[0] gav "Ek,"
  // på knappen — efternamn plus kommatecken, alltså varken det ena eller det
  // andra. Skyttarna sorteras på namn, så tavla 1 är Berg, Bo.
  assert.match(knapp('Poäng för').textContent, /Poäng för Bo$/);
});

test('entalsformerna säger "1 skytt", inte "1 skyttar"', async () => {
  starta([{ id: 'p1', namn: 'Ek, Anna', forband: '', skapad: '' }]);
  klicka('Appinställningar');
  assert.match(doc.querySelector('#app').textContent, /1 skytt(?! )/,
    'inställningarnas sammanfattning ska böja rätt');
  assert.doesNotMatch(doc.querySelector('#app').textContent, /1 skyttar/);

  win.confirm = () => true;
  hem();
  klicka('Lägg till & hantera skyttar');
  klicka('Radera alla');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(lagret().personer.length, 0);
  assert.match(doc.querySelector('.flash').textContent, /^1 skytt raderad\.$/);
});

test('för få träffar i en målyta underkänns oavsett fart', () => {
  klicka('+ Ny omgång');
  rader()[0].click();
  klicka('Starta omgången');
  nastaIListan();
  knappaTid('5,00');
  klicka('Poäng för');            // knappen bär skyttens förnamn

  knappaZon('B', 4);              // kroppen full, huvudet tomt
  assert.match(doc.querySelector('#brister').textContent, /AH: 0 av 2 träff/);
  assert.ok(doc.querySelector('#pkvarde').classList.contains('u'));
  knappaZon('A', 2);
  assert.equal(doc.querySelector('#brister').textContent, '');
});

test('långt tryck nollar en zon', async () => {
  klicka('+ Ny omgång');
  rader()[0].click();
  klicka('Starta omgången');
  nastaIListan();
  knappaTid('5,00');
  klicka('Poäng för');

  const b = knappaZon('B', 3);
  assert.equal(b.querySelector('.antal').textContent, '3');
  b.dispatchEvent(new win.Event('pointerdown', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 700));
  assert.equal(b.querySelector('.antal').textContent, '0');
  assert.equal(doc.querySelector('#poangsumma').textContent, '0 p');
});

test('andra försöket lägger sig bredvid det första, inte ovanpå', () => {
  klicka('+ Ny omgång');
  rader()[0].click();
  klicka('Starta omgången');
  nastaIListan();
  knappaTid('20,00');
  klicka('Poäng för');
  knappaZon('C', 4);
  knappaZon('H', 2);
  klicka('Registrera');       // 14 p / 20 s = 0,70 → underkänd

  assert.match(doc.querySelector('#app').textContent, /underkänd/i);
  klicka('+ Nytt försök');
  assert.match(doc.querySelector('#underrubrik').textContent, /försök 2/);
  knappaTid('10,00');
  klicka('Poäng för');
  knappaZon('B', 4);
  knappaZon('A', 2);
  klicka('Registrera');

  const alla = lagret().resultat.filter((r) => r.registrerad);
  assert.equal(alla.length, 2, 'båda försöken ska finnas kvar');
  assert.deepEqual(alla.map((r) => r.forsok).sort(), [1, 2]);
  assert.match(doc.querySelector('#app').textContent, /godkänd/i);
});

test('ett fjärde försök går att skjuta — appen spärrar inte antalet omtag', () => {
  klicka('+ Ny omgång');
  rader()[0].click();
  klicka('Starta omgången');
  nastaIListan();

  // Fyra underkända försök i rad. Den gamla gränsen låg vid tre, och tog
  // bort knappen efter det tredje — då gick det som faktiskt sköts inte
  // längre att skriva in.
  for (let i = 1; i <= 4; i++) {
    if (i > 1) klicka('+ Nytt försök');
    knappaTid('20,00');
    klicka('Poäng för');
    knappaZon('C', 4);
    knappaZon('H', 2);          // 14 p / 20 s = 0,70 → underkänd
    klicka('Registrera');
    assert.equal(lagret().resultat.filter((r) => r.registrerad).length, i,
      `försök ${i} ska ha registrerats`);
    assert.ok(knapp('+ Nytt försök'), `knappen ska finnas kvar efter försök ${i}`);
  }

  assert.match(doc.querySelector('#app').textContent, /4 försök/,
    'raden räknar alla fyra');
});

test('vapenhantering underkänner även en perfekt serie', () => {
  klicka('+ Ny omgång');
  rader()[0].click();
  klicka('Starta omgången');
  nastaIListan();
  knappaTid('8,00');
  klicka('Poäng för');
  knappaZon('B', 4);
  knappaZon('A', 2);
  assert.ok(doc.querySelector('#pkvarde').classList.contains('g'));

  const ruta = doc.querySelector('#vapen');
  ruta.checked = true;
  ruta.dispatchEvent(new win.Event('change', { bubbles: true }));
  assert.match(doc.querySelector('#brister').textContent, /vapenhantering/i);
  assert.ok(doc.querySelector('#pkvarde').classList.contains('u'));
});

test('automatkarbin har en enda målyta med nio träff', () => {
  klicka('+ Ny omgång');
  doc.querySelector('#gren').value = 'ak';
  rader()[0].click();
  klicka('Starta omgången');
  assert.match(doc.querySelector('#underrubrik').textContent, /Delmoment 12.*krav PK 1,00/);
  nastaIListan();
  knappaTid('24,50');
  klicka('Poäng för');
  assert.equal(doc.querySelectorAll('.zongrupp').length, 1, 'ak har bara en målyta');
  knappaZon('B', 5);
  knappaZon('C', 4);
  assert.equal(doc.querySelector('#poangsumma').textContent, '32 p');
  assert.equal(doc.querySelector('#pkvarde').textContent, '1,31');
});

test('automatkarbin på 30 m är samma prov med kravet 1,3', () => {
  klicka('+ Ny omgång');
  doc.querySelector('#gren').value = 'ak30';
  rader()[0].click();
  klicka('Starta omgången');
  assert.match(doc.querySelector('#underrubrik').textContent, /Delmoment 12.*30 m.*krav PK 1,30/);
  nastaIListan();
  knappaTid('24,50');
  klicka('Poäng för');
  assert.equal(doc.querySelectorAll('.zongrupp').length, 1, 'samma enda målyta som på 50 m');
  knappaZon('B', 5);
  knappaZon('C', 4);
  // 32 p / 24,50 s = 1,31 — hade räckt med marginal på 50 m, och räcker
  // precis på 30 m.
  assert.equal(doc.querySelector('#pkvarde').textContent, '1,31');
  klicka('Registrera');
  assert.match(doc.querySelector('#app').textContent, /godkänd/i);
});

test('30-metersprovet underkänner en tid som hade godkänts på 50 m', () => {
  klicka('+ Ny omgång');
  doc.querySelector('#gren').value = 'ak30';
  rader()[0].click();
  klicka('Starta omgången');
  nastaIListan();
  knappaTid('26,00');
  klicka('Poäng för');
  knappaZon('B', 5);
  knappaZon('C', 4);
  assert.equal(doc.querySelector('#pkvarde').textContent, '1,23');   // ≥ 1,0 men < 1,3
  klicka('Registrera');
  assert.match(doc.querySelector('#app').textContent, /underkänd/i);
});

test('en ny skytt läggs upp i en ruta där två av tre fält är valfria', async () => {
  klicka('Lägg till & hantera skyttar');
  klicka('+ Ny skytt');
  const ruta = doc.querySelector('.modal');
  assert.ok(ruta, 'rutan ska ligga ovanpå vyn, inte ersätta den');
  assert.equal(ruta.querySelector('#nyttForband').placeholder, 'valfritt');
  assert.equal(ruta.querySelector('#nyttFmid').placeholder, 'valfritt');
  assert.match(ruta.textContent, /Fmid\/Anstnr/, 'fältet heter som i exporten');

  // Utan namn finns ingen skytt att spara — rutan står kvar och pekar ut fältet
  knapp('Spara', ruta).click();
  assert.ok(doc.querySelector('.modal'), 'rutan får inte stängas utan namn');
  assert.ok(ruta.querySelector('#nyttNamn').classList.contains('saknas'));
  assert.equal(lagret().personer.length, 3, 'ingenting sparat');

  ruta.querySelector('#nyttNamn').value = 'Nord, Nils';
  ruta.querySelector('#nyttFmid').value = 'NilNor19';
  knapp('Spara', ruta).click();
  await new Promise((r) => setTimeout(r, 0));   // löftet löses ut på egen tur

  assert.equal(doc.querySelector('.modal'), null, 'rutan stängs när det sparats');
  const ny = lagret().personer.find((p) => p.namn === 'Nord, Nils');
  assert.ok(ny, 'skytten ska ligga i registret');
  assert.equal(ny.fmid, 'NilNor19');
  assert.equal(ny.forband, '', 'förbandet fick lämnas tomt');
  assert.match(doc.querySelector('#app').textContent, /Nord, Nils/);
  assert.match(doc.querySelector('#app').textContent, /NilNor19/,
    'registret visar fmid under namnet');
});

test('avbryter man rutan för ny skytt händer ingenting', async () => {
  klicka('+ Ny omgång');
  doc.querySelector('#plats').value = 'Hätilä';
  klicka('+ Ny skytt');
  const ruta = doc.querySelector('.modal');
  ruta.querySelector('#nyttNamn').value = 'Nord, Nils';
  knapp('Avbryt', ruta).click();
  await new Promise((r) => setTimeout(r, 0));

  assert.equal(doc.querySelector('.modal'), null);
  assert.equal(lagret().personer.length, 3, 'ingen skytt lades upp');
  assert.equal(doc.querySelector('#plats').value, 'Hätilä',
    'och vyn under rutan står orörd kvar');
});

test('att radera en skytt tar med sig resultaten', async () => {
  klicka('+ Ny omgång');
  rader()[0].click();
  klicka('Starta omgången');
  nastaIListan();
  knappaTid('10,00');
  klicka('Spara & tillbaka');
  assert.equal(lagret().resultat.length, 1);

  win.confirm = () => true;
  hem();
  klicka('Lägg till & hantera skyttar');
  // Skyttarna raderas med samma gest som omgångarna: håll in, tryck soptunnan
  const rad = doc.querySelector('#app .personrad');
  assert.match(rad.textContent, /Berg/, 'registret är sorterat på namn');
  assert.equal(soptunna(), null, 'ingen soptunna ligger framme av sig själv');
  await hall(rad);
  assert.equal(lagret().personer.length, 3, 'långtrycket raderar inte i sig');
  soptunna().click();
  assert.equal(lagret().personer.length, 2);
  assert.equal(lagret().resultat.length, 0, 'resultaten ska följa med personen');
});

test('hemikonen går hem från vilken vy som helst, och sparar tiden på vägen', () => {
  klicka('+ Ny omgång');
  rader()[0].click();
  klicka('Starta omgången');
  nastaIListan();
  assert.match(doc.querySelector('#underrubrik').textContent, /Tid · försök 1/);
  knappaTid('7,50');

  hem();
  assert.match(doc.querySelector('#app').textContent, /Omgångar/,
    'hemknappen ska gå hela vägen hem, inte ett steg bakåt');
  assert.equal(lagret().resultat[0].tid, 7.5,
    'en påbörjad tid ska sparas i stället för att tappas');

  // Och tillbaka in i omgången — vägen till vallistan finns i nederkant.
  // Skytten har redan en tid, så raden får öppnas direkt i stället.
  klicka('Pistol');
  rader()[0].click();
  assert.match(doc.querySelector('#underrubrik').textContent, /Tid · försök 1/);
  klicka('Spara & tillbaka');
  assert.match(doc.querySelector('#underrubrik').textContent, /Delmoment/,
    '"Spara & tillbaka" ska lämna till vallistan');
});

test('bättringsskott knappas in, och appen väljer ut de bästa', () => {
  klicka('+ Ny omgång');
  rader()[0].click();
  klicka('Starta omgången');
  nastaIListan();
  knappaTid('10,00');
  klicka('Poäng för');

  const raknare = (id) => doc.querySelector(`[data-grupp="${id}"] .raknare`).textContent;

  knappaZon('D', 4);                      // fyra svaga kroppsträffar
  assert.equal(doc.querySelector('#poangsumma').textContent, '12 p');
  assert.equal(raknare('xbcd'), '4 av 4 — klart');

  knappaZon('B', 2);                      // två bättringsskott, bättre än D
  assert.equal(doc.querySelector('#poangsumma').textContent, '14 p',
    'de fyra bästa är 4, 4, 3, 3 — de två sämsta D-träffarna faller bort');
  assert.equal(raknare('xbcd'), '(6 av 4) — de 4 bästa räknas');
  const over = doc.querySelector('[data-grupp="xbcd"] .raknare .over');
  assert.equal(over.textContent, '(6 av 4)',
    'det inknappade antalet står inom parentes och i rött, se .over i style.css');
  assert.ok(!doc.querySelector('[data-grupp="xbcd"] .raknare').classList.contains('klar'),
    'grönt betyder klart — överskottet ska inte se ut som ett kvitto');
  assert.ok(!doc.querySelector('[data-grupp="xbcd"]').classList.contains('full'),
    'knapparna dämpas inte längre — målytan har inget tak');

  knappaZon('A', 3);                      // huvudet är en egen yta, ett skott över
  assert.equal(doc.querySelector('#poangsumma').textContent, '24 p',
    'AH räknar sina två bästa, inte tre');
  assert.equal(raknare('ah'), '(3 av 2) — de 2 bästa räknas');
  assert.equal(doc.querySelector('#brister').textContent, '',
    'överskott är ingen brist');

  const d = lagret().resultat[0];
  assert.deepEqual(d.traffar, { D: 4, B: 2, A: 3 },
    'alla hål i tavlan lagras, inte bara de räknande');
});

test('orimligt många träff i en målyta påpekas, men spärras inte', () => {
  klicka('+ Ny omgång');
  rader()[0].click();
  klicka('Starta omgången');
  nastaIListan();
  knappaTid('10,00');
  klicka('Poäng för');

  const varning = () => doc.querySelector('[data-grupp="xbcd"] .gruppvarning');

  knappaZon('B', 8);                      // dubbla antalet räknande träffar
  assert.ok(varning().hidden, 'dubbelt upp är ännu inte orimligt');
  knappaZon('B', 1);
  assert.ok(!varning().hidden, 'nionde träffen i en yta som räknar fyra är det');
  assert.match(varning().textContent, /9 träff inlagda/);
  assert.equal(doc.querySelector('#poangsumma').textContent, '16 p',
    'påpekandet ändrar ingenting i räkningen');
});

test('en träff kan bytas ut: nolla zonen först', async () => {
  klicka('+ Ny omgång');
  rader()[0].click();
  klicka('Starta omgången');
  nastaIListan();
  knappaTid('10,00');
  klicka('Poäng för');

  knappaZon('D', 4);                      // fyra svaga kroppsträffar
  assert.equal(doc.querySelector('#poangsumma').textContent, '12 p');
  const d = knappaZon('D', 0);
  d.dispatchEvent(new win.Event('pointerdown', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 700));
  assert.equal(doc.querySelector('#poangsumma').textContent, '0 p');
  knappaZon('B', 4);                      // och fyra bättre i stället
  assert.equal(doc.querySelector('#poangsumma').textContent, '16 p');
});

test('automatkarbin tar emot fler än nio träffar och räknar de nio bästa', () => {
  klicka('+ Ny omgång');
  doc.querySelector('#gren').value = 'ak';
  rader()[0].click();
  klicka('Starta omgången');
  nastaIListan();
  knappaTid('30,00');
  klicka('Poäng för');

  const raknare = () => doc.querySelector('[data-grupp="alla"] .raknare').textContent;

  knappaZon('C', 9);                      // nio svaga träffar
  assert.equal(doc.querySelector('#poangsumma').textContent, '27 p');
  assert.equal(raknare(), '9 av 9 — klart');

  knappaZon('B', 2);                      // två bättringsskott efter omladdning
  assert.equal(doc.querySelector('#poangsumma').textContent, '29 p',
    'de nio bästa är 4, 4 och sju treor');
  assert.equal(raknare(), '(11 av 9) — de 9 bästa räknas');

  knappaZon('H', 3);                      // sämre än allt annat — ska inte synas
  assert.equal(doc.querySelector('#poangsumma').textContent, '29 p',
    'en träff sämre än den sämsta räknande får inte höja poängen');

  assert.deepEqual(lagret().resultat[0].traffar, { C: 9, B: 2, H: 3 });
});

test('utfallet skrivs i klartext bredvid kvoten', () => {
  klicka('+ Ny omgång');
  rader()[0].click();
  klicka('Starta omgången');
  nastaIListan();
  knappaTid('10,00');
  klicka('Poäng för');

  const utfall = () => doc.querySelector('#utfall');
  assert.equal(utfall().textContent, '', 'utan träffar finns inget att säga ännu');

  knappaZon('B', 4);
  knappaZon('H', 2);                     // 16 + 2 = 18 p på 10 s → 1,80
  assert.equal(doc.querySelector('#pkvarde').textContent, '1,80');
  assert.equal(utfall().textContent, 'Underkänd');
  assert.ok(utfall().classList.contains('u'), 'underkänt ska vara rött');

  // Nolla huvudet och sätt två A i stället: 16 + 10 = 26 p → 2,60
  const h = knappaZon('H', 0);
  h.dispatchEvent(new win.Event('pointerdown', { bubbles: true }));
  return new Promise((klar) => setTimeout(() => {
    knappaZon('A', 2);
    assert.equal(doc.querySelector('#pkvarde').textContent, '2,60');
    assert.equal(utfall().textContent, 'Godkänd');
    assert.ok(utfall().classList.contains('g'), 'godkänt ska vara grönt');
    klar();
  }, 700));
});

test('platsfältet är tomt utan spår av tidigare text', () => {
  klicka('+ Ny omgång');
  const plats = doc.querySelector('#plats');
  assert.equal(plats.value, '', 'inget värde');
  assert.equal(plats.getAttribute('placeholder'), null,
    'ingen grå exempeltext — den ser ifylld ut i mörker');
  assert.equal(plats.getAttribute('autocomplete'), 'off',
    'webbläsaren ska inte heller fylla i åt oss');
});

/** Faktarutans dt/dd som ett uppslagsverk. */
function fakta() {
  const ut = {};
  doc.querySelectorAll('.fakta').forEach((dl) => {
    const barn = [...dl.children];
    for (let i = 0; i < barn.length - 1; i += 2) ut[barn[i].textContent.trim()] = barn[i + 1].textContent.trim();
  });
  return ut;
}

test('anvisningen finns för båda proven, med avstånd och genomförande', () => {
  klicka('Anvisningar');
  const text = () => doc.querySelector('#app').textContent.replace(/\s+/g, ' ');

  // Pistol visas först
  assert.match(doc.querySelector('#underrubrik').textContent,
    /Pistol · Delmoment 14 – Kompetensprov \(18 skott\)/);
  assert.match(text(), /Kompetensprov BAS/);
  assert.doesNotMatch(text(), /PILEN/, 'provet heter inte PILEN i källan');
  assert.equal(fakta()['Avstånd'], '10 m');
  assert.equal(fakta()['Mål'], '1/1-figur');
  assert.equal(fakta()['Träffkrav'], 'PK 2,0 (4 träff XBCD, 2 träff AH)');
  assert.equal(fakta()['Fokus'], 'Vändning, drag och omladdning');
  assert.equal(fakta()['A'], '5 poäng', 'zontabellen ska finnas i anvisningen');
  assert.equal(fakta()['H'], '1 poäng');
  assert.match(text(), /vänd med ryggen mot målet/);
  assert.match(text(), /genomför skytten omladdning/i);
  assert.match(text(), /Vid osäker eller felaktig vapenhantering/);
  assert.match(text(), /Övningen får skjutas tre gånger/);
  assert.equal(fakta()['Ställning'], 'Stående – grundställning');
  assert.match(text(), /patron i patronläget och tre patroner i magasinet/);
  assert.match(text(), /dom 2 bästa mot AH räknas in i poängkvoten/);
  assert.match(text(), /Dokumentation.*skyttens skjutbok och på plutonslista/);
  assert.match(text(), /Tips.*godkänd tid 13 sekunder/);
  assert.match(text(), /fler än 2 skott i stående ställning/);
  assert.match(text(), /De 6 bästa träffarna räknas/);
  assert.match(text(), /Observera att det inte är meningen/);

  klicka('AK 50 M');
  assert.match(doc.querySelector('#underrubrik').textContent, /Automatkarbin · Delmoment 12/);
  assert.equal(fakta()['Avstånd'], '50 m');
  assert.equal(fakta()['Krav'], '9 träff, poängkvot minst 1,0');
  assert.match(text(), /Vapnet laddat med sex patroner/);
  assert.match(text(), /valfri knästående\/sittande ställning/);
  assert.match(text(), /Grundställning/);
  assert.match(text(), /Kravet är 1,00 för automatkarbin/);
  assert.match(text(), /Det är inte meningen att skyttarna ska utnyttja reglerna/,
    'ak har sin egen lydelse av mätreglerna, inte pistolens');
  assert.match(text(), /fler än tre skott/, 'och skriver räkneorden med bokstäver');
  assert.equal(doc.querySelectorAll('.steg li').length, 6, 'sex punkter i genomförandet');

  // Undantaget: samma delmoment på 30 m, med högre krav på poängkvot.
  klicka('AK 30 M');
  assert.match(doc.querySelector('#underrubrik').textContent, /Automatkarbin 30 m · Delmoment 12/);
  assert.match(fakta()['Avstånd'], /^30 m — används endast i undantagsfall/);
  assert.equal(fakta()['Krav'], '9 träff, poängkvot minst 1,3');
  assert.match(text(), /Kravet är 1,30 för automatkarbin 30 m/);
  assert.match(text(), /Vapnet laddat med sex patroner/, 'genomförandet är detsamma som på 50 m');

  // Dokumentation och Tips finns bara i pistolens övningsförteckning. Rubriken
  // ska då inte ritas alls — en tom rubrik ser ut som ett borttappat stycke.
  assert.doesNotMatch(text(), /Dokumentation/, 'ingen tom rubrik för ak');
  assert.doesNotMatch(text(), /Tips/, 'ingen tom rubrik för ak');
});

test('anvisningen nås mitt i en omgång och visar rätt prov', () => {
  klicka('+ Ny omgång');
  doc.querySelector('#gren').value = 'ak';
  rader()[0].click();
  klicka('Starta omgången');

  klicka('Anvisning för genomförande');
  assert.match(doc.querySelector('#underrubrik').textContent, /Automatkarbin/,
    'anvisningen ska öppnas på det prov som skjuts');
  klicka('Tillbaka till listan');
  assert.match(doc.querySelector('#underrubrik').textContent, /Delmoment 12.*krav PK/,
    'och lämna tillbaka till vallistan, inte till startsidan');
});

test('skyttarna numreras i skjutordning, som tavlorna på banan', () => {
  klicka('+ Ny omgång');
  // Bocka i i en egen ordning: Craf först, sedan Berg
  rader().find((r) => r.textContent.includes('Craf')).click();
  rader().find((r) => r.textContent.includes('Berg')).click();
  // Listan står i bokstavsordning, men numret följer ibockningsordningen:
  // Craf bockades i först och är därför nummer 1.
  const valda = rader().filter((r) => r.className.includes('klar'));
  assert.match(valda[0].textContent.replace(/\s+/g, ' '), /2\. Berg/);
  assert.match(valda[1].textContent.replace(/\s+/g, ' '), /1\. Craf/);

  klicka('Starta omgången');
  const rad = rader().map((r) => r.textContent.replace(/\s+/g, ' ').trim());
  assert.match(rad[0], /^1\. Craf/, 'första ibockade skytten är nummer 1 på banan');
  assert.match(rad[1], /^2\. Berg/);
});

test('radera alla skyttar frågar först och tar med sig resultaten', () => {
  klicka('+ Ny omgång');
  bockaIAlla();
  klicka('Starta omgången');
  nastaIListan();
  knappaTid('10,00');
  klicka('Spara & tillbaka');
  hem();
  klicka('Lägg till & hantera skyttar');

  let fragad = '';
  win.confirm = (text) => { fragad = text; return false; };
  klicka('Radera alla');
  assert.match(fragad, /Radera alla 3 skyttar/, 'frågan ska säga hur många det gäller');
  assert.equal(lagret().personer.length, 3, 'nej betyder nej');

  win.confirm = () => true;
  klicka('Radera alla');
  assert.equal(lagret().personer.length, 0);
  assert.equal(lagret().resultat.length, 0, 'resultaten följer med');
  assert.equal(lagret().omgangar.length, 1, 'omgången finns kvar, men tom');
});

test('långtryck fram soptunnan, som raderar omgången — efter fråga', async () => {
  klicka('+ Ny omgång');
  rader()[0].click();
  klicka('Starta omgången');
  hem();
  assert.equal(rader().length, 1, 'omgången ligger på startsidan');

  win.confirm = () => true;
  assert.equal(soptunna(), null, 'ingen soptunna innan man hållit in');

  // Ett kort tryck öppnar omgången som vanligt
  rader()[0].click();
  assert.match(doc.querySelector('#underrubrik').textContent, /Delmoment 14/);
  hem();

  // Rör sig fingret är det en skrollning, inte ett långtryck
  await hall(rader()[0], 80);
  assert.equal(soptunna(), null, 'skrollning ska inte lägga fram soptunnan');

  // Långtrycket lägger fram soptunnan men raderar ingenting av sig självt,
  // och släppet får inte öppna omgången
  await hall(rader()[0]);
  assert.ok(soptunna(), 'soptunnan ligger i raden');
  assert.equal(lagret().omgangar.length, 1, 'långtrycket raderar inte i sig');
  rader()[0].click();
  assert.match(doc.querySelector('#underrubrik').textContent, /Pistol och automatkarbin/,
    'släppet ska inte öppna omgången');

  // Ett tryck någon annanstans ångrar
  await hall(rader()[0]);
  doc.querySelector('#app').click();
  assert.equal(soptunna(), null, 'soptunnan försvinner när man trycker bredvid');

  // Nej på frågan lämnar omgången kvar
  let fragad = '';
  win.confirm = (text) => { fragad = text; return false; };
  await hall(rader()[0]);
  soptunna().click();
  assert.match(fragad, /Radera omgången Pistol/);
  assert.equal(lagret().omgangar.length, 1);
  assert.equal(soptunna(), null, 'och soptunnan läggs undan igen');

  // Ja raderar
  win.confirm = () => true;
  await hall(rader()[0]);
  soptunna().click();
  assert.equal(lagret().omgangar.length, 0);
  assert.match(doc.querySelector('#app').textContent, /Inga omgångar ännu/);
});

test('skyttar går att lägga till i en pågående omgång', () => {
  klicka('+ Ny omgång');
  rader().find((r) => r.textContent.includes('Berg')).click();
  klicka('Starta omgången');
  assert.equal(rader().length, 1);

  klicka('+ Lägg till skytt');
  assert.match(doc.querySelector('#underrubrik').textContent, /blir tavla 2/);
  assert.equal(rader().length, 2, 'de två som inte redan är med ska erbjudas');
  rader().find((r) => r.textContent.includes('Craf')).click();

  const rad = rader().map((r) => r.textContent.replace(/\s+/g, ' ').trim());
  assert.match(rad[0], /^1\. Berg/);
  assert.match(rad[1], /^2\. Craf/, 'den tillagda hamnar sist, på nästa tavla');
  assert.equal(lagret().omgangar[0].deltagare.length, 2);
});

test('Ändra ordning slår på flyttläget, sedan dras det i handtaget', async () => {
  klicka('+ Ny omgång');
  bockaIAlla();
  klicka('Starta omgången');
  const fore = rader().map((r) => r.textContent.replace(/\s+/g, ' ').trim());
  assert.match(fore[0], /^1\. Berg/);
  assert.match(fore[2], /^3\. Ek/);
  assert.equal(doc.querySelector('[data-dra]'), null, 'inga handtag i vanligt läge');

  // jsdom mäter inga element — ge raderna höjd så att drop-läget går att räkna
  const höjd = 70;
  win.Element.prototype.getBoundingClientRect = function () {
    const syskon = [...(this.parentNode ? this.parentNode.children : [])];
    const i = Math.max(0, syskon.indexOf(this));
    return { top: i * höjd, bottom: (i + 1) * höjd, height: höjd, left: 0, right: 300, width: 300 };
  };
  const peka = (el, typ, y) => el.dispatchEvent(
    new win.MouseEvent(typ, { bubbles: true, cancelable: true, clientX: 50, clientY: y }));

  // Knappen slår på läget, men ingenting flyttas av själva trycket
  klicka('Ändra ordning');
  assert.equal(rader().length, 3);
  assert.equal(doc.querySelectorAll('[data-dra]').length, 3, 'alla rader får handtag');
  assert.match(doc.body.textContent, /Dra i ☰/);
  assert.deepEqual(rader().map((r) => r.textContent.replace(/\s+/g, ' ').trim().slice(2, 8)),
    fore.map((t) => t.slice(0, 6)), 'ordningen är orörd tills man drar');

  // Dra Ek högst upp med handtaget
  const rad = rader()[2];
  const handtag = rad.querySelector('[data-dra]');
  peka(handtag, 'pointerdown', 3 * höjd + 10);
  assert.ok(rad.classList.contains('lyft'), 'draget börjar direkt i handtaget');
  peka(handtag, 'pointermove', 10);
  peka(handtag, 'pointerup', 10);

  const efter = rader().map((r) => r.textContent.replace(/\s+/g, ' ').trim());
  assert.match(efter[0], /1\. Ek/, 'den flyttade skytten får numret för sin nya tavla');
  assert.match(efter[1], /2\. Berg/);
  assert.match(efter[2], /3\. Craf/);
  assert.match(doc.body.textContent, /Ek, Anna är tavla 1/);
  assert.deepEqual(lagret().omgangar[0].deltagare.length, 3);

  klicka('Klar med ordningen');
  assert.equal(doc.querySelector('[data-dra]'), null, 'handtagen försvinner igen');
  rader()[0].click();
  assert.match(doc.querySelector('#underrubrik').textContent, /Tid · försök 1/,
    'och raderna går att öppna som vanligt');
});

test('ett kort tryck öppnar skytten', async () => {
  klicka('+ Ny omgång');
  bockaIAlla();
  klicka('Starta omgången');
  const rad = rader()[0];
  rad.dispatchEvent(new win.MouseEvent('pointerdown', { bubbles: true, clientX: 50, clientY: 10 }));
  rad.dispatchEvent(new win.MouseEvent('pointerup', { bubbles: true, clientX: 50, clientY: 10 }));
  rad.click();
  assert.match(doc.querySelector('#underrubrik').textContent, /Tid · försök 1/,
    'ett vanligt tryck ska fortfarande öppna skytten');
});

test('bekräftelsen syns kvar efter omritningen', () => {
  klicka('+ Ny omgång');
  rader()[0].click();
  klicka('Starta omgången');
  klicka('+ Lägg till skytt');
  rader()[0].click();
  // Tillägget ritar om vallistan direkt — meddelandet måste överleva det
  assert.match(doc.querySelector('.flash').textContent, /är tavla 2/);
  assert.match(doc.querySelector('#underrubrik').textContent, /krav PK/,
    'och vi ska stå på vallistan igen');
});

test('tiden knappas rakt av — de två sista siffrorna är hundradelar', () => {
  klicka('+ Ny omgång');
  bockaIAlla();
  klicka('Starta omgången');
  nastaIListan();
  const visas = () => doc.querySelector('.tidvisning').textContent.replace(/\s+/g, ' ').trim();

  knappaTid('5');
  assert.equal(visas(), '0,05 s', 'första siffran är hundradelar');
  knappaTid('5');
  assert.equal(visas(), '0,55 s');
  knappaTid('5');
  assert.equal(visas(), '5,55 s', '555 blir 5,55');
  klicka('Spara & nästa skytt');
  assert.equal(lagret().resultat[0].tid, 5.55);

  knappaTid('6667');
  assert.equal(visas(), '66,67 s', '6667 blir 66,67');
  klicka('Spara & nästa skytt');
  assert.equal(lagret().resultat[1].tid, 66.67);
});

test('komma går fortfarande att använda, och tar högst två decimaler', () => {
  klicka('+ Ny omgång');
  rader()[0].click();
  klicka('Starta omgången');
  nastaIListan();
  const visas = () => doc.querySelector('.tidvisning').textContent.replace(/\s+/g, ' ').trim();

  knappaTid('12,5');
  assert.equal(visas(), '12,5 s', 'skrivs som det knappas när kommat är med');
  knappaTid('0');
  assert.equal(visas(), '12,50 s');
  knappaTid('9');
  assert.equal(visas(), '12,50 s', 'en tredje decimal ska studsa');
  klicka('Spara & tillbaka');
  assert.equal(lagret().resultat[0].tid, 12.5);
});

test('backsteg fungerar i båda lägena', () => {
  klicka('+ Ny omgång');
  rader()[0].click();
  klicka('Starta omgången');
  nastaIListan();
  const visas = () => doc.querySelector('.tidvisning').textContent.replace(/\s+/g, ' ').trim();
  knappaTid('1234');
  assert.equal(visas(), '12,34 s');
  klicka('⌫', doc.querySelector('.knappsats'));
  assert.equal(visas(), '1,23 s', 'siffrorna skjuts tillbaka ett steg');
  klicka('⌫', doc.querySelector('.knappsats'));
  klicka('⌫', doc.querySelector('.knappsats'));
  klicka('⌫', doc.querySelector('.knappsats'));
  assert.equal(visas(), '0,00 s', 'tomt fält visar nollan dämpad');
});

test('inställningarna har ingen utskriftsknapp', () => {
  klicka('Appinställningar');
  const knappar = [...doc.querySelectorAll('#bottenrad button, #app button')]
    .map((b) => b.textContent.trim());
  assert.ok(!knappar.some((t) => /skriv ut/i.test(t)),
    'utskrift hör hemma på exportskärmen, inte här: ' + knappar.join(', '));
  assert.ok(knappar.some((t) => /Spara kopia/.test(t)), 'säkerhetskopian ska finnas kvar');
});

test('utgåvan syns i huvudet, i Om appen och under inställningarna', () => {
  const paket = JSON.parse(
    fs.readFileSync(path.join(import.meta.dirname, '..', 'package.json'), 'utf8'));
  assert.equal(doc.querySelector('meta[name="version"]').content, paket.version,
    'bygget ska baka in numret ur package.json, inte lämna platshållaren');

  // 1. Huvudet, längst ut till höger — syns i varje vy utan att man letar.
  assert.equal(doc.querySelector('#utgava').textContent, `v${paket.version}`);
  assert.doesNotMatch(doc.querySelector('#rubrik').textContent, /v\d/,
    'numret står utanför rubriken och får inte följa med skyttens namn');

  // 2. Under Appinställningar.
  klicka('Appinställningar');
  assert.match(doc.querySelector('#app').textContent, new RegExp(`Version ${paket.version}`),
    'den som ringer om ett fel ska kunna säga vilken utgåva hen kör');

  // 3. I Om appen — platshållaren {{utgava}} ska vara utbytt, inte utskriven.
  klicka('Om appen');
  const text = doc.querySelector('.dokument').textContent;
  assert.match(text, new RegExp(`version ${paket.version}`));
  assert.ok(!text.includes('{{utgava}}'), 'platshållaren ska bytas mot numret');

  // Och kvar i huvudet hela vägen — det är poängen med att den står där.
  assert.equal(doc.querySelector('#utgava').textContent, `v${paket.version}`);
});

test('inställningarna länkar till koden på GitHub', () => {
  klicka('Appinställningar');
  const lank = [...doc.querySelectorAll('#app a')]
    .find((a) => /github\.com\/steeriks\/fm-kompetensprov$/.test(a.getAttribute('href')));
  assert.ok(lank, 'länken till koden ska finnas under Appinställningar');
  assert.equal(lank.textContent.trim(), 'Koden på GitHub');
  assert.equal(lank.getAttribute('target'), '_blank', 'appen ska inte lämnas i samma flik');
  // noreferrer utöver noopener: trycker någon på länken ska GitHub inte få
  // veta varifrån den trycktes.
  assert.equal(lank.getAttribute('rel'), 'noopener noreferrer');
  assert.ok(lank.classList.contains('knapp'), 'den ska se ut som knapparna den står bredvid');
});

test('beskedet om ny version ligger tyst tills det finns något att säga', () => {
  const rad = doc.querySelector('#uppdatering');
  assert.ok(rad, 'raden ska finnas i sidan från början — den ska inte behöva skapas');
  assert.ok(rad.hidden, 'den ligger dold tills servicearbetaren hittat en ny version');
  assert.equal(rad.tagName, 'BUTTON', 'den ska gå att trycka på, med tangentbord också');
  assert.equal(rad.dataset.uppdatera, '1', 'klickdelegeringen letar efter data-uppdatera');
  assert.match(rad.textContent.trim(), /^Ny version finns/);
  assert.ok(!doc.querySelector('#bottenrad #uppdatering'),
    'den måste ligga utanför bottenraden, som varje vy skriver om');
});

test('beskedet överlever en omritning', () => {
  const rad = doc.querySelector('#uppdatering');
  rad.hidden = false;                       // som när arbetaren sagt till
  klicka('Appinställningar');
  klicka('Om appen');
  assert.equal(doc.querySelector('#uppdatering'), rad, 'samma element hela vägen');
  assert.ok(!doc.querySelector('#uppdatering').hidden,
    'ett vybyte får inte tysta ett besked som ännu inte tryckts bort');
});

/**
 * Startar appen med en påhittad servicearbetare, eftersom jsdom inte har
 * någon. Attrappen låter provet driva hela förloppet för hand: en ny version
 * hittas, installeras och blir klar.
 *
 * `styrd` säger om sidan redan hade en arbetare när den laddades. Den allra
 * första installationen ska INTE ge något besked — då är ingenting nytt.
 */
function startaMedArbetare(styrd) {
  const lyssnare = {};
  const statlyssnare = [];
  const arbetare = { state: 'installing',
    addEventListener: (namn, f) => { if (namn === 'statechange') statlyssnare.push(f); } };
  const falsk = {
    controller: styrd ? {} : null,
    register: () => Promise.resolve({
      waiting: null,
      installing: arbetare,
      addEventListener: (namn, f) => { lyssnare[namn] = f; },
    }),
  };
  const d = new JSDOM(fs.readFileSync(FIL, 'utf8'), {
    runScripts: 'dangerously', url: 'https://exempel.test/', pretendToBeVisual: true,
    beforeParse(window) {
      window.localStorage.setItem('fm-kompetensprov', JSON.stringify(
        { version: 1, personer: [], omgangar: [], resultat: [] }));
      Object.defineProperty(window.navigator, 'serviceWorker',
        { value: falsk, configurable: true });
    },
  });
  return {
    dokument: d.window.document,
    // Så här går det till i webbläsaren: en ny arbetare hittas, och när dess
    // filer ligger i cachen byter den tillstånd till "installed".
    nyVersionHittas: () => lyssnare.updatefound && lyssnare.updatefound(),
    nyVersionKlar: () => { arbetare.state = 'installed'; statlyssnare.forEach((f) => f()); },
  };
}

test('beskedet visas när en ny version ligger klar i cachen', async () => {
  const app = startaMedArbetare(true);
  await new Promise((r) => setTimeout(r, 0));      // registreringen är ett löfte
  assert.ok(app.dokument.querySelector('#uppdatering').hidden,
    'ingenting att säga förrän arbetaren hittat något');

  app.nyVersionHittas();
  assert.ok(app.dokument.querySelector('#uppdatering').hidden,
    'en påbörjad hämtning räcker inte — filerna ska ligga i cachen först');

  app.nyVersionKlar();
  assert.ok(!app.dokument.querySelector('#uppdatering').hidden,
    'nu finns det något att erbjuda');
});

test('den allra första installationen ger inget besked', async () => {
  const app = startaMedArbetare(false);            // ingen arbetare styrde sidan
  await new Promise((r) => setTimeout(r, 0));
  app.nyVersionHittas();
  app.nyVersionKlar();
  assert.ok(app.dokument.querySelector('#uppdatering').hidden,
    'appen installeras just nu — det är inte en uppdatering av något');
});

test('sidan lämnar plats för beskedet, och beskedet står på bottenraden', () => {
  const css = fs.readFileSync(FIL, 'utf8');
  const block = css.slice(css.indexOf('.uppdatering {'), css.indexOf('}', css.indexOf('.uppdatering {')));
  assert.match(block, /bottom: var\(--bottenradhojd, 7\.5rem\)/,
    'beskedet placeras mot bottenradens egen höjd — läste det totalen skulle det '
    + 'sväva sin egen höjd för högt');
  assert.match(css, /padding: 0\.9rem 0\.9rem calc\(var\(--bottenhojd, 7\.5rem\) \+ 1rem\)/,
    'sidans marginal läser totalen, som rymmer både raden och beskedet');
});

test('servicearbetaren säger till om en ny version, utan att fråga extra', () => {
  const kod = fs.readFileSync(FIL, 'utf8');
  assert.match(kod, /navigator\.serviceWorker\.controller/,
    'den allra första installationen är ingen uppdatering och ska inte ge besked');
  assert.match(kod, /updatefound/);
  assert.match(kod, /'installed'/, 'beskedet ges när de nya filerna ligger i cachen');
  assert.ok(!/registration\.update\(\)|reg\.update\(\)/.test(kod),
    'ingen egen uppdateringskoll: den hade kostat en utgående förbindelse per gång, '
    + 'och det är just vad cachen-först är till för att slippa');
});

test('kroken som höjer versionen ligger i arkivet och är körbar', () => {
  const krok = path.join(import.meta.dirname, '..', '.githooks', 'pre-commit');
  const stat = fs.statSync(krok);
  assert.ok(stat.mode & 0o111, 'kroken måste vara körbar för att git ska ta den');
  const kalla = fs.readFileSync(krok, 'utf8');
  assert.match(kalla, /python3 bygg\.py/, 'kroken ska bygga om docs/ i samma commit');
  assert.match(kalla, /git add package\.json docs\/index\.html docs\/sw\.js/,
    'höjningen och bygget ska med i commiten, annars ligger arbetsträdet smutsigt');
});

test('knappsatsen byggs inte om vid varje siffra', () => {
  klicka('+ Ny omgång');
  rader()[0].click();
  klicka('Starta omgången');
  nastaIListan();
  const knappsats = doc.querySelector('.knappsats');
  const femman = [...knappsats.querySelectorAll('button')].find((b) => b.textContent === '5');

  // Samma elementreferens ska fungera hela vägen — annars flimrar knappsatsen
  // under fingret och sparade referenser dör mitt i inmatningen.
  femman.click(); femman.click(); femman.click();
  assert.equal(doc.querySelector('.knappsats'), knappsats, 'knappsatsen ska vara kvar');
  assert.match(doc.querySelector('.tidvisning').textContent, /5,55/);
});

test('tidvyn säger vem som står på tur — och byter till poäng när linjen är klar', () => {
  klicka('+ Ny omgång');
  bockaIAlla();                       // Berg (1), Craf (2), Ek (3)
  klicka('Starta omgången');
  const ordning = rader().map((r) => r.textContent.replace(/\s+/g, ' ').trim().slice(0, 8));

  nastaIListan();
  const nasta = () => doc.querySelector('.nastaskytt').textContent.replace(/\s+/g, ' ').trim();
  assert.match(nasta(), /^Nästa: 2\./, 'vem som står på tur ska stå under knappen');
  assert.ok(!nasta().includes('poäng'));
  knappaTid('550');
  klicka('Spara & nästa skytt');

  assert.match(nasta(), /^Nästa: 3\./);
  knappaTid('600');
  klicka('Spara & nästa skytt');

  // Sista skytten: nu är nästa steg poängen, från tavla 1
  assert.match(doc.querySelector('.knapp.primar').textContent, /börja med poängen/);
  assert.match(nasta(), /^Nästa: 1\..*— poäng$/,
    'sista tiden ska peka på första tavlan och på poängsteget');
  knappaTid('700');
  klicka('Spara & börja med poängen');

  assert.match(doc.querySelector('#underrubrik').textContent, /Poäng · försök 1/);
  assert.match(doc.querySelector('#rubrik').textContent, new RegExp(ordning[0].slice(3, 7)),
    'och öppna första skytten i ordningen');
  assert.match(doc.body.textContent, /Nu poängen, från första tavlan/);
  assert.equal(lagret().resultat.filter((r) => r.tid !== null).length, 3);
});

test('hemknappen är en ikon utan ram, och står kvar på startsidan', () => {
  assert.equal(doc.querySelector('#hem').hidden, false,
    'rubrikraden ska se likadan ut på varje skärm, startsidan inräknad');
  klicka('+ Ny omgång');
  const knapp = doc.querySelector('#hem');
  assert.equal(knapp.textContent.trim(), '', 'ingen text, bara ikonen');
  assert.ok(knapp.querySelector('svg'), 'huset är ritat, inte ett tecken');
  assert.equal(knapp.getAttribute('aria-label'), 'Till startsidan',
    'skärmläsare och långtryck ska ändå få veta vad den gör');
});

test('poängvyn säger vem som står på tur, och summerar när laget är klart', () => {
  klicka('+ Ny omgång');
  bockaIAlla();                        // Berg (1), Craf (2), Ek (3)
  klicka('Starta omgången');
  // Tidssvepet lämnar själv över till poängen efter sista skytten
  nastaIListan();
  for (const tid of ['1100', '1200', '1300']) {
    knappaTid(tid);
    klicka('Spara &');
  }
  assert.match(doc.querySelector('#underrubrik').textContent, /Poäng · försök 1/);
  const nasta = () => doc.querySelector('.nastaskytt').textContent.replace(/\s+/g, ' ').trim();

  assert.match(doc.querySelector('.knapp.primar').textContent, /Registrera & nästa skytt/);
  assert.match(nasta(), /^Nästa: 2\./, 'vem som står på tur ska stå under knappen');
  knappaZon('B', 4); knappaZon('A', 2);
  klicka('Registrera');

  assert.match(nasta(), /^Nästa: 3\./);
  knappaZon('B', 4); knappaZon('A', 2);
  klicka('Registrera');

  // Sista skytten
  assert.match(doc.querySelector('.knapp.primar').textContent, /Registrera sista resultatet/);
  assert.match(nasta(), /Sedan är omgången klar/);
  knappaZon('C', 4); knappaZon('H', 2);       // 14 p på 13 s → underkänd
  klicka('Registrera sista resultatet');

  assert.match(doc.querySelector('#underrubrik').textContent, /krav PK/,
    'sista registreringen lämnar tillbaka till vallistan');
  assert.match(doc.querySelector('.flash').textContent, /Omgången klar — 2 av 3 godkända/);
  assert.equal(lagret().resultat.filter((r) => r.registrerad).length, 3);
});

test('rubriken bär skyttens nummer och namn i tid- och poängvyn', () => {
  klicka('+ Ny omgång');
  bockaIAlla();
  klicka('Starta omgången');
  const listan = rader().map((r) => r.textContent.replace(/\s+/g, ' ').trim());

  // Andra skytten i ordningen
  rader()[1].click();
  const rubrik = () => doc.querySelector('#rubriktext').textContent.replace(/\s+/g, ' ').trim();
  assert.match(rubrik(), /^2\. /, 'tavelnumret ska stå först i rubriken');
  assert.ok(listan[1].startsWith(rubrik()), 'och stämma med raden i listan: ' + listan[1]);
  assert.equal(doc.querySelector('#rubriktext .nr').textContent, '2.',
    'numret är en egen del, så det kan färgsättas');

  // Samma sak på poängvyn
  knappaTid('900');
  klicka('Poäng för');
  assert.match(doc.querySelector('#underrubrik').textContent, /Poäng · försök 1/);
  assert.match(rubrik(), /^2\. /);

  // Flyttas skytten byter rubriken nummer med tavlan
  klicka('Tillbaka till listan');
  assert.match(doc.querySelector('#rubriktext').textContent, /Pistol/,
    'listan har provets namn som rubrik, utan nummer');
  assert.equal(doc.querySelector('#rubriktext .nr'), null);
});

test('ett långt tryck markerar inte texten', async () => {
  klicka('+ Ny omgång');
  bockaIAlla();
  klicka('Starta omgången');

  // Regeln som hindrar markeringen från att ens uppstå
  const css = fs.readFileSync(FIL, 'utf8');
  const regel = css.slice(css.indexOf('.skyttrad {'), css.indexOf('.skyttrad.klar'));
  assert.match(regel, /-webkit-user-select: none/);
  assert.match(regel, /-webkit-touch-callout: none/);
  // Zonknappen hålls också in — och sifferknapparna trycks snabbt i följd
  for (const väljare of ['.zonknapp {', '.knappsats button {']) {
    const block = css.slice(css.indexOf(väljare), css.indexOf('}', css.indexOf(väljare)));
    assert.match(block, /-webkit-touch-callout: none/, väljare + ' saknar spärren');
  }

  // Och bältet: en markering som ändå hunnit uppstå släpps när draget börjar
  let slapptes = false;
  win.getSelection = () => ({ removeAllRanges: () => { slapptes = true; } });
  klicka('Ändra ordning');
  const handtag = rader()[0].querySelector('[data-dra]');
  handtag.dispatchEvent(new win.MouseEvent('pointerdown', { bubbles: true, clientX: 50, clientY: 10 }));
  assert.ok(slapptes, 'markeringen ska släppas när draget börjar');
  handtag.dispatchEvent(new win.MouseEvent('pointerup', { bubbles: true, clientX: 50, clientY: 10 }));
});

test('en färdig skytt får inget nytt försök av ett tryck på raden', () => {
  klicka('+ Ny omgång');
  rader()[0].click();
  klicka('Starta omgången');
  nastaIListan();
  knappaTid('1000');
  klicka('Poäng för');
  knappaZon('B', 4);
  knappaZon('A', 2);
  klicka('Registrera');
  assert.equal(lagret().resultat.length, 1);

  // Raden i vallistan: ett tryck ska inte starta försök 2
  rader()[0].click();
  assert.equal(lagret().resultat.length, 1, 'inget nytt försök får uppstå');
  assert.match(doc.querySelector('.flash').textContent, /är klar\. Tryck ”\+ Nytt försök”/);
  assert.match(doc.querySelector('#underrubrik').textContent, /krav PK/, 'vi står kvar i listan');

  // Och lägesväljaren ska inte påstå att någon väntar
  const lagen = [...doc.querySelectorAll('.lagesvaljare button')].map((b) => b.textContent.trim());
  assert.deepEqual(lagen, ['TID', 'POÄNG'], 'ingen räknare när alla är klara: ' + lagen);

  // "Nästa som saknar tid" ska inte heller hitta på något
  klicka('TID');
  nastaIListan();
  assert.equal(lagret().resultat.length, 1);
  assert.match(doc.body.textContent, /Alla har en tid/);

  // Ett omtag startas med flit
  klicka('+ Nytt försök');
  assert.equal(lagret().resultat.length, 2);
  assert.match(doc.querySelector('#underrubrik').textContent, /Tid · försök 2/);
});

test('knapparna säger vad som ska göras, inte bara "nästa"', () => {
  klicka('+ Ny omgång');
  bockaIAlla();
  klicka('Starta omgången');
  const primar = () => doc.querySelector('#bottenrad .knapp.primar').textContent.trim();
  const smaknappar = () => [...doc.querySelectorAll('#bottenrad .knapp.liten')]
    .map((b) => b.textContent.trim());

  assert.equal(primar(), 'Registrera tid för första skytt',
    'en ny omgång har ingen "föregående" att vara nästa efter');
  assert.deepEqual(smaknappar(), ['Anvisning för genomförande', 'Dela resultat']);

  nastaIListan();
  knappaTid('1100');
  klicka('Spara & tillbaka');
  assert.equal(primar(), 'Nästa som saknar tid', 'därefter är det nästa som gäller');

  // Poängläget följer samma logik
  klicka('POÄNG');
  assert.equal(primar(), 'Registrera poäng för första skytt');
  nastaIListan();
  knappaZon('B', 4);
  knappaZon('A', 2);
  klicka('Registrera');
  // Tillbaka på listan: två skyttar saknar fortfarande TID, och listan ska
  // stå i det läge som har något kvar att göra.
  assert.match(doc.querySelector('#underrubrik').textContent, /krav PK|Poäng · försök/);
  if (!doc.querySelector('#bottenrad .knapp.primar').textContent.includes('Registrera &')) {
    assert.equal(primar(), 'Nästa som saknar tid');
  }
});

test('startsidans knappar heter vad de gör, två och två', () => {
  const namn = [...doc.querySelectorAll('#bottenrad .knapprad button')]
    .map((b) => b.textContent.trim());
  assert.deepEqual(namn, [
    'Så använder du appen', 'Anvisningar för genomförande',
    'Lägg till & hantera skyttar', 'Appinställningar',
  ]);
  assert.equal(doc.querySelectorAll('#bottenrad .knapprad').length, 2,
    'fyra på en rad blir oläsligt, fyra egna rader äter halva skärmen');
  assert.ok([...doc.querySelectorAll('#bottenrad .knapprad button')]
    .every((b) => b.className.includes('smal')),
    'alla ska bära den smala stilen som gör att de får plats');
});

test('sidans nedre marginal följer bottenradens höjd', () => {
  const css = fs.readFileSync(FIL, 'utf8');
  assert.match(css, /padding: 0\.9rem 0\.9rem calc\(var\(--bottenhojd, 7\.5rem\) \+ 1rem\)/,
    'marginalen ska läsa variabeln, med ett reservvärde om mätningen uteblir');
  // jsdom mäter inte layout (offsetHeight = 0), så variabeln ska lämnas orörd
  // och reservvärdet gälla — mätningen sker i den riktiga webbläsaren.
  assert.equal(doc.documentElement.style.getPropertyValue('--bottenhojd'), '',
    'utan verklig mätning ska ingen nolla skrivas in');
});

test('sammanfattningsrutan går att trycka på först när det finns omgångar', () => {
  klicka('Appinställningar');
  const ruta = () => doc.querySelector('#app .kort');
  assert.equal(ruta().tagName, 'DIV', 'utan omgångar ska den inte se klickbar ut');
  assert.match(ruta().textContent, /inga omgångar ännu/);

  hem();
  klicka('+ Ny omgång');
  rader()[0].click();
  klicka('Starta omgången');
  hem();
  klicka('Appinställningar');
  assert.equal(ruta().tagName, 'BUTTON', 'med omgångar ska den bli en knapp');
  ruta().click();
  assert.match(doc.querySelector('#app').textContent, /Omgångar/,
    'och leda till listan över omgångar');
});

test('hjälpen finns i appen, med installation, data, buggar och licens', () => {
  klicka('Appinställningar');
  klicka('Om appen');
  const text = doc.querySelector('#app').textContent.replace(/\s+/g, ' ');

  assert.match(text, /Safari/, 'iOS-vägen');
  assert.match(text, /Lägg till på hemskärmen/);
  assert.match(text, /Chrome/, 'Android-vägen');
  assert.match(text, /Installera app/);
  assert.match(text, /sparas bara i den här telefonen/i, 'ansvarsfriskrivningen');
  assert.match(text, /du själv ansvarar för uppgifterna/i);
  assert.match(text, /Radera allt innehåll/);
  assert.match(text, /MIT-licens/);
  assert.match(text, /inte utgiven av Försvarsmakten/);
  assert.match(text, /stöd för instruktören/i, 'vad appen är ska stå först');

  const lank = doc.querySelector('#app a');
  assert.match(lank.getAttribute('href'), /github\.com\/steeriks\/fm-kompetensprov\/issues/);
  // noreferrer utöver noopener: trycker någon på länken ska GitHub inte få
  // veta varifrån den trycktes.
  assert.equal(lank.getAttribute('rel'), 'noopener noreferrer');
  assert.ok(doc.querySelectorAll('#app .dokument h2').length >= 4, 'fyra avsnitt');

  klicka('Tillbaka till inställningar');
  assert.match(doc.querySelector('#app').textContent, /Säkerhetskopia/);
});

test('tillbaka till listan landar i det läge som har något kvar att göra', () => {
  klicka('+ Ny omgång');
  bockaIAlla();
  klicka('Starta omgången');
  const lage = () => [...doc.querySelectorAll('.lagesvaljare button')]
    .find((b) => b.getAttribute('aria-pressed') === 'true').textContent.trim();

  assert.match(lage(), /^TID \(3\)/, 'en ny omgång börjar med tre som saknar tid');

  // En avstickare till anvisningen mitt i tidssvepet får inte byta läge
  klicka('Anvisning för genomförande');
  klicka('Tillbaka till listan');
  assert.match(lage(), /^TID \(3\)/, 'anvisningen ska lämna tillbaka till siffran');

  // Samma sak från exporten
  klicka('Dela resultat');
  klicka('Tillbaka till listan');
  assert.match(lage(), /^TID \(3\)/);

  // Även om man själv byter till det tomma läget innan avstickaren ska listan
  // komma tillbaka till det som har en siffra
  klicka('POÄNG');
  assert.equal(lage(), 'POÄNG', 'poängläget har inget att göra ännu');
  klicka('Anvisning för genomförande');
  klicka('Tillbaka till listan');
  assert.match(lage(), /^TID \(3\)/, 'tomt läge ska bytas mot det som väntar');

  // När alla fått tid vänder det: nu är det poängen som väntar
  nastaIListan();
  for (const tid of ['1100', '1200', '1300']) {
    knappaTid(tid);
    klicka('Spara &');
  }
  klicka('Tillbaka till listan');
  assert.match(lage(), /^POÄNG \(3\)/, 'tiderna är klara — nu väntar poängen');
  klicka('Anvisning för genomförande');
  klicka('Tillbaka till listan');
  assert.match(lage(), /^POÄNG \(3\)/);
});

test('användarinstruktionen nås från startsidan och beskriver arbetsgången', () => {
  klicka('Så använder du appen');
  const text = doc.querySelector('#app').textContent.replace(/\s+/g, ' ');

  assert.match(text, /Lägg till & hantera skyttar/, 'förberedelsen');
  assert.match(text, /i skjutordning/, 'omgången läggs upp');
  assert.match(text, /555.*5,55/, 'hur tiden knappas');
  assert.match(text, /Spara & nästa skytt/);
  assert.match(text, /Spara & börja med poängen/);
  assert.match(text, /Registrera & nästa skytt/);
  assert.match(text, /vapenhantering/i);
  assert.match(text, /Klar med ordningen/, 'ändringar under omgången');
  assert.match(text, /\+ Nytt försök/);
  assert.match(text, /Dela resultat/, 'delningen');
  assert.match(text, /PDF/);
  assert.match(text, /Spara kopia/, 'säkerhetskopian');
  assert.match(text, /I två steg.*alla tider/, 'hjälpen förklarar två steg');
  assert.match(text, /I ett steg.*en skytt i taget klar/, 'hjälpen förklarar ett steg');
  assert.match(text, /Klar — till träffarna/, 'och hur det görs');
  assert.ok(doc.querySelectorAll('#app .dokument h2').length >= 5, 'flera avsnitt');
  assert.ok(!text.includes('*'), 'ingen markdown ska läcka ut som asterisker');
  assert.ok(doc.querySelector('#app .dokument i'), 'kursiv stil ska renderas');
  assert.ok(doc.querySelector('#app .dokument b'), 'fet stil ska renderas');

  klicka('Tillbaka till startsidan');
  assert.match(doc.querySelector('#app').textContent, /Omgångar/);
});

test('hjälpen och användarinstruktionen är två olika texter', () => {
  klicka('Så använder du appen');
  const instruktion = doc.querySelector('#app').textContent;
  assert.match(doc.querySelector('#rubriktext').textContent, /Så använder du appen/);

  klicka('Tillbaka till startsidan');
  klicka('Appinställningar');
  klicka('Om appen');
  const hjalp = doc.querySelector('#app').textContent;
  assert.match(doc.querySelector('#rubriktext').textContent, /Om appen/);
  assert.notEqual(instruktion, hjalp);
  assert.match(hjalp, /MIT-licens/);
  assert.ok(!instruktion.includes('MIT-licens'), 'instruktionen ska hålla sig till bruket');

  klicka('Tillbaka till inställningar');
  assert.match(doc.querySelector('#app').textContent, /Säkerhetskopia/);
});

test('skyttelistan har en genväg till ny omgång överst', () => {
  klicka('Lägg till & hantera skyttar');
  const forsta = doc.querySelector('#app button');
  assert.equal(forsta.textContent.trim(), '+ Ny omgång', 'genvägen ska ligga överst');

  forsta.click();
  assert.match(doc.querySelector('#rubriktext').textContent, /Ny omgång/);
  assert.equal(doc.querySelectorAll('#app .skyttrad').length, 3,
    'och leda till formuläret med skyttarna att bocka i');

  // Den ska finnas även när registret är tomt — det är då man behöver den minst,
  // men den får inte försvinna och flytta på allt annat.
  hem();
  klicka('Appinställningar');
  win.prompt = () => 'RADERA';
  klicka('Radera allt innehåll');
  klicka('Lägg till & hantera skyttar');
  assert.equal(doc.querySelector('#app button').textContent.trim(), '+ Ny omgång');
  assert.match(doc.querySelector('#app').textContent, /Inga skyttar ännu/);
});

test('förbehållet om att appen inte är officiell står på alla ställen', () => {
  const sagerDet = (text) => /inte.{0,30}(utgiven av Försvarsmakten|officiell)/i.test(text)
    || /stöd för instruktören/i.test(text);

  klicka('Så använder du appen');
  assert.ok(sagerDet(doc.querySelector('#app').textContent), 'användarinstruktionen');

  klicka('Tillbaka till startsidan');
  klicka('Anvisningar för genomförande');
  assert.ok(sagerDet(doc.querySelector('#app').textContent),
    'anvisningsvyn — där regelverket återges är det som viktigast');

  hem();
  klicka('Appinställningar');
  klicka('Om appen');
  assert.ok(sagerDet(doc.querySelector('#app').textContent), 'hjälptexten');
});

test('anvisningssidan heter Anvisningar och har vägen hem på båda proven', () => {
  klicka('Anvisningar för genomförande');
  const rubrik = () => doc.querySelector('#rubriktext').textContent.trim();
  const knappar = () => [...doc.querySelectorAll('#bottenrad button')].map((b) => b.textContent.trim());

  assert.equal(rubrik(), 'Anvisningar');
  assert.ok(knappar().includes('Tillbaka till startsidan'), 'pistolsidan: ' + knappar());
  assert.equal(doc.querySelector('#hem').hidden, false, 'ikonen i huvudet finns också');

  klicka('AK 50 M');
  assert.equal(rubrik(), 'Anvisningar');
  assert.ok(knappar().includes('Tillbaka till startsidan'), 'ak-sidan: ' + knappar());

  klicka('Tillbaka till startsidan');
  assert.match(doc.querySelector('#app').textContent, /Omgångar/);
});

test('anvisningen mitt i en omgång erbjuder båda vägarna ut', () => {
  klicka('+ Ny omgång');
  rader()[0].click();
  klicka('Starta omgången');
  klicka('Anvisning för genomförande');
  const knappar = [...doc.querySelectorAll('#bottenrad button')].map((b) => b.textContent.trim());
  assert.ok(knappar.includes('Tillbaka till listan'), knappar.join(', '));
  assert.ok(knappar.includes('Tillbaka till startsidan'), knappar.join(', '));
});

// ------------------------------------------------- fältfeedback, utgåva 1.3

/** Lägger upp en omgång med alla tre och står kvar i vallistan. */
function omgangMedAlla() {
  klicka('+ Ny omgång');
  bockaIAlla();
  klicka('Starta omgången');
}

/** Pistolresultat på öppen poängskärm: godkänt med 26 p, underkänt utan träffar. */
function registreraPistol(godkand) {
  if (godkand) { knappaZon('B', 4); knappaZon('A', 2); }
  klicka('Registrera');
}

/** Tider och poäng för hela linjen: Ek godkänd, Berg underkänd, Craf utan resultat. */
function blandadOmgang() {
  omgangMedAlla();
  for (const tid of ['500', '500']) { nastaIListan(); knappaTid(tid); klicka('Spara & tillbaka'); }
  klicka('POÄNG');
  nastaIListan();
  registreraPistol(true);
  registreraPistol(false);
  hem();
  doc.querySelector('[data-oppna]').click();
}

const filtertext = () => [...doc.querySelectorAll('[data-filter]')]
  .map((b) => b.textContent.replace(/\s+/g, ' ').trim());
const synligaNamn = () => rader().map((r) => r.querySelector('.namn').textContent.replace(/\s+/g, ' ').trim());

test('långt tryck på en rad slår inte på flyttläget', async () => {
  omgangMedAlla();
  const rad = rader()[0];
  rad.dispatchEvent(new win.MouseEvent('pointerdown', { bubbles: true, clientX: 50, clientY: 10 }));
  await new Promise((r) => setTimeout(r, 600));
  rad.dispatchEvent(new win.MouseEvent('pointercancel', { bubbles: true, clientX: 50, clientY: 10 }));
  assert.equal(doc.querySelector('[data-dra]'), null, 'blött eller avbrutet tryck ger inget handtag');
  rader()[0].click();
  assert.match(doc.querySelector('#underrubrik').textContent, /Tid · försök 1/);
});

test('ett avbrutet drag sparar ingen ny ordning', () => {
  omgangMedAlla();
  const fore = [...lagret().omgangar[0].deltagare];
  klicka('Ändra ordning');
  const handtag = rader()[2].querySelector('[data-dra]');
  handtag.dispatchEvent(new win.MouseEvent('pointerdown', { bubbles: true, clientX: 50, clientY: 200 }));
  handtag.dispatchEvent(new win.MouseEvent('pointercancel', { bubbles: true, clientX: 50, clientY: 200 }));
  assert.deepEqual(lagret().omgangar[0].deltagare, fore);
  assert.equal(doc.querySelector('.lyft'), null, 'raden ska inte bli hängande i luften');
});

test('listan står kvar där man är när en skytt bockas i', () => {
  klicka('+ Ny omgång');
  let y = 640;
  const anrop = [];
  Object.defineProperty(win, 'scrollY', { configurable: true, get: () => y });
  win.scrollTo = (_x, ny) => { anrop.push(ny); y = ny; };
  rader()[2].click();
  assert.equal(y, 640, 'ibockningen ska inte flytta skärmen');
  assert.ok(rader()[2].className.includes('klar'));
  klicka('Starta omgången');
  assert.equal(y, 0, 'en ny vy börjar överst');
});

test('filtret visar godkända, underkända och ej klara med rätt tavelnummer', () => {
  omgangMedAlla();
  assert.equal(doc.querySelector('[data-filter]'), null, 'inget filter innan något är registrerat');
  const namn = synligaNamn();
  hem();
  doc.querySelector('[data-oppna]').click();
  for (const tid of ['500', '500']) { nastaIListan(); knappaTid(tid); klicka('Spara & tillbaka'); }
  klicka('POÄNG');
  nastaIListan();
  registreraPistol(true);
  registreraPistol(false);
  hem();
  doc.querySelector('[data-oppna]').click();

  assert.deepEqual(filtertext(), ['Alla', 'Godkända (1)', 'Underkända (1)', 'Ej klara (1)']);
  klicka('Godkända');
  assert.deepEqual(synligaNamn(), [namn[0]]);
  klicka('Underkända');
  assert.deepEqual(synligaNamn(), [namn[1]], 'tavelnumret följer med in i urvalet');
  klicka('Ej klara');
  assert.deepEqual(synligaNamn(), [namn[2]]);
  klicka('Alla');
  assert.equal(rader().length, 3);
});

test('den som klarat ett försök förblir godkänd efter ett sämre omtag', () => {
  blandadOmgang();
  klicka('+ Nytt försök');
  knappaTid('900');
  klicka('Poäng för');
  klicka('Registrera');
  hem();
  doc.querySelector('[data-oppna]').click();
  klicka('Godkända');
  assert.equal(rader().length, 1);
  assert.equal(rader()[0].querySelector('.chip').textContent, 'godkänd');
  assert.match(rader()[0].querySelector('.varden').textContent, /5,00 s/, 'raden visar det godkända försöket');
});

test('flyttläget efter ett filter behåller hela linjen', () => {
  blandadOmgang();
  const fore = [...lagret().omgangar[0].deltagare];
  klicka('Godkända');
  klicka('Ändra ordning');
  assert.equal(rader().length, 3, 'flyttläget visar alla');
  const handtag = rader()[0].querySelector('[data-dra]');
  handtag.dispatchEvent(new win.MouseEvent('pointerdown', { bubbles: true, clientX: 50, clientY: 1 }));
  handtag.dispatchEvent(new win.MouseEvent('pointerup', { bubbles: true, clientX: 50, clientY: 1 }));
  assert.deepEqual([...lagret().omgangar[0].deltagare].sort(), [...fore].sort());
});

test('standardläget är tider först', () => {
  omgangMedAlla();
  assert.ok(doc.querySelector('.lagesvaljare [data-lage="tid"]'));
  nastaIListan();
  assert.match(doc.querySelector('#underrubrik').textContent, /^Tid · försök 1/);
});

test('samlat arbetssätt: tid och poäng på samma skärm, hela linjen', () => {
  klicka('Appinställningar');
  klicka('I ett steg');
  assert.equal(win.localStorage.getItem('fm-kompetensprov-arbetssatt'), 'samlat');
  hem();
  omgangMedAlla();
  assert.equal(doc.querySelector('.lagesvaljare'), null, 'ingen TID/POÄNG-växel');
  nastaIListan();
  for (let i = 0; i < 3; i++) {
    assert.match(doc.querySelector('#underrubrik').textContent, /^Tid och poäng · försök 1/);
    assert.ok(doc.querySelector('.zonknapp') && doc.querySelector('.knappsats'), 'båda på skärmen');
    const zon = doc.querySelector('.zonknapp');
    knappaTid('1000');
    assert.equal(doc.querySelector('.zonknapp'), zon, 'zonerna ritas inte om per siffra');
    assert.equal(doc.querySelector('#summatid').textContent, '10,00 s');
    knappaZon('B', 4);
    knappaZon('A', 2);
    assert.equal(doc.querySelector('#pkvarde').textContent, '2,60');
    klicka('Registrera');
  }
  assert.equal(lagret().resultat.filter((r) => r.registrerad && r.tid === 10).length, 3);
  assert.match(doc.body.textContent, /3 av 3 godkända/);
});

test('samlat arbetssätt: en ogiltig tid går inte att registrera', () => {
  klicka('Appinställningar');
  klicka('I ett steg');
  hem();
  omgangMedAlla();
  nastaIListan();
  knappaTid('500');
  klicka('⌫', doc.querySelector('.knappsats'));
  klicka('⌫', doc.querySelector('.knappsats'));
  klicka('⌫', doc.querySelector('.knappsats'));
  knappaTid('0');
  assert.equal(doc.querySelector('#summatid').textContent, '–', 'gammal tid ska inte leva kvar');
  doc.querySelector('#vapen').click();
  klicka('Registrera');
  assert.equal(lagret().resultat.filter((r) => r.registrerad).length, 0);
  assert.match(doc.body.textContent, /större än noll/);
});

test('arbetssättet går att byta mitt i en omgång utan att tappa försöket', () => {
  omgangMedAlla();
  nastaIListan();
  knappaTid('800');
  klicka('Spara & tillbaka');
  const antal = lagret().resultat.length;
  hem();
  klicka('Appinställningar');
  klicka('I ett steg');
  hem();
  doc.querySelector('[data-oppna]').click();
  rader()[0].click();
  assert.equal(doc.querySelector('.tidvisning').firstChild.textContent, '8,00');
  assert.ok(doc.querySelector('.tidpanel').hidden, 'tid finns, så zonerna ligger överst');
  assert.equal(lagret().resultat.length, antal, 'inget nytt försök skapas');
});

test('verktygen ligger överst i vallistan, före skyttarna', () => {
  omgangMedAlla();
  const verktyg = doc.querySelector('#app .verktyg');
  assert.equal(doc.querySelector('#app').firstElementChild, verktyg);
  for (const text of ['+ Lägg till skytt', 'Ändra ordning']) assert.ok(knapp(text, verktyg), text);
  const val = doc.querySelector('#app .regval');
  assert.match(val.textContent, /Registrera tid & Poäng/);
  assert.equal(knapp('I två steg', val).getAttribute('aria-pressed'), 'true');
  assert.equal(knapp('I ett steg', val).getAttribute('aria-pressed'), 'false');
  klicka('Ändra ordning');
  assert.equal(doc.querySelector('.verktyg'), null, 'flyttläget har bara handtagen');
  assert.equal(doc.querySelector('.regval'), null);
});

test('registreringssättet byts direkt från vallistan och tillbaka', () => {
  omgangMedAlla();
  klicka('I ett steg');
  assert.equal(win.localStorage.getItem('fm-kompetensprov-arbetssatt'), 'samlat');
  assert.equal(doc.querySelector('.lagesvaljare'), null);
  assert.equal(knapp('I ett steg').getAttribute('aria-pressed'), 'true');
  rader()[0].click();
  assert.match(doc.querySelector('#underrubrik').textContent, /^Tid och poäng/);
  klicka('Tillbaka till listan');
  klicka('I två steg');
  assert.equal(win.localStorage.getItem('fm-kompetensprov-arbetssatt'), 'svep');
  assert.ok(doc.querySelector('.lagesvaljare [data-lage="tid"][aria-pressed="true"]'));
});

// ------------------------------------------------ rätta ett registrerat försök

function oppnaAndring(godkann = true) {
  win.confirm = () => godkann;
  klicka('Visa försök');
  doc.querySelector('[data-andra-forsok]').click();
}

test('ett registrerat försök kan rättas och behåller sitt nummer', () => {
  blandadOmgang();
  const fore = lagret().resultat.find((r) => r.personId === lagret().omgangar[0].deltagare[0]);
  oppnaAndring();
  assert.match(doc.body.textContent, /Du ändrar försök 1/);
  assert.equal(doc.querySelector('.zonknapp[data-zon="B"]').classList.contains('har'), true);
  knappaZon('C', 1);
  klicka('Spara ändringen');
  const efter = lagret().resultat.find((r) => r.id === fore.id);
  assert.equal(efter.forsok, 1);
  assert.equal(efter.traffar.C, 1);
  assert.equal(efter.registrerad, fore.registrerad);
  assert.equal(efter.fore, undefined);
  assert.equal(lagret().resultat.filter((r) => r.personId === fore.personId).length, 1);
  assert.match(doc.body.textContent, /försök 1 ändrat/);
});

test('en rättning kan ändra utfallet', () => {
  blandadOmgang();
  oppnaAndring();
  doc.querySelector('#vapen').click();
  klicka('Spara ändringen');
  assert.equal(rader()[0].querySelector('.chip').textContent, 'underkänd');
});

test('Ångra ändringen lämnar försöket orört', () => {
  blandadOmgang();
  const fore = lagret().resultat[0];
  oppnaAndring();
  knappaZon('H', 3);
  klicka('Ångra ändringen');
  const efter = lagret().resultat.find((r) => r.id === fore.id);
  assert.deepEqual(efter.traffar, fore.traffar);
  assert.equal(efter.registrerad, fore.registrerad);
  assert.equal(efter.fore, undefined);
});

test('hemknappen avbryter en rättning utan att resultatet försvinner', () => {
  blandadOmgang();
  const fore = lagret().resultat[0];
  oppnaAndring();
  knappaZon('H', 3);
  hem();
  const efter = lagret().resultat.find((r) => r.id === fore.id);
  assert.deepEqual(efter.traffar, fore.traffar);
  assert.ok(efter.registrerad);
  assert.match(doc.body.textContent, /Ändringen sparades inte/);
});

test('tiden kan rättas utan att stega vidare till någon annan', () => {
  blandadOmgang();
  const id = lagret().resultat[0].id;
  oppnaAndring();
  klicka('Ändra tiden');
  assert.ok(doc.querySelector('#stegafram').hidden, 'inga pilar under en rättning');
  klicka('⌫', doc.querySelector('.knappsats'));
  klicka('⌫', doc.querySelector('.knappsats'));
  klicka('⌫', doc.querySelector('.knappsats'));
  klicka('⌫', doc.querySelector('.knappsats'));
  knappaTid('800');
  klicka('Spara tiden');
  klicka('Spara ändringen');
  assert.equal(lagret().resultat.find((r) => r.id === id).tid, 8);
});

test('nej i frågan ändrar ingenting', () => {
  blandadOmgang();
  const fore = JSON.stringify(lagret().resultat);
  oppnaAndring(false);
  assert.equal(JSON.stringify(lagret().resultat), fore);
  assert.equal(doc.querySelector('.varningsruta'), null);
});

test('ett försök går inte att ändra medan skytten har ett öppet omtag', () => {
  blandadOmgang();
  klicka('+ Nytt försök');
  knappaTid('800');
  klicka('Spara & tillbaka');
  klicka('Visa försök');
  assert.equal(doc.querySelector('[data-andra-forsok]'), null);
});

test('en avbruten rättning återställs när appen startas om', () => {
  blandadOmgang();
  const fore = lagret().resultat[0];
  oppnaAndring();
  knappaZon('H', 3);
  const sparat = win.localStorage.getItem('fm-kompetensprov');
  dom = new JSDOM(fs.readFileSync(FIL, 'utf8'), {
    runScripts: 'dangerously', url: 'https://exempel.test/', pretendToBeVisual: true,
    beforeParse(window) { window.localStorage.setItem('fm-kompetensprov', sparat); },
  });
  win = dom.window; doc = win.document;
  const efter = lagret().resultat.find((r) => r.id === fore.id);
  assert.deepEqual(efter.traffar, fore.traffar);
  assert.ok(efter.registrerad, 'försöket ska vara registrerat igen');
});

// ------------------------------------------- rättningar efter granskningen

/** Läser in en kopia genom filfältet, som en riktig fil. */
async function lasInKopia(innehall) {
  klicka('Appinställningar');
  const falt = doc.querySelector('#kopiafil');
  Object.defineProperty(falt, 'files', { configurable: true,
    value: [new win.File([innehall], 'kopia.json', { type: 'application/json' })] });
  falt.dispatchEvent(new win.Event('change', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 60));
}

const giltigKopia = () => ({
  personer: [{ id: 'k1', namn: 'Kopia, Kim', forband: '', fmid: '' }],
  omgangar: [{ id: 'ok', gren: 'pist', datum: '2026-08-11', deltagare: ['k1'] }],
  resultat: [{ id: 'kr', omgangId: 'ok', personId: 'k1', forsok: 1, tid: 10,
    traffar: { B: 4, A: 2 }, vapenhanteringUnderkand: false, registrerad: '2026-08-11T10:00:00Z' }],
});

for (const [namn, skada] of [
  ['markup i ett person-id', (k) => { k.personer[0].id = '"><img src=x onerror=alert(1)>'; }],
  ['markup i ett omgångs-id', (k) => { k.omgangar[0].id = '"><img src=x onerror=alert(1)>'; }],
  ['markup i försöksnumret', (k) => { k.resultat[0].forsok = '<img src=x>'; }],
  ['markup som zon', (k) => { k.resultat[0].traffar = { '<img>': 1 }; }],
  ['okänt prov', (k) => { k.omgangar[0].gren = 'constructor'; }],
  ['skytt utan namn', (k) => { delete k.personer[0].namn; }],
  ['tid som text', (k) => { k.resultat[0].tid = '10'; }],
  ['negativa träffar', (k) => { k.resultat[0].traffar = { A: -1, B: 10 }; }],
  ['saknade träffar', (k) => { delete k.resultat[0].traffar; }],
  ['ogiltigt datum', (k) => { k.omgangar[0].datum = '../x'; }],
]) {
  test(`säkerhetskopia med ${namn} avvisas och ändrar ingenting`, async () => {
    const fore = win.localStorage.getItem('fm-kompetensprov');
    const k = giltigKopia();
    skada(k);
    await lasInKopia(JSON.stringify(k));
    assert.equal(win.localStorage.getItem('fm-kompetensprov'), fore);
    assert.match(doc.querySelector('.flash').textContent, /Inget lästes in/);
    hem();
    assert.ok(doc.querySelector('[data-vy="ny"]'), 'appen ska fortsätta fungera');
  });
}

test('en giltig kopia läses in, och okända fält följer inte med', async () => {
  const k = giltigKopia();
  k.personer[0].extra = '<script>';
  await lasInKopia(JSON.stringify(k));
  const lager = lagret();
  assert.ok(lager.omgangar.some((o) => o.id === 'ok'));
  assert.equal(lager.personer.find((p) => p.id === 'k1').extra, undefined);
});

test('en kopia med fler deltagare i samma omgång tappar ingen ur protokollet', async () => {
  const k = giltigKopia();
  await lasInKopia(JSON.stringify({ ...k, resultat: [],
    personer: k.personer, omgangar: k.omgangar }));
  hem();
  const utokad = giltigKopia();
  utokad.personer.push({ id: 'k2', namn: 'Andra, Ann' });
  utokad.omgangar[0].deltagare = ['k2', 'k1'];
  utokad.resultat.push({ ...utokad.resultat[0], id: 'kr2', personId: 'k2' });
  await lasInKopia(JSON.stringify(utokad));
  const o = lagret().omgangar.find((x) => x.id === 'ok');
  assert.deepEqual(o.deltagare, ['k1', 'k2'], 'den som stod kvar behåller sin tavla');
  hem();
  assert.match(doc.querySelector('[data-oppna="ok"]').textContent, /2\/2/);
});

test('en kopia tagen mitt i en rättning läses in med originalet', async () => {
  const k = giltigKopia();
  k.resultat[0].registrerad = null;
  k.resultat[0].traffar = { H: 1 };
  k.resultat[0].fore = { tid: 10, traffar: { B: 4, A: 2 }, vapenhanteringUnderkand: false,
    registrerad: '2026-08-11T10:00:00Z' };
  await lasInKopia(JSON.stringify(k));
  const r = lagret().resultat.find((x) => x.id === 'kr');
  assert.deepEqual(r.traffar, { B: 4, A: 2 });
  assert.ok(r.registrerad);
  assert.equal(r.fore, undefined);
});

test('skadade uppgifter ger en väg till kopian i stället för en tom skärm', () => {
  dom = new JSDOM(fs.readFileSync(FIL, 'utf8'), {
    runScripts: 'dangerously', url: 'https://exempel.test/', pretendToBeVisual: true,
    beforeParse(window) {
      window.localStorage.setItem('fm-kompetensprov', JSON.stringify({
        version: 1, personer: [], resultat: [], omgangar: [{ id: 'x', deltagare: [] }],
      }));
    },
  });
  win = dom.window; doc = win.document;
  assert.match(doc.body.textContent, /kan vara skadade/);
  assert.ok(knapp('Spara kopia'));
  assert.ok(knapp('Radera allt innehåll'));
});

test('ett oläsbart lager läggs åt sidan innan något skrivs över', () => {
  dom = new JSDOM(fs.readFileSync(FIL, 'utf8'), {
    runScripts: 'dangerously', url: 'https://exempel.test/', pretendToBeVisual: true,
    beforeParse(window) { window.localStorage.setItem('fm-kompetensprov', '{trasigt'); },
  });
  win = dom.window; doc = win.document;
  assert.equal(win.localStorage.getItem('fm-kompetensprov-skadat'), '{trasigt');
  assert.equal(doc.querySelector('#lagringsfel').hidden, false);
});

test('en kort tid kräver bekräftelse, och nej stannar kvar på knappsatsen', () => {
  omgangMedAlla();
  let fragor = 0;
  win.confirm = () => { fragor++; return false; };
  nastaIListan();
  knappaTid('30');
  const skytt = doc.querySelector('#rubrik').textContent;
  klicka('Spara & nästa skytt');
  assert.equal(fragor, 1);
  assert.equal(doc.querySelector('#rubrik').textContent, skytt);
  assert.equal(lagret().resultat[0].tid, null);
  win.confirm = () => { fragor++; return true; };
  klicka('Spara & nästa skytt');
  assert.equal(lagret().resultat[0].tid, 0.3);
  assert.equal(fragor, 2);
});

test('en bekräftad kort tid frågas inte om igen vid registreringen', () => {
  omgangMedAlla();
  let fragor = 0;
  win.confirm = () => { fragor++; return true; };
  nastaIListan();
  knappaTid('350');
  klicka('Poäng för');
  assert.equal(fragor, 1);
  knappaZon('B', 4);
  knappaZon('A', 2);
  klicka('Registrera');
  assert.equal(fragor, 1);
});

test('en kort tid som sparats via hemknappen frågas vid registreringen', () => {
  omgangMedAlla();
  nastaIListan();
  knappaTid('30');
  hem();
  doc.querySelector('[data-oppna]').click();
  klicka('POÄNG');
  nastaIListan();
  knappaZon('B', 4);
  knappaZon('A', 2);
  win.confirm = () => false;
  klicka('Registrera');
  assert.equal(lagret().resultat.filter((r) => r.registrerad).length, 0);
});

test('fyra sekunder eller mer frågar inte', () => {
  omgangMedAlla();
  win.confirm = () => { throw new Error('ska inte fråga'); };
  nastaIListan();
  knappaTid('400');
  klicka('Spara & nästa skytt');
  assert.equal(lagret().resultat[0].tid, 4);
});

test('backsteg över kommat ändrar inte tiden hundrafalt', () => {
  omgangMedAlla();
  nastaIListan();
  const visas = () => doc.querySelector('.tidvisning').firstChild.textContent;
  knappaTid('30,00');
  for (const vantat of ['30,0', '30,', '3,', '0,00']) {
    klicka('⌫', doc.querySelector('.knappsats'));
    assert.equal(visas(), vantat);
  }
});

test('registrering utan träffar frågar först', () => {
  omgangMedAlla();
  nastaIListan();
  knappaTid('1000');
  klicka('Poäng för');
  win.confirm = () => false;
  klicka('Registrera');
  assert.equal(lagret().resultat.filter((r) => r.registrerad).length, 0);
});

test('två överlappande tryck nollar ingen zon', async () => {
  omgangMedAlla();
  nastaIListan();
  knappaTid('1000');
  klicka('Poäng för');
  const zon = (z) => doc.querySelector(`.zonknapp[data-zon="${z}"]`);
  const peka = (el, typ, id) => {
    const h = new win.MouseEvent(typ, { bubbles: true });
    Object.defineProperty(h, 'pointerId', { value: id });
    el.dispatchEvent(h);
  };
  knappaZon('A', 2);
  peka(zon('A'), 'pointerdown', 1);
  peka(zon('B'), 'pointerdown', 2);
  peka(zon('A'), 'pointerup', 1);
  peka(zon('B'), 'pointerup', 2);
  await new Promise((r) => setTimeout(r, 600));
  assert.equal(zon('A').querySelector('.antal').textContent, '2');
});

test('trycket efter ett långtryck utan klick räknas', async () => {
  omgangMedAlla();
  nastaIListan();
  knappaTid('1000');
  klicka('Poäng för');
  const z = knappaZon('C', 3);
  z.dispatchEvent(new win.MouseEvent('pointerdown', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 600));
  z.dispatchEvent(new win.MouseEvent('pointerup', { bubbles: true }));
  assert.equal(z.querySelector('.antal').textContent, '0');
  z.dispatchEvent(new win.MouseEvent('pointerdown', { bubbles: true }));
  z.dispatchEvent(new win.MouseEvent('pointerup', { bubbles: true }));
  z.click();
  assert.equal(z.querySelector('.antal').textContent, '1');
});

test('en misslyckad sparning syns direkt och försvinner när det fungerar igen', () => {
  omgangMedAlla();
  const orig = win.Storage.prototype.setItem;
  win.Storage.prototype.setItem = () => { throw new win.DOMException('fullt', 'QuotaExceededError'); };
  nastaIListan();
  knappaTid('1000');
  klicka('Spara & tillbaka');
  assert.equal(doc.querySelector('#lagringsfel').hidden, false);
  assert.match(doc.querySelector('#lagringsfel').textContent, /gick inte att spara/);
  win.Storage.prototype.setItem = orig;
  rader()[0].click();
  klicka('Spara & tillbaka');
  assert.equal(doc.querySelector('#lagringsfel').hidden, true);
});

test('en annan flik skriver, och nästa sparning här behåller det', () => {
  omgangMedAlla();
  const lager = lagret();
  lager.resultat.push({ id: 'annanflik', omgangId: lager.omgangar[0].id,
    personId: lager.omgangar[0].deltagare[0], forsok: 1, tid: 10, traffar: { B: 4, A: 2 },
    vapenhanteringUnderkand: false, registrerad: '2026-08-11T10:00:00Z' });
  const ny = JSON.stringify(lager);
  win.localStorage.setItem('fm-kompetensprov', ny);
  win.dispatchEvent(new win.StorageEvent('storage', { key: 'fm-kompetensprov', newValue: ny }));
  assert.match(rader()[0].textContent, /godkänd/);
  rader()[1].click();
  knappaTid('1000');
  klicka('Spara & tillbaka');
  assert.ok(lagret().resultat.some((r) => r.id === 'annanflik'));
});

test('bakåtgesten sparar en påbörjad tid, som hemknappen', () => {
  omgangMedAlla();
  const omgangId = lagret().omgangar[0].id;
  nastaIListan();
  knappaTid('555');
  win.dispatchEvent(new win.PopStateEvent('popstate',
    { state: { namn: 'omgang', omgangId, lage: 'tid' } }));
  assert.equal(lagret().resultat[0].tid, 5.55);
});

test('ett pågående sämre omtag döljer inte det godkända försöket', () => {
  blandadOmgang();
  klicka('+ Nytt försök');
  knappaTid('6000');
  klicka('Spara & tillbaka');
  const rad = rader()[0];
  assert.equal(rad.querySelector('.chip').textContent, 'godkänd');
  assert.match(rad.querySelector('.varden').textContent, /5,00 s/);
  assert.match(rad.querySelector('.forband').textContent, /omtag pågår/);
});

test('startsidan räknar bara dem som står på linjen', async () => {
  const k = giltigKopia();
  k.personer.push({ id: 'k2', namn: 'Borta, Bo' });
  k.resultat.push({ ...k.resultat[0], id: 'kr2', personId: 'k2' });
  k.omgangar[0].deltagare = ['k1', 'k2'];
  await lasInKopia(JSON.stringify(k));
  hem();
  assert.match(doc.querySelector('[data-oppna="ok"]').textContent, /2\/2/);
});

// ---------------------------------------------- omtag, soptunna, exportvarning

test('ett omtag utan innehåll försvinner när man lämnar det', () => {
  blandadOmgang();
  const antal = lagret().resultat.length;
  klicka('+ Nytt försök');
  assert.equal(lagret().resultat.length, antal + 1);
  klicka('Spara & tillbaka');
  assert.equal(lagret().resultat.length, antal);
  assert.ok(knapp('+ Nytt försök'), 'skytten kan få ett nytt försök igen');
});

test('ett påbörjat omtag kan tas bort, efter fråga', () => {
  blandadOmgang();
  const antal = lagret().resultat.length;
  klicka('+ Nytt försök');
  knappaTid('800');
  klicka('Spara & tillbaka');
  win.confirm = () => false;
  klicka('Ta bort påbörjat försök');
  assert.equal(lagret().resultat.length, antal + 1, 'nej lämnar det kvar');
  win.confirm = () => true;
  klicka('Ta bort påbörjat försök');
  assert.equal(lagret().resultat.length, antal);
  assert.equal(lagret().resultat.filter((r) => r.registrerad).length, 2,
    'registrerade försök rörs inte');
});

test('nästa omtag får rätt nummer efter en borttagning', () => {
  blandadOmgang();
  klicka('+ Nytt försök');
  knappaTid('800');
  klicka('Spara & tillbaka');
  klicka('Ta bort påbörjat försök');
  klicka('+ Nytt försök');
  assert.match(doc.querySelector('#underrubrik').textContent, /försök 2/);
});

test('soptunnan står kvar när släppet ger ett klick, och nästa tryck stänger den', async () => {
  klicka('+ Ny omgång');
  rader()[0].click();
  klicka('Starta omgången');
  hem();
  await hall(rader()[0]);
  rader()[0].click();
  assert.ok(soptunna(), 'klicket från släppet ska inte ta bort soptunnan');
  assert.match(doc.querySelector('#underrubrik').textContent, /Pistol och automatkarbin/);
  rader()[0].dispatchEvent(new win.MouseEvent('pointerdown', { bubbles: true, clientX: 50, clientY: 10 }));
  rader()[0].dispatchEvent(new win.MouseEvent('pointerup', { bubbles: true, clientX: 50, clientY: 10 }));
  rader()[0].click();
  assert.equal(soptunna(), null, 'ett nytt tryck stänger den');
  assert.match(doc.querySelector('#underrubrik').textContent, /Pistol och automatkarbin/,
    'utan att öppna omgången');
  rader()[0].click();
  assert.match(doc.querySelector('#underrubrik').textContent, /Delmoment 14/);
});

test('exportvyn varnar för försök som inte är registrerade', () => {
  omgangMedAlla();
  nastaIListan();
  knappaTid('1000');
  klicka('Spara & tillbaka');
  klicka('Dela resultat');
  assert.match(doc.querySelector('.varningsruta').textContent, /1 försök\s+är inte registrerade/);
});

test('radens knappar för försök är dolda i flyttläget', () => {
  blandadOmgang();
  klicka('Ändra ordning');
  assert.equal(doc.querySelector('[data-nytt-forsok]'), null);
  assert.equal(doc.querySelector('[data-historik]'), null);
});
