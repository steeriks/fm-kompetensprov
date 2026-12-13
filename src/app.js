// FM kompetensprov — gränssnitt och flöde.
//
// Appen följer hur provet faktiskt går till: instruktören skjuter en skytt i
// taget och knappar in TIDERNA för hela linjen, går sedan fram till tavlorna
// och knappar in POÄNGEN för samma skyttar i samma ordning. Därför har
// vallistan två lägen i stället för ett formulär per skytt — och därför finns
// "Nästa som saknar …", som är hela svepet i en knapp.

import {
  PROV, BEDOMNING, ZONPOANG, ZONORDNING, bedom, komma, taltolk, lokaltDatum,
} from './regler.js';
import * as lager from './lagring.js';
import { underlag, somText, somCsv, somXlsx, somPdf, dela } from './export.js';

// Versionen bakas in i metataggen av bygg.py. Serveras src/ direkt står det
// "utveckling" där, vilket är sanningen i det läget. Namnet är UTGAVA och inte
// VERSION: bygget lägger alla moduler i EN scope, och lagring.js har redan en
// VERSION för lagringsformatet — kollisionen ger ett rått SyntaxError i appen.
const UTGAVA = document.querySelector('meta[name="version"]')?.content || 'utveckling';

const app = document.getElementById('app');
const bottenrad = document.getElementById('bottenrad');
const rubrikText = document.getElementById('rubriktext');
const underrubrik = document.getElementById('underrubrik');
const hemKnapp = document.getElementById('hem');
const uppdateringsrad = document.getElementById('uppdatering');
document.getElementById('utgava').textContent = `v${UTGAVA}`;
const stegaKnappar = [document.getElementById('stegabak'), document.getElementById('stegafram')];
const lagringsfel = document.getElementById('lagringsfel');

// Under så här många sekunder frågar appen om tiden stämmer. Det är inget krav
// ur handboken utan ett skydd mot felknappning: 30 utan komma betyder 0,30 s.
const KORT_TID = 4;
const DUBBELTRYCK_MS = 400;
let senasteVybyte = -Infinity;
let avAnnanFlik = false;

// En misslyckad sparning får aldrig se ut som en lyckad registrering.
lager.narSparat((lyckades) => {
  if (lyckades && !lager.varLagretSkadat()) lagringsfel.hidden = true;
  if (!lyckades) {
    lagringsfel.textContent = 'Det gick inte att spara i telefonen. Det du knappar in kan '
      + 'försvinna. Spara en kopia under Appinställningar.';
    lagringsfel.hidden = false;
  }
});

// Vy, och vad vyn handlar om. Ingen router — appen är en enda skärm i taget
// och webbläsarens bakåtknapp hanteras med history.state.
let vy = { namn: 'start' };
let utkastTid = '';       // sifferknappsatsens buffert, som den knappats in

/**
 * Tolkar knappsatsens buffert som en tid i sekunder.
 *
 * Utan komma är de två sista siffrorna hundradelar: 555 blir 5,55 och 6667
 * blir 66,67. Det är så en skjuttimer läses av — man knappar in siffrorna man
 * ser, utan att leta efter kommatecknet med handskar på. Skriver man ett komma
 * gäller det i stället, för den som hellre gör så.
 */
function tolkadTid(text) {
  if (!text) return null;
  if (text.includes(',')) return taltolk(text);
  const n = taltolk(text);
  return n === null ? null : n / 100;
}

/** Skriver om enbart siffervisningen. Att rita om hela vyn per knapptryck
 *  gör att knappsatsen byggs upp på nytt mitt under fingret — det syns som
 *  flimmer, och gamla elementreferenser dör. */
function uppdateraTidvisning() {
  const ruta = app.querySelector('.tidvisning');
  if (!ruta) return;
  ruta.classList.toggle('tom', !utkastTid);
  ruta.firstChild.textContent = visadTid(utkastTid) || '0,00';
  if (vy.namn === 'poang') sparaTidLopande();
}

/**
 * Samlat arbetssätt: tiden sparas medan den knappas, så att kvoten bredvid
 * zonerna alltid stämmer. Ett värde som inte går att använda lagras som
 * saknad tid — annars skulle en gammal tid leva kvar under en tom visning.
 */
function sparaTidLopande() {
  const o = lager.omgang(vy.omgangId);
  const r = lager.pagaende(o.id, vy.personId, false);
  if (!r) return;
  const tal = tolkadTid(utkastTid);
  lager.andraResultat(r.id, { tid: tal > 0 ? tal : null });
  uppdateraPoang();
}

const arSamlat = () => lager.arbetssatt() === 'samlat';

