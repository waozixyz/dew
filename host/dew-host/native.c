/* Dew host provider: the real operating-system side of the installed Dew
   app. Requests to the Waozi node, which a window hands to a worker thread and
   the per-request endpoint makes in place, ML-DSA-44 account signing through OpenSSL,
   account documents under the user data directory, clipboard writes and URL handoffs
   through the platform seams in platform.h. The exchanged protocol is the JSON
   operation contract in dew/host.ts. */
#include "ziran/host/services.h"
#include "ziran/json/host.h"
#include "platform.h"
#ifndef __ANDROID__
#include <curl/curl.h>
#include <pthread.h>
#include <stdatomic.h>
#endif
#include <errno.h>
#include <fcntl.h>
#include <openssl/core_names.h>
#include <openssl/evp.h>
#include <openssl/params.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>

#define ORIGIN "https://api.waozi.xyz"
#define PLAN_PATH "/api/v1/storage/plan"
#define ADDRESS_PATH "/api/v1/tokens/purchases/monero/address"
#define DEPOSITS_PATH "/api/v1/tokens/purchases/monero/deposits"
#define RATES_PATH "/api/v1/rates"
#define REFERRALS_PATH "/api/v1/referrals"
#define REWARDS_PATH "/api/v1/rewards"
#define HUB_URL "https://account.waozi.xyz/"
#define ENTITY_URL "https://entity.waozi.xyz/?account="
#define PUBLIC_BYTES 1312
#define PRIVATE_BYTES 2560
#define SIGNATURE_BYTES 2420
#define ID_HEX 64
#define PUB_HEX (PUBLIC_BYTES * 2)
#define PRIV_HEX (PRIVATE_BYTES * 2)
#define SIG_HEX (SIGNATURE_BYTES * 2)
#define TOKEN_MAX 4096
#define BODY_MAX 1048576
#define REQUEST_MAX 65536
#define TIMEOUT_SECONDS 20L

/* Clipboard writes go through the platform seam. The headless per-request
   endpoint links no UI platform, so the weak default records the missing
   clipboard and the copy operation answers unavailable instead of
   pretending that a value was placed somewhere. */
extern void platform_clipboard_write(const char *);
static int clipboard_ready = 1;

__attribute__((weak)) void platform_clipboard_write(const char *text) {
  (void)text;
  clipboard_ready = 0;
}

__attribute__((weak)) int dew_clipboard_copy(const char *value) {
  clipboard_ready = 1;
  platform_clipboard_write(value);
  int ok = clipboard_ready;
  clipboard_ready = 1;
  return ok;
}

typedef struct DewWorker DewWorker;

typedef struct {
  DewWorker *worker; /* set in a window, which never waits for the network */
  char token[TOKEN_MAX];
  double expires_at;
  char client_id[ID_HEX + 1];
  int client_loaded;
  char balance_owner[ID_HEX + 1];
  double balance_units;
  int balance_known;
  char claim_owner[ID_HEX + 1];
  char claim_reward[128];
  double claim_units, claim_balance;
  int claim_credited, claim_done;
  char receipt_owner[ID_HEX + 1];
  char *receipt_body;
  size_t receipt_length;
  long receipt_code;
  int receipt_done;
} DewState;

/* ---------- host protocol values ---------- */

static ZxValue field(ZxRuntime *r, ZxValue object, const char *name) {
  return object.type == ZX_OBJECT ? zx_get(r, object, zx_utf8(r, name)) : zx_void();
}

static int equal(ZxValue value, const char *text) {
  size_t n = strlen(text);
  if (value.type != ZX_STRING || value.heap->length != n) {
    return 0;
  }
  for (size_t i = 0; i < n; i++) {
    if (value.heap->text[i] != (unsigned char)text[i]) {
      return 0;
    }
  }
  return 1;
}

static ZxValue reply(ZxRuntime *r, const char *state, double code, ZxValue body) {
  ZxValue keys[] = {zx_utf8(r, "state"), zx_utf8(r, "code"), zx_utf8(r, "body")};
  ZxValue values[] = {zx_utf8(r, state), zx_number(code), body};
  ZiranJsonHostResult encoded = ziran_json_host_write(r, zx_object(r, keys, values, 3));
  if (encoded.error) {
    zx_error("cannot encode Dew reply: %s", encoded.error);
  }
  return encoded.value;
}

static ZxValue reply_done(ZxRuntime *r, double code, ZxValue body) {
  return reply(r, "done", code, body);
}

static ZxValue reply_pending(ZxRuntime *r) {
  return reply(r, "pending", 0, zx_null());
}

static ZxValue reply_unavailable(ZxRuntime *r) {
  return reply(r, "unavailable", 0, zx_null());
}

static ZxValue parsed_body(ZxRuntime *r, const char *body, size_t length) {
  if (!length || length >= BODY_MAX) {
    return zx_null();
  }
  ZiranJsonHostResult parsed = ziran_json_host_read(r, zx_utf8_bytes(r, body, length));
  return parsed.error ? zx_null() : parsed.value;
}

static char *text_arg(ZxRuntime *r, ZxValue value, size_t limit) {
  if (value.type != ZX_STRING || value.heap->length > limit) {
    return NULL;
  }
  return zx_to_utf8(r, value);
}

/* ---------- account documents under the user data directory ---------- */

static char *document_path(const char *name) {
  const char *base = getenv("XDG_DATA_HOME"), *home = getenv("HOME");
  if ((!base || !*base) && (!home || !*home)) {
    return NULL;
  }
  const char *root = base && *base ? base : home;
  size_t length = strlen(root) + strlen(name) + 40;
  char *path = malloc(length);
  if (!path) {
    return NULL;
  }
  snprintf(path, length,
           base && *base ? "%s/ziran/dew-host/%s" : "%s/.local/share/ziran/dew-host/%s",
           root, name);
  return path;
}

static int read_document(const char *name, char *buffer, size_t capacity,
                         size_t *length) {
  char *path = document_path(name);
  if (!path) {
    return 0;
  }
  FILE *stream = fopen(path, "rb");
  free(path);
  if (!stream) {
    return errno == ENOENT ? -1 : 0;
  }
  size_t used = fread(buffer, 1, capacity - 1, stream);
  int failed = ferror(stream) || !feof(stream);
  fclose(stream);
  if (failed) {
    return 0;
  }
  buffer[used] = 0;
  *length = used;
  return 1;
}

static int write_document(const char *name, const char *text, size_t length) {
  char *path = document_path(name);
  if (!path) {
    return 0;
  }
  char *slash = strrchr(path, '/');
  *slash = 0;
  int failed = mkdir(path, 0700) && errno != EEXIST;
  *slash = '/';
  if (failed) {
    free(path);
    return 0;
  }
  char *temporary = malloc(strlen(path) + 32);
  if (!temporary) {
    free(path);
    return 0;
  }
  snprintf(temporary, strlen(path) + 32, "%s.tmp%ld", path, (long)getpid());
  FILE *stream = fopen(temporary, "wb");
  int ok = 0;
  if (stream && fwrite(text, 1, length, stream) == length && !fclose(stream)) {
    ok = rename(temporary, path) == 0;
    if (!ok) {
      unlink(temporary);
    }
  } else if (stream) {
    fclose(stream);
    unlink(temporary);
  }
  free(temporary);
  free(path);
  return ok;
}

