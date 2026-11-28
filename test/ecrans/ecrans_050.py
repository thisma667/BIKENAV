import os
# Essais et captures de Compagnon 0.5.0 : page Parcours + écran Tracer (réseau réel : OpenFreeMap,
# Maptoolkit, BRouter, Photon ; compteur fictif ?demo pour l'envoi).
import subprocess, time, sys, json
from playwright.sync_api import sync_playwright
DONNEES = os.environ.get('BIKENAV_DONNEES', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'donnees'))   # réponses Overpass simulées, GPX d'essai
www, out, gpx = sys.argv[1], sys.argv[2], sys.argv[3]
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8773', '-d', www], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1)
PTS = '3.7603,50.1347;3.9278,50.1236;4.0250,50.1680;3.7603,50.1347'
U = 'http://127.0.0.1:8773/index.html'
ok = ko = 0
mesures = {}
DERNIER = ['début']
def chk(c, m):
    global ok, ko
    print(('OK    ' if c else 'ÉCHEC ') + m, flush=True); ok += bool(c); ko += (not c); DERNIER[0] = m
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        err = []
        def ctx(w, h, scheme='light'):
            c = b.new_context(bypass_csp=True, viewport={'width': w, 'height': h}, device_scale_factor=2, color_scheme=scheme, geolocation={'latitude': 50.1236, 'longitude': 3.9278}, permissions=['geolocation'])
            c.route('**/api/interpreter', lambda r: r.fulfill(status=200, content_type='application/json', body=json.dumps({'elements': json.load(open(os.path.join(DONNEES, 'o001.json')))})))   # Overpass simulé
            return c
        def page(c, q=''):
            pg = c.new_page()
            pg.on('pageerror', lambda e: err.append(str(e) + ' [après : ' + DERNIER[0] + ']'))
            pg.on('console', lambda m: m.type == 'error' and 'favicon' not in str((m.location or {}).get('url')) and 'Failed to load resource' not in m.text and err.append('console: ' + m.text))
            pg.goto(U + q); return pg
        def calcule(pg, avant='—'):
            pg.wait_for_function(f"(()=>{{const t=document.getElementById('t-dist').textContent;return t.includes('km')&&t!=={json.dumps(avant)}}})()", timeout=60000)
            pg.wait_for_timeout(2500)
        def cap(pg, nom, **k): pg.screenshot(path=f'{out}/{nom}.png', animations='disabled', **k)

        c = ctx(390, 844); pg = page(c, '?demo')
        pg.click('.onglets [data-aller="v-parcours"]'); pg.wait_for_timeout(500)
        pg.wait_for_function("document.getElementById('l-mes').innerText.includes('Londres')", timeout=30000)
        chk('Valenciennes' in pg.inner_text('#planif-nom'), 'Parcours : parcours du projet (Aix, Londres) présents dès le premier lancement')
        cap(pg, 'p01_parcours_vide')
        # tracer : boucle Avesnois
        pg.goto(U + '?demo&tracer&pts=' + PTS); calcule(pg)
        d = pg.inner_text('#t-dist'); mesures['route'] = (d, pg.inner_text('#t-dplus'), pg.inner_text('#t-duree'))
        chk(pg.locator('.repere').count() == 3, 'tracé : 3 repères (départ ↺ + 2 étapes)')
        try:
            pg.wait_for_function("document.getElementById('t-nom').value.startsWith('Boucle depuis')", timeout=20000)
            mesures['nom'] = pg.input_value('#t-nom')
            chk(mesures['nom'].startswith('Boucle depuis'), f"nom proposé d'après les lieux : « {mesures['nom']} »")
        except Exception:
            mesures['nom'] = ''; print('MESURE Photon injoignable depuis le banc : noms d\'étapes non vérifiés ici')
            chk('Point sur la carte' in pg.inner_text('#t-etapes'), 'sans géocodage : étapes nommées « Point sur la carte », rien ne bloque')
        cap(pg, 'p02_tracer')
        pg.click('#t-poignee'); pg.wait_for_timeout(600)
        chk(pg.locator('#t-surf-l li').count() >= 2 and pg.locator('#t-voie-l li').count() >= 2, 'détail : revêtements et types de voie listés')
        mesures['surf'] = pg.inner_text('#t-surf-l').replace('\n', ' | '); mesures['voie'] = pg.inner_text('#t-voie-l').replace('\n', ' | ')
        chk(pg.locator('#t-alt polygon').count() >= 2, 'profil coloré par la pente')
        som = pg.evaluate("[...document.querySelectorAll('#t-surf-l b')].reduce((s,b)=>s+parseFloat(b.textContent.replace(',','.')),0)")
        chk(abs(som - float(d.split()[0].replace(',', '.'))) <= 0.25, f'somme des revêtements ({som:.1f} km) = distance BRouter ({d})')
        cap(pg, 'p03_detail')
        pg.evaluate("document.getElementById('t-fiche').scrollTo(0, 99999)"); pg.wait_for_timeout(300)
        cap(pg, 'p04_detail_bas')
        pg.evaluate("document.getElementById('t-fiche').scrollTo(0, 0)"); pg.click('#t-poignee'); pg.wait_for_timeout(400)
        # sport gravel
        pg.click('.t-sports [data-sport="gravel"]'); calcule(pg, d)
        mesures['gravel'] = (pg.inner_text('#t-dist'), pg.inner_text('#t-dplus'), pg.inner_text('#t-duree'))
        chk(True if mesures['gravel'][0] != d else False, 'type Gravel : nouveau calcul')
        cap(pg, 'p05_gravel')
        for sp in ('vtt', 'velo'):
            avant = pg.inner_text('#t-dist'); pg.click(f'.t-sports [data-sport="{sp}"]')
            try: calcule(pg, avant)
            except Exception: pg.wait_for_timeout(3000)
            mesures[sp] = (pg.inner_text('#t-dist'), pg.inner_text('#t-dplus'), pg.inner_text('#t-duree'))
        pg.click('.t-sports [data-sport="route"]'); pg.wait_for_timeout(4000)
        # recherche d'adresse
        pg.fill('#t-q', 'Fourmies')
        try:
            pg.wait_for_selector('#t-res li[data-i]', timeout=20000); pg.wait_for_timeout(400)
            chk('Fourmies' in pg.inner_text('#t-res'), 'recherche : Photon propose « Fourmies »')
        except Exception:
            pg.wait_for_selector('#t-res li', timeout=20000)
            chk('indisponible' in pg.inner_text('#t-res'), 'recherche sans Photon : message « Recherche indisponible »')
        cap(pg, 'p06_recherche')
        pg.keyboard.press('Escape')
        # fonds de carte
        pg.click('#t-fond'); pg.wait_for_timeout(300); cap(pg, 'p07_fonds')
        pg.click('.t-fonds [data-fond="maptoolkit"]'); pg.wait_for_timeout(5000)
        chk(pg.evaluate("localStorage.getItem('bikenav.fond')") == 'maptoolkit', 'fond Maptoolkit choisi et retenu')
        cap(pg, 'p08_maptoolkit')
        pg.click('#t-fond'); pg.click('.t-fonds [data-fond="openfreemap"]'); pg.wait_for_timeout(4000)
        chk(pg.locator('.repere').count() == 3, 'changement de fond : tracé et repères conservés')
        # enregistrer + retour
        pg.click('#t-enreg'); pg.wait_for_timeout(500); nom_garde = pg.input_value('#t-nom')
        chk(pg.evaluate("JSON.parse(localStorage.getItem('bikenav.parcours')).filter(p=>p.source==='trace').length") == 1, 'enregistrer : parcours gardé sur le téléphone')
        pg.click('#t-retour'); pg.wait_for_timeout(700)
        chk(nom_garde and nom_garde in pg.inner_text('#planif-nom'), f'retour : carte héros = parcours enregistré (« {nom_garde} »)')
        # import GPX
        pg.set_input_files('#f-parcours', [gpx]); pg.wait_for_timeout(800)
        chk(pg.locator('#l-mes li').count() == 4, 'import GPX : ajouté à « Mes parcours » (avec Aix et Londres)')
        # envoi sans compteur
        pg.locator('#l-mes li button:has-text("Envoyer")').first.click(); pg.wait_for_timeout(500)
        chk('Connecte' in pg.inner_text('#toast'), 'envoi sans compteur : message clair')
        # connexion démo puis envoi
        pg.click('.onglets [data-aller="v-compteur"]'); pg.click('#b-cnx'); pg.wait_for_selector('body[data-etat="connecte"]', timeout=20000)
        pg.click('.onglets [data-aller="v-parcours"]'); pg.wait_for_timeout(400)
        n = pg.locator('#l-mes li').count()
        pg.locator('#l-mes li').nth(n - 1).locator('button:has-text("Envoyer")').click()
        pg.wait_for_function("document.getElementById('envoi-msg').textContent.includes('sur le compteur')", timeout=180000); pg.click('#envoi-sans'); pg.wait_for_timeout(400)
        pg.wait_for_function("document.getElementById('l-mes').innerText.includes('sur le compteur')", timeout=60000); pg.wait_for_timeout(1500)
        chk('sur le compteur' in pg.inner_text('#l-mes'), 'envoi au compteur (démo) : marqué « sur le compteur »')
        cap(pg, 'p09_parcours', full_page=True)
        # ouvrir le GPX importé
        pg.locator('#l-mes li', has_text='GPX · ').locator('.lien-parcours').click(); pg.wait_for_timeout(3500)
        chk(pg.evaluate("document.getElementById('tracer').classList.contains('gpx')") and pg.inner_text('#t-dplus') == '—' and 'GPX' in pg.inner_text('#t-aide'), 'GPX importé : distance du GPX, D+ non recalculé (à saisir)')
        cap(pg, 'p10_gpx')
        pg.click('#t-retour'); pg.wait_for_timeout(500)
        # cibles tactiles dans le Tracer
        pg.goto(U + '?demo&tracer&pts=' + PTS); calcule(pg); pg.click('#t-poignee'); pg.wait_for_timeout(400)
        small = pg.evaluate("""[...document.querySelectorAll('#tracer button,#tracer input')].filter(e=>e.offsetParent&&e.type!=='checkbox'&&!e.closest('.maplibregl-ctrl')).map(e=>{const r=e.getBoundingClientRect();return [e.getAttribute('aria-label')||e.textContent.trim().slice(0,16),Math.round(r.width),Math.round(r.height)]}).filter(x=>x[1]<40||x[2]<24)""")
        chk(not small, 'cibles tactiles du Tracer ≥ 40 px' + (f' : {small}' if small else ''))
        over = pg.evaluate("document.documentElement.scrollWidth > innerWidth")
        chk(not over, 'pas de débordement horizontal')
        c.close()
        # position
        c = ctx(390, 844); pg = page(c, '?tracer'); pg.wait_for_timeout(4000)
        pg.click('#t-moi'); pg.wait_for_timeout(3000)
        chk(pg.locator('.repere').count() == 1, 'ma position : départ posé (position simulée à Avesnes)')
        c.close()
        # sombre, SE, paysage
        c = ctx(390, 844, 'dark'); pg = page(c, '?tracer&pts=' + PTS); calcule(pg); cap(pg, 'p11_sombre')
        pg.click('#t-retour'); pg.wait_for_timeout(400); c.close()
        c = ctx(375, 667); pg = page(c, '?tracer&pts=' + PTS); calcule(pg); cap(pg, 'p12_petit')
        chk(pg.evaluate("document.getElementById('t-fiche').getBoundingClientRect().top - document.getElementById('t-carte').getBoundingClientRect().top >= 180"), 'iPhone SE : au moins 180 px de carte visibles'); c.close()
        c = ctx(844, 390); pg = page(c, '?tracer&pts=' + PTS); calcule(pg); cap(pg, 'l01_tracer')
        chk(pg.evaluate("(()=>{const f=document.getElementById('t-fiche').getBoundingClientRect();return f.left>400&&f.width>300})()"), 'paysage : fiche en panneau à droite')
        pg.evaluate("document.getElementById('t-fiche').scrollTo(0, 420)"); pg.wait_for_timeout(300); cap(pg, 'l02_tracer_detail')
        pg.click('#t-enreg'); pg.click('#t-retour'); pg.wait_for_timeout(600); cap(pg, 'l03_parcours'); c.close()
        chk(not err, 'aucune erreur JavaScript' + (' : ' + '; '.join(err[:4]) if err else ''))
        b.close()
finally:
    srv.terminate()
print('MESURES', json.dumps(mesures, ensure_ascii=False))
print(f'{ok} OK, {ko} échec(s)')