/** Vad som står i den stora siffervisningen medan man knappar. */
function visadTid(text) {
  if (!text) return '';
  if (text.includes(',')) return text;        // visa som det skrivs
  const v = tolkadTid(text);
  return v === null ? text : komma(v);
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * Sätter rubriken. Med ett nummer skrivs det som en egen färgad del framför
 * namnet — står man med en skytt ska tavelnumret gå att läsa på avstånd, i
 * samma färg som i vallistan, utan att man behöver leta i undertexten.
 */
function sattRubrik(text, nr = null) {
  rubrikText.innerHTML = (nr ? `<span class="nr">${esc(nr)}.</span> ` : '') + esc(text);
}

function vibrera(ms = 20) {
  if (navigator.vibrate) navigator.vibrate(ms);
}

function flash(text, sekunder = 2.5) {
  document.querySelectorAll('.flash').forEach((e) => e.remove());
  const d = document.createElement('div');
  d.className = 'flash';
  d.textContent = text;
  document.body.appendChild(d);
  setTimeout(() => d.remove(), sekunder * 1000);
}

/**
 * Byter vy. `ersatt` lägger den nya vyn i stället för den nuvarande i
 * historiken, i stället för ovanpå. Det används varje gång vi går tillbaka
 * till vallistan eller vidare till nästa skytt: annars växer stacken med en
 * post per knappsatsskärm, och bakåtknappen skulle vandra baklänges genom
 * hela skjutlaget i stället för att lämna listan.
 */
function gaTill(namn, extra = {}, ersatt = false) {
  vy = { namn, ...extra };
  utkastTid = '';
  senasteVybyte = performance.now();
  if (ersatt) history.replaceState(vy, '');
  else history.pushState(vy, '');
  rita();
}

window.addEventListener('popstate', (e) => {
  // Bakåtgesten ska behandla en påbörjad tid som hemknappen gör.
  sparaUtkastet();
  avbrytDrag();
  vy = e.state || { namn: 'start' };
  utkastTid = '';
  senasteVybyte = performance.now();
  rita();
});

// Har en annan flik skrivit är minnet här inaktuellt, och nästa sparning härifrån
// hade skrivit över det den andra fliken just registrerat.
window.addEventListener('storage', (e) => {
  if (!lager.arLagerNyckel(e.key)) return;
  lager.lasOm();
  avbrytDrag();
  avAnnanFlik = true;
  ritaPaPlats();
  avAnnanFlik = false;
});

// ------------------------------------------------------------------ start

function ritaStart() {
  const omgangar = lager.omgangar();
  sattRubrik('FM kompetensprov');
  underrubrik.textContent = 'Pistol och automatkarbin';
  // Huset står kvar även här. Det gömdes först på startsidan — dit den ändå
  // leder — men syntes ändå, eftersom `hidden` förlorade mot `.hem`s egen
  // display-regel. När den buggen rättades försvann en ikon som hunnit bli
  // en del av bilden, och den ska vara kvar: rubrikraden ska se likadan ut
  // överallt, så att blicken hittar samma sak på varje skärm.
  hemKnapp.hidden = false;

  const lista = omgangar.length ? omgangar.map((o) => {
    const prov = PROV[o.gren];
    const alla = lager.resultat(o.id);
    // Bara dem som står på linjen, samma urval som protokollet.
    const res = alla.filter((r) => r.registrerad && o.deltagare.includes(r.personId)
      && lager.person(r.personId));
    const godkanda = new Set(res
      .filter((r) => bedom(o.gren, r.traffar, r.tid, r.vapenhanteringUnderkand).godkand)
      .map((r) => r.personId)).size;
    // En omgång som lagts upp i förväg har ingenting att visa ännu, och
    // "0/5 godkända" vore en lögn om den — den ser ut som ett skjutlag där
    // ingen klarade sig. Tills första tiden är inne räknas skyttarna i stället.
    const paborjad = alla.length > 0;
    return `<button class="skyttrad" data-oppna="${esc(o.id)}" data-hall-radera="omgang:${esc(o.id)}">
      <span class="namn">${esc(prov.namn)} · ${esc(o.datum)}</span>
      <span class="forband">${esc(o.plats || 'utan plats')}${o.instruktor ? ' · ' + esc(o.instruktor) : ''}</span>
      <span class="varden">${paborjad
        ? `<b>${godkanda}/${o.deltagare.length}</b><br>godkända`
        : `<b>${o.deltagare.length}</b><br>${o.deltagare.length === 1 ? 'skytt' : 'skyttar'}`}</span>
      ${paborjad ? '' : '<span class="chip">ej påbörjad</span>'}
    </button>`;
  }).join('') : '<p class="tom">Inga omgångar ännu.<br>Börja med att lägga upp en.</p>';

  app.innerHTML = `<h2>Omgångar</h2>${lista}`
    + (omgangar.length ? '<p class="dampad liten">Håll in en omgång för att få fram '
      + 'soptunnan som raderar den.</p>' : '');
  bottenrad.innerHTML = `
    <button class="knapp primar" data-vy="ny">+ Ny omgång</button>
    <div class="knapprad">
      <button class="knapp liten smal" data-dok="anvandning">Så använder du appen</button>
      <button class="knapp liten smal" data-vy="anvisning">Anvisningar för genomförande</button>
    </div>
    <div class="knapprad">
      <button class="knapp liten smal" data-vy="register">Lägg till &amp; hantera skyttar</button>
      <button class="knapp liten smal" data-vy="installningar">Appinställningar</button>
    </div>`;
}

// ------------------------------------------------------------- ny omgång

function ritaNy() {
  sattRubrik('Ny omgång');
  underrubrik.textContent = 'Välj prov och deltagare';
  hemKnapp.hidden = false;

  const personer = lager.personer();
  const ordning = vy.valda || [];       // ibockningsordningen ÄR skjutordningen
  const valda = new Set(ordning);
  app.innerHTML = `${uppgiftsfalt()}

    <h2>Deltagare i skjutordning</h2>
    <p class="dampad liten">Numret följer ordningen du bockar i dem, och är
    skyttens tavelnummer på banan.</p>
    ${personer.length ? personer.map((p) => `
      <button class="skyttrad ${valda.has(p.id) ? 'klar' : ''}" data-vaxla="${esc(p.id)}">
        <span class="namn">${valda.has(p.id)
          ? `<span class="nr">${ordning.indexOf(p.id) + 1}.</span> ` : ''}${esc(p.namn)}</span>
        <span class="forband">${esc(p.forband || '')}</span>
        <span class="chip ${valda.has(p.id) ? 'g' : ''}">${valda.has(p.id) ? '✓ med' : 'lägg till'}</span>
      </button>`).join('')
      : '<p class="tom">Inga skyttar i registret ännu.</p>'}
    <div class="knapprad">
      <button class="knapp liten" data-ny-skytt="1">+ Ny skytt</button>
      <button class="knapp liten" data-import="oppna">Importera lista</button>
    </div>`;

  app.querySelector('#gren').value = vy.gren || 'pist';
  for (const falt of ['datum', 'plats', 'instruktor']) {
    if (vy[falt]) app.querySelector('#' + falt).value = vy[falt];
  }
  // Två vägar ut: den vanliga är att gå rakt in i omgången, men den kan också
  // läggas upp i förväg — kvällen innan, med skjutordningen klar — och plockas
  // fram från startsidan när gruppen står på plats. Att spara går även utan
  // deltagare: har man bara provet och platsen klara fylls linjen på med
  // *+ Lägg till skytt* när den väl står där.
  bottenrad.innerHTML = `
    <button class="knapp primar" data-starta="1" ${valda.size ? '' : 'disabled'}>
       Starta omgången${valda.size
         ? ` (${valda.size} ${valda.size === 1 ? 'skytt' : 'skyttar'})` : ''}</button>
    <div class="knapprad">
      <button class="knapp liten" data-spara-ny="1">Spara utan att starta</button>
    </div>`;
}

/**
 * Prov, datum, plats och instruktör — samma fält när omgången läggs upp och
 * när den rättas i efterhand. `grenar` begränsar provvalet; utan den finns
 * alla tre.
 */
function uppgiftsfalt(grenar = ['pist', 'ak', 'ak30']) {
  const text = {
    pist: 'Pistol — Delmoment 14, BAS',
    ak: 'Automatkarbin — Delmoment 12, Bas (50 m)',
    // 30 m är undantaget: det skjuts när ingen 50-metersbana finns att
    // tillgå, och kravet på poängkvot är då 1,3 i stället för 1,0.
    ak30: 'Automatkarbin — Delmoment 12, Bas (30 m)',
  };
  return `
    <label class="falt">Prov
      <select id="gren">
        ${grenar.map((g) => `<option value="${g}">${text[g]}</option>`).join('')}
      </select>
    </label>
    <div class="knapprad">
      <label class="falt" style="flex:1">Datum
        <input type="date" id="datum" value="${lokaltDatum()}">
      </label>
    </div>
    <!-- Inga platshållartexter och ingen autoifyllning: i mörker går grå
         exempeltext inte att skilja från något som redan står i rutan. -->
    <label class="falt">Plats<input type="text" id="plats" autocomplete="off"></label>
    <label class="falt">Instruktör<input type="text" id="instruktor" autocomplete="off"></label>`;
}

// ------------------------------------------------------- ändra uppgifter

/**
 * Rättar prov, datum, plats och instruktör i en omgång som redan finns —
 * instruktören byts, eller platsen skrevs fel kvällen innan.
 *
 * Provet går bara att byta till ett med samma zoner när omgången har
 * resultat: AK 50 m och 30 m räknar likadant och skiljer sig bara i kravet,
 * men pistolens träffar betyder ingenting som automatkarbin.
 */
function ritaUppgifter() {
  const o = lager.omgang(vy.omgangId);
  if (!o) return gaTill('start');
  sattRubrik('Ändra uppgifter');
  underrubrik.textContent = `${PROV[o.gren].namn} ${o.datum}`;
  hemKnapp.hidden = false;

  const harResultat = lager.resultat(o.id).length > 0;
  const zoner = (g) => JSON.stringify(PROV[g].grupper);
  const grenar = ['pist', 'ak', 'ak30']
    .filter((g) => !harResultat || zoner(g) === zoner(o.gren));
  app.innerHTML = uppgiftsfalt(grenar)
    + (harResultat && o.gren === 'pist'
      ? '<p class="dampad liten">Provet kan inte bytas när det finns resultat.</p>'
      : harResultat
        ? '<p class="dampad liten">Med resultat kan provet bara bytas mellan 50 och 30 m. '
          + 'Godkänt räknas om efter det nya kravet.</p>'
        : '');
  for (const falt of ['gren', 'datum', 'plats', 'instruktor']) {
    app.querySelector('#' + falt).value = vy[falt] ?? o[falt] ?? '';
  }
  bottenrad.innerHTML = `
    <button class="knapp primar" data-spara-uppgifter="1">Spara</button>
    <div class="knapprad">
      <button class="knapp liten" data-vy="omgang-ater">Avbryt</button>
    </div>`;
}

/** Sparar det som skrivits in innan vyn ritas om — annars tappas texten när
 *  listan uppdateras av en ibockning. */
function spegla() {
  for (const falt of ['gren', 'datum', 'plats', 'instruktor']) {
    const el = app.querySelector('#' + falt);
    if (el) vy[falt] = el.value;
  }
}

// -------------------------------------------------------------- vallistan

function ritaOmgang() {
  const o = lager.omgang(vy.omgangId);
  if (!o) return gaTill('start');
  const prov = PROV[o.gren];
  const lage = vy.lage || 'tid';
  const samlat = arSamlat();
  // Flyttläget visar alltid hela linjen: draget sparar ordningen ur raderna på
  // skärmen, så en filtrerad lista hade skrivit bort de dolda skyttarna.
  const filter = vy.flyttlage ? null : (vy.filter || null);
  sattRubrik(`${prov.namn} ${o.datum}`);
  underrubrik.textContent = `${prov.delmoment} · krav PK ${komma(prov.pkKrav)}`;
  hemKnapp.hidden = false;

  const rader = o.deltagare.map((id, i) => {
    const p = lager.person(id);
    if (!p) return '';
    const status = skyttStatus(o, id);
    if (filter && status !== filter) return '';
    const nr = i + 1;   // skjutordningen är också tavelnumret på banan
    const pagar = lager.pagaende(o.id, id, false);
    const klara = lager.resultatFor(o.id, id).filter((r) => r.registrerad);
    const senaste = klara[klara.length - 1];
    const b = pagar ? bedom(o.gren, pagar.traffar, pagar.tid, pagar.vapenhanteringUnderkand) : null;

    let varden = '<span class="dampad liten">—</span>';
    let chip = '<span class="chip">väntar</span>';
    if (pagar && pagar.tid !== null) {
      varden = `<b>${komma(pagar.tid)} s</b><br>${b.poang} p · PK ${b.pk === null ? '–' : komma(b.pk)}`;
      chip = `<span class="chip v">pågår</span>`;
    }
    // Godkänd på något försök räcker, som i exporten. Raden visar då det
    // godkända försöket, inte ett senare eller pågående omtag som gick sämre.
    const visat = status === 'godkand'
      ? [...klara].reverse().find((r) => bedom(o.gren, r.traffar, r.tid, r.vapenhanteringUnderkand).godkand)
      : (pagar ? null : senaste);
    if (visat) {
      const sb = bedom(o.gren, visat.traffar, visat.tid, visat.vapenhanteringUnderkand);
      varden = `<b>${komma(visat.tid)} s</b><br>${sb.poang} p · PK ${komma(sb.pk)}`;
      chip = `<span class="chip ${sb.godkand ? 'g' : 'u'}">${sb.godkand ? 'godkänd' : 'underkänd'}</span>`;
    }
    const oppen = vy.oppen === id;
    return `<button class="skyttrad ${senaste && !pagar ? 'klar' : ''}${vy.flyttlage ? ' flyttbar' : ''}"
        data-skytt="${esc(id)}">
        ${vy.flyttlage ? `<span class="dra" data-dra="${esc(id)}" aria-label="Dra för att flytta">☰</span>` : ''}
        <span class="namn"><span class="nr">${nr}.</span> ${esc(p.namn)}</span>
        <span class="forband">${esc(p.forband || '')}${klara.length ? ` · ${klara.length} försök` : ''}${
          status === 'godkand' && pagar ? ' · omtag pågår' : ''}</span>
        <span class="varden">${varden}</span>
        ${chip}
      </button>
      ${klara.length && !vy.flyttlage ? `<div class="knapprad" style="margin-top:-0.35rem">
         <button class="knapp liten" data-historik="${esc(id)}">${oppen ? 'Dölj' : 'Visa'} försök</button>
         ${!pagar
           ? `<button class="knapp liten" data-nytt-forsok="${esc(id)}">+ Nytt försök</button>`
           : `<button class="knapp liten fara" data-ta-bort-forsok="${esc(pagar.id)}">Ta bort påbörjat försök</button>`}
       </div>` : ''}
      ${oppen ? ritaHistorik(o, klara, !pagar) : ''}`;
  }).join('');

  const utanTid = o.deltagare.filter((id) => behoverLage(o, id, 'tid')).length;
  const utanPoang = o.deltagare.filter((id) => behoverLage(o, id, 'poang')).length;

  // Filtret dyker upp när det finns något att filtrera på. Före första
  // registrerade resultatet vore alla fyra knapparna bara brus.
  const antalMed = (s) => o.deltagare
    .filter((id) => lager.person(id) && skyttStatus(o, id) === s).length;
  const filterknapp = (varde, text) => `<button data-filter="${varde}"
    aria-pressed="${(filter || 'alla') === varde}">${text}${varde === 'alla'
      ? '' : ` <span class="antal">(${antalMed(varde)})</span>`}</button>`;
  const filterrad = !vy.flyttlage && lager.resultat(o.id).some((r) => r.registrerad)
    ? `<div class="filterrad" role="group" aria-label="Visa skyttar">
        ${filterknapp('alla', 'Alla')}${filterknapp('godkand', 'Godkända')}
        ${filterknapp('underkand', 'Underkända')}${filterknapp('ejklar', 'Ej klara')}
      </div>` : '';
  const tomText = filter ? 'Ingen skytt i det här urvalet.' : 'Inga deltagare i omgången.';

  // Verktygen ligger överst: i en lång lista ska de nås utan att skrolla förbi
  // hela linjen. Registreringen visar båda sätten med det aktiva markerat: en
  // enda växlingsknapp gick inte att läsa som vare sig läge eller handling.
  const verktyg = vy.flyttlage ? '' : `<div class="knapprad verktyg">
      <button class="knapp liten" data-lagg-till="1">+ Lägg till skytt</button>
      ${o.deltagare.length > 1
        ? '<button class="knapp liten" data-flyttlage="pa">Ändra ordning</button>' : ''}
      <button class="knapp liten" data-andra-uppgifter="1">Ändra uppgifter</button>
    </div>
    <div class="regval" role="group" aria-labelledby="regvalrubrik">
      <span class="rubrik" id="regvalrubrik">Registrera tid &amp; Poäng</span>
      <div class="val">
        <button data-arbetssatt="svep" aria-pressed="${!samlat}">I två steg</button>
        <button data-arbetssatt="samlat" aria-pressed="${samlat}">I ett steg</button>
      </div>
    </div>`;

  app.innerHTML = verktyg + filterrad + (rader || `<p class="tom">${tomText}</p>`)
    + (vy.flyttlage
      ? '<p class="dampad liten">Dra i ☰ för att flytta en skytt till en annan tavla.</p>'
      : '<p class="dampad liten">Siffran före skyttens namn motsvarar skyttens '
        + 'tavelnummer.</p>');
  if (vy.flyttlage) {
    bottenrad.innerHTML =
      '<button class="knapp primar" data-flyttlage="av">Klar med ordningen</button>';
    return;
  }
  // Första trycket i en ny omgång ska säga vad man ska göra, inte "nästa" —
  // det finns ingen föregående ännu.
  const alla = lager.resultat(o.id);
  const forsta = lage === 'tid' && !samlat
    ? !alla.some((r) => r.tid !== null)
    : !alla.some((r) => r.registrerad);
  const huvudtext = samlat
    ? (forsta ? 'Registrera första skytt' : 'Nästa skytt')
    : lage === 'tid'
      ? (forsta ? 'Registrera tid för första skytt' : 'Nästa som saknar tid')
      : (forsta ? 'Registrera poäng för första skytt' : 'Nästa som saknar poäng');

  bottenrad.innerHTML = `
    ${samlat ? '' : `<div class="lagesvaljare">
      <button data-lage="tid" aria-pressed="${lage === 'tid'}">TID${utanTid ? ` (${utanTid})` : ''}</button>
      <button data-lage="poang" aria-pressed="${lage === 'poang'}">POÄNG${utanPoang ? ` (${utanPoang})` : ''}</button>
    </div>`}
    <button class="knapp primar" data-nasta="${samlat ? 'samlat' : lage}">${huvudtext}</button>
    <div class="knapprad">
      <button class="knapp liten" data-vy="anvisning">Anvisning för genomförande</button>
    </div>
    <div class="knapprad">
      <button class="knapp liten" data-export="1">Dela resultat</button>
    </div>`;
}

/**
 * Var skytten står i omgången: 'godkand', 'underkand' eller 'ejklar'. Filtret,
 * räknarna och radens märke läser samma svar. Godkänd på något försök räcker,
 * samma regel som exporten och startsidan.
 */
function skyttStatus(o, personId) {
  const alla = lager.resultatFor(o.id, personId);
  const klara = alla.filter((r) => r.registrerad);
  if (klara.some((r) => bedom(o.gren, r.traffar, r.tid, r.vapenhanteringUnderkand).godkand)) {
    return 'godkand';
  }
  return !klara.length || alla.some((r) => !r.registrerad) ? 'ejklar' : 'underkand';
}

function ritaHistorik(o, forsok, kanAndras) {
  return `<div class="historik">${forsok.map((r) => {
    const b = bedom(o.gren, r.traffar, r.tid, r.vapenhanteringUnderkand);
    const traffar = Object.entries(r.traffar).filter(([, n]) => n)
      .map(([z, n]) => `${z}${n}`).join(' ');
    return `<div class="forsokrad">
      <span>Försök ${esc(r.forsok)} · ${komma(r.tid)} s · ${esc(traffar || 'inga träffar')}</span>
      <span>${b.poang} p · <b>${komma(b.pk)}</b> ·
        <span class="${b.godkand ? 'chip g' : 'chip u'}">${b.godkand ? 'G' : 'U'}</span></span>
      ${kanAndras ? `<button class="knapp liten andraforsok" data-andra-forsok="${esc(r.id)}"
        >Ändra försök ${esc(r.forsok)}</button>` : ''}
    </div>`;
  }).join('')}</div>`;
}

/**
 * Vem som står på tur efter den skytt vars tid just knappas in, och med vad.
 *
 * Saknar någon annan sin tid är det tid som gäller. Har alla fått sin tid är
 * nästa steg poängen, och då pekas den första skytten i ordningen ut — man går
 * fram till tavlorna och börjar om från tavla 1. Den skytt som just nu står
 * öppen räknas med, eftersom hen får sin tid i samma knapptryck.
 */
/**
 * Nästa skytt som behöver det här läget — någon ANNAN än den man står på.
 * nastaSkytt varvar om från listans början och hittar annars skytten man
 * redan är inne hos, eftersom hen ännu inte fått det som saknas. Hen är inte
 * "nästa" — hen är den här.
 */
function nastaAnnan(omgang, lage, personId) {
  const id = nastaSkytt(omgang, lage, personId);
  return id && id !== personId ? id : null;
}

function nastaEfterTid(omgang, personId) {
  const utanTid = nastaAnnan(omgang, 'tid', personId);
  if (utanTid) return { typ: 'tid', id: utanTid };
  for (const id of omgang.deltagare) {
    const r = lager.pagaende(omgang.id, id, false);
    if (r && (r.tid !== null || id === personId)) return { typ: 'poang', id };
  }
  return null;
}

/**
 * Går skytten att öppna i tidfönstret? Samma villkor som `oppnaSkytt` ställer:
 * en färdig skytt behöver "+ Nytt försök" först och ska inte gå att stega in
 * i, för då skulle ett omtag startas av ett pilklick.
 */
function garAttOppna(omgang, personId) {
  const alla = lager.resultatFor(omgang.id, personId);
  return !alla.length || alla.some((r) => !r.registrerad);
}

/**
 * Skytten en stegning bort i skjutordningen, eller null vid linjens slut.
 *
 * Stegningen går INTE runt. Fastnar man i kanten ska pilen slockna, inte
 * kasta en till andra änden av linjen — i mörker är ett hopp från tavla 1
 * till tavla 8 omöjligt att skilja från ett feltryck.
 */
function stegadSkytt(omgang, personId, riktning) {
  const nu = omgang.deltagare.indexOf(personId);
  if (nu < 0) return null;
  for (let i = nu + riktning; i >= 0 && i < omgang.deltagare.length; i += riktning) {
    if (garAttOppna(omgang, omgang.deltagare[i])) return omgang.deltagare[i];
  }
  return null;
}

/**
 * Tilltalsnamnet, till knappar där hela namnet inte får plats.
 *
 * Registret skrivs "Efternamn, Förnamn" — det är så en skyttelista ser ut —
 * så ett naivt `namn.split(' ')[0]` gav "Ek," på knappen: efternamnet, med
 * kommatecknet kvar. Kommat avgör alltså vilken del som är förnamnet. Utan
 * komma antas "Anna Ek", och slutar namnet med ett komma finns bara det som
 * står före det att gå på.
 */
function tilltalsnamn(namn) {
  const rensat = String(namn).trim();
  const komma = rensat.indexOf(',');
  const del = komma === -1 ? rensat
    : (rensat.slice(komma + 1).trim() || rensat.slice(0, komma).trim());
  return del.split(/\s+/)[0] || rensat;
}

/** "1 skytt" men "3 skyttar". Entalsformen är lätt att glömma i en mall och
 *  syns direkt på skärmen när den saknas. */
function antalOrd(n, ental, flertal) {
  return `${n} ${n === 1 ? ental : flertal}`;
}

/** "3. Ek, Anna" — numret är tavlan, som överallt annars. */
function skyttEtikett(omgang, personId) {
  const p = lager.person(personId);
  if (!p) return '';
  return `${omgang.deltagare.indexOf(personId) + 1}. ${p.namn}`;
}

// ----------------------------------------------------------------- tiden

function ritaTid() {
  const o = lager.omgang(vy.omgangId);
  const p = lager.person(vy.personId);
  if (!o || !p) return gaTill('start');
  const r = lager.pagaende(o.id, p.id, false);
  if (!r) return gaTill('omgang', { omgangId: o.id, lage: lampligtLage(o, 'tid') }, true);
  if (!utkastTid && r.tid !== null) utkastTid = komma(r.tid);
  sattRubrik(p.namn, o.deltagare.indexOf(p.id) + 1);
  underrubrik.textContent = `Tid · försök ${r.forsok} · ${PROV[o.gren].namn}`;
  hemKnapp.hidden = false;
  // Pilarna står bara här, och den som pekar ut i tomma intet slocknar i
  // stället för att svara med ett meddelande man ändå inte läser i mörker.
  for (const knapp of stegaKnappar) {
    knapp.hidden = !!r.fore;         // en rättning ska inte kunna stegas ifrån
    knapp.disabled = !stegadSkytt(o, p.id, Number(knapp.dataset.stega));
  }

  app.innerHTML = `
    <div class="tidvisning ${utkastTid ? '' : 'tom'}"
      >${esc(visadTid(utkastTid) || '0,00')}<span class="enhet"> s</span></div>
    <div class="knappsats">
      ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button data-siffra="${n}">${n}</button>`).join('')}
      <button data-siffra=",">,</button>
      <button data-siffra="0">0</button>
      <button data-radera="1" aria-label="Radera siffra">⌫</button>
    </div>
    <p class="dampad liten" style="text-align:center">Tiden mäts mellan startsignal och sista skott.<br>
    Knappa siffrorna rakt av — <b>555</b> blir 5,55 och <b>6667</b> blir 66,67. Komma går också bra.</p>`;
  // Vad knappen leder till ska stå på den, och VEM den leder till under den.
  // I mörker vill man inte gissa om nästa tryck ger nästa skytt eller poängen.
  if (r.fore) {
    bottenrad.innerHTML = `
      <button class="knapp primar" data-till-poang="1">Spara tiden &amp; fortsätt</button>
      <div class="knapprad">
        <button class="knapp liten" data-vy="omgang-ater">Ångra ändringen</button>
      </div>`;
    return;
  }
  const nasta = nastaEfterTid(o, p.id);
  const text = !nasta ? 'Spara &amp; tillbaka'
    : nasta.typ === 'tid' ? 'Spara &amp; nästa skytt' : 'Spara &amp; börja med poängen';
  bottenrad.innerHTML = `
    <button class="knapp primar" data-spara-tid="nasta">${text}</button>
    ${nasta ? `<p class="nastaskytt">Nästa: <b>${esc(skyttEtikett(o, nasta.id))}</b>`
      + `${nasta.typ === 'poang' ? ' — poäng' : ''}</p>` : ''}
    <div class="knapprad">
      <button class="knapp liten" data-spara-tid="lista">Spara &amp; tillbaka</button>
      <button class="knapp liten" data-till-poang="1">Poäng för ${esc(tilltalsnamn(p.namn))}</button>
    </div>`;
}

function sparaTid({ fraga = true } = {}) {
  const o = lager.omgang(vy.omgangId);
  const r = lager.pagaende(o.id, vy.personId);
  const tal = tolkadTid(utkastTid);
  if (utkastTid && (tal === null || tal <= 0)) {
    flash(tal === 0 ? 'Tiden måste vara större än noll.' : 'Tiden ser inte ut som ett tal.');
    return false;
  }
  if (fraga && !kortTidBekraftad(r, tal)) return false;
  lager.andraResultat(r.id, { tid: tal });
  return true;
}

/**
 * Frågar om en tid under KORT_TID stämmer, en gång per värde. En tid som knappas
 * utan komma läses som hundradelar, så 30 blir 0,30 s och skulle annars ge en
 * enorm kvot och Godkänd. Instruktören kan alltid svara ja: det är en fråga,
 * ingen spärr.
 */
function kortTidBekraftad(r, tal) {
  if (tal === null || tal === undefined || tal >= KORT_TID || r.kortTidOk === tal) return true;
  if (!confirm(`Tiden är ${komma(tal)} s, alltså under ${KORT_TID} sekunder. Stämmer det?\n\n`
    + 'Utan komma är de två sista siffrorna hundradelar: 3000 blir 30,00.')) return false;
  lager.andraResultat(r.id, { kortTidOk: tal });
  return true;
}

/** Sparar en påbörjad tid när skärmen lämnas utan knapptryck, utan att fråga. */
function sparaUtkastet() {
  if (vy.namn !== 'tid' || !lager.omgang(vy.omgangId)) return;
  const r = lager.pagaende(vy.omgangId, vy.personId, false);
  if (!r) return;
  const tal = tolkadTid(utkastTid);
  if (!utkastTid || tal > 0) lager.andraResultat(r.id, { tid: utkastTid ? tal : null });
}

// ---------------------------------------------------------------- poängen

function ritaPoang() {
  const o = lager.omgang(vy.omgangId);
  const p = lager.person(vy.personId);
  if (!o || !p) return gaTill('start');
  const prov = PROV[o.gren];
  const r = lager.pagaende(o.id, p.id, false);
  if (!r) return gaTill('omgang', { omgangId: o.id, lage: lampligtLage(o, 'poang') }, true);
  const samlat = arSamlat();
  if (samlat && !utkastTid && r.tid !== null) utkastTid = komma(r.tid);
  sattRubrik(p.namn, o.deltagare.indexOf(p.id) + 1);
  underrubrik.textContent = `${samlat ? 'Tid och poäng' : 'Poäng'} · försök ${r.forsok} · ${prov.namn}`;
  hemKnapp.hidden = false;
  // Saknas tiden är den nästa sak att knappa, annars ska zonerna ligga högst.
  const tidOppen = vy.tidOppen ?? r.tid === null;
  const tidfalt = !samlat ? '' : `
    <button class="tidfalt" data-tidfalt="1" aria-expanded="${tidOppen}">
      <span class="etikett">Tid</span>
      <span class="tidvisning ${utkastTid ? '' : 'tom'}"
        >${esc(visadTid(utkastTid) || '0,00')}<span class="enhet"> s</span></span>
      <span class="pil" aria-hidden="true">✎</span>
    </button>
    <div class="tidpanel" ${tidOppen ? '' : 'hidden'}>
      <div class="knappsats">
        ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button data-siffra="${n}">${n}</button>`).join('')}
        <button data-siffra=",">,</button>
        <button data-siffra="0">0</button>
        <button data-radera="1">⌫</button>
      </div>
      <button class="knapp liten" data-tidfalt="1">Klar — till träffarna</button>
    </div>`;

  const grupper = prov.grupper.map((g) => `
    <div class="zongrupp" data-grupp="${g.id}">
      <h3><span>${esc(g.namn)}</span><span class="raknare"></span></h3>
      <p class="gruppvarning" hidden></p>
      <div class="zoner">
        ${g.zoner.map((z) => `
          <button class="zonknapp${r.traffar[z] ? ' har' : ''}" data-zon="${z}" data-poang="${ZONPOANG[z]}">
            <span class="bokstav">${z}</span>
            <span class="antal">${esc(r.traffar[z] || 0)}</span>
            <span class="poang">${(r.traffar[z] || 0) * ZONPOANG[z]} p</span>
          </button>`).join('')}
      </div>
    </div>`).join('');

  app.innerHTML = `
    ${r.fore ? `<div class="varningsruta"><b>Du ändrar försök ${esc(r.forsok)}.</b>
      Inget ändras förrän du trycker Spara ändringen.</div>` : ''}
    ${tidfalt}
    ${r.tid === null && !samlat ? '<div class="varningsruta">Ingen tid inlagd ännu — utan tid går ingen poängkvot att räkna.</div>' : ''}
    <p class="dampad liten">Tryck en gång per träff — bättringsskotten med.
    Appen räknar de bästa. Håll in en knapp för att nolla den.</p>
    ${grupper}
    <div class="summering">
      <span>Tid <b id="summatid">${r.tid === null ? '–' : komma(r.tid) + ' s'}</b> · <span id="poangsumma">0 p</span></span>
      <span><span class="pk" id="pkvarde">–</span> <span class="utfall" id="utfall"></span></span>
    </div>
    <p class="brister" id="brister"></p>
    <label class="falt" style="display:flex;align-items:center;gap:0.6rem">
      <input type="checkbox" id="vapen" style="width:26px;height:26px;margin:0"
             ${r.vapenhanteringUnderkand ? 'checked' : ''}>
      <span>Underkänd — osäker eller felaktig vapenhantering</span>
    </label>`;
  // Som i tidvyn: knappen säger vad som händer, raden under vem det gäller.
  const nastaPoang = nastaAnnan(o, samlat ? 'samlat' : 'poang', p.id);
  bottenrad.innerHTML = `
    <button class="knapp primar" data-registrera="1">
      ${nastaPoang ? 'Registrera &amp; nästa skytt' : 'Registrera sista resultatet'}</button>
    <p class="nastaskytt">${nastaPoang
      ? `Nästa: <b>${esc(skyttEtikett(o, nastaPoang))}</b>`
      : 'Sedan är omgången klar'}</p>
    <div class="knapprad">
      ${samlat ? '' : '<button class="knapp liten" data-till-tid="1">Ändra tiden</button>'}
      <button class="knapp liten" data-vy="omgang-ater">Tillbaka till listan</button>
    </div>`;
  if (r.fore) {
    bottenrad.innerHTML = `
      <button class="knapp primar" data-registrera="1">Spara ändringen</button>
      <div class="knapprad">
        ${samlat ? '' : '<button class="knapp liten" data-till-tid="1">Ändra tiden</button>'}
        <button class="knapp liten" data-vy="omgang-ater">Ångra ändringen</button>
      </div>`;
  }
  uppdateraPoang();
}

