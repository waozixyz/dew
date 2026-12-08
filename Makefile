# Run from the Tao checkout root: make -f apps/waozi/dew/Makefile test
DEW := apps/waozi/dew
TSC ?= node_modules/.bin/tsc

# The native dew-host provider links libcurl. This machine has no libcurl
# development package, so pkg-config reads the nix store copies of libcurl
# and its transitive metadata when they exist. OpenSSL joins the list so
# libcrypto and the libssl that the nix libcurl records resolve from one
# consistent nix source at link time; the executed binary still uses the
# system libcurl, libssl and libcrypto, which provide every symbol Dew
# references (ML-DSA-44 arrived in OpenSSL 3.5).
space := $(empty) $(empty)
NIX_CURL_DEPS := openssl curl libidn2 libpsl libssh2 nghttp2 ngtcp2 nghttp3
CURL_PKGCONFIG := $(foreach dep,$(NIX_CURL_DEPS),$(firstword $(sort $(wildcard /nix/store/*-$(dep)-*-dev/lib/pkgconfig))))
ifneq ($(strip $(CURL_PKGCONFIG)),)
export PKG_CONFIG_PATH := $(subst $(space),:,$(strip $(CURL_PKGCONFIG))):$(PKG_CONFIG_PATH)
endif

# Host providers for this application resolve through the explicit service
# path only; descriptor-less bindings keep resolving through the shared
# installed-application registry.
export ZIRAN_SERVICE_PATH := $(realpath $(DEW)/host)

.PHONY: check build fixture native native-run app-native cli android-provider test

check:
	$(TSC) -p $(DEW)/tsconfig.json
	./ziran check $(DEW)/app.tsx
	./ziran check $(DEW)/cli.tsx
	./ziran check $(DEW)/tests/fixture_app.tsx
	./ziran check $(DEW)/consumer.ts

build: check
	mkdir -p $(DEW)/build
	./ziran build $(DEW)/app.tsx -o $(DEW)/build/dew.zx

fixture:
	mkdir -p $(DEW)/build
	node_modules/.bin/esbuild $(DEW)/tests/behavior.ts --bundle --platform=node --outfile=$(DEW)/build/behavior.cjs
	node $(DEW)/build/behavior.cjs

native:
	mkdir -p $(DEW)/build/native-fixture
	./ziran build $(DEW)/tests/fixture_app.tsx --target native -o $(DEW)/build/native-fixture/dew-fixture

native-run: native
	python3 $(DEW)/tests/native_run.py

# The installed application image with its real dew-host provider linked.
app-native:
	mkdir -p $(DEW)/build
	./ziran build $(DEW)/app.tsx --target native -o $(DEW)/build/dew-app

# The installed per-request endpoint: one DewService request on stdin, one
# JSON reply on stdout, with the same real provider linked.
cli:
	mkdir -p $(DEW)/build
	./ziran build $(DEW)/cli.tsx --target native -o $(DEW)/build/dew-cli

# The Android shared installation: one exported ContentProvider serving the
# same per-request DewService contract through the headless runtime. The
# provider owns authority org.ziranlang.installedapp.dew and declares API 1.
android-provider:
	mkdir -p $(DEW)/build
	ZIRAN_ANDROID_BUILD=$(DEW)/build/android \
	ZIRAN_ANDROID_APK=$(DEW)/build/dew-provider.apk \
	ZIRAN_ANDROID_MANIFEST=$(DEW)/android/manifest.xml \
	./android/build.sh $(DEW)/cli.tsx

test: check build fixture native-run web-test

include $(DEW)/Web.mk
