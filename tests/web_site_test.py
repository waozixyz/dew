#!/usr/bin/env python3
"""Drive the standalone PWA shell: invite routing, hints and page assets."""
import argparse
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import shutil
import tempfile
import threading
from urllib.parse import urlsplit

from browser import Browser


def prepare_site(source):
    """Serve the real site files plus a stub module so the page never reloads."""
    work = Path(tempfile.mkdtemp(prefix='dew-site-'))
    for path in source.iterdir():
        if path.is_file():
            shutil.copyfile(path, work / path.name)
    (work / 'index.js').write_text('// Site shell fixture: the checked app is not part of this build.\nexport {}\n')
    return work


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, site, **kwargs):
        self.site = site
        super().__init__(*args, directory=str(site), **kwargs)

    def log_message(self, *unused):
        pass

    def do_GET(self):
        path = urlsplit(self.path).path.rstrip('/')
        if path in {'', '/invite', '/referrals'} or path.startswith('/invite/'):
            page = (self.site / 'index.html').read_bytes()
            self.send_response(200)
            self.send_header('Content-Type', 'text/html; charset=utf-8')
            self.send_header('Content-Length', str(len(page)))
            self.end_headers()
            self.wfile.write(page)
        else:
            super().do_GET()


@contextmanager
def local_site(site):
    server = ThreadingHTTPServer(('127.0.0.1', 0), partial(Handler, site=site.resolve()))
    worker = threading.Thread(target=server.serve_forever)
    worker.start()
    try:
        yield f'http://127.0.0.1:{server.server_port}'
    finally:
        server.shutdown()
        server.server_close()
        worker.join()


def landing(browser, origin):
    browser.navigate(origin + '/invite/TEST_CODE?app=shovey&lang=de')
    assert browser.evaluate('DewReferral.code') == 'TEST_CODE'
    assert browser.evaluate('DewReferral.requested') is True
    assert 'sofort 20 Dew' in browser.text('#referral-gift')
    assert browser.evaluate('document.querySelector("#referral-landing").lang') == 'de'
    assert browser.text('#referral-open') == 'Anmelden / Einladung annehmen'
    browser.navigate(origin + '/?lang=es')
    assert browser.evaluate('DewReferral.code') == 'TEST_CODE'
    assert browser.evaluate('DewReferral.sourceApp') == 'shovey'
    assert browser.text('#referral-title') == 'Tu invitación de Dew'
    browser.navigate(origin + '/?ref=%3Cscript%3E&lang=en')
    assert browser.evaluate('DewReferral.code') == '', 'invalid link retained an older code'
    assert 'manually' in browser.text('#referral-manual')
    for platform in ['gplay', 'apple', 'amazon', 'unrecognized']:
        browser.navigate(origin + '/invite/STORE_CODE?platform=' + platform)
        assert browser.evaluate('DewReferral.fundingAllowed') is False
        assert browser.text('#referral-code') == 'STORE_CODE'
        assert 'payment options' in browser.text('#referral-gift')
        assert browser.text('#referral-open') == 'My referrals'
    browser.navigate(origin + '/')
    assert browser.evaluate('DewReferral.fundingAllowed') is False
    browser.navigate(origin + '/invite/DIRECT_CODE?platform=fdroid&lang=fr')
    assert browser.evaluate('DewReferral.fundingAllowed') is True
    assert browser.evaluate('document.querySelector("#referral-landing").lang') == 'en'
    browser.press('#referral-forget')
    browser.wait(lambda: browser.evaluate('location.search') == '?lang=en', 10, 'dismiss invitation')
    browser.wait(
        lambda: browser.evaluate(
            'typeof DewReferral === "undefined" ? null : DewReferral.code') == '',
        10, 'invite forgotten on the reloaded page')
    browser.inject("Storage.prototype.getItem = Storage.prototype.setItem = function () {throw Error('disabled')};")
    browser.navigate(origin + '/?ref=MANUAL_CODE&view=referrals')
    assert browser.text('#referral-code') == 'MANUAL_CODE'
    assert browser.evaluate('DewReferral.requested') is True
    print('Local browser tests: invite routing, persistent platform hint, EN/DE/ES and storage denial')


def assets(browser, origin):
    manifest = browser.evaluate("fetch('/manifest.webmanifest').then(response => response.json())", True)
    assert manifest['start_url'] == '/' and manifest['display'] == 'standalone'
    assert all(browser.evaluate(f'fetch({json.dumps("/" + icon["src"])}).then(res => res.ok)', True)
               for icon in manifest['icons'])
    assert browser.evaluate("fetch('/og.jpg').then(res => res.ok)", True)
    redirects = (Path(__file__).resolve().parents[1] / 'site/_redirects').read_text()
    assert '/invite/*' in redirects and '/index.html' in redirects
    print('Local browser tests: PWA manifest, icons, social image and referral rewrites')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('site', nargs='?', default=str(Path(__file__).resolve().parents[1] / 'site'))
    args = parser.parse_args()
    work = prepare_site(Path(args.site))
    try:
        with local_site(work) as origin, Browser() as browser:
            landing(browser, origin)
            assets(browser, origin)
    finally:
        shutil.rmtree(work, ignore_errors=True)


if __name__ == '__main__':
    main()