/** Räknar om summering, kvot och brister utan att rita om knapparna — det ska
 *  gå att knappa fort utan att skärmen hoppar. */
function uppdateraPoang() {
  const o = lager.omgang(vy.omgangId);
  const r = lager.pagaende(o.id, vy.personId);
  const b = bedom(o.gren, r.traffar, r.tid, r.vapenhanteringUnderkand);

  // Räknaren säger tre olika saker: hur långt det är kvar, att målytan är
  // klar, och — när bättringsskotten knappats in — att appen väljer ut de
  // bästa. Siffrorna kommer ur bedom() ovan, som redan gjort urvalet.
  for (const g of b.grupper) {
    const ruta = app.querySelector(`[data-grupp="${g.id}"]`);
    const klar = g.antal >= g.kravAntal;
    const del = ruta.querySelector('.raknare');
    if (g.over > 0) {
      // Fler träffar inknappade än målytan räknar: siffrorna inom parentes och
      // i rött. Parentesen säger att talet inte är det protokollet bygger på,
      // och färgen fångar ögat utan att texten behöver läsas — texten bredvid
      // säger sedan vad som gäller.
      del.innerHTML = `<span class="over">(${g.antal} av ${g.kravAntal})</span>`
        + ` — de ${g.kravAntal} bästa räknas`;
    } else {
      del.textContent = `${g.antal} av ${g.kravAntal}${klar ? ' — klart' : ''}`;
    }
    del.classList.toggle('klar', klar && g.over === 0);
    // Dubbla antalet räknande träffar är ingen regelgräns utan ett rimlighets-
    // mått: så många bättringsskott skjuter ingen, så då är det troligen ett
    // tryck för mycket. Appen spärrar inte — den påpekar.
    const varning = ruta.querySelector('.gruppvarning');
    varning.hidden = g.over <= g.kravAntal;
    varning.textContent = varning.hidden ? ''
      : `${g.antal} träff inlagda — kontrollera att inget tryck blivit fel.`;
  }
  app.querySelector('#poangsumma').textContent = `${b.poang} p`;
  app.querySelector('#summatid').textContent = r.tid === null ? '–' : `${komma(r.tid)} s`;
  // Ingen bedömning innan det finns något att bedöma: en tom serie med tid
  // inlagd skulle annars mötas av ett rött "Underkänd" redan innan första
  // träffen knappats in.
  const nagotInmatat = b.poang > 0 || r.vapenhanteringUnderkand;
  const visa = b.pk !== null && nagotInmatat;
  const pk = app.querySelector('#pkvarde');
  pk.textContent = visa ? komma(b.pk) : '–';
  pk.className = 'pk ' + (visa ? (b.godkand ? 'g' : 'u') : '');
  // Utfallet i klartext bredvid kvoten — grönt godkänt, rött underkänt. Färg
  // ensam duger inte som besked, och siffran säger inget om träffkraven eller
  // vapenhanteringen.
  const utfall = app.querySelector('#utfall');
  utfall.textContent = visa ? (b.godkand ? 'Godkänd' : 'Underkänd') : '';
  utfall.className = 'utfall ' + (visa ? (b.godkand ? 'g' : 'u') : '');
  app.querySelector('#brister').textContent = (b.godkand || !nagotInmatat) ? '' : b.brister.join(' · ');
}

