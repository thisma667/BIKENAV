# Audit Compagnon 0.7.0 : écrans (portrait 390x844, 375x667, paysage 844x390) et robustesse,
# compteur fictif (?demo). Lecture seule du dépôt : le site est servi depuis www/.
# Usage : python3 audit_ecrans.py <www> <sortie>
import subprocess, time, sys, json, os
from playwright.sync_api import sync_playwright
DONNEES = os.environ.get('BIKENAV_DONNEES', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'donnees'))   # réponses Overpass simulées, GPX d'essai
www, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
PORT = 8791
srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '-d', www], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1)
U = f'http://127.0.0.1:{PORT}/index.html'
G = os.path.join(DONNEES, 'hostiles') + '/'
# GPX énorme (18 Mo) fabriqué à la demande plutôt que gardé dans le dépôt
if not os.path.exists(G + 'enorme.gpx'):
    with open(G + 'enorme.gpx', 'w') as f:
        f.write('<?xml version="1.0"?><gpx version="1.1"><trk><name>enorme</name><trkseg>')
        for i in range(260000):
            f.write(f'<trkpt lat="{50 + i * 1e-6:.6f}" lon="{3.5 + i * 1e-6:.6f}"><ele>40</ele></trkpt>')
        f.write('</trkseg></trk></gpx>')
res = []
def note(cle, ok, txt):
    res.append({'cle': cle, 'ok': ok, 'txt': txt}); print(('OK    ' if ok else 'CONSTAT ') + cle + ' : ' + txt, flush=True)

COMPTE = """() => { const d = globalThis.__disqueDemo; if (d.__compte) return;
  const s = d.set.bind(d); d.__n = 0; d.__compte = true; d.set = (k, v) => { d.__n++; d.__dernier = k; return s(k, v); }; }"""
CIBLES = """() => [...document.querySelectorAll('button, a, input, summary, label.fichier, [role=radio], [role=option]')].filter(e => {
  const r = e.getBoundingClientRect(), st = getComputedStyle(e); return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && e.offsetParent !== null; })
  .map(e => { const r = e.getBoundingClientRect(); return { t: (e.getAttribute('aria-label') || e.textContent || e.id || e.tagName).trim().slice(0, 40), w: Math.round(r.width), h: Math.round(r.height) }; })
  .filter(x => x.w < 44 || x.h < 44)"""
SANS_NOM = """() => [...document.querySelectorAll('button, a, input')].filter(e => e.offsetParent !== null)
  .filter(e => !(e.getAttribute('aria-label') || e.textContent.trim() || e.labels?.length || e.title || e.placeholder)).map(e => e.outerHTML.slice(0, 90))"""
CONTRASTE = """() => {
  const lum = c => { const m = c.match(/[\\d.]+/g).map(Number); const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }; return [.2126 * f(m[0]) + .7152 * f(m[1]) + .0722 * f(m[2]), m[3] ?? 1]; };
  const fond = e => { for (; e; e = e.parentElement) { const b = getComputedStyle(e).backgroundColor; const m = b.match(/[\\d.]+/g); if (m && (m.length < 4 || +m[3] > .9) && !getComputedStyle(e).backgroundImage.includes('gradient')) return b; if (getComputedStyle(e).backgroundImage.includes('gradient')) return null; } return 'rgb(255,255,255)'; };
  const out = [];
  for (const e of document.querySelectorAll('body *')) {
    if (!e.offsetParent || ![...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue;
    const st = getComputedStyle(e); if (+st.opacity === 0) continue;
    const b = fond(e); if (!b) continue;
    const [l1, a] = lum(st.color), [l2] = lum(b); if (a < .99) continue;
    const r = (Math.max(l1, l2) + .05) / (Math.min(l1, l2) + .05), gros = parseFloat(st.fontSize) >= 24 || (parseFloat(st.fontSize) >= 18.66 && +st.fontWeight >= 700);
    if (r < (gros ? 3 : 4.5)) out.push({ t: e.textContent.trim().slice(0, 30), r: +r.toFixed(2), fs: st.fontSize });
  }
  return out; }"""
