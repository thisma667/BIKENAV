# Compagnon 0.8.0 (choix de l'audit du 27/11) : fichiers sur le compteur (liste, suppression,
# place), envoi sous nom provisoire puis renommage, place insuffisante, suppression d'une
# sortie, tracé simplifié pour un très long parcours, logo et crédits Maptoolkit visibles,
# Strava dans l'appli iPhone. Sans contourner la CSP. Portrait et paysage.
# Usage : python3 ecrans_080.py <www> <sortie>
import subprocess, time, sys, json, os, math
from playwright.sync_api import sync_playwright
DONNEES = os.environ.get('BIKENAV_DONNEES', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'donnees'))   # réponses Overpass simulées, GPX d'essai
www, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8793', '-d', www], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
U = 'http://127.0.0.1:8793/index.html'
ok = ko = 0
def chk(c, m):
    global ok, ko
    print(('OK    ' if c else 'ÉCHEC ') + m, flush=True); ok += bool(c); ko += (not c)
def attendre(pg, js, t=60):
    t0 = time.time()
    while time.time() - t0 < t:
        if pg.evaluate(js): return True
        time.sleep(.25)
    return False
VIOL = "document.addEventListener('securitypolicyviolation', e => (window.__csp ||= []).push(e.violatedDirective + ' ' + e.blockedURI));"
# très long parcours : 20 000 points sur ~600 km (un point tous les 30 m)
LONG = '/tmp/long600.gpx'
if not os.path.exists(LONG):
    pts = []
    for i in range(20000):
        t = i / 20000
        pts.append(f'<trkpt lat="{50.30 + 1.6 * math.sin(t * 7):.6f}" lon="{3.50 + 6.5 * t + 0.01 * math.sin(i / 40):.6f}"><ele>{40 + 30 * math.sin(i / 300):.1f}</ele></trkpt>')
    open(LONG, 'w').write('<?xml version="1.0"?><gpx version="1.1" creator="essai" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>Brevet 600</name><trkseg>' + ''.join(pts) + '</trkseg></trk></gpx>')
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        def ctx(w, h, init=None):
            c = b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=2)
            c.route('**/api/interpreter', lambda r: r.fulfill(status=200, content_type='application/json', body=json.dumps({'elements': json.load(open(os.path.join(DONNEES, 'o001.json')))})))
            c.add_init_script(VIOL)
            if init: c.add_init_script(init)
            return c
        def page(c, q='?demo'):
            pg = c.new_page(); pg.err = []
            pg.on('pageerror', lambda e: pg.err.append(str(e)))
            pg.goto(U + q); pg.wait_for_selector('#b-cnx'); return pg
        def connecter(pg):
            pg.click('.onglets [data-aller="v-compteur"]'); pg.click('#b-cnx'); pg.wait_for_selector('body[data-etat="connecte"]', timeout=20000)
        def parcours(pg):
            pg.click('.onglets [data-aller="v-parcours"]')
            attendre(pg, "document.getElementById('l-mes').innerText.includes('Londres')", 30); pg.wait_for_timeout(600)
        def disque(pg):
            return pg.evaluate("[...globalThis.__disqueDemo.keys()]")
        err, csp = [], []

        for (w, h, n) in ((390, 844, 'p'), (844, 390, 'l')):
            # 1. envoi : nom provisoire puis renommage ; fichiers listés sur l'onglet Compteur
            c = ctx(w, h); pg = page(c); connecter(pg)
            chk('0.8.0' in pg.inner_text('.pied'), f'{n} : version 0.8.0')
            attendre(pg, "document.getElementById('disque-place').textContent.includes('libres')", 10)
            chk('libres sur' in pg.inner_text('#disque-place'), f"{n} : place affichée (« {pg.inner_text('#disque-place')} »)")
            parcours(pg)
            pg.locator('#l-mes li', has_text='Aix-la-Chapelle').locator('button:has-text("Envoyer")').click()
            attendre(pg, "document.getElementById('envoi-msg').textContent.includes('sur le compteur')", 120)
            k = disque(pg)
            chk('/BN:/Valenciennes_a_Aix-la-Chapelle.gpx' in k and '/BN:/Valenciennes_a_Aix-la-Chapelle.bncarte' in k and not any(x.startswith('/BN:/.') for x in k),
                f'{n} : envoyé sous nom provisoire puis renommé (aucun fichier provisoire restant)')
            pg.click('#envoi-sans'); pg.wait_for_timeout(500)
            pg.click('.onglets [data-aller="v-compteur"]'); attendre(pg, "document.querySelectorAll('#l-disque li button').length >= 2", 10)
            chk(pg.locator('#l-disque li', has_text='Parcours (.gpx)').filter(has_text='Aix-la-Chapelle').count() == 1, f'{n} : le parcours apparaît dans « Fichiers sur le compteur »')
            pg.locator('#disque').scroll_into_view_if_needed()
            pg.screenshot(path=f'{out}/{n}01_fichiers_compteur.png', animations='disabled')
            # suppression avec confirmation
            pg.locator('#l-disque li', has_text='Carte (.bncarte)').filter(has_text='Aix-la-Chapelle').locator('button').click(); pg.wait_for_timeout(500)
            chk(pg.is_visible('#conf') and 'Supprimer' in pg.inner_text('#conf-titre'), f'{n} : confirmation avant de supprimer')
            pg.screenshot(path=f'{out}/{n}02_supprimer_confirmation.png', animations='disabled')
            pg.click('#conf-oui'); pg.wait_for_timeout(800)
            chk('/BN:/Valenciennes_a_Aix-la-Chapelle.bncarte' not in disque(pg) and pg.locator('#l-disque li', has_text='bncarte').count() == 0, f'{n} : carte supprimée du compteur')
            csp += pg.evaluate('window.__csp || []'); err += pg.err; c.close()

        # 2. place insuffisante : rien n'est envoyé
        c = ctx(390, 844); pg = page(c); connecter(pg)
        pg.evaluate("globalThis.__disqueDemo.set('/BN:/gros.bncarte', new Uint8Array(3000 * 1024))")
        parcours(pg); pg.locator('#l-mes li', has_text='Aix-la-Chapelle').locator('button:has-text("Envoyer")').click()
        attendre(pg, "document.getElementById('envoi-msg').textContent.includes('Place insuffisante')", 60)
        chk('Place insuffisante' in pg.inner_text('#envoi-msg') and '/BN:/Valenciennes_a_Aix-la-Chapelle.gpx' not in disque(pg) and pg.inner_text('#envoi-sans') == 'Voir les fichiers',
            f"place insuffisante : rien envoyé, « {pg.inner_text('#envoi-msg')[:90]}… »")
        pg.screenshot(path=f'{out}/p03_place_insuffisante.png', animations='disabled')
        pg.click('#envoi-sans'); pg.wait_for_timeout(600)
        chk(pg.evaluate("document.getElementById('v-compteur').classList.contains('active')"), '« Voir les fichiers » mène à l\'onglet Compteur')
        err += pg.err; c.close()

        # 3. annulation : le fichier provisoire est retiré, le vrai n'a pas changé
        c = ctx(390, 844); pg = page(c); connecter(pg); parcours(pg)
        pg.locator('#l-mes li', has_text='Aix-la-Chapelle').locator('button:has-text("Envoyer")').click()
        attendre(pg, "document.querySelector('[data-e=gpx]').dataset.etat === 'cours'", 60); pg.wait_for_timeout(300)
        pg.click('#envoi-fin'); pg.wait_for_timeout(1500)
        k = disque(pg)
        chk(not any(x.startswith('/BN:/.') for x in k) and '/BN:/Valenciennes_a_Aix-la-Chapelle.gpx' not in k and 'n\'ont pas changé' in pg.inner_text('#envoi-msg'),
            f"annulation : fichier provisoire retiré, « {pg.inner_text('#envoi-msg')} »")
        err += pg.err; c.close()

        # 4. sortie supprimée depuis l'onglet Sorties
        c = ctx(390, 844); pg = page(c); connecter(pg)
        pg.click('.onglets [data-aller="v-sorties"]'); attendre(pg, "document.querySelectorAll('#l-sorties button.suppr').length >= 2", 15)
        pg.screenshot(path=f'{out}/p04_sorties_supprimer.png', animations='disabled')
        pg.locator('#l-sorties li', has_text='2026-11-22_09h12').locator('button.suppr').click(); pg.wait_for_timeout(400); pg.click('#conf-oui'); pg.wait_for_timeout(800)
        ix = pg.evaluate("new TextDecoder().decode(globalThis.__disqueDemo.get('/BN:/SORTIES/index.txt'))")
        chk('2026-11-22_09h12' not in ix and pg.locator('#l-sorties li', has_text='2026-11-22_09h12').count() == 0, 'sortie supprimée du compteur et de son index')
        err += pg.err; c.close()

        # 5. très long parcours : tracé simplifié sous la limite du compteur
        c = ctx(390, 844); pg = page(c); connecter(pg); parcours(pg)
        pg.set_input_files('#f-parcours', LONG); pg.wait_for_timeout(2500)
        pg.locator('#l-mes li', has_text='Brevet 600').locator('button:has-text("Envoyer")').click()
        attendre(pg, "/sur le compteur|interrompu|pas pu/.test(document.getElementById('envoi-msg').textContent)", 180)
        if pg.is_visible('#envoi-sans') and pg.inner_text('#envoi-sans') == 'Envoyer sans carte':
            pg.click('#envoi-sans'); attendre(pg, "/sur le compteur|interrompu/.test(document.getElementById('envoi-msg').textContent)", 120)
        g = pg.inner_text('[data-e=gpx] small')
        n_pts = pg.evaluate("(() => { const d = globalThis.__disqueDemo; const k = [...d.keys()].find(k => /Brevet/.test(k) && k.endsWith('.gpx')); return k ? (new TextDecoder().decode(d.get(k)).match(/<trkpt/g) || []).length : -1; })()")
        chk('simplifié' in g and 0 < n_pts <= 6000, f"tracé simplifié : « {g} » ; {n_pts} points reçus par le compteur")
        pg.screenshot(path=f'{out}/p05_trace_simplifie.png', animations='disabled')
        err += pg.err; c.close()

        # 6. logo et crédits Maptoolkit visibles (Tracer et carte de Parcours), portrait et paysage
        for (w, h, n) in ((390, 844, 'p'), (844, 390, 'l')):
            c = ctx(w, h); pg = page(c); parcours(pg); pg.wait_for_timeout(4000)
            herologo = pg.evaluate("(() => { const i = document.querySelector('#planif-fond .maptoolkit-logo-control img'); if (!i) return 0; const r = i.getBoundingClientRect(); return r.height; })()")
            heroatt = pg.evaluate("(() => { const a = document.querySelector('#planif-fond .maplibregl-ctrl-attrib'); return a && !a.classList.contains('maplibregl-compact') && a.offsetParent !== null ? a.innerText : ''; })()")
            chk(herologo >= 24 and 'Maptoolkit' in heroatt, f'{n} : carte de Parcours : logo {herologo:.0f} px, crédits « {heroatt.strip()[:40]} »')
            pg.screenshot(path=f'{out}/{n}06_parcours_logo.png', animations='disabled')
            pg.locator('.lien-parcours', has_text='Aix').first.click(); pg.wait_for_timeout(4500)
            r = pg.evaluate("""(() => { const i = document.querySelector('#t-carte .maptoolkit-logo-control img'), a = document.querySelector('#t-carte .maplibregl-ctrl-attrib'), f = document.getElementById('t-fiche').getBoundingClientRect();
              if (!i || !a) return null; const ri = i.getBoundingClientRect(), ra = a.getBoundingClientRect();
              const sous = (r) => !(r.right <= f.left || r.left >= f.right || r.bottom <= f.top || r.top >= f.bottom);
              return { h: ri.height, logoCache: sous(ri), attCache: sous(ra), texte: a.innerText }; })()""")
            chk(r and r['h'] >= 24 and not r['logoCache'] and not r['attCache'] and 'Maptoolkit' in r['texte'],
                f"{n} : Tracer : logo {r and r['h']:.0f} px, logo caché par la fiche : {r and r['logoCache']}, crédits cachés : {r and r['attCache']}")
            pg.screenshot(path=f'{out}/{n}07_tracer_logo.png', animations='disabled')
            csp += pg.evaluate('window.__csp || []'); err += pg.err; c.close()

        # 7. appli iPhone (Capacitor) : Strava renvoyé vers Bluefy
        c = ctx(390, 844, "window.Capacitor = { isNativePlatform: () => true };"); pg = page(c)
        pg.click('.onglets [data-aller="v-reglages"]'); pg.click('#d-strava summary'); pg.wait_for_timeout(400)
        chk(pg.is_visible('#strava-natif') and pg.is_disabled('#b-strava') and pg.inner_text('#etat-strava') == 'Dans Bluefy', 'appli iPhone : Strava renvoyé vers Bluefy, connexion désactivée')
        pg.screenshot(path=f'{out}/p08_strava_iphone.png', animations='disabled')
        err += pg.err; c.close()

        chk(not csp, 'aucun blocage par la politique de sécurité' + (': ' + '; '.join(sorted(set(csp))[:6]) if csp else ''))
        chk(not err, 'aucune erreur JavaScript' + (': ' + '; '.join(err[:3]) if err else ''))
        b.close()
finally:
    srv.terminate()
print(f'{ok} OK, {ko} échec(s)')