function sattZon(knapp, antal) {
  const o = lager.omgang(vy.omgangId);
  const r = lager.pagaende(o.id, vy.personId);
  const zon = knapp.dataset.zon;
  const traffar = { ...r.traffar };
  if (antal > 0) traffar[zon] = antal; else delete traffar[zon];
  lager.andraResultat(r.id, { traffar });
  knapp.querySelector('.antal').textContent = antal;
  knapp.querySelector('.poang').textContent = antal * Number(knapp.dataset.poang) + ' p';
  knapp.classList.toggle('har', antal > 0);
  uppdateraPoang();
}

// --------------------------------------------- lägga till skytt i efterhand

function ritaLaggTill() {
  const o = lager.omgang(vy.omgangId);
  if (!o) return gaTill('start');
  sattRubrik('Lägg till skytt');
  underrubrik.textContent = `${PROV[o.gren].namn} ${o.datum} · blir tavla ${o.deltagare.length + 1}`;
  hemKnapp.hidden = false;

  // Den som redan står på linjen ska inte gå att lägga till en gång till.
  const kvar = lager.personer().filter((p) => !o.deltagare.includes(p.id));
  app.innerHTML = kvar.length ? kvar.map((p) => `
    <button class="skyttrad" data-lagg-in="${esc(p.id)}">
      <span class="namn">${esc(p.namn)}</span>
      <span class="forband">${esc(p.forband || '')}</span>
      <span class="chip">lägg till</span>
    </button>`).join('')
    : '<p class="tom">Alla skyttar i registret är redan med.<br>Lägg upp en ny nedan.</p>';
  bottenrad.innerHTML = `
    <button class="knapp primar" data-ny-skytt="1">+ Ny skytt</button>
    <div class="knapprad">
      <button class="knapp liten" data-vy="omgang-ater">Tillbaka till listan</button>
    </div>`;
}

// ------------------------------------------------------------- anvisningar

/**
 * Ett avsnitt i anvisningen som bara vissa prov har — rubriken ritas inte alls
 * när provet saknar texterna, i stället för att lämna en tom rubrik efter sig.
 */
function avsnitt(rubrik, rader) {
  if (!rader || !rader.length) return '';
  return `<h2>${esc(rubrik)}</h2>`
    + rader.map((s) => `<p class="dampad liten">${esc(s)}</p>`).join('');
}

function ritaAnvisning() {
  const gren = vy.gren || 'pist';
  const prov = PROV[gren];
  const a = prov.anvisning;
  sattRubrik('Anvisningar');
  underrubrik.textContent = `${prov.namn} · ${prov.delmoment}`;
  hemKnapp.hidden = false;

  app.innerHTML = `
    <div class="kort">
      <h3 class="anvisningsrubrik">${esc(a.rubrik)}</h3>
      <dl class="fakta">
        ${a.fakta.map(([namn, varde]) =>
          `<dt>${esc(namn)}</dt><dd>${esc(varde)}</dd>`).join('')}
      </dl>
    </div>

    <h2>Genomförande</h2>
    <ol class="steg">${a.genomforande.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>

    <h2>Tid och bättring</h2>
    ${a.matning.map((s) => `<p class="dampad liten">${esc(s)}</p>`).join('')}

    <h2>Bedömningar och krav</h2>
    ${BEDOMNING.map((s) => `<p class="dampad liten">${esc(s)}</p>`).join('')}

    ${avsnitt('Dokumentation', a.dokumentation)}
    ${avsnitt('Tips', a.tips)}

    <div class="varningsruta">Återgivet ur handboken som stöd för genomförandet.
    Appen är inte utgiven av Försvarsmakten — kontrollera mot gällande utgåva.</div>

    <h2>Poängzoner — Helfigur 2020</h2>
    <div class="kort">
      <dl class="fakta">
        ${ZONORDNING.map((z) =>
          `<dt>${z}</dt><dd>${ZONPOANG[z]} poäng</dd>`).join('')}
      </dl>
      <p class="dampad liten" style="margin-bottom:0">Poängkvot = räknade poäng delat med
      tiden. Kravet är ${komma(prov.pkKrav)} för ${esc(prov.namn.toLowerCase())}.</p>
    </div>`;

  // Vägen ut ska finnas i nederkant på båda provens sidor, inte bara som den
  // lilla ikonen i huvudet — hit kommer man ofta mitt i något annat.
  bottenrad.innerHTML = `
    <div class="lagesvaljare tre">
      <button data-anvisning="pist" aria-pressed="${gren === 'pist'}">PISTOL</button>
      <button data-anvisning="ak" aria-pressed="${gren === 'ak'}">AK 50 M</button>
      <button data-anvisning="ak30" aria-pressed="${gren === 'ak30'}">AK 30 M</button>
    </div>
    <div class="knapprad">
      ${vy.omgangId
        ? '<button class="knapp liten" data-vy="omgang-ater">Tillbaka till listan</button>' : ''}
      <button class="knapp liten" data-vy="start">Tillbaka till startsidan</button>
    </div>`;
}

// ------------------------------------------------------------- skytteregister

function ritaRegister() {
  sattRubrik('Skyttar');
  underrubrik.textContent = 'Registret ligger kvar mellan omgångar';
  hemKnapp.hidden = false;
  const personer = lager.personer();
  // Genvägen ligger överst: hit går man för att fylla på registret inför en
  // omgång, och då är nästa steg att lägga upp den.
  app.innerHTML = '<div class="knapprad"><button class="knapp liten" data-vy="ny">'
    + '+ Ny omgång</button></div>'
    // Samma gest som raderar en omgång på startsidan: håll in, sikta på
    // soptunnan. En Radera-knapp per rad låg annars framme hela tiden, mitt i
    // en lista man skrollar med tummen.
    + (personer.length ? personer.map((p) => `
    <div class="kort personrad" data-hall-radera="person:${esc(p.id)}">
      <div><b>${esc(p.namn)}</b><br><span class="dampad liten">${esc(p.forband || 'utan förband')}${p.fmid ? ' · ' + esc(p.fmid) : ''}</span></div>
    </div>`).join('')
      + '<p class="dampad liten">Håll in en skytt för att få fram soptunnan som raderar hen.</p>'
      : '<p class="tom">Inga skyttar ännu.</p>');
  bottenrad.innerHTML = `
    <button class="knapp primar" data-ny-skytt="1">+ Ny skytt</button>
    <div class="knapprad">
      <button class="knapp liten" data-vy="import">Importera lista</button>
      ${personer.length ? '<button class="knapp liten fara" '
        + 'data-radera-alla-skyttar="1">Radera alla</button>' : ''}
    </div>`;
}

// ------------------------------------------------- importera en skyttelista

/**
 * Klistra in ett skjutlag i stället för att knappa in det. Vyn visar hela
 * tiden vad som faktiskt kommer att hända — vilka som läggs till, vilka som
 * redan finns och vilka rader som inte gick att tolka — så att den som
 * klistrar in något oväntat ser det innan knappen trycks och inte efteråt.
 * Tolkningen måste vara förlåtande, och en förlåtande tolkning måste kunna
 * granskas.
 */
function ritaImport() {
  sattRubrik('Importera skyttar');
  // Importen når man från två håll, och den gör olika saker på de två: från
  // registret fyller den registret, från en omgång som håller på att läggas
  // upp bockar den dessutom i skyttarna på linjen. `vy.retur` bär den halvt
  // ifyllda omgången hit och tillbaka — samma omsorg som modalrutan för en ny
  // skytt visar, ingen ska tappa det hen just knappat in.
  underrubrik.textContent = vy.retur
    ? 'En skytt per rad — de bockas i omgången' : 'En skytt per rad';
  hemKnapp.hidden = false;
  const text = vy.text || '';

  app.innerHTML = `
    <p class="dampad liten">Klistra in listan nedan, eller läs in en fil.
    <b>En rad per skytt.</b>${vy.retur ? ' Ordningen i listan blir skjutordningen.' : ''}
    Ska förband och Fmid/Anstnr med skiljer du fälten
    med <b>semikolon</b> eller tabb:</p>
    <div class="kort"><span class="dampad liten">Ek, Anna<br>
      Berg, Bo; 1. plut<br>
      Craf, Cia; 2. plut; CiaCra05</span></div>
    <p class="dampad liten">Komma räknas som en del av namnet, så
    <i>Efternamn, Förnamn</i> fungerar. Numrering och streck i början av raden
    (<i>1.</i> eller <i>-</i>) stryks.</p>
    <label class="falt">Listan
      <textarea id="importtext" rows="7" autocomplete="off" autocapitalize="none"
        spellcheck="false"></textarea></label>
    <div class="knapprad">
      <button class="knapp liten" data-import="fil">Läs in fil…</button>
      <button class="knapp liten" data-import="rensa">Rensa</button>
    </div>
    <div id="granskning"></div>
    <input type="file" id="importfil" accept="text/plain,text/csv,.txt,.csv" hidden>`;
  // Värdet sätts som egenskap och inte i markupen: en lista med "</textarea>"
  // i sig skulle annars stänga fältet i förtid, och escaping av just det här
  // fältet är en detalj som är lätt att tappa nästa gång vyn skrivs om.
  app.querySelector('#importtext').value = text;

  bottenrad.innerHTML = `
    <button class="knapp primar" data-import="kor" disabled>Lägg till skyttarna</button>
    <div class="knapprad">
      <button class="knapp liten" data-import="ater">${vy.retur
        ? 'Tillbaka till omgången' : 'Tillbaka till skyttarna'}</button>
    </div>`;
  uppdateraImportgranskning();
}

/** Ritar om granskningen och huvudknappen — men inte fältet man skriver i,
 *  som skulle tappa både markör och tangentbord av en omritning. */