/* ---------- account keys ---------- */

typedef struct {
  char account_id[ID_HEX + 1];
  char public_key[PUB_HEX + 1];
  char private_key[PRIV_HEX + 1];
} DewKeys;

static int hex_byte(unsigned c) {
  if (c >= '0' && c <= '9') {
    return c - '0';
  }
  if (c >= 'a' && c <= 'f') {
    return c - 'a' + 10;
  }
  if (c >= 'A' && c <= 'F') {
    return c - 'A' + 10;
  }
  return -1;
}

static int decode_hex(const char *text, size_t length, unsigned char *out,
                      size_t bytes) {
  if (length != bytes * 2) {
    return 0;
  }
  for (size_t i = 0; i < bytes; i++) {
    int a = hex_byte((unsigned char)text[i * 2]);
    int b = hex_byte((unsigned char)text[i * 2 + 1]);
    if (a < 0 || b < 0) {
      return 0;
    }
    out[i] = (unsigned char)(a * 16 + b);
  }
  return 1;
}

static int sha256_hex(const unsigned char *bytes, size_t length, char *digest) {
  unsigned char out[ID_HEX / 2];
  unsigned int size = sizeof out;
  if (!EVP_Digest(bytes, length, out, &size, EVP_sha256(), NULL) ||
      size != sizeof out) {
    return 0;
  }
  static const char digits[] = "0123456789abcdef";
  for (size_t i = 0; i < sizeof out; i++) {
    digest[i * 2] = digits[out[i] >> 4];
    digest[i * 2 + 1] = digits[out[i] & 15];
  }
  digest[2 * sizeof out] = 0;
  return 1;
}

/* The stored document is the shared account-key-v1 recovery text, so the
   same file moves between Dew, the account hub and Entity unchanged. */
static int keys_read(DewKeys *keys) {
  char text[8192];
  size_t length = 0;
  int status = read_document("account.key", text, sizeof text, &length);
  if (status <= 0) {
    return 0;
  }
  static const char header[] = "account-key-v1\nalgorithm=ML-DSA-44\npublic_id=";
  if (length < sizeof header + PUB_HEX + PRIV_HEX + 40 ||
      memcmp(text, header, sizeof header - 1)) {
    return 0;
  }
  const char *cursor = text + sizeof header - 1;
  const char *newline = strchr(cursor, '\n');
  if (!newline || (size_t)(newline - cursor) != ID_HEX) {
    return 0;
  }
  memcpy(keys->account_id, cursor, ID_HEX);
  keys->account_id[ID_HEX] = 0;
  cursor = newline + 1;
  static const char pub[] = "public_key=";
  if (memcmp(cursor, pub, sizeof pub - 1)) {
    return 0;
  }
  cursor += sizeof pub - 1;
  newline = strchr(cursor, '\n');
  if (!newline || (size_t)(newline - cursor) != PUB_HEX) {
    return 0;
  }
  memcpy(keys->public_key, cursor, PUB_HEX);
  keys->public_key[PUB_HEX] = 0;
  cursor = newline + 1;
  static const char priv[] = "private_key=";
  if (memcmp(cursor, priv, sizeof priv - 1)) {
    return 0;
  }
  cursor += sizeof priv - 1;
  newline = strchr(cursor, '\n');
  if (!newline) {
    newline = text + length;
  }
  if ((size_t)(newline - cursor) != PRIV_HEX) {
    return 0;
  }
  memcpy(keys->private_key, cursor, PRIV_HEX);
  keys->private_key[PRIV_HEX] = 0;
  unsigned char pub_bytes[PUBLIC_BYTES];
  char digest[ID_HEX + 1];
  if (!decode_hex(keys->public_key, PUB_HEX, pub_bytes, sizeof pub_bytes) ||
      !sha256_hex(pub_bytes, sizeof pub_bytes, digest) ||
      strcmp(digest, keys->account_id)) {
    return 0;
  }
  return 1;
}

static EVP_PKEY *load_private(const char *hex) {
  unsigned char bytes[PRIVATE_BYTES];
  if (!decode_hex(hex, PRIV_HEX, bytes, sizeof bytes)) {
    return NULL;
  }
  EVP_PKEY *key = NULL;
  EVP_PKEY_CTX *ctx = EVP_PKEY_CTX_new_from_name(NULL, "ML-DSA-44", NULL);
  OSSL_PARAM params[] = {
      OSSL_PARAM_octet_string(OSSL_PKEY_PARAM_PRIV_KEY, bytes, sizeof bytes),
      OSSL_PARAM_END};
  if (ctx && EVP_PKEY_fromdata_init(ctx) > 0 &&
      EVP_PKEY_fromdata(ctx, &key, EVP_PKEY_KEYPAIR, params) <= 0) {
    key = NULL;
  }
  EVP_PKEY_CTX_free(ctx);
  OPENSSL_cleanse(bytes, sizeof bytes);
  return key;
}

static int sign_message(DewKeys *keys, const char *message, size_t length,
                        char *signature) {
  EVP_PKEY *key = load_private(keys->private_key);
  EVP_PKEY_CTX *ctx = NULL;
  EVP_SIGNATURE *algorithm = NULL;
  unsigned char sig[SIGNATURE_BYTES];
  size_t sig_length = sizeof sig;
  int ok = 0;
  if (key) {
    ctx = EVP_PKEY_CTX_new_from_pkey(NULL, key, NULL);
    algorithm = EVP_SIGNATURE_fetch(NULL, "ML-DSA-44", NULL);
    if (ctx && algorithm && EVP_PKEY_sign_message_init(ctx, algorithm, NULL) > 0 &&
        EVP_PKEY_sign(ctx, sig, &sig_length, (const unsigned char *)message, length) >
            0 &&
        sig_length == sizeof sig) {
      static const char digits[] = "0123456789abcdef";
      for (size_t i = 0; i < sizeof sig; i++) {
        signature[i * 2] = digits[sig[i] >> 4];
        signature[i * 2 + 1] = digits[sig[i] & 15];
      }
      signature[2 * sizeof sig] = 0;
      ok = 1;
    }
  }
  EVP_SIGNATURE_free(algorithm);
  EVP_PKEY_CTX_free(ctx);
  EVP_PKEY_free(key);
  OPENSSL_cleanse(sig, sizeof sig);
  return ok;
}

/* ---------- per-installation client identity ---------- */

static void client_load(DewState *state) {
  if (state->client_loaded) {
    return;
  }
  state->client_loaded = 1;
  char text[ID_HEX + 2];
  size_t length = 0;
  if (read_document("client-id", text, sizeof text, &length) == 1 && length == ID_HEX) {
    int hex = 1;
    for (size_t i = 0; i < length; i++) {
      if (hex_byte((unsigned char)text[i]) < 0) {
        hex = 0;
      }
    }
    if (hex) {
      memcpy(state->client_id, text, ID_HEX);
      state->client_id[ID_HEX] = 0;
      return;
    }
  }
  unsigned char bytes[ID_HEX / 2];
  int filled = 0;
  int fd = open("/dev/urandom", O_RDONLY);
  if (fd >= 0) {
    filled = read(fd, bytes, sizeof bytes) == (ssize_t)sizeof bytes;
    close(fd);
  }
  if (!filled) {
    return;
  }
  static const char digits[] = "0123456789abcdef";
  for (size_t i = 0; i < sizeof bytes; i++) {
    text[i * 2] = digits[bytes[i] >> 4];
    text[i * 2 + 1] = digits[bytes[i] & 15];
  }
  text[2 * sizeof bytes] = 0;
  if (write_document("client-id", text, 2 * sizeof bytes)) {
    memcpy(state->client_id, text, 2 * sizeof bytes);
    state->client_id[2 * sizeof bytes] = 0;
  }
}

