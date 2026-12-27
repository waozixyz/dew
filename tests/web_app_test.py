#!/usr/bin/env python3
"""Drive the shared Dew screens in a real browser through the fixture build."""
import argparse
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import sys
import threading

from browser import Browser

# Mirrors tests/fixture_host.ts, the canned host compiled into the fixture app.
FIXTURE_ADDRESS = "4" + "A" * 94
FIXTURE_UNITS_TEXT = "12.345678"


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, site, **kwargs):
        self.site = site
        super().__init__(*args, directory=str(site), **kwargs)

    def log_message(self, *unused):
        pass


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


def press_button(browser, label):
    clicked = browser.evaluate(
        '(() => { const button = [...document.querySelectorAll(".dew button")]'
        '.find(node => node.textContent === ' + json.dumps(label) + ');'
        ' if (!button) return false; button.click(); return true; })()')
    assert clicked, f'no {label} button is rendered'


def wait_text(browser, needle, label):
    browser.wait(lambda: needle in (browser.evaluate('document.querySelector(".dew").textContent') or ''),
                 20, label)


def payments(browser, origin, shot):
    browser.navigate(origin + '/')
    browser.wait(lambda: browser.evaluate('!!document.querySelector(".dew")'), 30, 'mounted Dew app')
    wait_text(browser, 'Fixture profile', 'signed-in profile name')
    wait_text(browser, FIXTURE_UNITS_TEXT + ' Dew', 'balance in integer millionths')
    wait_text(browser, '500 Dew = 0.1 XMR', 'rate pricing for the default pack')
    wait_text(browser, 'about $60.00', 'dollar estimate from the node quote')
    wait_text(browser, FIXTURE_ADDRESS, 'personal Monero address')
    wait_text(browser, 'after 12 confirmations, about 24 minutes', 'node confirmation requirement')
    wait_text(browser, '2026-12-08', 'deposit day')
    wait_text(browser, '3 of 12 confirmations', 'deposit confirmation progress')
    press_button(browser, 'Copy address')
    wait_text(browser, 'Copied', 'copy feedback')
    browser.fill('#dew-amount', '30')
    wait_text(browser, '30 Dew = 0.006 XMR', 'typed amount uses the same quote')
    wait_text(browser, 'at least 100 Dew', 'other-coin floor copy')
    assert 'Buy 30 Dew with another coin' not in browser.evaluate('document.querySelector(".dew").textContent'), \
        'below-floor amounts hide the other-coin handoff'
    press_button(browser, '1000 Dew')
    wait_text(browser, '1000 Dew = 0.2 XMR', 'pack button reprices')
    wait_text(browser, 'Buy 1000 Dew with another coin', 'other-coin handoff above the floor')
    wait_text(browser, 'Pay $120.00 with PayPal', 'PayPal price of the chosen pack')
    wait_text(browser, '2026-12-09 $24.00 · 200 Dew added', 'settled PayPal payment')
    browser.fill('#dew-amount', '99')
    wait_text(browser, '100 to 5000 Dew.', 'PayPal range below its minimum')
    press_button(browser, '5000 Dew')
    wait_text(browser, 'Pay $600.00 with PayPal', 'PayPal price of the largest pack')
    press_button(browser, 'Pay $600.00 with PayPal')
    browser.wait(lambda: 'the most PayPal takes' in browser.evaluate('document.body.textContent'),
                 20, 'PayPal limit message')
    if shot:
        browser.screenshot(shot)
        print(f'fixture screenshot saved to {shot}')
    print('Local browser tests: balance, rate, address, confirmations, deposits, floors, handoff and PayPal')


def referrals(browser, origin):
    press_button(browser, 'My referrals · accept an invitation')
    browser.wait(lambda: browser.evaluate('!!document.querySelector("#dew-invite-code")'), 15, 'referrals screen')
    wait_text(browser, 'FIXTURE_CODE', 'own invitation code from the referrals service')
    wait_text(browser, 'Fixture friend', 'accepted list entry')
    wait_text(browser, '1 accepted invitations', 'accepted count')
    wait_text(browser, '25 Dew earned', 'earned total from the node')
    browser.fill('#dew-invite-code', 'TEST_CODE')
    press_button(browser, 'Review invitation')
    wait_text(browser, 'Invitation code · TEST_CODE', 'explicit review shows the normalized code')
    press_button(browser, 'More referrals')
    wait_text(browser, 'Fixture second', 'cursor pagination through the referrals service')
    press_button(browser, 'Accept invitation')
    wait_text(browser, 'Received a welcome gift of 20 Dew', 'server receipt credits the gift')
    print('Local browser tests: referral review, explicit acceptance and receipt-only welcome gift')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('site', nargs='?', default=str(Path(__file__).resolve().parents[1] / 'build/web-fixture'))
    parser.add_argument('--screenshot', nargs='?', default='/var/tmp/dew-web-fixture.png')
    args = parser.parse_args()
    site = Path(args.site).resolve()
    if not (site / 'index.js').is_file():
        sys.exit(f'missing {site / "index.js"}: run make -f ../../waozi/dew/Makefile web-fixture first')
    with local_site(site) as origin, Browser() as browser:
        payments(browser, origin, args.screenshot)
        referrals(browser, origin)


if __name__ == '__main__':
    main()