function uppdateraImportgranskning() {
  const falt = app.querySelector('#importtext');
  if (!falt) return;
  vy.text = falt.value;
  const g = falt.value.trim() ? lager.granskaSkyttelista(falt.value) : null;
  const rad = (p) => `<div class="forsokrad">
    <span>${esc(p.namn)}</span>
    <span class="dampad">${esc([p.forband, p.fmid].filter(Boolean).join(' · '))}</span>
  </div>`;
  // Meningarna byggs hela i stället för att radbrytas i markupen: en
  // radbrytning mitt i "2 rader hoppas över" syns inte på skärmen, men gör
  // texten svår att både läsa i källan och söka efter i ett prov.
  const rader = (n) => `${n} ${n === 1 ? 'rad' : 'rader'}`;
  const delar = [];
  delar.push('<h2>Det här läggs till</h2>');
  delar.push(g && g.nya.length
    ? `<div class="historik">${g.nya.map(rad).join('')}</div>`
    : '<p class="dampad liten">Ingenting — allt i listan finns redan,'
      + ' eller gick inte att tolka.</p>');
  if (g && g.dubbletter.length) {
    const namn = esc(g.dubbletter.map((p) => p.namn).join(', '));
    // Inifrån en omgång är en dubblett inget som hoppas över: skytten finns
    // redan i registret, men ska självklart ändå stå på linjen.
    delar.push(vy.retur
      ? `<p class="dampad liten">${rader(g.dubbletter.length)} står redan i registret`
        + ` och bockas bara i: ${namn}.</p>`
      : `<p class="dampad liten"><b>${rader(g.dubbletter.length)} hoppas över</b>,`
        + ` för att skytten redan står i registret: ${namn}.</p>`);
  }
  if (g && g.ogiltiga.length) {
    delar.push(`<div class="varningsruta"><b>${rader(g.ogiltiga.length)} utan namn</b>`
      + ` läses inte in: ${esc(g.ogiltiga.map((r) => `rad ${r.rad}`).join(', '))}.</div>`);
  }
  app.querySelector('#granskning').innerHTML = g ? delar.join('') : '';

  // Inifrån en omgång räknas även dubbletterna: de ska bockas i även om de
  // inte skapas. Från registret finns det däremot inget att göra åt dem, och
  // en lista som bara innehåller kända namn ska ge en död knapp.
  const antal = !g ? 0 : g.nya.length + (vy.retur ? g.dubbletter.length : 0);
  const knapp = bottenrad.querySelector('[data-import="kor"]');
  knapp.disabled = !antal;
  const ord = `${antal} ${antal === 1 ? 'skytt' : 'skyttar'}`;
  knapp.textContent = !antal ? 'Lägg till skyttarna'
    : (vy.retur ? `Lägg till ${ord} i omgången` : `Lägg till ${ord}`);
}

/**
 * Rutan för en ny skytt. Var först en kedja av prompt(): en fråga i taget, och
 * ingen möjlighet att visa att två av tre fält får lämnas tomma. Nu står alla
 * framme på en gång, med grått "valfritt" i de frivilliga.
 *
 * Löftet löses ut av Spara eller Avbryt, så att de tre ställen som lägger upp
 * en skytt — registret, ny omgång och mitt i en pågående — kan invänta svaret
 * på samma sätt som de inväntade prompten.
 */
function nySkytt() {
  return new Promise((klar) => {
    const ruta = document.createElement('div');
    ruta.className = 'modal';
    ruta.innerHTML = `<form class="kort modalkort" novalidate>
      <h2>Ny skytt</h2>
      <label class="falt">Namn
        <input id="nyttNamn" autocomplete="off" autocapitalize="words"></label>
      <label class="falt">Förband
        <input id="nyttForband" autocomplete="off" placeholder="valfritt"></label>
      <label class="falt">Fmid/Anstnr
        <input id="nyttFmid" autocomplete="off" placeholder="valfritt"></label>
      <div class="knapprad">
        <button type="button" class="knapp liten" data-avbryt="1">Avbryt</button>
        <button type="submit" class="knapp liten primar">Spara</button>
      </div>
    </form>`;
    document.body.appendChild(ruta);
    const namnfalt = ruta.querySelector('#nyttNamn');
    namnfalt.focus();

    const stang = (p) => { ruta.remove(); klar(p); };
    ruta.querySelector('[data-avbryt]').addEventListener('click', () => stang(null));
    ruta.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') stang(null); });
    // Ett tryck utanför kortet stänger, men bara om det började där — annars
    // ryker rutan när ett markeringsdrag i ett fält råkar sluta utanför.
    ruta.addEventListener('pointerdown', (ev) => {
      if (ev.target === ruta) ruta.dataset.utanfor = '1';
    });
    ruta.addEventListener('click', (ev) => {
      if (ev.target === ruta && ruta.dataset.utanfor) stang(null);
    });
    ruta.querySelector('form').addEventListener('submit', (ev) => {
      ev.preventDefault();
      const namn = namnfalt.value.trim();
      if (!namn) {
        // Utan namn finns ingen skytt att spara. Fältet får säga ifrån där
        // ögat redan är i stället för att en ruta till läggs ovanpå.
        namnfalt.classList.add('saknas');
        namnfalt.focus();
        return;
      }
      const p = lager.laggTillPerson(namn,
        ruta.querySelector('#nyttForband').value, ruta.querySelector('#nyttFmid').value);
      flash(`${p.namn} tillagd.`);
      stang(p);
    });
  });
}

// -------------------------------------------------------------------- hjälp
//
// Texten bor i src/hjalp.md och bakas in i sidan av bygg.py. Renderaren nedan
// klarar det markdown-filen använder och inget mer: rubriker, stycken,
// punktlistor, fet stil och länkar. Att dra in ett markdown-bibliotek för
// fyra avsnitt vore att bryta löftet om en app utan beroenden.

function markdown(text) {
  // Ordningen är inte godtycklig: **fet** måste konsumeras före *kursiv*,
  // annars äter kursiven det första asteriskparet.
  const inline = (rad) => esc(rad)
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/\*([^*]+)\*/g, '<i>$1</i>')
    // Bara http(s) blir länk. Texterna är våra egna och byggs in vid bygget,
    // så det här är inget öppet inflöde — men `[klick](javascript:…)` hade
    // blivit en körbar länk, och den möjligheten finns ingen anledning att
    // lämna kvar. Annat schema återges som text.
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (helaTraffen, text, url) =>
      (/^https?:\/\//i.test(url)
        ? `<a href="${url}" target="_blank" rel="noopener noreferrer">${text}</a>`
        : helaTraffen));

  return text.trim().split(/\n\s*\n/).map((block) => {
    const rader = block.split('\n').map((r) => r.trim()).filter(Boolean);
    if (rader[0].startsWith('## ')) return `<h2>${inline(rader[0].slice(3))}</h2>`;
    if (rader.every((r) => r.startsWith('- '))) {
      return `<ul class="punkter">${rader.map((r) =>
        `<li>${inline(r.slice(2))}</li>`).join('')}</ul>`;
    }
    return `<p>${inline(rader.join(' '))}</p>`;
  }).join('');
}

const DOKUMENT = {
  anvandning: {
    rubrik: 'Så använder du appen',
    under: 'Arbetsgång, ändringar, delning och kopior',
    ater: { vy: 'start', text: 'Tillbaka till startsidan' },
  },
  hjalp: {
    rubrik: 'Om appen',
    under: 'Installation, dina uppgifter, buggar och licens',
    ater: { vy: 'installningar', text: 'Tillbaka till inställningar' },
  },
};

function ritaDokument() {
  const dok = DOKUMENT[vy.dok] || DOKUMENT.anvandning;
  sattRubrik(dok.rubrik);
  underrubrik.textContent = dok.under;
  hemKnapp.hidden = false;
  const kalla = document.getElementById(`dok-${vy.dok}`);
  // {{utgava}} i markdownen byts mot numret här och inte i bygget: texterna
  // ska gå att läsa som de är i src/, och bygget bakar in dem oförändrade.
  const text = ((kalla && kalla.textContent.trim())
    || 'Texten bakas in av bygg.py — kör `python3 bygg.py` och ladda om.')
    .replaceAll('{{utgava}}', UTGAVA);
  app.innerHTML = `<div class="dokument">${markdown(text)}</div>`;
  bottenrad.innerHTML =
    `<button class="knapp liten" data-vy="${dok.ater.vy}">${esc(dok.ater.text)}</button>`;
}

// ------------------------------------------------------------- inställningar

function ritaInstallningar() {
  sattRubrik('Inställningar');
  underrubrik.textContent = 'Säkerhetskopia och nollställning';
  hemKnapp.hidden = false;
  const d = lager.las();
  app.innerHTML = `
    ${lager.lagringFungerar() ? '' : `<div class="varningsruta">
      <b>Lagringen fungerar inte här.</b> Appen är troligen öppnad som lös fil.
      Det du knappar in ligger kvar så länge sidan är öppen, men försvinner när
      den stängs. Använd den installerade versionen om resultaten ska sparas.
    </div>`}
    ${d.omgangar.length
      ? `<button class="kort kortknapp" data-vy="start">
           <span><b>I appen just nu</b><br>
           <span class="dampad liten">${antalOrd(d.personer.length, 'skytt', 'skyttar')}
           · ${antalOrd(d.omgangar.length, 'omgång', 'omgångar')}
           · ${d.resultat.filter((r) => r.registrerad).length} registrerade försök</span></span>
           <span class="pil" aria-hidden="true">›</span>
         </button>`
      : `<div class="kort">
           <b>I appen just nu</b><br>
           <span class="dampad liten">${antalOrd(d.personer.length, 'skytt', 'skyttar')}
           · inga omgångar ännu</span>
         </div>`}
    <h2>Arbetssätt</h2>
    <div class="lagesvaljare textval">
      <button data-arbetssatt="svep" aria-pressed="${!arSamlat()}">I två steg</button>
      <button data-arbetssatt="samlat" aria-pressed="${arSamlat()}">I ett steg</button>
    </div>
    <p class="dampad liten">${arSamlat()
      ? '<b>I ett steg:</b> tid och poäng för en skytt i taget, på samma skärm.'
      : '<b>I två steg:</b> alla tider först, sedan alla poäng vid tavlorna.'}
    Gäller den här telefonen och går att byta mitt i en omgång.</p>
    <h2>Säkerhetskopia</h2>
    <p class="dampad liten">En fil med allt. Läs in den på en annan telefon, eller
    som återställning. Inläsning lägger till — den skriver aldrig över det som finns.</p>
    <div class="knapprad">
      <button class="knapp liten" data-kopia="ut">Spara kopia</button>
      <button class="knapp liten" data-kopia="in">Läs in kopia</button>
    </div>
    <h2>Om appen</h2>
    <div class="knapprad">
      <button class="knapp liten" data-dok="hjalp">Om appen</button>
      <!-- Koden är öppen, och det är en del av löftet: den som undrar vad
           appen gör med uppgifterna ska kunna gå och läsa efter. Ny flik, och
           noreferrer utöver noopener — trycker någon på länken ska GitHub inte
           få veta varifrån den trycktes. -->
      <a class="knapp liten" href="https://github.com/steeriks/fm-kompetensprov"
         target="_blank" rel="noopener noreferrer">Koden på GitHub</a>
    </div>

    <h2>Nollställ</h2>
    <div class="knapprad"><button class="knapp fara" data-radera-allt="1">Radera allt innehåll</button></div>
    <p class="dampad liten" style="margin-top:2rem">
      Version ${esc(UTGAVA)}.
      Poängzoner enligt Helfigur 2020: A 5, B 4, C 3, D 3, X 2, H 1.
      Krav enligt respektive delmoment — pistol PK 2,0, automatkarbin PK 1,0 på
      50 m och 1,3 på 30 m.
      Allt du knappar in stannar i telefonen tills du delar det själv.</p>
    <input type="file" id="kopiafil" accept="application/json,.json" hidden>`;
  bottenrad.innerHTML = '';
}

// ---------------------------------------------------------------- exporten

async function exportera(format) {
  const o = lager.omgang(vy.omgangId);
  const u = underlag(o, lager.las().personer, lager.resultat(o.id));
  const text = somText(u);
  if (format === 'txt') return dela(`${u.filnamn}.txt`, text, 'txt', text);
  // Filformaten delar bara filen. Textprotokollet följde förut med som
  // meddelandetext, så namn och Fmid gick ut även där man inte valt det.
  if (format === 'csv') return dela(`${u.filnamn}.csv`, somCsv(u), 'csv');
  if (format === 'xlsx') return dela(`${u.filnamn}.xlsx`, somXlsx(u), 'xlsx');
  if (format === 'pdf') return dela(`${u.filnamn}.pdf`, somPdf(u), 'pdf');
}

function ritaExportval() {
  const o = lager.omgang(vy.omgangId);
  const u = underlag(o, lager.las().personer, lager.resultat(o.id));
  sattRubrik('Dela resultatet');
  underrubrik.textContent = `${u.godkanda} av ${u.antalSkyttar} godkända`;
  hemKnapp.hidden = false;
  app.innerHTML = `
    ${u.oregistrerade ? `<div class="varningsruta"><b>${antalOrd(u.oregistrerade, 'försök', 'försök')}
      är inte registrerade</b> och räknas inte i resultatet. Registrera dem innan du delar.</div>` : ''}
    <p class="dampad liten">Delningsrutan öppnar Mail, Meddelanden eller det du väljer.
    Kan telefonen inte dela filer laddas de ned i stället.</p>
    <div class="knapprad"><button class="knapp" data-format="txt">Text i mailet</button></div>
    <div class="knapprad"><button class="knapp" data-format="pdf">PDF</button></div>
    <div class="knapprad"><button class="knapp" data-format="xlsx">Excel (xlsx)</button></div>
    <div class="knapprad"><button class="knapp" data-format="csv">CSV</button></div>
    <h2>Förhandsgranskning</h2>
    <div class="kort"><pre style="white-space:pre-wrap;margin:0;font-size:0.8rem">${esc(somText(u))}</pre></div>`;
  bottenrad.innerHTML = `
    <div class="knapprad">
      <button class="knapp liten" data-vy="omgang-ater">Tillbaka till listan</button>
      <button class="knapp liten" data-skriv-ut="1">Skriv ut</button>
    </div>`;
}

