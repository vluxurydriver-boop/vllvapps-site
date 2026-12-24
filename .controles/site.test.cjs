// Contrôles du site avant chaque commit : node --test .controles/site.test.cjs
// Lit ce que git va enregistrer, pas le disque : Windows ne voit ni une mauvaise casse ni un fichier oublié.
// Dossier et fichier de réglages en « . » : GitHub Pages ne les met pas en ligne.
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const git = (...args) => execFileSync('git', args, { cwd: path.join(__dirname, '..'), encoding: 'utf8', maxBuffer: 1e8 });
const lire = (f) => git('show', `:${f}`);
const enLigne = new Set(git('ls-files', '-z').split('\0').filter((f) => f && !/(^|\/)\./.test(f)));
const DOMAINES = ['vllvapps.fr', 'www.vllvapps.fr'];
const adresse = (page) => 'https://vllvapps.fr/' + page.replace(/(^|\/)index\.html$/, '$1');
const pages = new Map([...enLigne].filter((f) => f.endsWith('.html')).map((f) => [f, lire(f).replace(/<!--[\s\S]*?-->/g, '')]));

/** Liens d'une page : href et src (guillemets, apostrophes ou rien), srcset, adresses du site dans content. */
function liens(html) {
  const liste = [];
  for (const m of html.matchAll(/\s(href|src|srcset|content)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi)) {
    const nom = m[1].toLowerCase();
    const valeur = (m[2] ?? m[3] ?? m[4]).replaceAll('&amp;', '&');
    if (nom === 'srcset') liste.push(...valeur.split(',').map((v) => v.trim().split(/\s+/)[0]).filter(Boolean));
    else if (nom !== 'content' || /^https?:\/\/(www\.)?vllvapps\.fr(\/|$)/i.test(valeur)) liste.push(valeur);
  }
  return liste;
}

/** Défauts des liens internes d'une page. Un lien sans « .html » est refusé : le site écrit toujours l'extension. */
function liensCasses(html, page) {
  const defauts = [];
  for (const lien of liens(html)) {
    const url = new URL(lien, adresse(page));
    if (!DOMAINES.includes(url.hostname)) continue;
    const fichier = decodeURIComponent(url.pathname.slice(1)).replace(/(^|\/)$/, '$1index.html');
    const ancre = decodeURIComponent(url.hash.slice(1));
    if (!enLigne.has(fichier)) defauts.push(`${page} : « ${lien} » ne mène à rien`);
    else if (ancre && !(fichier === page ? html : (pages.get(fichier) ?? '')).includes(` id="${ancre}"`)) defauts.push(`${page} : ancre « ${lien} » absente`);
  }
  return defauts;
}

test('chaque lien, image et script du site existe', () => {
  assert.ok(pages.has('index.html'), 'accueil absent');
  assert.deepStrictEqual([...pages].flatMap(([p, html]) => liensCasses(html, p)), []);
});

test('le contrôle des liens refuse chaque forme de lien cassé, et elle seule', () => {
  const casses = [
    '<a href="absente.html">', "<a href='absente.html'>", '<a href=absente.html>', '<img srcset="assets/img/partage.png 1x, rien.png 2x">',
    '<a href="http://vllvapps.fr/absente.html">', '<a href="Index.html">', '<a href="assets">', '<a href=".lefthook.yml">',
    '<a href="#absente(">', '<meta content="https://vllvapps.fr/rien.png">',
  ];
  for (const html of casses) assert.strictEqual(liensCasses(html, 'index.html').length, 1, html);
  const bons = '<a href="./"><a href="/"><a href="https://exemple.fr/x"><a href="mailto:a@exemple.fr"><p id="ici"><a href="#ici"><meta content="Une description">';
  assert.deepStrictEqual(liensCasses(bons, 'index.html'), []);
});

test('fichiers cités par la feuille de style', () => {
  const urls = [...lire('assets/style.css').matchAll(/url\(\s*['"]?([^'")\s]+)/g)].map((m) => m[1]).filter((u) => !u.startsWith('data:'));
  for (const u of urls) assert.ok(enLigne.has(path.posix.join('assets', u)), `${u} absent`);
});

test('plan du site : toutes les pages, sauf celles cachées de Google', () => {
  const plan = [...lire('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]).sort();
  const visibles = [...pages].filter(([, html]) => !/name="robots" content="[^"]*noindex/.test(html)).map(([p]) => adresse(p)).sort();
  assert.deepStrictEqual(plan, visibles);
});

test('chaque page : un titre, une description, sa propre adresse, la mesure des visites', () => {
  for (const [p, html] of pages) {
    assert.match(html, /<title>[^<]+<\/title>/, `${p} : titre`);
    assert.match(html, /name="description"\s+content="[^"]+"/, `${p} : description`);
    assert.ok(html.includes(`rel="canonical" href="${adresse(p)}"`), `${p} : adresse officielle`);
    assert.ok(html.includes('src="/mesure.js"'), `${p} : mesure des visites`);
  }
});

test('adresse du site et vendeur de pub déclarés', () => {
  assert.strictEqual(lire('CNAME').trim(), 'vllvapps.fr');
  assert.match(lire('app-ads.txt'), /^google\.com, pub-8833868167325431, DIRECT, f08c47fec0942fa0/m);
});