/* ---------- synchronous HTTP ---------- */

#ifndef __ANDROID__
typedef struct {
  char *body;
  size_t length, capacity;
  int oversized;
} Transfer;

static size_t receive(char *bytes, size_t size, size_t count, void *state) {
  Transfer *t = state;
  if (size && count > SIZE_MAX / size) {
    return 0;
  }
  size_t n = size * count;
  if (n > BODY_MAX - t->length) {
    t->oversized = 1;
    return 0;
  }
  if (t->length + n + 1 > t->capacity) {
    size_t capacity = t->capacity ? t->capacity : 4096;
    while (capacity < t->length + n + 1) {
      capacity *= 2;
    }
    char *grown = realloc(t->body, capacity);
    if (!grown) {
      return 0;
    }
    t->body = grown;
    t->capacity = capacity;
  }
  memcpy(t->body + t->length, bytes, n);
  t->length += n;
  return n;
}
#endif

typedef DewHttpResult HttpResult;

#ifndef __ANDROID__
/* Ends the transfer of a window that is closing. */
static atomic_int closing;

static int transfer_progress(void *context, curl_off_t a, curl_off_t b, curl_off_t c,
                             curl_off_t d) {
  (void)context, (void)a, (void)b, (void)c, (void)d;
  return atomic_load(&closing);
}
#endif

static void http_free(HttpResult *result) {
  free(result->body);
  result->body = NULL;
  result->length = 0;
}

/* The desktop transport is libcurl. A platform build overrides the seam
   (the Android bridge uses the JVM's HTTPS stack with the system
   certificate store), so the semantics here are the contract: one
   synchronous exchange, the response status, the body capped at BODY_MAX,
   and no redirect following. */
#ifndef __ANDROID__
__attribute__((weak)) int dew_http_perform(const char *method, const char *url,
                                           const char *const headers[],
                                           size_t header_count, const char *body,
                                           HttpResult *result) {
  memset(result, 0, sizeof *result);
  CURL *easy = curl_easy_init();
  if (!easy) {
    return 0;
  }
  struct curl_slist *list = NULL;
  for (size_t i = 0; i < header_count; i++) {
    struct curl_slist *next = curl_slist_append(list, headers[i]);
    if (!next) {
      curl_slist_free_all(list);
      curl_easy_cleanup(easy);
      return 0;
    }
    list = next;
  }
  Transfer transfer = {0};
  curl_easy_setopt(easy, CURLOPT_URL, url);
  curl_easy_setopt(easy, CURLOPT_TIMEOUT, TIMEOUT_SECONDS);
  curl_easy_setopt(easy, CURLOPT_CONNECTTIMEOUT, 10L);
  curl_easy_setopt(easy, CURLOPT_FOLLOWLOCATION, 0L);
  curl_easy_setopt(easy, CURLOPT_NOSIGNAL, 1L);
  curl_easy_setopt(easy, CURLOPT_NOPROGRESS, 0L);
  curl_easy_setopt(easy, CURLOPT_XFERINFOFUNCTION, transfer_progress);
  curl_easy_setopt(easy, CURLOPT_WRITEFUNCTION, receive);
  curl_easy_setopt(easy, CURLOPT_WRITEDATA, &transfer);
  if (strcmp(method, "GET")) {
    curl_easy_setopt(easy, CURLOPT_CUSTOMREQUEST, method);
  }
  if (list) {
    curl_easy_setopt(easy, CURLOPT_HTTPHEADER, list);
  }
  if (body) {
    curl_easy_setopt(easy, CURLOPT_POSTFIELDS, body);
  }
  CURLcode code = curl_easy_perform(easy);
  long status = 0;
  curl_easy_getinfo(easy, CURLINFO_RESPONSE_CODE, &status);
  curl_slist_free_all(list);
  curl_easy_cleanup(easy);
  if (code != CURLE_OK || transfer.oversized || status < 200 || status > 599) {
    free(transfer.body);
    result->status = code == CURLE_OK ? status : 0;
    return 0;
  }
  if (transfer.body) {
    transfer.body[transfer.length] = 0;
    result->body = transfer.body;
    result->length = transfer.length;
  }
  result->status = status;
  return 1;
}
#endif

/* ---------- JSON string escaping for outgoing bodies ---------- */

static void json_quote(const char *text, char *out, size_t capacity) {
  size_t at = 0;
  out[at++] = '"';
  for (const unsigned char *p = (const unsigned char *)text; *p; p++) {
    if (at + 8 >= capacity) {
      break;
    }
    unsigned char c = *p;
    if (c == '"' || c == '\\') {
      out[at++] = '\\';
      out[at++] = (char)c;
    } else if (c >= 32 && c <= 126) {
      out[at++] = (char)c;
    } else {
      static const char digits[] = "0123456789ABCDEF";
      out[at++] = '\\';
      out[at++] = 'u';
      out[at++] = '0';
      out[at++] = '0';
      out[at++] = digits[c >> 4];
      out[at++] = digits[c & 15];
    }
  }
  out[at++] = '"';
  out[at] = 0;
}

/* ---------- Mesh login chain ---------- */

static int session_valid(DewState *state) {
  return state->token[0] && state->expires_at > (double)time(NULL);
}