// -------------------------------------------------------------- rita om allt

function rita() {
  // Meddelandet städas INTE bort här. Nästan varje bekräftelse — "tavla 3",
  // "omgången raderad" — följs omedelbart av en omritning, och en flash som
  // rensades av sin egen omritning hann aldrig synas. Den tar bort sig själv
  // efter sina sekunder, och en ny ersätter alltid den gamla.
  // Pilarna hör till tidfönstret; varje annan vy ska slippa dem utan att
  // behöva veta om att de finns.
  for (const knapp of stegaKnappar) knapp.hidden = true;
  // En rättning lever bara så länge man står kvar i den. Lämnas den på något
  // sätt, även genom att appen stängs, gäller det ursprungliga försöket.
  const iArbete = vy.namn === 'tid' || vy.namn === 'poang'
    ? lager.pagaende(vy.omgangId, vy.personId, false) : null;
  if (!avAnnanFlik && lager.aterstallAndringar(iArbete ? iArbete.id : null)) {
    flash('Ändringen sparades inte. Försöket är oförändrat.', 4);
  }
  if (!avAnnanFlik) lager.stadaTommaOmtag(iArbete ? iArbete.id : null);
  // Rubriken får hålla sig kortare där knappsatsen behöver höjden. Inte
  // `data-vy`: det är navigeringsknapparnas attribut, och på <body> matchade
  // varje tryck på sidan — även i ett textfält — och ritade om vyn.
  document.body.dataset.aktuellVy = vy.namn;
  try {
  if (vy.namn === 'start') ritaStart();
  else if (vy.namn === 'ny') ritaNy();
  else if (vy.namn === 'omgang') ritaOmgang();
  else if (vy.namn === 'tid') ritaTid();
  else if (vy.namn === 'poang') ritaPoang();
  else if (vy.namn === 'register') ritaRegister();
  else if (vy.namn === 'import') ritaImport();
  else if (vy.namn === 'installningar') ritaInstallningar();
  else if (vy.namn === 'export') ritaExportval();
  else if (vy.namn === 'anvisning') ritaAnvisning();
  else if (vy.namn === 'lagg-till') ritaLaggTill();
  else if (vy.namn === 'uppgifter') ritaUppgifter();
  else if (vy.namn === 'dok') ritaDokument();
  } catch (fel) {
    ritaFel();
  }
  window.scrollTo(0, 0);
  mätBottenrad();
}

/**
 * Sista utvägen när en vy inte går att rita, till exempel av skadade uppgifter.
 * Utan den blev skärmen tom, och då gick varken kopia eller nollställning att nå.
 */
function ritaFel() {
  sattRubrik('Något gick fel');
  underrubrik.textContent = 'Sidan kunde inte visas';
  hemKnapp.hidden = false;
  app.innerHTML = `
    <div class="varningsruta"><b>Uppgifterna i telefonen kan vara skadade.</b>
    Spara en kopia innan du gör något annat.</div>
    <div class="knapprad"><button class="knapp" data-kopia="ut">Spara kopia</button></div>
    <div class="knapprad"><button class="knapp fara" data-radera-allt="1">Radera allt innehåll</button></div>`;
  bottenrad.innerHTML = '';
}

/** Ritar om utan att flytta skärmen. För ändringar inom samma vy, där den som
 *  bockar i skytt nummer tolv inte ska kastas tillbaka till formulärets topp. */
function ritaPaPlats() {
  const y = window.scrollY;
  rita();
  window.scrollTo(0, y);
}

/**
 * Skriver bottenradens höjd till en CSS-variabel, så att sidans nedre
 * marginal alltid räcker. Raden är fast förankrad och olika hög i olika vyer
 * — en fast marginal göms antingen bakom knapparna eller slösar skärm.
 */
function mätBottenrad() {
  const rad = bottenrad.offsetHeight;
  if (rad > 0) document.documentElement.style.setProperty('--bottenradhojd', `${rad}px`);
  // Sidans marginal måste rymma bottenraden OCH beskedet om en ny version,
  // annars göms sista raden innehåll bakom det. Beskedet placeras däremot
  // mot bottenradens egen höjd — läste det totalen skulle det sväva sin egen
  // höjd för högt.
  const h = rad + (uppdateringsrad.hidden ? 0 : uppdateringsrad.offsetHeight);
  if (h > 0) document.documentElement.style.setProperty('--bottenhojd', `${h}px`);
}
window.addEventListener('resize', mätBottenrad);

/**
 * Öppnar en skytt för inmatning.
 *
 * Ett nytt försök skapas BARA för den som aldrig skjutit. Är skytten färdig —
 * registrerad och utan öppet försök — händer ingenting; ett omtag ska tryckas
 * fram med "+ Nytt försök", inte råka uppstå för att man petade på raden.
 */
function oppnaSkytt(omgang, personId, lage) {
  const alla = lager.resultatFor(omgang.id, personId);
  const oppet = alla.find((r) => !r.registrerad);
  if (!oppet && alla.length) {
    return flash(`${lager.person(personId).namn} är klar. `
      + 'Tryck ”+ Nytt försök” på raden för ett omtag.', 4);
  }
  if (!oppet) lager.pagaende(omgang.id, personId);       // första försöket
  const poangvy = arSamlat() || lage === 'poang';
  return gaTill(poangvy ? 'poang' : 'tid',
    { omgangId: omgang.id, personId, lage: poangvy ? 'poang' : lage }, vy.namn !== 'omgang');
}

/**
 * Väntar skytten på det här läget?
 *
 * Ett öppet försök utan tid väntar på sin tid; ett med tid väntar på poäng.
 * Har skytten inget öppet försök väntar hen bara om hen aldrig skjutit — en
 * färdig skytt ska varken räknas i lägesväljaren eller dras in i svepet och
 * få ett nytt försök påhittat åt sig. Ett omtag startas med "+ Nytt försök".
 */
function behoverLage(omgang, personId, lage) {
  const alla = lager.resultatFor(omgang.id, personId);
  const oppet = alla.find((r) => !r.registrerad);
  if (lage === 'samlat') return !!oppet || alla.length === 0;
  if (lage === 'tid') return oppet ? oppet.tid === null : alla.length === 0;
  return !!oppet && oppet.tid !== null;
}

/**
 * Vilket läge vallistan ska stå i när man kommer tillbaka till den.
 *
 * Regeln är enkel: stå kvar i det läge man kom ifrån så länge det finns något
 * kvar att göra där — alltså så länge dess knapp bär en siffra. Är det läget
 * avklarat byter listan till det andra, som ju är nästa steg. Är allt klart
 * står den kvar där den var.
 */
function lampligtLage(omgang, nuvarande) {
  const kvar = (lage) => omgang.deltagare.some((id) => behoverLage(omgang, id, lage));
  if (nuvarande && kvar(nuvarande)) return nuvarande;
  if (kvar('tid')) return 'tid';
  if (kvar('poang')) return 'poang';
  return nuvarande || 'tid';
}

// ------------------------------------------------------- nästa i ordningen

function nastaSkytt(omgang, lage, efterId = null) {
  const ordning = omgang.deltagare;
  const start = efterId ? ordning.indexOf(efterId) + 1 : 0;
  const behover = (id) => behoverLage(omgang, id, lage);
  // Sök framåt från den nyss avklarade, och varva sedan om från början —
  // instruktören ska aldrig behöva leta själv.
  for (let i = start; i < ordning.length; i++) if (behover(ordning[i])) return ordning[i];
  for (let i = 0; i < start && i < ordning.length; i++) if (behover(ordning[i])) return ordning[i];
  return null;
}

// ------------------------------------------------------------ händelser

