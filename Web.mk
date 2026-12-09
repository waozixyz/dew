# Run from the Tao checkout root. Included by apps/waozi/dew/Makefile.
DEW := apps/waozi/dew

.PHONY: web web-fixture web-service web-test

# The installed PWA. The web provider resolves through the app-owned
# host/dew-host descriptor on ZIRAN_SERVICE_PATH, which this Makefile sets.
web:
	mkdir -p $(DEW)/build
	./ziran build $(DEW)/app.tsx --target web -o $(DEW)/build/web
	python3 $(DEW)/web/assemble.py $(DEW)/build/web

web-fixture:
	mkdir -p $(DEW)/build
	./ziran build $(DEW)/tests/fixture_app.tsx --target web -o $(DEW)/build/web-fixture

# The browser installed-application provider: the app-owned same-origin
# bridge of the shared Dew installation. One fully self-contained ESM
# module bundles the real web provider; the store digest-verifies it and
# imports it as trusted app-owned same-origin code, forwarding exactly the
# dew-host binding to it.
web-service:
	mkdir -p $(DEW)/build
	./ziran build $(DEW)/endpoint.ts -o $(DEW)/build/dew-service.zx
	node_modules/.bin/esbuild $(DEW)/host/dew-host/web.ts \
		--bundle --format=esm --platform=browser --target=es2022 \
		--outfile=$(DEW)/build/dew-service.js
	python3 $(DEW)/web/install_record.py $(DEW)/build

web-test: web-fixture
	PYTHONDONTWRITEBYTECODE=1 python3 $(DEW)/tests/web_app_test.py $(DEW)/build/web-fixture
	PYTHONDONTWRITEBYTECODE=1 python3 $(DEW)/tests/web_site_test.py