DEBORDE = "() => document.documentElement.scrollWidth - document.documentElement.clientWidth"

try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        def ctx(w, h, init=None):
            c = b.new_context(bypass_csp=True, viewport={'width': w, 'height': h}, device_scale_factor=2, geolocation={'latitude': 50.1236, 'longitude': 3.9278}, permissions=['geolocation'])
            c.route('**/api/interpreter', lambda r: r.fulfill(status=200, content_type='application/json', body=json.dumps({'elements': json.load(open(os.path.join(DONNEES, 'o001.json')))})))
            if init: c.add_init_script(init)
            return c
        def page(c, q='?demo'):
            pg = c.new_page(); pg.err = []
            pg.on('pageerror', lambda e: pg.err.append(str(e)))
            pg.on('console', lambda m: m.type == 'error' and 'Failed to load resource' not in m.text and pg.err.append('console: ' + m.text[:160]))
            t0 = time.time(); pg.goto(U + q); pg.wait_for_selector('#b-cnx'); pg.t_charge = time.time() - t0
            return pg
        def connecter(pg):
            t0 = time.time(); pg.click('.onglets [data-aller="v-compteur"]'); pg.click('#b-cnx')
            pg.wait_for_selector('body[data-etat="connecte"]', timeout=20000); return time.time() - t0
        def parcours(pg):
            pg.click('.onglets [data-aller="v-parcours"]')
            pg.wait_for_function("document.getElementById('l-mes').innerText.includes('Londres')", timeout=30000); pg.wait_for_timeout(800)

        # ---------- 1. Écrans dans les trois tailles ----------
        for (w, h, nom) in (() if os.environ.get('SAUTER1') else ((390, 844, 'p390'), (375, 667, 'p375'), (844, 390, 'l844'))):
            c = ctx(w, h); pg = page(c)
            pg.wait_for_timeout(1200); pg.screenshot(path=f'{out}/{nom}_01_compteur_off.png')
            d = connecter(pg); pg.wait_for_timeout(1500)
            pg.screenshot(path=f'{out}/{nom}_02_compteur_connecte.png', full_page=True)
            parcours(pg); pg.wait_for_timeout(2500); pg.screenshot(path=f'{out}/{nom}_03_parcours.png', full_page=True)
            pg.click('.onglets [data-aller="v-sorties"]'); pg.wait_for_selector('#l-sorties [aria-label]', timeout=10000); pg.wait_for_timeout(600)
            pg.screenshot(path=f'{out}/{nom}_04_sorties.png', full_page=True)
            pg.click('.onglets [data-aller="v-reglages"]'); pg.wait_for_timeout(500); pg.click('#d-strava summary'); pg.wait_for_timeout(400)
            pg.screenshot(path=f'{out}/{nom}_05_reglages.png', full_page=True)
            cib = pg.evaluate(CIBLES); sn = pg.evaluate(SANS_NOM); co = pg.evaluate(CONTRASTE); de = pg.evaluate(DEBORDE)
            # Tracer
            pg.click('.onglets [data-aller="v-parcours"]'); pg.click('#b-tracer'); pg.wait_for_timeout(4000)
            pg.screenshot(path=f'{out}/{nom}_06_tracer.png')
            cib2 = pg.evaluate(CIBLES); de2 = pg.evaluate(DEBORDE)
            pg.click('#t-retour'); pg.wait_for_timeout(500)
            # fenêtre d'envoi (Aix, carte fournie)
            pg.locator('#l-mes li', has_text='Aix-la-Chapelle').locator('button:has-text("Envoyer")').click()
            pg.wait_for_function("document.getElementById('envoi-msg').textContent.includes('sur le compteur')", timeout=120000)
            pg.screenshot(path=f'{out}/{nom}_07_envoi_fini.png')
            env = pg.evaluate("(() => { const r = document.querySelector('.envoi-carte').getBoundingClientRect(); return [r.top, r.bottom, innerHeight]; })()")
            pg.click('#envoi-fin'); pg.wait_for_timeout(400)
            note(f'{nom} cibles < 44 px (onglets principaux)', not cib, json.dumps(cib, ensure_ascii=False)[:600])
            note(f'{nom} cibles < 44 px (Tracer)', not cib2, json.dumps(cib2, ensure_ascii=False)[:600])
            note(f'{nom} éléments sans nom accessible', not sn, json.dumps(sn, ensure_ascii=False)[:400])
            note(f'{nom} contraste < seuil WCAG (Réglages, thème nuit)', not co, json.dumps(co, ensure_ascii=False)[:500])
            note(f'{nom} débordement horizontal', de <= 0 and de2 <= 0, f'onglets {de} px, tracer {de2} px')
            note(f'{nom} fenêtre d\'envoi dans l\'écran', env[0] >= 0 and env[1] <= env[2], f'haut {env[0]:.0f}, bas {env[1]:.0f}, écran {env[2]}')
            note(f'{nom} erreurs JavaScript', not pg.err, '; '.join(pg.err[:3]) or 'aucune' + f' (chargement {pg.t_charge:.2f} s, connexion démo {d:.2f} s)')
            c.close()

        # ---------- 2. Texte agrandi (200 %) ----------
        c = ctx(390, 844); pg = page(c)
        pg.add_style_tag(content='html{font-size:200% !important} body{font-size:200% !important}')
        connecter(pg); pg.wait_for_timeout(800); pg.screenshot(path=f'{out}/p390_08_texte_200.png', full_page=True)
        de = pg.evaluate(DEBORDE)
        coupes = pg.evaluate("() => [...document.querySelectorAll('.vue.active *')].filter(e => e.offsetParent && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== 'visible').map(e => e.className + ':' + e.textContent.trim().slice(0,25)).slice(0,8)")
        note('texte agrandi 200 % : débordement / coupures', de <= 0 and not coupes, f'débordement {de} px ; coupés : {coupes}')
        c.close()

        # ---------- 3. GPX hostile : nom HTML ----------
        c = ctx(390, 844); pg = page(c); parcours(pg)
        pg.set_input_files('#f-parcours', G + 'xss.gpx'); pg.wait_for_timeout(1500)
        x = pg.evaluate('window.__xss === 1')
        pg.screenshot(path=f'{out}/p390_09_gpx_nom_html.png', full_page=True)
        note('GPX au nom contenant du HTML : script exécuté (injection)', not x, f'window.__xss = {x}')
        # nom tapé dans le Tracer
        pg.locator('.lien-parcours').first.click(); pg.wait_for_timeout(2500)
        pg.evaluate('''() => { const i = document.getElementById('t-nom'); i.value = '<img src=y onerror="window.__xss2=1">'; i.dispatchEvent(new Event('input')); document.getElementById('t-enreg').click(); }'''); pg.click('#t-retour'); pg.wait_for_timeout(1200)
        x2 = pg.evaluate('window.__xss2 === 1')
        note('nom de parcours saisi contenant du HTML : injection', not x2, f'window.__xss2 = {x2}')
        c.close()

        # ---------- 4. D+ saisi sur un GPX importé puis « Envoyer » depuis le Tracer ----------
        c = ctx(390, 844); pg = page(c); connecter(pg); parcours(pg); pg.evaluate(COMPTE)
        pg.set_input_files('#f-parcours', os.path.join(DONNEES, 'extrait.gpx')); pg.wait_for_timeout(1500)
        pg.locator('.lien-parcours', has_text='Saint-Ghislain').click(); pg.wait_for_timeout(2500); pg.click('#t-poignee'); pg.wait_for_timeout(300)
        pg.fill('#t-dplus-saisi', '612'); pg.dispatch_event('#t-dplus-saisi', 'change'); pg.wait_for_timeout(400)
        avant = pg.evaluate("JSON.parse(localStorage.getItem('bikenav.parcours')).find(p => p.nom.includes('Saint-Ghislain'))")
        pg.click('#t-envoyer')
        pg.wait_for_function("/sur le compteur|interrompu/.test(document.getElementById('envoi-msg').textContent)", timeout=120000)
        etape = pg.inner_text('[data-e=gpx] small')
        envoye = pg.evaluate("(() => { const d = globalThis.__disqueDemo; const k = [...d.keys()].find(k => /Saint/.test(k) && k.endsWith('.gpx')); return k ? new TextDecoder().decode(d.get(k)) : ''; })()")
        apres = pg.evaluate("JSON.parse(localStorage.getItem('bikenav.parcours')).find(p => p.nom.includes('Saint-Ghislain'))")
        pg.screenshot(path=f'{out}/p390_10_gpx_dplus_envoi.png')
        ok = 'denivele_m' in envoye and apres.get('dplus') == 612
        note('GPX importé + D+ Komoot saisi, envoi depuis le Tracer', ok,
             f"avant envoi dplus={avant.get('dplus')} longueur={avant.get('longueur')} ; après dplus={apres.get('dplus')} longueur={apres.get('longueur')} ; étape « {etape} » ; extension dans le GPX envoyé : {'denivele_m' in envoye}")
        pg.click('#envoi-sans'); pg.wait_for_timeout(500)
        meta = pg.locator('#l-mes li', has_text='Saint-Ghislain').locator('small').inner_text()
        note('liste après cet envoi', '612' in meta, f'« {meta} »')
        c.close()

        # ---------- 5. « Annuler » pendant l'envoi au compteur ----------
        c = ctx(390, 844); pg = page(c); connecter(pg); parcours(pg); pg.evaluate(COMPTE)
        pg.locator('#l-mes li', has_text='Aix-la-Chapelle').locator('button:has-text("Envoyer")').click()
        pg.wait_for_function("document.querySelector('[data-e=bncarte]').dataset.etat === 'cours'", timeout=60000); pg.wait_for_timeout(800)
        n0 = pg.evaluate('globalThis.__disqueDemo.__n'); pg.click('#envoi-fin'); t0 = time.time()
        pg.wait_for_timeout(9000)
        n1 = pg.evaluate('globalThis.__disqueDemo.__n'); taille = pg.evaluate("(() => { const d = globalThis.__disqueDemo; const k = [...d.keys()].find(k => k.endsWith('.bncarte')); return k ? d.get(k).length : 0; })()")
        toast = pg.inner_text('#toast'); marque = pg.evaluate("JSON.parse(localStorage.getItem('bikenav.parcours')).find(p => p.id === 'projet-aix').envoye")
        note('« Annuler » pendant l\'envoi de la carte', n1 == n0,
             f'écritures SMP avant Annuler {n0}, 9 s après {n1} ; .bncarte sur le compteur {taille} o ; dernier message « {toast} » ; parcours marqué envoyé : {bool(marque)}')
        c.close()

        # ---------- 6. Double appui sur « Envoyer » (parcours du projet, téléchargement lent) ----------
        c = ctx(390, 844); pg = page(c); connecter(pg); parcours(pg); pg.evaluate(COMPTE)
        def lent(r):
            time.sleep(1.2); r.continue_()
        pg.route('**/parcours/valenciennes-aix.*', lent)
        btn = pg.locator('#l-mes li', has_text='Aix-la-Chapelle').locator('button:has-text("Envoyer")')
        btn.click();
        try: btn.click(timeout=1500); deux = True
        except Exception: deux = False
        pg.wait_for_function("document.getElementById('envoi-msg').textContent.includes('sur le compteur') || document.getElementById('envoi-msg').textContent.includes('interrompu')", timeout=180000)
        pg.wait_for_timeout(8000)
        n = pg.evaluate('globalThis.__disqueDemo.__n')
        c.close()
        c = ctx(390, 844); pg = page(c); connecter(pg); parcours(pg); pg.evaluate(COMPTE)
        pg.locator('#l-mes li', has_text='Aix-la-Chapelle').locator('button:has-text("Envoyer")').click()
        pg.wait_for_function("document.getElementById('envoi-msg').textContent.includes('sur le compteur')", timeout=180000)
        n_un = pg.evaluate('globalThis.__disqueDemo.__n')
        note('double appui sur « Envoyer » (Aix)', n <= n_un, f'second appui accepté : {deux} ; écritures SMP : {n} (un seul envoi : {n_un})')
        c.close()

        # ---------- 7. Stockage local : taille et mémoire pleine ----------
        c = ctx(390, 844); pg = page(c); parcours(pg)
        tailles = pg.evaluate("Object.fromEntries(Object.keys(localStorage).map(k => [k, localStorage.getItem(k).length]))")
        note('localStorage après le 1er lancement', True, json.dumps(tailles))
        pg.evaluate("""() => { let s = 'x'.repeat(1 << 20), i = 0; try { for (;;) localStorage.setItem('remplissage' + i++, s); } catch {}
           s = 'x'.repeat(1 << 12); try { for (;;) localStorage.setItem('remplissage' + i++, s); } catch {} try { for (;;) localStorage.setItem('r' + i++, 'x'); } catch {} }""")
        pg.set_input_files('#f-parcours', os.path.join(DONNEES, 'extrait.gpx')); pg.wait_for_timeout(1500)
        toast = pg.inner_text('#toast'); present = pg.locator('#l-mes li', has_text='Saint-Ghislain').count()
        note('import d\'un GPX, stockage plein', not ('Ajouté' in toast and present == 0), f'message « {toast} » ; dans la liste : {present}')
        c.close()

        # ---------- 8. GPX énorme / hostiles ----------
        for f in ('enorme.gpx', 'rires.gpx', 'bornes.gpx', 'pasxml.gpx'):
            c = ctx(390, 844); pg = page(c); parcours(pg)
            t0 = time.time(); pg.set_input_files('#f-parcours', G + f)
            try: pg.wait_for_function("document.getElementById('toast').textContent.length > 0", timeout=120000)
            except Exception: pass
            dt = time.time() - t0; pg.wait_for_timeout(500)
            toast = pg.inner_text('#toast'); lst = pg.inner_text('#l-mes')[:200].replace('\n', ' | ')
            tl = pg.evaluate("(localStorage.getItem('bikenav.parcours') || '').length")
            pg.screenshot(path=f'{out}/p390_11_{f}.png')
            note(f'import {f}', not pg.err, f'{dt:.1f} s ; message « {toast} » ; bikenav.parcours = {tl} caractères ; erreurs JS : {pg.err[:2]}')
            if f == 'bornes.gpx':
                pg.evaluate(COMPTE)
            c.close()

        # ---------- 9. IndexedDB indisponible ----------
        c = ctx(390, 844, init="Object.defineProperty(window, 'indexedDB', { get() { throw new Error('IndexedDB indisponible'); } });")
        pg = page(c); connecter(pg); parcours(pg)
        pg.set_input_files('#f-parcours', os.path.join(DONNEES, 'extrait.gpx')); pg.wait_for_timeout(1200)
        pg.locator('#l-mes li', has_text='Saint-Ghislain').locator('button:has-text("Envoyer")').click()
        pg.wait_for_function("/sur le compteur|interrompu|pas pu/.test(document.getElementById('envoi-msg').textContent)", timeout=180000)
        note('IndexedDB indisponible : envoi avec carte construite', 'sur le compteur' in pg.inner_text('#envoi-msg'),
             f"« {pg.inner_text('#envoi-msg')} » ; carte : « {pg.inner_text('[data-e=carte] small')} » ; erreurs JS : {pg.err[:2]}")
        c.close()

        # ---------- 10. Retour OAuth Strava ?code= (jeton refusé) ----------
        c = ctx(390, 844); c.route('https://www.strava.com/**', lambda r: r.fulfill(status=400, body='{}'))
        pg = page(c, '?demo&code=FAUX&scope=activity:write')
        pg.wait_for_timeout(1500)
        note('retour OAuth ?code= : adresse nettoyée', 'code=' not in pg.url, f'adresse après chargement : {pg.url.replace(U, "index.html")} ; état Strava « {pg.inner_text("#etat-strava")} »')
        c.close()
        b.close()
finally:
    srv.terminate()
json.dump(res, open(f'{out}/resultats.json', 'w'), ensure_ascii=False, indent=1)
print(f"{sum(r['ok'] for r in res)} OK, {sum(not r['ok'] for r in res)} constats")