document.addEventListener('click', async (ev) => {
  const t = ev.target.closest('[data-vy], [data-oppna], [data-vaxla], [data-ny-skytt], ' +
    '[data-starta], [data-spara-ny], [data-skytt], [data-lage], [data-nasta], [data-siffra], ' +
    '[data-radera], [data-spara-tid], [data-till-poang], [data-till-tid], [data-registrera], ' +
    '[data-export], [data-stega], ' +
    '[data-format], [data-historik], [data-nytt-forsok], [data-soptunna], [data-kopia], ' +
    '[data-radera-allt], [data-radera-alla-skyttar], [data-skriv-ut], [data-anvisning], ' +
    '[data-lagg-till], [data-lagg-in], [data-flyttlage], [data-dok], [data-import], ' +
    '[data-uppdatera], [data-andra-forsok], [data-ta-bort-forsok], [data-andra-uppgifter], [data-spara-uppgifter], [data-filter], [data-arbetssatt], [data-tidfalt], ' +
    '.zonknapp');
  if (!t) return;
  const d = t.dataset;

  // Andra halvan av ett dubbeltryck landar på nästa skytts knapp, och hade
  // registrerat hen utan träffar. Bara riktiga tryck spärras.
  if ((d.registrera || d.sparaTid) && ev.isTrusted
    && ev.timeStamp - senasteVybyte < DUBBELTRYCK_MS) return;

  // --- navigering ---
  if (d.vy === 'ny') return gaTill('ny', { valda: [] });
  if (d.vy === 'register') return gaTill('register');
  if (d.vy === 'import') return gaTill('import', { text: '' });
  if (d.dok) return gaTill('dok', { dok: d.dok });
  if (d.vy === 'start') return gaTill('start', {}, true);
  if (d.vy === 'anvisning') {
    // Öppnas anvisningen från en omgång ska den visa det prov som skjuts.
    const o = vy.omgangId ? lager.omgang(vy.omgangId) : null;
    return gaTill('anvisning',
      { gren: o ? o.gren : (vy.gren || 'pist'), omgangId: vy.omgangId, lage: vy.lage });
  }
  if (d.anvisning) {
    vy.gren = d.anvisning;      // rör bara vilket prov som visas
    return rita();
  }
  if (d.vy === 'installningar') return gaTill('installningar');
  if (d.vy === 'omgang-ater') {
    // Knappen fanns först bara på poängvyn och hårdkodade 'poang'; sedan den
    // hamnade även under anvisningen och exporten slängde den tillbaka en i
    // poängläget mitt i tidssvepet.
    const o = lager.omgang(vy.omgangId);
    return gaTill('omgang', { omgangId: vy.omgangId, lage: lampligtLage(o, vy.lage) }, true);
  }
  if (d.oppna) {
    if (t === raderbarRad) return;       // trycket stänger soptunnan, se nedan
    return gaTill('omgang', { omgangId: d.oppna, lage: 'tid' });
  }
  // Soptunnan som långtrycket lade fram. Samma knapp för båda listorna —
  // raden talade om vad den var när den lämnade över strängen.
  if (d.soptunna) {
    const [typ, id] = d.soptunna.split(':');
    taBortSoptunnan();
    vibrera(30);
    if (typ === 'omgang') {
      const o = lager.omgang(id);
      if (o) {
        const antal = lager.resultat(o.id).filter((r) => r.registrerad).length;
        if (confirm(`Radera omgången ${PROV[o.gren].namn} ${o.datum}`
          + `${o.plats ? ' på ' + o.plats : ''}?\n\n`
          + `${antal} registrerade försök raderas med den.`)) {
          lager.raderaOmgang(o.id);
          flash('Omgången raderad.');
        }
      }
    }
    if (typ === 'person') {
      const p = lager.person(id);
      if (p && confirm(`Radera ${p.namn} och alla hens resultat?`)) {
        lager.raderaPerson(p.id);
        flash(`${p.namn} raderad.`);
      }
    }
    return rita();
  }

  // --- ny omgång ---
  if (d.vaxla) {
    spegla();
    const valda = new Set(vy.valda || []);
    valda.has(d.vaxla) ? valda.delete(d.vaxla) : valda.add(d.vaxla);
    vy.valda = [...valda];
    return ritaPaPlats();
  }
  if (d.nySkytt) {
    const p = await nySkytt();
    if (!p) return;
    if (vy.namn === 'ny') {
      spegla();
      vy.valda = [...(vy.valda || []), p.id];
    }
    if (vy.namn === 'lagg-till') {
      // Registrerad mitt i en omgång ska hen självklart också hamna på linjen.
      const o = lager.omgang(vy.omgangId);
      lager.andraOmgang(o.id, { deltagare: [...o.deltagare, p.id] });
      flash(`${p.namn} är tavla ${o.deltagare.length}.`);
      return gaTill('omgang', { omgangId: o.id, lage: vy.lage }, true);
    }
    return ritaPaPlats();
  }
  if (d.starta || d.sparaNy) {
    spegla();
    const o = lager.laggTillOmgang({
      gren: vy.gren || 'pist', datum: vy.datum, plats: vy.plats || '',
      instruktor: vy.instruktor || '', deltagare: vy.valda || [],
    });
    if (d.starta) return gaTill('omgang', { omgangId: o.id, lage: 'tid' }, true);
    // Sparad utan att startas: tillbaka till startsidan, där den ligger och
    // väntar. `ersatt` gör att bakåtknappen inte leder in i formuläret igen —
    // omgången är redan skapad och ett andra tryck skulle ge en dubblett.
    flash(`${PROV[o.gren].namn} ${o.datum} är sparad. Öppna den när ni börjar.`, 4);
    return gaTill('start', {}, true);
  }

  // --- vallistan ---
  if (d.lage) {
    vy.lage = d.lage;
    return ritaPaPlats();
  }
  if (d.filter) {
    vy.filter = d.filter === 'alla' ? null : d.filter;
    return ritaPaPlats();
  }
  if (d.flyttlage) {
    vy.flyttlage = d.flyttlage === 'pa';
    if (vy.flyttlage) vy.filter = null;
    return ritaPaPlats();
  }
  if (d.skytt) {
    if (vy.flyttlage) return;                     // i flyttläge dras det, inte öppnas
    return oppnaSkytt(lager.omgang(vy.omgangId), d.skytt, vy.lage);
  }
  if (d.historik) {
    vy.oppen = vy.oppen === d.historik ? null : d.historik;
    return ritaPaPlats();
  }
  if (d.andraForsok) {
    const r = lager.resultat(vy.omgangId).find((x) => x.id === d.andraForsok);
    const p = r && lager.person(r.personId);
    if (!p || !confirm(`Ändra försök ${r.forsok} för ${p.namn}?\n\n`
      + 'Det gamla resultatet ersätts när du trycker Spara ändringen.')) return;
    lager.oppnaForAndring(r.id);
    return gaTill('poang', { omgangId: vy.omgangId, personId: r.personId, lage: 'poang' });
  }
  if (d.taBortForsok) {
    const r = lager.resultat(vy.omgangId).find((x) => x.id === d.taBortForsok);
    if (!r || r.registrerad) return;
    if (!confirm(`Ta bort påbörjat försök ${r.forsok} för ${lager.person(r.personId).namn}?\n\n`
      + 'Det som knappats in i försöket försvinner. Registrerade försök påverkas inte.')) return;
    lager.raderaResultat(r.id);
    return ritaPaPlats();
  }
  if (d.laggTill) return gaTill('lagg-till', { omgangId: vy.omgangId, lage: vy.lage });
  if (d.andraUppgifter) return gaTill('uppgifter', { omgangId: vy.omgangId, lage: vy.lage });
  if (d.sparaUppgifter) {
    spegla();
    const o = lager.omgang(vy.omgangId);
    if (!vy.datum) {
      app.querySelector('#datum').classList.add('saknas');
      return flash('Datum måste fyllas i.');
    }
    lager.andraOmgang(o.id, {
      gren: vy.gren, datum: vy.datum,
      plats: vy.plats.trim(), instruktor: vy.instruktor.trim(),
    });
    flash('Uppgifterna är sparade.');
    return gaTill('omgang', { omgangId: o.id, lage: vy.lage }, true);
  }
  if (d.laggIn) {
    const o = lager.omgang(vy.omgangId);
    lager.andraOmgang(o.id, { deltagare: [...o.deltagare, d.laggIn] });
    flash(`${lager.person(d.laggIn).namn} är tavla ${o.deltagare.length}.`);
    return gaTill('omgang', { omgangId: o.id, lage: vy.lage }, true);
  }
  if (d.nyttForsok) {
    lager.pagaende(vy.omgangId, d.nyttForsok);      // skapar nästa försök
    if (arSamlat()) {
      return gaTill('poang', { omgangId: vy.omgangId, personId: d.nyttForsok, lage: 'poang' });
    }
    vy.lage = 'tid';
    return gaTill('tid', { omgangId: vy.omgangId, personId: d.nyttForsok, lage: 'tid' });
  }
  if (d.nasta) {
    const o = lager.omgang(vy.omgangId);
    const id = nastaSkytt(o, d.nasta);
    if (!id) {
      // En omgång som lagts upp i förväg står tom tills linjen fylls på, och
      // "alla har en tid" vore obegripligt när ingen finns.
      if (!o.deltagare.length) return flash('Inga deltagare ännu — lägg till skyttar först.');
      if (d.nasta === 'samlat') return flash('Alla skyttar är klara.');
      return flash(d.nasta === 'tid'
        ? 'Alla har en tid. Byt till POÄNG.'
        : 'Ingen väntar på poäng.');
    }
    return oppnaSkytt(o, id, d.nasta);
  }

  // Fäller knappsatsen utan omritning, så att zonerna inte byggs om.
  if (d.tidfalt) {
    const panel = app.querySelector('.tidpanel');
    vy.tidOppen = panel.hidden;
    panel.hidden = !vy.tidOppen;
    app.querySelector('.tidfalt').setAttribute('aria-expanded', String(vy.tidOppen));
    return;
  }

  // --- sifferknappsatsen ---
  if (d.siffra) {
    vibrera(12);
    if (d.siffra === ',') {
      if (utkastTid.includes(',')) return;
      // Komma utan siffror framför blir "0," — annars står det bara ett komma.
      utkastTid = (utkastTid || '0') + ',';
      return uppdateraTidvisning();
    }
    // Två decimaler räcker; en skjuttimer visar inte fler.
    if (utkastTid.includes(',') && utkastTid.split(',')[1].length >= 2) return;
    if (utkastTid.replace(',', '').length >= 6) return;
    utkastTid += d.siffra;
    return uppdateraTidvisning();
  }
  if (d.radera) {
    vibrera(12);
    // Står markören direkt efter kommat tas siffran före bort och kommat får
    // stå kvar. Annars blev 30, till 30, vilket utan komma betyder 0,30 s.
    utkastTid = utkastTid.endsWith(',')
      ? (utkastTid.length > 2 ? `${utkastTid.slice(0, -2)},` : '')
      : utkastTid.slice(0, -1);
    return uppdateraTidvisning();
  }
  if (d.sparaTid) {
    if (!sparaTid()) return;
    const o = lager.omgang(vy.omgangId);
    if (d.sparaTid === 'nasta') {
      const nasta = nastaEfterTid(o, vy.personId);
      if (nasta && nasta.typ === 'tid') return oppnaSkytt(o, nasta.id, 'tid');
      if (nasta) {
        // Hela linjen har skjutit — nästa steg är poängen, från tavla 1.
        flash('Alla har en tid. Nu poängen, från första tavlan.');
        return oppnaSkytt(o, nasta.id, 'poang');
      }
    }
    return gaTill('omgang', { omgangId: o.id, lage: lampligtLage(o, 'tid') }, true);
  }
  // Pilarna vid namnet: en tavla fram eller tillbaka i skjutordningen. Den
  // påbörjade tiden sparas på vägen, precis som när hemknappen trycks — annars
  // straffas den som stegar tillbaka för att rätta något med att tappa det hen
  // just knappat in.
  if (d.stega) {
    if (!sparaTid()) return;
    const o = lager.omgang(vy.omgangId);
    const id = stegadSkytt(o, vy.personId, Number(d.stega));
    if (!id) return flash('Ingen mer skytt åt det hållet.');
    return oppnaSkytt(o, id, 'tid');
  }
  if (d.tillPoang) {
    if (!sparaTid()) return;
    return gaTill('poang', { omgangId: vy.omgangId, personId: vy.personId, lage: 'poang' }, true);
  }
  if (d.tillTid) {
    return gaTill('tid', { omgangId: vy.omgangId, personId: vy.personId, lage: 'tid' }, true);
  }

  // --- zonknappar ---
  if (t.classList.contains('zonknapp')) {
    if (t.dataset.hollsIn === '1') { delete t.dataset.hollsIn; return; }
    // Varje hål i tavlan knappas in, bättringsskotten med. Målytan har inget
    // tak: urvalet av de räknande träffarna görs av bedom(), inte av handen
    // som knappar. Ett feltryck rättas med ett långt tryck som nollar zonen.
    vibrera(15);
    const nu = Number(t.querySelector('.antal').textContent) || 0;
    return sattZon(t, nu + 1);
  }

  // --- registrera försöket ---
  if (d.registrera) {
    const o = lager.omgang(vy.omgangId);
    // På den samlade skärmen kan en halvfärdig tid stå kvar i knappsatsen.
    if (arSamlat() && !sparaTid()) return;
    const r = lager.pagaende(o.id, vy.personId);
    if (r.tid === null && !r.vapenhanteringUnderkand) {
      return flash('Lägg in tiden först — utan den finns ingen poängkvot.');
    }
    if (!kortTidBekraftad(r, r.tid)) return;
    if (!Object.values(r.traffar).some((n) => n > 0) && !r.vapenhanteringUnderkand
      && !confirm(`Inga träffar är inknappade för ${lager.person(vy.personId).namn}. `
        + 'Registrera ändå?')) return;
    if (r.fore) {
      lager.sparaAndring(r.id);
      vibrera(30);
      const ny = bedom(o.gren, r.traffar, r.tid, r.vapenhanteringUnderkand);
      flash(`${lager.person(vy.personId).namn}: försök ${r.forsok} ändrat · `
        + `${ny.godkand ? 'GODKÄND' : 'UNDERKÄND'}`, 4);
      return gaTill('omgang',
        { omgangId: o.id, lage: lampligtLage(o, vy.lage), oppen: vy.personId }, true);
    }
    lager.registrera(r.id);
    vibrera(30);
    const b = bedom(o.gren, r.traffar, r.tid, r.vapenhanteringUnderkand);
    const utfall = `${lager.person(vy.personId).namn}: ${b.godkand ? 'GODKÄND' : 'UNDERKÄND'}`
      + (b.pk === null ? '' : ` · PK ${komma(b.pk)}`);
    const id = nastaAnnan(o, arSamlat() ? 'samlat' : 'poang', vy.personId);
    if (id) {
      flash(utfall);
      return oppnaSkytt(o, id, 'poang');
    }
    // Sista skytten: säg hur det gick för hela laget, det är ändå frågan man
    // ställer sig i det ögonblicket.
    const u = underlag(o, lager.las().personer, lager.resultat(o.id));
    flash(`${utfall}. Omgången klar — ${u.godkanda} av ${u.antalSkyttar} godkända.`, 5);
    return gaTill('omgang', { omgangId: o.id, lage: lampligtLage(o, 'poang') }, true);
  }

  // --- export ---
  if (d.export) return gaTill('export', { omgangId: vy.omgangId, lage: vy.lage });
  if (d.format) {
    try {
      const utfall = await exportera(d.format);
      if (utfall === 'nedladdad') flash('Filen laddades ned.');
    } catch (fel) {
      flash('Det gick inte att skapa filen: ' + fel.message, 5);
    }
    return;
  }
  if (d.skrivUt) return window.print();
  if (d.uppdatera) {
    sparaUtkastet();
    return location.reload();
  }

  // --- register och inställningar ---
  if (d.arbetssatt) {
    if (d.arbetssatt === lager.arbetssatt()) return;     // redan valt
    lager.sattArbetssatt(d.arbetssatt);
    if (vy.namn === 'omgang') {
      // Tillbaka till svepen ska landa i det läge som har något kvar att göra.
      vy.lage = lampligtLage(lager.omgang(vy.omgangId), vy.lage);
      flash(d.arbetssatt === 'samlat'
        ? 'I ett steg: tid och poäng på samma skärm.' : 'I två steg: alla tider, sedan poängen.');
    }
    return ritaPaPlats();
  }
  if (d.raderaAllaSkyttar) {
    const antal = lager.personer().length;
    if (confirm(`${antal === 1 ? 'Radera skytten och hens resultat?'
      : `Radera alla ${antal} skyttar och deras resultat?`}\n\n`
      + 'Omgångarna finns kvar, men blir tomma.')) {
      for (const p of lager.personer()) lager.raderaPerson(p.id);
      flash(`${antalOrd(antal, 'skytt raderad', 'skyttar raderade')}.`);
      rita();
    }
    return;
  }
  if (d.kopia === 'ut') {
    const namn = `kompetensprov-kopia-${lokaltDatum()}.json`;
    await dela(namn, lager.sakerhetskopia(), 'txt', 'Säkerhetskopia från FM kompetensprov');
    return;
  }
  if (d.kopia === 'in') return app.querySelector('#kopiafil').click();
  if (d.import === 'oppna') {
    // Öppnad från en halvt ifylld omgång: hela vyn följer med som `retur` och
    // läggs tillbaka som den var, plus de skyttar listan pekade ut.
    spegla();
    return gaTill('import', { text: '', retur: { ...vy } });
  }
  if (d.import === 'ater') {
    return vy.retur ? gaTill('ny', { ...vy.retur }, true) : gaTill('register', {}, true);
  }
  if (d.import === 'fil') return app.querySelector('#importfil').click();
  if (d.import === 'rensa') {
    app.querySelector('#importtext').value = '';
    return uppdateraImportgranskning();
  }
  if (d.import === 'kor') {
    // Läses om ur fältet i stället för att lita på det som ritades: texten kan
    // ha ändrats efter sista granskningen, och det som läggs in ska vara det
    // som står i rutan — inte det som råkade stå där när knappen fick sin text.
    const g = lager.importeraSkyttar(app.querySelector('#importtext').value);
    if (!vy.retur) {
      if (!g.nya.length) return flash('Ingen ny skytt att lägga till.');
      flash(`${g.nya.length} ${g.nya.length === 1 ? 'skytt tillagd' : 'skyttar tillagda'}.`
        + (g.dubbletter.length ? ` ${g.dubbletter.length} fanns redan.` : ''), 4);
      return gaTill('register', {}, true);
    }
    // Tillbaka till omgången med skyttarna ibockade i listans ordning. Den som
    // redan stod på linjen behåller sin tavla — ordningen är ju tavelnumret,
    // och ett omtag av importen får inte flytta någon som redan fått sitt.
    const retur = { ...vy.retur };
    const valda = [...(retur.valda || [])];
    for (const id of g.idn) if (!valda.includes(id)) valda.push(id);
    retur.valda = valda;
    if (!g.idn.length) return flash('Ingen skytt i listan att bocka i.');
    flash(`${g.idn.length} ${g.idn.length === 1 ? 'skytt' : 'skyttar'} ibockade.`
      + (g.nya.length ? ` ${g.nya.length} är nya i registret.` : ''), 4);
    return gaTill('ny', retur, true);
  }
  if (d.raderaAllt) {
    const svar = prompt('Det här raderar alla skyttar, omgångar och resultat.\n' +
      'Skriv RADERA för att bekräfta:');
    if (svar === 'RADERA') {
      lager.raderaAllt();
      flash('Allt innehåll raderat.');
      return gaTill('start');
    }
    if (svar !== null) flash('Ingenting raderades.');
    return;
  }
});