static int login_chain(DewState *state, DewKeys *keys, ZxRuntime *r) {
  client_load(state);
  if (!state->client_id[0]) {
    return 0;
  }
  char path[256];
  snprintf(path, sizeof path, ORIGIN "/api/v1/sync/challenge?user_id=%s",
           keys->account_id);
  const char *challenge_headers[] = {"Accept: application/json"};
  HttpResult answer;
  if (!dew_http_perform("GET", path, challenge_headers, 1, NULL, &answer)) {
    http_free(&answer);
    return 0;
  }
  ZxValue challenge = parsed_body(r, answer.body, answer.length);
  http_free(&answer);
  char *nonce = text_arg(r, field(r, challenge, "nonce"), ID_HEX);
  if (!nonce || strlen(nonce) != ID_HEX) {
    free(nonce);
    return 0;
  }
  int hex = 1;
  for (size_t i = 0; i < ID_HEX; i++) {
    if (hex_byte((unsigned char)nonce[i]) < 0) {
      hex = 0;
    }
  }
  if (!hex) {
    free(nonce);
    return 0;
  }
  char id_quoted[2 * ID_HEX + 4], client_quoted[2 * ID_HEX + 4];
  char *pub_quoted = malloc(2 * PUB_HEX + 16);
  char *body = malloc(3 * PUB_HEX + 256);
  if (!pub_quoted || !body) {
    free(pub_quoted);
    free(body);
    free(nonce);
    return 0;
  }
  json_quote(keys->account_id, id_quoted, sizeof id_quoted);
  json_quote(state->client_id, client_quoted, sizeof client_quoted);
  json_quote(keys->public_key, pub_quoted, 2 * PUB_HEX + 16);
  snprintf(body, 3 * PUB_HEX + 256,
           "{\"user_id_hash\":%s,\"client_id\":%s,\"public_key\":%s}", id_quoted,
           client_quoted, pub_quoted);
  free(pub_quoted);
  char digest[ID_HEX + 1];
  if (!sha256_hex((const unsigned char *)body, strlen(body), digest)) {
    free(body);
    free(nonce);
    return 0;
  }
  char message[160 + 2 * ID_HEX + SIG_HEX];
  int written =
      snprintf(message, sizeof message,
               "mesh-sync-v1\nPOST\n/api/v1/sync/login\n%s\n%s\n", digest, nonce);
  free(nonce);
  char *signature = malloc(SIG_HEX + 1);
  if (written <= 0 || written >= (int)sizeof message || !signature ||
      !sign_message(keys, message, (size_t)written, signature)) {
    free(body);
    free(signature);
    return 0;
  }
  char user_header[ID_HEX + 32], sig_header[SIG_HEX + 64];
  snprintf(user_header, sizeof user_header, "X-Mesh-User: %s", keys->account_id);
  snprintf(sig_header, sizeof sig_header, "X-Mesh-Signature: %s", signature);
  free(signature);
  const char *login_headers[] = {"Accept: application/json",
                                 "Content-Type: application/json", user_header,
                                 sig_header};
  HttpResult login;
  if (!dew_http_perform("POST", ORIGIN "/api/v1/sync/login", login_headers, 4, body,
                        &login)) {
    free(body);
    http_free(&login);
    return 0;
  }
  free(body);
  ZxValue accepted = parsed_body(r, login.body, login.length);
  http_free(&login);
  char *token = text_arg(r, field(r, accepted, "auth_token"), TOKEN_MAX - 1);
  if (!token || !token[0]) {
    free(token);
    return 0;
  }
  for (const char *p = token; *p; p++) {
    if ((unsigned char)*p <= 32 || (unsigned char)*p >= 127 || *p == '\\') {
      free(token);
      return 0;
    }
  }
  ZxValue lifetime_value = field(r, accepted, "expires_in_seconds");
  double lifetime = lifetime_value.type == ZX_NUMBER && lifetime_value.number > 0 &&
                            lifetime_value.number <= 2147483647.0
                        ? lifetime_value.number
                        : 3600;
  snprintf(state->token, TOKEN_MAX, "%s", token);
  state->expires_at = (double)time(NULL) + lifetime;
  free(token);
  return 1;
}

/* An authenticated request: a valid cached session goes straight out, a
   stale one logs in first, and one 401 triggers exactly one fresh login. */
static int bearer_request(DewState *state, DewKeys *keys, ZxRuntime *r,
                          const char *method, const char *path, const char *body,
                          HttpResult *result) {
  if (!session_valid(state) && !login_chain(state, keys, r)) {
    return 0;
  }
  char *url = malloc(strlen(ORIGIN) + strlen(path) + 1);
  char *auth = malloc(TOKEN_MAX + 32);
  char user_header[ID_HEX + 32], client_header[2 * ID_HEX + 32];
  if (!url || !auth) {
    free(url);
    free(auth);
    return 0;
  }
  snprintf(url, strlen(ORIGIN) + strlen(path) + 1, "%s%s", ORIGIN, path);
  snprintf(user_header, sizeof user_header, "X-Mesh-User: %s", keys->account_id);
  snprintf(client_header, sizeof client_header, "X-Mesh-Client: %s", state->client_id);
  int ok = 0;
  for (int attempt = 0; attempt < 2 && !ok; attempt++) {
    snprintf(auth, TOKEN_MAX + 32, "Authorization: Bearer %s", state->token);
    const char *get_headers[] = {"Accept: application/json", user_header, client_header,
                                 auth};
    const char *post_headers[] = {"Accept: application/json", user_header,
                                  client_header, auth,
                                  "Content-Type: application/json"};
    http_free(result);
    if (dew_http_perform(method, url, body ? post_headers : get_headers, body ? 5 : 4,
                         body, result)) {
      ok = result->status != 401;
    }
    if (!ok && attempt == 0) {
      state->token[0] = 0;
      if (!login_chain(state, keys, r)) {
        break;
      }
    }
  }
  free(url);
  free(auth);
  if (ok) {
    return 1;
  }
  http_free(result);
  return 0;
}

/* ---------- URL handoff ---------- */

static int valid_url(const char *url) {
  size_t length = strlen(url);
  if (length < 12 || length > 2048 ||
      (strncmp(url, "https://", 8) && strncmp(url, "http://", 7))) {
    return 0;
  }
  for (const char *p = url; *p; p++) {
    unsigned char c = (unsigned char)*p;
    if (c <= 32 || c >= 127) {
      return 0;
    }
  }
  return 1;
}

/* The desktop opener is a double-forked xdg-open, so the handoff answers
   success once the opener is launched. A platform build overrides the
   seam with its real handoff result. */
__attribute__((weak)) int dew_open_url(const char *url) {
  pid_t middle = fork();
  if (middle < 0) {
    return 0;
  }
  if (middle == 0) {
    pid_t worker = fork();
    if (worker == 0) {
      execlp("xdg-open", "xdg-open", url, (char *)NULL);
      _exit(127);
    }
    _exit(worker < 0 ? 127 : 0);
  }
  int status = 0;
  waitpid(middle, &status, 0);
  return 1;
}

/* ---------- character classes for guest-supplied fields ---------- */

