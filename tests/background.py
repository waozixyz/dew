#!/usr/bin/env python3
"""Check that Dew's window never waits for the node, against a slow local one."""
import json
import os
import re
import ssl
import subprocess
import tempfile
import threading
import time
from hashlib import sha256
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SDK = ROOT.parents[1] / 'ziran/ziran'
DELAY = .3
seen = []


class Node(BaseHTTPRequestHandler):
    """An HTTPS proxy that answers as api.waozi.xyz itself."""
    protocol_version = 'HTTP/1.1'
    expired = True

    def do_CONNECT(self):
        assert self.path == 'api.waozi.xyz:443', self.path
        self.send_response(200)
        self.end_headers()
        self.connection = self.server.tls.wrap_socket(self.connection, server_side=True)
        self.rfile = self.connection.makefile('rb')
        self.wfile = self.connection.makefile('wb', buffering=0)

    def answer(self):
        body = self.rfile.read(int(self.headers.get('Content-Length', 0))).decode()
        seen.append((self.command, self.path, body))
        time.sleep(DELAY)
        path = self.path.split('?')[0]
        code, reply = 200, None
        if path == '/api/v1/rates':
            reply = {'rate': 7}
        elif path == '/api/v1/sync/challenge':
            reply = {'nonce': 'ab' * 32}
        elif path == '/api/v1/sync/login':
            reply = {'auth_token': 'token', 'expires_in_seconds': 3600}
        elif Node.expired:
            Node.expired, code, reply = False, 401, {}
        elif path == '/api/v1/storage/plan':
            reply = {'plan': {'balance': 1234567}}
        elif path == '/api/v1/referrals/claim':
            reply = json.loads(body)
        elif path in ('/api/v1/referrals/me', '/api/v1/referrals/accepted'):
            reply = {'path': self.path}
        elif path == '/api/v1/rewards':
            reply = {'units': 5, 'balance': 1234572, 'credited': True}
        data = json.dumps(reply).encode()
        self.send_response(code)
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    do_GET = do_POST = answer

    def log_message(self, *args):
        pass


def account(folder):
    text = subprocess.check_output('openssl genpkey -algorithm ML-DSA-44 | openssl pkey -text -noout',
                                   shell=True, text=True)
    part = {name: re.sub(r'[\s:]', '', value)
            for name, value in re.findall(r'^(priv|pub):\n((?: +.*\n)+)', text, re.M)}
    public = part['pub']
    (folder / 'ziran/dew-host').mkdir(parents=True)
    (folder / 'ziran/dew-host/account.key').write_text(
        'account-key-v1\nalgorithm=ML-DSA-44\n'
        f'public_id={sha256(bytes.fromhex(public)).hexdigest()}\npublic_key={public}\nprivate_key={part["priv"]}\n')


def main():
    with tempfile.TemporaryDirectory(prefix='dew-background-') as temporary:
        folder = Path(temporary)
        image = ROOT / 'build/background'
        subprocess.run([SDK / 'ziran', 'build', 'tests/background.ts', '--target', 'native', '-o', image],
                       cwd=ROOT, check=True)
        subprocess.run(['openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj',
                        '/CN=api.waozi.xyz', '-addext', 'subjectAltName=DNS:api.waozi.xyz', '-keyout',
                        folder / 'key.pem', '-out', folder / 'cert.pem'], check=True, stderr=subprocess.DEVNULL)
        account(folder)
        node = ThreadingHTTPServer(('127.0.0.1', 0), Node)
        node.daemon_threads = True
        node.tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        node.tls.load_cert_chain(folder / 'cert.pem', folder / 'key.pem')
        threading.Thread(target=node.serve_forever, daemon=True).start()
        env = {'PATH': os.environ['PATH'], 'LANG': 'C.UTF-8', 'HOME': temporary, 'XDG_DATA_HOME': temporary,
               'https_proxy': f'http://127.0.0.1:{node.server_port}'}
        # Only this run trusts the local certificate; the provider itself keeps the system's.
        (folder / 'trust.c').write_text('''#define _GNU_SOURCE
#include <dlfcn.h>
#include <stdlib.h>
enum { CAINFO = 10065 };
int curl_easy_setopt(void *, int, ...);
int curl_easy_perform(void *easy) {
  int (*perform)(void *) = (int (*)(void *))dlsym(RTLD_NEXT, "curl_easy_perform");
  curl_easy_setopt(easy, CAINFO, getenv("TEST_CA"));
  return perform(easy);
}
''')
        subprocess.run(['cc', '-shared', '-fPIC', '-o', folder / 'trust.so', folder / 'trust.c'], check=True)
        env.update(LD_PRELOAD=str(folder / 'trust.so'), TEST_CA=str(folder / 'cert.pem'))
        run = subprocess.run([image], env=env, capture_output=True, text=True, timeout=60)
        print(run.stdout + run.stderr, end='')
        assert run.returncode == 0, run.returncode
        out = dict(line.split(' ', 1) for line in run.stdout.splitlines())

    def answer(name):
        return json.loads(out[name])

    assert answer('direct') == {'state': 'done', 'code': 200, 'body': {'rate': 7}}
    assert out['started'] == 'done'
    for name in ('first', 'refresh', 'accept', 'claim'):
        assert out[name] == 'pending', name
    for name in ('rates', 'plan', 'page', 'accepted', 'claimed'):
        assert answer(name)['state'] == 'done' and answer(name)['polls'] > 0, name
    assert answer('plan')['body'] == {'plan': {'balance': 1234567}}
    assert answer('unknown') == {'connected': True, 'units': -1}
    assert answer('known') == {'connected': True, 'units': 1234567}
    assert answer('again') == {'state': 'done', 'code': 409, 'body': {'status': 'busy'}}
    assert answer('page')['body'] == {'summary': {'path': '/api/v1/referrals/me'},
                                      'page': {'path': '/api/v1/referrals/accepted?cursor=next'}}
    assert answer('accepted')['body'] == {'code': 'friend', 'source_app_id': 'breeze', 'request_id':
                                          sha256((out['owner'] + ':friend').encode()).hexdigest()}
    assert answer('kept')['body'] == answer('accepted')['body']
    assert answer('claimed')['body'] == {'status': 'done', 'reward': 'welcome', 'units': 5,
                                         'balance': 1234572, 'credited': True}
    assert answer('refused')['state'] == 'unavailable'
    posts = [path for method, path, _ in seen if method == 'POST' and 'login' not in path]
    assert posts == ['/api/v1/referrals/claim', '/api/v1/rewards'], posts
    assert float(out['slowest']) < DELAY * 1000 / 3, out['slowest']
    print('PASS the window never waits for the node')


if __name__ == '__main__':
    main()