// Håll in en rad för att radera den — omgångarna på startsidan, skyttarna i
// registret. Gesten var först ett svep vänster, men ett svep syns inte förrän
// man råkar hitta det, och på en lista som också skrollar tolkades halva
// försöken som skrollning. Långtrycket lägger i stället fram en soptunna i
// raden — ett mål att sikta på och trycka, samma gest som redan slår på
// flyttläget i vallistan. Raden får inte öppnas av släppet, därför spärras
// nästa klick.
//
// Raden säger själv vad den raderar med `data-hall-radera="typ:id"`, och
// soptunnan bär samma sträng vidare. Två attribut, inte ett: ett tryck mitt i
// raden ska öppna eller ingenting göra — bara soptunnan raderar.
let hallRad = null;
let raderbarRad = null;
let soptunnaNyss = false;    // släppet efter långtrycket kan ge ett klick på raden

/** Tar bort soptunnan igen — ångrat, eller raden är omritad under fötterna. */
function taBortSoptunnan() {
  if (raderbarRad) {
    raderbarRad.classList.remove('raderbar');
    const knapp = raderbarRad.querySelector('.soptunna');
    if (knapp) knapp.remove();
  }
  raderbarRad = null;
}

document.addEventListener('pointerdown', (ev) => {
  soptunnaNyss = false;                          // ett nytt tryck är en ny gest
  if (ev.target.closest('.soptunna')) return;    // trycket gäller soptunnan
  const rad = ev.target.closest('[data-hall-radera]');
  if (!rad) return;
  hallRad = { rad, y: ev.clientY, timer: setTimeout(() => {
    hallRad = null;                              // gesten är slut; nu syns knappen
    taBortSoptunnan();
    slappMarkering();
    rad.classList.add('raderbar');
    rad.insertAdjacentHTML('beforeend',
      `<span class="soptunna" data-soptunna="${esc(rad.dataset.hallRadera)}"`
      + ' role="button" aria-label="Radera">🗑</span>');
    raderbarRad = rad;
    soptunnaNyss = true;
    vibrera(40);
  }, 500) };
});
document.addEventListener('pointermove', (ev) => {
  if (!hallRad) return;
  // Rör sig fingret innan tiden gått ut skrollar man i listan.
  if (Math.abs(ev.clientY - hallRad.y) > 10) {
    clearTimeout(hallRad.timer);
    hallRad = null;
  }
});
for (const h of ['pointerup', 'pointercancel']) {
  document.addEventListener(h, () => {
    if (!hallRad) return;
    clearTimeout(hallRad.timer);
    hallRad = null;
  });
}

// Ett tryck någon annanstans ångrar. Soptunnan själv går förbi, annars vore
// den borta innan klicket hann räknas.
document.addEventListener('click', (ev) => {
  if (!raderbarRad || ev.target.closest('.soptunna')) return;
  // Klicket som hör till samma långtryck ska inte ta bort knappen det lade fram.
  if (soptunnaNyss && raderbarRad.contains(ev.target)) {
    soptunnaNyss = false;
    return;
  }
  taBortSoptunnan();
});

// ---------------------------------------------- flytta en skytt i ordningen
//
// *Ändra ordning* lägger fram ett handtag på varje rad, och draget börjar där.
// Långtrycket på raden är borta: på en blöt skärm blev ett vanligt tryck eller
// en skrollning till flyttläge mitt i valet av skytt. Numret sitter på PLATSEN, inte på personen: den som hamnar på tredje
// raden får nummer 3, för det är tavlan hen ska skjuta mot. Därför numreras
// raderna om medan draget pågår.

let drag = null;

/** Släpper ett pågående drag utan att spara. Vyn kan ha bytts under fingret,
 *  och ett släpp då hade skrivit en tom eller fel deltagarlista. */
function avbrytDrag() {
  if (!drag) return;
  drag.rad.classList.remove('lyft');
  drag = null;
}

function renumrera() {
  app.querySelectorAll('.skyttrad[data-skytt] .nr').forEach((el, i) => {
    el.textContent = `${i + 1}.`;
  });
}

function malIndex(y) {
  const rader = [...app.querySelectorAll('.skyttrad[data-skytt]')];
  for (let i = 0; i < rader.length; i++) {
    const r = rader[i].getBoundingClientRect();
    if (y < r.top + r.height / 2) return i;
  }
  return rader.length - 1;
}

document.addEventListener('pointerdown', (ev) => {
  const handtag = ev.target.closest('[data-dra]');
  if (!handtag) return;
  drag = { rad: handtag.closest('.skyttrad') };
  drag.rad.classList.add('lyft');
  slappMarkering();
  vibrera(20);
});

/** Släpper en textmarkering som hunnit uppstå innan CSS-regeln bet. */
function slappMarkering() {
  const markering = window.getSelection && window.getSelection();
  if (markering && markering.removeAllRanges) markering.removeAllRanges();
}

document.addEventListener('pointermove', (ev) => {
  if (!drag) return;
  ev.preventDefault();
  const rader = [...app.querySelectorAll('.skyttrad[data-skytt]')];
  const nu = rader.indexOf(drag.rad);
  const mal = malIndex(ev.clientY);
  if (mal !== nu && mal >= 0) {
    const referens = rader[mal];
    referens.parentNode.insertBefore(drag.rad, mal < nu ? referens : referens.nextSibling);
    renumrera();
    vibrera(10);
  }
});

document.addEventListener('pointerup', () => {
  if (!drag) return;
  const { rad } = drag;
  drag = null;
  rad.classList.remove('lyft');
  const ordning = [...app.querySelectorAll('.skyttrad[data-skytt]')]
    .map((el) => el.dataset.skytt);
  lager.andraOmgang(vy.omgangId, { deltagare: ordning });
  const namn = lager.person(rad.dataset.skytt).namn;
  flash(`${namn} är tavla ${ordning.indexOf(rad.dataset.skytt) + 1}.`);
  ritaPaPlats();
});

// Ett avbrutet drag, till exempel ett blött finger som tappas, ska inte spara
// någon halvfärdig ordning. Omritningen lägger tillbaka raden från lagret.
document.addEventListener('pointercancel', () => {
  if (!drag) return;
  avbrytDrag();
  ritaPaPlats();
});

// Håll in en zonknapp för att nolla den — enda vägen tillbaka efter en
// feltryckning med handskar på.
//
// En timer per finger: med en enda variabel skrev ett andra tryck över den
// första timern, som då löpte ut och nollade zonen trots att fingret släppts.
const hallTimers = new Map();
function slappZon(fingret) {
  clearTimeout(hallTimers.get(fingret));
  hallTimers.delete(fingret);
}
document.addEventListener('pointerdown', (ev) => {
  const knapp = ev.target.closest('.zonknapp');
  if (!knapp) return;
  // Ett långtryck som släpps utanför knappen ger inget klick, och flaggan hade
  // annars ätit nästa riktiga tryck.
  delete knapp.dataset.hollsIn;
  slappZon(ev.pointerId);
  hallTimers.set(ev.pointerId, setTimeout(() => {
    hallTimers.delete(ev.pointerId);
    if (!knapp.isConnected) return;
    knapp.dataset.hollsIn = '1';
    vibrera(40);
    sattZon(knapp, 0);
  }, 500));
});
for (const h of ['pointerup', 'pointercancel']) {
  document.addEventListener(h, (ev) => slappZon(ev.pointerId));
}

// Granskningen följer fältet medan man klistrar in och rättar. Den är billig
// att räkna om — ett skjutlag är tiotals rader, inte tusentals.
document.addEventListener('input', (ev) => {
  if (ev.target.id === 'importtext') uppdateraImportgranskning();
});

document.addEventListener('change', (ev) => {
  if (ev.target.id === 'importfil' && ev.target.files[0]) {
    const lasare = new FileReader();
    lasare.onload = () => {
      app.querySelector('#importtext').value = lasare.result;
      uppdateraImportgranskning();
    };
    // Filen läses som text i telefonen och laddas inte upp någonstans — den
    // går aldrig utanför den här funktionen.
    lasare.readAsText(ev.target.files[0]);
    // Nollställs, annars ger samma fil vald två gånger i rad ingen händelse.
    ev.target.value = '';
  }
  if (ev.target.id === 'vapen') {
    const o = lager.omgang(vy.omgangId);
    const r = lager.pagaende(o.id, vy.personId);
    lager.andraResultat(r.id, { vapenhanteringUnderkand: ev.target.checked });
    uppdateraPoang();
  }
  if (ev.target.id === 'kopiafil' && ev.target.files[0]) {
    const fil = ev.target.files[0];
    const lasare = new FileReader();
    lasare.onload = () => {
      try {
        const n = lager.lasInSakerhetskopia(lasare.result);
        flash(`Inläst: ${antalOrd(n.personer, 'skytt', 'skyttar')}, `
          + `${antalOrd(n.omgangar, 'omgång', 'omgångar')}, ${n.resultat} försök.`
          + (n.hoppade ? ` ${n.hoppade} försök saknade skytt eller omgång och hoppades över.` : ''), 5);
        rita();
      } catch (fel) {
        flash('Filen gick inte att läsa: ' + fel.message, 5);
      }
    };
    lasare.readAsText(fil);
  }
});

// Hemknappen går alltid till startsidan — ett tryck, ingen gissning om var i
// historiken man befinner sig. Vägen tillbaka till vallistan finns i stället
// som en egen knapp i nederkant på varje vy som ligger inuti en omgång.
hemKnapp.addEventListener('click', () => {
  // En påbörjad tid sparas på vägen ut; annars försvinner det man knappat in
  // bara för att man tryckte fel knapp.
  if (vy.namn === 'tid') sparaTid({ fraga: false });
  gaTill('start', {}, true);
});

// Servicearbetaren finns bara i den installerade versionen; som lös fil
// saknas den, och då ska appen starta ändå.
//
// Den nya versionen tar över direkt (skipWaiting), men SIDAN som redan är
// laddad är den gamla appen — hela appen ligger i den ena filen. Utan
// besked syntes en publicering därför först vid nästa start. Nu säger
// arbetaren till, och raden i nederkant låter användaren välja ögonblicket.
//
// Ingen extra begäran görs för det här: webbläsaren letar efter en ny sw.js
// när appen startar, och det som händer nedan är att appen lyssnar på svaret.
// Att fråga oftare — vid varje start eller varje gång appen tas fram — hade
// kostat en utgående förbindelse per gång, och det är precis vad servicearbetaren
// är cache-först för att slippa.
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  // Fanns det redan en arbetare när sidan laddades? Utan den frågan hade
  // raden dykt upp vid den allra första installationen, då ingenting är nytt.
  const styrdFranStart = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').then((reg) => {
    if (reg.waiting) visaUppdatering();
    reg.addEventListener('updatefound', () => {
      const ny = reg.installing;
      if (!ny) return;
      // "installed" = de nya filerna ligger i cachen och är redo. Aktiveringen
      // följer av sig själv, eftersom install-steget kallar skipWaiting().
      ny.addEventListener('statechange', () => {
        if (ny.state === 'installed') visaUppdatering();
      });
    });
  }).catch(() => {});

  function visaUppdatering() {
    if (!styrdFranStart || !uppdateringsrad.hidden) return;
    uppdateringsrad.hidden = false;
    mätBottenrad();
  }
}

if (lager.las() && lager.varLagretSkadat()) {
  lagringsfel.textContent = 'De sparade uppgifterna gick inte att läsa. Originalet är bevarat '
    + 'i telefonen. Radera inte appen, utan anmäl felet under Om appen.';
  lagringsfel.hidden = false;
}
history.replaceState(vy, '');
rita();