static int plain_name(const char *text, size_t max) {
  size_t length = strlen(text);
  if (!length || length > max) {
    return 0;
  }
  for (const char *p = text; *p; p++) {
    unsigned char c = (unsigned char)*p;
    if (!((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') ||
          c == '_' || c == '-' || c == '.' || c == ':')) {
      return 0;
    }
  }
  return 1;
}

static int account_hex(const char *text) {
  if (strlen(text) != ID_HEX) {
    return 0;
  }
  for (const char *p = text; *p; p++) {
    if (hex_byte((unsigned char)*p) < 0) {
      return 0;
    }
  }
  return 1;
}

/* ---------- operation handlers ---------- */

static ZxValue language_env(ZxRuntime *r) {
  const char *lang = getenv("LANG");
  char code[3] = "en";
  if (lang &&
      ((lang[0] >= 'a' && lang[0] <= 'z') || (lang[0] >= 'A' && lang[0] <= 'Z')) &&
      ((lang[1] >= 'a' && lang[1] <= 'z') || (lang[1] >= 'A' && lang[1] <= 'Z'))) {
    code[0] = (char)(lang[0] >= 'A' && lang[0] <= 'Z' ? lang[0] + 32 : lang[0]);
    code[1] = (char)(lang[1] >= 'A' && lang[1] <= 'Z' ? lang[1] + 32 : lang[1]);
  }
  return zx_utf8(r, code);
}

static ZxValue profile_name(ZxRuntime *r) {
  char text[4096];
  size_t length = 0;
  if (read_document("entity.json", text, sizeof text, &length) != 1) {
    return zx_utf8(r, "");
  }
  ZxValue profile = parsed_body(r, text, length);
  ZxValue name = field(r, profile, "name");
  return name.type == ZX_STRING ? name : zx_utf8(r, "");
}

static ZxValue op_profile(ZxRuntime *r) {
  DewKeys keys;
  int connected = keys_read(&keys);
  ZxValue keys_list[] = {zx_utf8(r, "accountID"), zx_utf8(r, "name"),
                         zx_utf8(r, "language"), zx_utf8(r, "platform")};
  ZxValue values[] = {zx_utf8(r, connected ? keys.account_id : ""),
                      connected ? profile_name(r) : zx_utf8(r, ""), language_env(r),
                      zx_utf8(r, "linux")};
  ZiranJsonHostResult encoded =
      ziran_json_host_write(r, zx_object(r, keys_list, values, 4));
  if (encoded.error) {
    zx_error("cannot encode Dew profile: %s", encoded.error);
  }
  return encoded.value;
}

static ZxValue op_launch(ZxRuntime *r) {
  ZxValue keys[] = {zx_utf8(r, "path"), zx_utf8(r, "query")};
  ZxValue values[] = {zx_utf8(r, ""), zx_object(r, NULL, NULL, 0)};
  ZiranJsonHostResult encoded = ziran_json_host_write(r, zx_object(r, keys, values, 2));
  if (encoded.error) {
    zx_error("cannot encode Dew launch: %s", encoded.error);
  }
  return encoded.value;
}

static double balance_units(DewState *state, const char *owner) {
  return state->balance_known && !strcmp(state->balance_owner, owner)
             ? state->balance_units
             : -1.0;
}

static ZxValue op_balance(ZxRuntime *r, DewState *state, ZxValue data) {
  char *owner = text_arg(r, field(r, data, "owner"), ID_HEX);
  DewKeys keys;
  int connected = owner && account_hex(owner) && keys_read(&keys) &&
                  !strcmp(owner, keys.account_id);
  double units = connected ? balance_units(state, owner) : -1.0;
  free(owner);
  ZxValue keys_list[] = {zx_utf8(r, "connected"), zx_utf8(r, "units")};
  ZxValue values[] = {zx_boolean(connected), zx_number(units)};
  ZiranJsonHostResult encoded =
      ziran_json_host_write(r, zx_object(r, keys_list, values, 2));
  if (encoded.error) {
    zx_error("cannot encode Dew balance: %s", encoded.error);
  }
  return encoded.value;
}

static void balance_cache(DewState *state, const char *owner, ZxRuntime *r,
                          ZxValue plan) {
  ZxValue account = field(r, plan, "plan");
  ZxValue units = field(r, account, "balance");
  if (units.type == ZX_NUMBER && units.number >= 0 &&
      units.number <= 9007199254740991.0) {
    snprintf(state->balance_owner, sizeof state->balance_owner, "%s", owner);
    state->balance_units = units.number;
    state->balance_known = 1;
  }
}

/* The balance refresh re-reads the signed storage plan, whose balance the
   node keeps current for the active account. */
static ZxValue op_refresh(ZxRuntime *r, DewState *state, ZxValue data) {
  char *owner = text_arg(r, field(r, data, "owner"), ID_HEX);
  DewKeys keys;
  if (!owner || !account_hex(owner) || !keys_read(&keys) ||
      strcmp(owner, keys.account_id)) {
    free(owner);
    return reply_unavailable(r);
  }
  HttpResult answer = {0};
  int ok = bearer_request(state, &keys, r, "GET", PLAN_PATH, NULL, &answer);
  if (ok) {
    balance_cache(state, owner, r, parsed_body(r, answer.body, answer.length));
  }
  free(owner);
  http_free(&answer);
  return reply_done(r, ok ? (double)answer.status : 0, zx_null());
}

/* Signed reads: exactly the three account endpoints Dew uses. */
static int signed_path(const char *path) {
  return !strcmp(path, PLAN_PATH) || !strcmp(path, ADDRESS_PATH) ||
         !strcmp(path, DEPOSITS_PATH);
}

static ZxValue op_signed(ZxRuntime *r, DewState *state, ZxValue data) {
  ZxValue request = field(r, data, "request");
  char *owner = text_arg(r, field(r, data, "owner"), ID_HEX);
  char *method = text_arg(r, field(r, request, "method"), 8);
  char *path = text_arg(r, field(r, request, "path"), 128);
  char *body = text_arg(r, field(r, request, "body"), 16);
  DewKeys keys;
  int allowed = owner && account_hex(owner) && method && !strcmp(method, "GET") &&
                path && signed_path(path) && body && !body[0] && keys_read(&keys) &&
                !strcmp(owner, keys.account_id);
  free(method);
  free(body);
  if (!allowed) {
    free(owner);
    free(path);
    return reply_unavailable(r);
  }
  HttpResult answer = {0};
  int ok = bearer_request(state, &keys, r, "GET", path, NULL, &answer);
  ZxValue value = ok ? parsed_body(r, answer.body, answer.length) : zx_null();
  ZxValue result =
      ok ? reply_done(r, (double)answer.status, value) : reply_unavailable(r);
  free(owner);
  free(path);
  http_free(&answer);
  return result;
}

/* Public reads: the conversion rate and one public recipient address. */
static int public_path(const char *path) {
  if (!strcmp(path, RATES_PATH)) {
    return 1;
  }
  size_t prefix = sizeof ADDRESS_PATH - 1;
  if (strncmp(path, ADDRESS_PATH "/", prefix + 1)) {
    return 0;
  }
  const char *code = path + prefix + 1;
  size_t length = strlen(code);
  if (!length || length > 64) {
    return 0;
  }
  for (const char *p = code; *p; p++) {
    unsigned char c = (unsigned char)*p;
    if (!((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') ||
          c == '_' || c == '-' || c == '.')) {
      return 0;
    }
  }
  return 1;
}

static ZxValue op_public(ZxRuntime *r, ZxValue data) {
  ZxValue request = field(r, data, "request");
  char *method = text_arg(r, field(r, request, "method"), 8);
  char *path = text_arg(r, field(r, request, "path"), 128);
  char *body = text_arg(r, field(r, request, "body"), 16);
  int allowed =
      method && !strcmp(method, "GET") && path && public_path(path) && body && !body[0];
  free(method);
  free(body);
  if (!allowed) {
    free(path);
    return reply_unavailable(r);
  }
  char *url = malloc(strlen(ORIGIN) + strlen(path) + 1);
  if (!url) {
    free(path);
    return reply_unavailable(r);
  }
  snprintf(url, strlen(ORIGIN) + strlen(path) + 1, "%s%s", ORIGIN, path);
  const char *headers[] = {"Accept: application/json"};
  HttpResult answer = {0};
  int ok = dew_http_perform("GET", url, headers, 1, NULL, &answer);
  free(url);
  ZxValue value = ok ? parsed_body(r, answer.body, answer.length) : zx_null();
  ZxValue result =
      ok ? reply_done(r, (double)answer.status, value) : reply_unavailable(r);
  free(path);
  http_free(&answer);
  return result;
}

/* The account's own referral summary with one page of accepted invitations. */
static ZxValue op_referrals(ZxRuntime *r, DewState *state, ZxValue data) {
  char *owner = text_arg(r, field(r, data, "owner"), ID_HEX);
  char *cursor = text_arg(r, field(r, data, "cursor"), 128);
  DewKeys keys;
  int allowed = owner && account_hex(owner) && cursor &&
                (!cursor[0] || plain_name(cursor, 128)) && keys_read(&keys) &&
                !strcmp(owner, keys.account_id);
  char path[sizeof REFERRALS_PATH + 160];
  if (allowed) {
    snprintf(path, sizeof path, REFERRALS_PATH "/accepted%s%s",
             cursor[0] ? "?cursor=" : "", cursor);
  }
  free(owner);
  free(cursor);
  if (!allowed) {
    return reply_unavailable(r);
  }
  HttpResult summary = {0}, page = {0};
  ZxValue result;
  if (!bearer_request(state, &keys, r, "GET", REFERRALS_PATH "/me", NULL, &summary)) {
    result = reply_unavailable(r);
  } else if (summary.status != 200) {
    result = reply_done(r, (double)summary.status,
                        parsed_body(r, summary.body, summary.length));
  } else if (!bearer_request(state, &keys, r, "GET", path, NULL, &page)) {
    result = reply_unavailable(r);
  } else if (page.status != 200) {
    result = reply_done(r, (double)page.status, parsed_body(r, page.body, page.length));
  } else {
    ZxValue names[] = {zx_utf8(r, "summary"), zx_utf8(r, "page")};
    ZxValue values[] = {parsed_body(r, summary.body, summary.length),
                        parsed_body(r, page.body, page.length)};
    result = reply_done(r, 200, zx_object(r, names, values, 2));
  }
  http_free(&summary);
  http_free(&page);
  return result;
}

static int referral_code(const char *text) {
  return plain_name(text, 128) && !strpbrk(text, ".:");
}

static ZxValue op_accept(ZxRuntime *r, DewState *state, ZxValue data) {
  char *owner = text_arg(r, field(r, data, "owner"), ID_HEX);
  char *code = text_arg(r, field(r, data, "code"), 128);
  char *source = text_arg(r, field(r, data, "sourceApp"), 64);
  DewKeys keys;
  int allowed = owner && account_hex(owner) && code && referral_code(code) &&
                keys_read(&keys) && !strcmp(owner, keys.account_id);
  if (allowed) {
    /* The same acceptance keeps its request ID, so the node counts a retry once. */
    char seed[ID_HEX + 130], request_id[ID_HEX + 1];
    int length = snprintf(seed, sizeof seed, "%s:%s", owner, code);
    allowed = sha256_hex((const unsigned char *)seed, (size_t)length, request_id);
    if (allowed) {
      int named = source && plain_name(source, 64) && !strchr(source, ':') &&
                  strcmp(source, ".") && strcmp(source, "..");
      char body[512];
      snprintf(body, sizeof body,
               "{\"code\":\"%s\",\"request_id\":\"%s\",\"source_app_id\":\"%s\"}", code,
               request_id, named ? source : "");
      HttpResult answer = {0};
      int ok = bearer_request(state, &keys, r, "POST", REFERRALS_PATH "/claim", body,
                              &answer);
      if (ok) {
        /* The poll must finish the original operation or read its result. */
        char *copy = malloc(answer.length + 1);
        if (copy) {
          memcpy(copy, answer.body ? answer.body : "", answer.length);
          copy[answer.length] = 0;
          free(state->receipt_body);
          state->receipt_body = copy;
          state->receipt_length = answer.length;
          state->receipt_code = answer.status;
          snprintf(state->receipt_owner, sizeof state->receipt_owner, "%s", owner);
          state->receipt_done = 1;
        }
      }
      ZxValue result = ok ? reply_done(r, (double)answer.status,
                                       parsed_body(r, answer.body, answer.length))
                          : reply_unavailable(r);
      http_free(&answer);
      free(owner);
      free(code);
      free(source);
      return result;
    }
  }
  free(owner);
  free(code);
  free(source);
  return reply_unavailable(r);
}

static ZxValue op_referral_status(ZxRuntime *r, DewState *state, ZxValue data) {
  char *owner = text_arg(r, field(r, data, "owner"), ID_HEX);
  if (!owner || !account_hex(owner)) {
    free(owner);
    return reply_unavailable(r);
  }
  if (state->receipt_done && !strcmp(state->receipt_owner, owner)) {
    ZxValue value = parsed_body(r, state->receipt_body, state->receipt_length);
    ZxValue result = reply_done(r, (double)state->receipt_code, value);
    free(owner);
    return result;
  }
  free(owner);
  return reply_pending(r);
}

static ZxValue op_claim(ZxRuntime *r, DewState *state, ZxValue data) {
  char *owner = text_arg(r, field(r, data, "owner"), ID_HEX);
  char *reward = text_arg(r, field(r, data, "reward"), 64);
  DewKeys keys;
  int allowed = owner && account_hex(owner) && reward && plain_name(reward, 64) &&
                keys_read(&keys) && !strcmp(owner, keys.account_id);
  if (!allowed) {
    free(owner);
    free(reward);
    return reply_unavailable(r);
  }
  char *body = malloc(strlen(reward) + 16);
  char quoted[2 * 64 + 4];
  if (!body) {
    free(owner);
    free(reward);
    return reply_unavailable(r);
  }
  json_quote(reward, quoted, sizeof quoted);
  snprintf(body, strlen(reward) + 16, "{\"reward\":%s}", quoted);
  HttpResult answer = {0};
  int ok = bearer_request(state, &keys, r, "POST", REWARDS_PATH, body, &answer);
  free(body);
  ZxValue claimed = ok ? parsed_body(r, answer.body, answer.length) : zx_null();
  ZxValue units = field(r, claimed, "units");
  ZxValue balance = field(r, claimed, "balance");
  ZxValue credited = field(r, claimed, "credited");
  if (ok && answer.status >= 200 && answer.status < 300 && units.type == ZX_NUMBER &&
      units.number > 0 && balance.type == ZX_NUMBER && balance.number >= 0) {
    snprintf(state->claim_owner, sizeof state->claim_owner, "%s", owner);
    snprintf(state->claim_reward, sizeof state->claim_reward, "%s", reward);
    state->claim_units = units.number;
    state->claim_balance = balance.number;
    state->claim_credited = zx_truth(credited);
    state->claim_done = 1;
  }
  ZxValue value = ok ? claimed : zx_null();
  ZxValue result =
      ok ? reply_done(r, (double)answer.status, value) : reply_unavailable(r);
  free(owner);
  free(reward);
  http_free(&answer);
  return result;
}

static ZxValue op_claim_status(ZxRuntime *r, DewState *state, ZxValue data) {
  char *owner = text_arg(r, field(r, data, "owner"), ID_HEX);
  if (!owner || !account_hex(owner)) {
    free(owner);
    return reply_unavailable(r);
  }
  ZxValue result;
  if (state->claim_done && !strcmp(state->claim_owner, owner)) {
    ZxValue keys_list[] = {zx_utf8(r, "status"), zx_utf8(r, "reward"),
                           zx_utf8(r, "units"), zx_utf8(r, "balance"),
                           zx_utf8(r, "credited")};
    ZxValue values[] = {zx_utf8(r, "done"), zx_utf8(r, state->claim_reward),
                        zx_number(state->claim_units), zx_number(state->claim_balance),
                        zx_boolean(state->claim_credited)};
    result = reply_done(r, 200, zx_object(r, keys_list, values, 5));
  } else {
    result = reply_pending(r);
  }
  free(owner);
  return result;
}

static ZxValue op_open(ZxRuntime *r, ZxValue data) {
  char *url = text_arg(r, field(r, data, "url"), 2048);
  int allowed = url && valid_url(url);
  int opened = allowed && dew_open_url(url);
  free(url);
  return opened ? reply_done(r, 0, zx_null()) : reply_unavailable(r);
}

static ZxValue op_copy(ZxRuntime *r, ZxValue data) {
  char *value = text_arg(r, field(r, data, "value"), 8192);
  if (!value) {
    return reply_unavailable(r);
  }
  int ok = dew_clipboard_copy(value);
  free(value);
  return ok ? reply_done(r, 0, zx_null()) : reply_unavailable(r);
}

static ZxValue op_signin(ZxRuntime *r) {
  return dew_open_url(HUB_URL) ? reply_done(r, 0, zx_null()) : reply_unavailable(r);
}

static ZxValue op_profile_open(ZxRuntime *r, ZxValue data) {
  char *owner = text_arg(r, field(r, data, "owner"), ID_HEX);
  int allowed = owner && account_hex(owner);
  int opened = 0;
  if (allowed) {
    char *url = malloc(strlen(ENTITY_URL) + ID_HEX + 1);
    if (url) {
      snprintf(url, strlen(ENTITY_URL) + ID_HEX + 1, "%s%s", ENTITY_URL, owner);
      opened = dew_open_url(url);
      free(url);
    }
  }
  free(owner);
  return opened ? reply_done(r, 0, zx_null()) : reply_unavailable(r);
}

/* The installed per-request CLI reads its one DewService request from
   standard input through this operation. Oversized input answers 413. */
static ZxValue op_stdin(ZxRuntime *r) {
  size_t capacity = 4096, length = 0;
  char *text = malloc(capacity);
  if (!text) {
    return reply_unavailable(r);
  }
  for (;;) {
    if (length == capacity) {
      if (capacity >= REQUEST_MAX) {
        free(text);
        return reply(r, "done", 413, zx_null());
      }
      size_t next = capacity * 2 <= REQUEST_MAX ? capacity * 2 : REQUEST_MAX;
      char *grown = realloc(text, next);
      if (!grown) {
        break;
      }
      text = grown;
      capacity = next;
    }
    size_t read = fread(text + length, 1, capacity - length, stdin);
    length += read;
    if (read == 0) {
      break;
    }
  }
  ZxValue body = zx_utf8_bytes(r, text, length);
  free(text);
  return reply_done(r, 200, body);
}

/* ---------- service entry ---------- */

static ZxValue perform(ZxRuntime *r, DewState *state, ZxValue operation, ZxValue data) {
  if (equal(operation, "launch")) {
    return op_launch(r);
  }
  if (equal(operation, "profile")) {
    return op_profile(r);
  }
  if (equal(operation, "signin")) {
    return op_signin(r);
  }
  if (equal(operation, "profile-open")) {
    return op_profile_open(r, data);
  }
  if (equal(operation, "balance")) {
    return op_balance(r, state, data);
  }
  if (equal(operation, "refresh")) {
    return op_refresh(r, state, data);
  }
  if (equal(operation, "signed")) {
    return op_signed(r, state, data);
  }
  if (equal(operation, "public")) {
    return op_public(r, data);
  }
  if (equal(operation, "referrals")) {
    return op_referrals(r, state, data);
  }
  if (equal(operation, "accept")) {
    return op_accept(r, state, data);
  }
  if (equal(operation, "referral-status")) {
    return op_referral_status(r, state, data);
  }
  if (equal(operation, "claim")) {
    return op_claim(r, state, data);
  }
  if (equal(operation, "claim-status")) {
    return op_claim_status(r, state, data);
  }
  if (equal(operation, "open")) {
    return op_open(r, data);
  }
  if (equal(operation, "copy")) {
    return op_copy(r, data);
  }
  if (equal(operation, "stdin")) {
    return op_stdin(r);
  }
  return reply_unavailable(r);
}

/* ---------- requests of a window ---------- */

#ifndef __ANDROID__
/* A window asks again on a later frame until its answer is there. The worker
   runs the same operations with a runtime and a session of its own, so the
   two threads share only the texts and the balance below, under the lock. */
enum { FLIGHTS = 16, KEEP_SECONDS = 60 };

typedef enum { FLIGHT_FREE, FLIGHT_WAITING, FLIGHT_RUNNING, FLIGHT_DONE } FlightStage;

typedef enum { FLIGHT_READ, FLIGHT_REFRESH, FLIGHT_ACCEPT, FLIGHT_CLAIM } FlightKind;

typedef struct {
  FlightStage stage;
  FlightKind kind;
  unsigned long order;
  time_t finished;
  char owner[ID_HEX + 1]; /* of an acceptance or a claim */
  char *request, *answer;
} Flight;

struct DewWorker {
  pthread_t thread;
  pthread_mutex_t lock;
  pthread_cond_t wake;
  int stop;
  unsigned long order;
  Flight flights[FLIGHTS];
  char balance_owner[ID_HEX + 1];
  double balance_units;
  int balance_known;
};

static void flight_clear(Flight *flight) {
  free(flight->request);
  free(flight->answer);
  memset(flight, 0, sizeof *flight);
}

static char *flight_answer(DewState *state, Flight *flight, const char *text) {
  ZxRuntime r = {0};
  ZiranJsonHostResult parsed = ziran_json_host_read(&r, zx_utf8(&r, text));
  ZxValue result = reply_unavailable(&r);
  if (!parsed.error) {
    ZxValue data = field(&r, parsed.value, "data");
    state->claim_done = 0;
    result = perform(&r, state, field(&r, parsed.value, "operation"), data);
    if (flight->kind == FLIGHT_CLAIM && state->claim_done) {
      result = op_claim_status(&r, state, data);
    }
  }
  char *answer = zx_to_utf8(&r, result);
  zx_dispose(&r);
  return answer;
}

static void *worker_run(void *context) {
  DewWorker *worker = context;
  DewState *state = calloc(1, sizeof *state);
  pthread_mutex_lock(&worker->lock);
  while (!worker->stop) {
    Flight *next = NULL;
    for (int i = 0; i < FLIGHTS; i++) {
      Flight *flight = worker->flights + i;
      if (flight->stage == FLIGHT_WAITING && (!next || flight->order < next->order)) {
        next = flight;
      }
    }
    if (!next) {
      pthread_cond_wait(&worker->wake, &worker->lock);
      continue;
    }
    next->stage = FLIGHT_RUNNING;
    pthread_mutex_unlock(&worker->lock);
    char *answer = state ? flight_answer(state, next, next->request) : NULL;
    pthread_mutex_lock(&worker->lock);
    if (state && state->balance_known) {
      memcpy(worker->balance_owner, state->balance_owner, sizeof worker->balance_owner);
      worker->balance_units = state->balance_units;
      worker->balance_known = 1;
    }
    next->answer = answer;
    next->finished = time(NULL);
    next->stage = FLIGHT_DONE;
    if (next->kind == FLIGHT_REFRESH) {
      flight_clear(next);
    }
  }
  pthread_mutex_unlock(&worker->lock);
  if (state) {
    free(state->receipt_body);
    OPENSSL_cleanse(state->token, sizeof state->token);
    free(state);
  }
  return NULL;
}

static int worker_start(DewState *state) {
  if (state->worker) {
    return 1;
  }
  DewWorker *worker = calloc(1, sizeof *worker);
  if (!worker) {
    return 0;
  }
  pthread_mutex_init(&worker->lock, NULL);
  pthread_cond_init(&worker->wake, NULL);
  atomic_store(&closing, 0);
  if (pthread_create(&worker->thread, NULL, worker_run, worker)) {
    pthread_cond_destroy(&worker->wake);
    pthread_mutex_destroy(&worker->lock);
    free(worker);
    return 0;
  }
  state->worker = worker;
  return 1;
}

static void worker_stop(DewWorker *worker) {
  if (!worker) {
    return;
  }
  pthread_mutex_lock(&worker->lock);
  worker->stop = 1;
  atomic_store(&closing, 1);
  pthread_cond_signal(&worker->wake);
  pthread_mutex_unlock(&worker->lock);
  pthread_join(worker->thread, NULL);
  for (int i = 0; i < FLIGHTS; i++) {
    flight_clear(worker->flights + i);
  }
  pthread_cond_destroy(&worker->wake);
  pthread_mutex_destroy(&worker->lock);
  free(worker);
}

/* The rest runs in the window's thread with the lock held. */
static ZxValue flight_reply(ZxRuntime *r, const Flight *flight) {
  if (!flight || flight->stage != FLIGHT_DONE) {
    return reply_pending(r);
  }
  return flight->answer ? zx_utf8(r, flight->answer) : reply_unavailable(r);
}

static Flight *flight_submitted(DewWorker *worker, FlightKind kind, const char *owner) {
  for (int i = 0; i < FLIGHTS; i++) {
    Flight *flight = worker->flights + i;
    if (flight->stage != FLIGHT_FREE && flight->kind == kind &&
        !strcmp(flight->owner, owner)) {
      return flight;
    }
  }
  return NULL;
}

static ZxValue flight_ask(ZxRuntime *r, DewWorker *worker, FlightKind kind,
                          const char *owner, const char *request) {
  int submission = kind == FLIGHT_ACCEPT || kind == FLIGHT_CLAIM;
  Flight *open = NULL;
  time_t now = time(NULL);
  if (submission) {
    /* Written once. A status poll reads the result, which stays until the next one. */
    Flight *earlier = flight_submitted(worker, kind, owner);
    if (earlier && earlier->stage != FLIGHT_DONE) {
      ZxValue key = zx_utf8(r, "status"), value = zx_utf8(r, "busy");
      return reply_done(r, 409, zx_object(r, &key, &value, 1));
    }
    if (earlier) {
      flight_clear(earlier);
    }
  }
  for (int i = 0; i < FLIGHTS; i++) {
    Flight *flight = worker->flights + i;
    if (!submission && flight->stage != FLIGHT_FREE &&
        !strcmp(flight->request, request)) {
      ZxValue result = flight_reply(r, flight);
      if (flight->stage == FLIGHT_DONE) {
        flight_clear(flight);
      }
      return result;
    }
    if (flight->stage == FLIGHT_DONE && flight->kind == FLIGHT_READ &&
        now - flight->finished > KEEP_SECONDS) {
      flight_clear(flight);
    }
    if (!open && flight->stage == FLIGHT_FREE) {
      open = flight;
    }
  }
  if (!open) {
    return submission ? reply_unavailable(r) : reply_pending(r);
  }
  open->request = strdup(request);
  if (!open->request) {
    return reply_unavailable(r);
  }
  open->kind = kind;
  open->order = ++worker->order;
  snprintf(open->owner, sizeof open->owner, "%s", owner);
  open->stage = FLIGHT_WAITING;
  pthread_cond_signal(&worker->wake);
  return reply_pending(r);
}

static ZxValue window_call(ZxRuntime *r, DewState *state, ZxValue input,
                           ZxValue operation, ZxValue data) {
  static const struct {
    const char *name;
    FlightKind kind;
  } requests[] = {{"signed", FLIGHT_READ},    {"public", FLIGHT_READ},
                  {"referrals", FLIGHT_READ}, {"refresh", FLIGHT_REFRESH},
                  {"accept", FLIGHT_ACCEPT},  {"claim", FLIGHT_CLAIM}};

  DewWorker *worker = state->worker;
  char *owner = text_arg(r, field(r, data, "owner"), ID_HEX);
  ZxValue result = zx_void();
  pthread_mutex_lock(&worker->lock);
  if (worker->balance_known) {
    memcpy(state->balance_owner, worker->balance_owner, sizeof state->balance_owner);
    state->balance_units = worker->balance_units;
    state->balance_known = 1;
  }
  if (equal(operation, "referral-status")) {
    result =
        flight_reply(r, flight_submitted(worker, FLIGHT_ACCEPT, owner ? owner : ""));
  } else if (equal(operation, "claim-status")) {
    result =
        flight_reply(r, flight_submitted(worker, FLIGHT_CLAIM, owner ? owner : ""));
  }
  for (size_t i = 0; i < sizeof requests / sizeof *requests; i++) {
    if (equal(operation, requests[i].name)) {
      char *request = zx_to_utf8(r, input);
      result = flight_ask(r, worker, requests[i].kind, owner ? owner : "", request);
      free(request);
    }
  }
  pthread_mutex_unlock(&worker->lock);
  free(owner);
  return result.type == ZX_VOID ? perform(r, state, operation, data) : result;
}
#endif

static ZxValue call(ZxRuntime *r, void *state_pointer, ZxValue input) {
  DewState *state = state_pointer;
  if (input.type != ZX_STRING) {
    return reply_unavailable(r);
  }
  ZiranJsonHostResult parsed = ziran_json_host_read(r, input);
  if (parsed.error) {
    return reply_unavailable(r);
  }
  ZxValue operation = field(r, parsed.value, "operation");
  ZxValue data = field(r, parsed.value, "data");
#ifndef __ANDROID__
  if (equal(operation, "background")) {
    return worker_start(state) ? reply_done(r, 0, zx_null()) : reply_unavailable(r);
  }
  if (state->worker) {
    return window_call(r, state, input, operation, data);
  }
#endif
  return perform(r, state, operation, data);
}

static void dispose(void *state_pointer) {
  DewState *state = state_pointer;
#ifndef __ANDROID__
  worker_stop(state->worker);
#endif
  free(state->receipt_body);
  free(state);
}

void zx_dew_host_prepare_core(ZxRuntime *r, void *platform) {
  (void)platform;
  DewState *state = calloc(1, sizeof *state);
  if (!state) {
    return;
  }
  zx_register_service(r, "dew-host", call, state, dispose);
}

/* A platform build overrides this to prepare its seams first; the desktop
   just registers the host. */
__attribute__((weak)) void zx_dew_host_prepare(ZxRuntime *r, void *platform) {
  zx_dew_host_prepare_core(r, platform);
}
