import os
# Essais de Compagnon 0.6.0 : carte du compteur fabriquée sur le téléphone. Overpass est
# simulé par le banc (réponses = vrais tronçons OSM t001, t002 de test/host/data/carte).
import subprocess, time, sys, json
from playwright.sync_api import sync_playwright
DONNEES = os.environ.get('BIKENAV_DONNEES', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'donnees'))   # réponses Overpass simulées, GPX d'essai
www, out = sys.argv[1], sys.argv[2]
GPX = os.path.join(DONNEES, 'extrait.gpx')
BRUTS = [json.load(open(fos.path.join(DONNEES, 'o00{k}.json'))) for k in (1, 2)]   # format Overpass réel (géométrie {lat, lon})
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8778', '-d', www], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
U = 'http://127.0.0.1:8778/index.html?demo'
ok = ko = 0; mes = {}
def chk(c, m):
    global ok, ko
    print(('OK    ' if c else 'ÉCHEC ') + m, flush=True); ok += bool(c); ko += (not c)
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        err = []
        def page(w, h, scheme='light', overpass='ok'):
            c = b.new_context(bypass_csp=True, viewport={'width': w, 'height': h}, device_scale_factor=2, color_scheme=scheme)
            n = {'k': 0}
            def rep(route):
                if overpass == 'panne': return route.abort()
                body = json.dumps({'elements': BRUTS[min(n['k'], 1)]}); n['k'] += 1
                time.sleep(0.4); route.fulfill(status=200, content_type='application/json', body=body)
            c.route('**/api/interpreter', rep)
            pg = c.new_page(); pg.on('pageerror', lambda e: err.append(str(e)))
            pg.on('console', lambda m: m.type == 'error' and 'Failed to load resource' not in m.text and err.append(m.text))
            pg.goto(U); return c, pg, n
        def preparer(pg):
            pg.click('#b-cnx'); pg.wait_for_selector('body[data-etat="connecte"]', timeout=20000)
            pg.click('.onglets [data-aller="v-parcours"]'); pg.set_input_files('#f-parcours', [GPX]); pg.wait_for_timeout(1500)
        c, pg, n = page(390, 844)
        preparer(pg)
        pg.locator('#l-mes li button:has-text("Envoyer")').first.click()
        pg.wait_for_selector('#envoi:not([hidden])'); pg.wait_for_timeout(300)
        pg.wait_for_function("document.querySelector('[data-e=carte]').dataset.etat !== 'attente'", timeout=10000)
        pg.screenshot(path=f'{out}/p01_envoi_carte.png', animations='disabled')
        pg.wait_for_function("document.getElementById('envoi-msg').textContent.includes('sur le compteur')", timeout=180000)
        mes['carte'] = pg.inner_text('[data-e=carte] small'); mes['gpx'] = pg.inner_text('[data-e=gpx] small'); mes['bncarte'] = pg.inner_text('[data-e=bncarte] small')
        chk('Parcours et carte' in pg.inner_text('#envoi-msg'), 'envoi complet : parcours et carte sur le compteur (démo)')
        chk(n['k'] == 2, f'Overpass interrogé {n["k"]} fois (2 tronçons attendus)')
        pg.screenshot(path=f'{out}/p02_envoi_fini.png', animations='disabled')
        h = pg.evaluate("""new Promise(ok=>{const r=indexedDB.open('bikenav',1);r.onsuccess=()=>{const q=r.result.transaction('cartes').objectStore('cartes').getAll();q.onsuccess=async()=>{const o=q.result[0];const d=await crypto.subtle.digest('SHA-256',o);ok([o.length,[...new Uint8Array(d)].map(x=>x.toString(16).padStart(2,'0')).join('')])}}})""")
        ref = open(os.path.join(DONNEES, 'ref.sha')).read().strip()
        chk(h[1] == ref, f'carte construite sur le téléphone identique à l\'outil du Mac ({h[0]} o, empreinte SHA-256 égale)')
        pg.click('#envoi-sans'); pg.wait_for_timeout(400)
        chk('sur le compteur' in pg.inner_text('#l-mes'), 'Mes parcours : « sur le compteur »')
        # nouvel envoi : carte gardée sur le téléphone
        pg.locator('#l-mes li button:has-text("Envoyer")').first.click()
        pg.wait_for_function("document.getElementById('envoi-msg').textContent.includes('sur le compteur')", timeout=120000)
        chk('Déjà prête' in pg.inner_text('[data-e=carte] small') and n['k'] == 2, 'nouvel envoi : carte reprise du téléphone, sans réseau')
        pg.click('#envoi-sans'); c.close()
        # panne d'Overpass : envoi sans carte proposé
        c, pg, n = page(390, 844, overpass='panne')
        preparer(pg)
        pg.locator('#l-mes li button:has-text("Envoyer")').first.click()
        pg.wait_for_selector('#envoi-sans:not([hidden])', timeout=180000); pg.wait_for_timeout(300)
        chk('guider' in pg.inner_text('#envoi-msg'), 'panne : explication + « Envoyer sans carte »')
        pg.screenshot(path=f'{out}/p03_envoi_panne.png', animations='disabled')
        pg.click('#envoi-sans'); pg.wait_for_function("document.getElementById('envoi-msg').textContent.includes('sans carte')", timeout=60000)
        chk('sans carte' in pg.inner_text('#envoi-msg') and pg.evaluate("document.querySelector('[data-e=gpx]').dataset.etat") == 'fait' and pg.evaluate("document.querySelector('[data-e=bncarte]').dataset.etat") == 'saute', 'envoi sans carte : parcours seul envoyé, étape carte sautée')
        pg.screenshot(path=f'{out}/p04_envoi_sans_carte.png', animations='disabled'); c.close()
        # sombre + paysage
        c, pg, n = page(390, 844, 'dark'); preparer(pg)
        pg.locator('#l-mes li button:has-text("Envoyer")').first.click()
        pg.wait_for_function("document.getElementById('envoi-msg').textContent.includes('sur le compteur')", timeout=180000)
        pg.screenshot(path=f'{out}/p05_sombre.png', animations='disabled'); c.close()
        c, pg, n = page(844, 390); preparer(pg)
        pg.locator('#l-mes li button:has-text("Envoyer")').first.click()
        pg.wait_for_function("document.getElementById('envoi-msg').textContent.includes('sur le compteur')", timeout=180000)
        pg.screenshot(path=f'{out}/l01_envoi.png', animations='disabled')
        chk(pg.evaluate("(()=>{const r=document.querySelector('.envoi-carte').getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight})()"), 'paysage : fenêtre d\'envoi entière à l\'écran')
        c.close()
        chk(not err, 'aucune erreur JavaScript' + (': ' + '; '.join(err[:3]) if err else ''))
        b.close()
finally:
    srv.terminate()
print('MESURES', json.dumps(mes, ensure_ascii=False))
print(f'{ok} OK, {ko} échec(s)')
