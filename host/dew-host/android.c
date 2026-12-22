/* Android bridge for the Dew host: the same native.c implementation runs
   here. This file overrides the platform seams with the JVM's real HTTPS
   stack (the system certificate store), ACTION_VIEW handoffs and clipboard
   writes, and bootstraps the headless runtime that the installed-application
   ContentProvider drives over IPC. */
#include "ziran/host/android.h"
#include "platform.h"
#include "ziran/json/host.h"
#include "zx/runtime.h"
#include <android/asset_manager.h>
#include <android/asset_manager_jni.h>
#include <android/log.h>
#include <jni.h>
#include <pthread.h>
#include <stdlib.h>
#include <string.h>

/* Boot diagnostics land in the device log under one tag, so a failing
   installed provider reports the exact stage over `adb logcat -s dew-host`. */
#define DEW_LOG(...) __android_log_print(ANDROID_LOG_INFO, "dew-host", __VA_ARGS__)

void zx_host_prepare(ZxRuntime *);
void zx_native_bind(ZxRuntime *);
void zx_dew_host_prepare_core(ZxRuntime *, void *);

/* The platform seam object: one com.ziran.modules.DewHost instance owned by
   this process's runtime. */
static struct {
  JavaVM *vm;
  jobject host;
  jmethodID http, open, copy;
} bridge;

/* The one headless runtime of this process; the provider serializes every
   call through it. */
static ZxRuntime machine;
static ZxValue dew_service;
static int booted, boot_failed;
static pthread_mutex_t dew_lock = PTHREAD_MUTEX_INITIALIZER;

static JNIEnv *attached(void) {
  JNIEnv *env = NULL;
  if (!bridge.vm) {
    return NULL;
  }
  if ((*bridge.vm)->GetEnv(bridge.vm, (void **)&env, JNI_VERSION_1_6) == JNI_OK) {
    return env;
  }
  return (*bridge.vm)->AttachCurrentThread(bridge.vm, &env, NULL) == JNI_OK ? env
                                                                            : NULL;
}

/* UTF-16 values round-trip through the JVM without reinterpretation. */
static jstring java_text(JNIEnv *env, const char *text) {
  ZxValue value = zx_utf8(&machine, text);
  return (*env)->NewString(env, value.heap->text, (jsize)value.heap->length);
}

static ZxValue field(ZxValue object, const char *name) {
  return object.type == ZX_OBJECT ? zx_get(&machine, object, zx_utf8(&machine, name))
                                  : zx_void();
}

int dew_http_perform(const char *method, const char *url, const char *const headers[],
                     size_t header_count, const char *body, DewHttpResult *result) {
  memset(result, 0, sizeof *result);
  JNIEnv *env = attached();
  if (!env || !bridge.host) {
    return 0;
  }
  size_t capacity = strlen(method) + strlen(url) + 128;
  for (size_t i = 0; i < header_count; i++) {
    capacity += strlen(headers[i]) * 2 + 16;
  }
  if (body) {
    capacity += strlen(body) * 2 + 16;
  }
  char *request = malloc(capacity);
  if (!request) {
    return 0;
  }
  size_t at =
      (size_t)snprintf(request, capacity,
                       "{\"method\":\"%s\",\"url\":\"%s\",\"headers\":[", method, url);
  for (size_t i = 0; i < header_count; i++) {
    at += (size_t)snprintf(request + at, capacity - at, "%s\"%s\"", i ? "," : "",
                           headers[i]);
  }
  at += (size_t)snprintf(request + at, capacity - at, "],\"body\":");
  if (body) {
    request[at++] = '"';
    for (const char *p = body; *p && at + 8 < capacity; p++) {
      if (*p == '"' || *p == '\\') {
        request[at++] = '\\';
      }
      request[at++] = *p;
    }
    request[at++] = '"';
  } else {
    memcpy(request + at, "null", 5);
    at += 4;
  }
  snprintf(request + at, capacity - at, "}");
  jstring request_string = (*env)->NewStringUTF(env, request);
  free(request);
  if (!request_string) {
    return 0;
  }
  jstring answer =
      (*env)->CallObjectMethod(env, bridge.host, bridge.http, request_string);
  (*env)->DeleteLocalRef(env, request_string);
  if ((*env)->ExceptionCheck(env)) {
    (*env)->ExceptionClear(env);
    return 0;
  }
  if (!answer) {
    return 0;
  }
  const jchar *text = (*env)->GetStringChars(env, answer, NULL);
  ZxValue envelope = zx_void();
  if (text) {
    envelope = zx_string(&machine, text, (size_t)(*env)->GetStringLength(env, answer));
    (*env)->ReleaseStringChars(env, answer, text);
  }
  (*env)->DeleteLocalRef(env, answer);
  if (envelope.type != ZX_STRING) {
    return 0;
  }
  ZiranJsonHostResult parsed = ziran_json_host_read(&machine, envelope);
  if (parsed.error) {
    return 0;
  }
  ZxValue status = field(parsed.value, "status");
  ZxValue reply = field(parsed.value, "body");
  if (status.type != ZX_NUMBER || status.number < 200 || status.number > 599) {
    return 0;
  }
  result->status = (long)status.number;
  if (reply.type == ZX_STRING) {
    result->body = zx_to_utf8_bytes(&machine, reply, &result->length);
  }
  return 1;
}

int dew_open_url(const char *url) {
  JNIEnv *env = attached();
  if (!env || !bridge.host) {
    return 0;
  }
  jstring request = java_text(env, url);
  if (!request) {
    return 0;
  }
  jboolean opened = (*env)->CallBooleanMethod(env, bridge.host, bridge.open, request);
  (*env)->DeleteLocalRef(env, request);
  if ((*env)->ExceptionCheck(env)) {
    (*env)->ExceptionClear(env);
    return 0;
  }
  return opened;
}

int dew_clipboard_copy(const char *value) {
  JNIEnv *env = attached();
  if (!env || !bridge.host) {
    return 0;
  }
  jstring request = java_text(env, value);
  if (!request) {
    return 0;
  }
  jboolean copied = (*env)->CallBooleanMethod(env, bridge.host, bridge.copy, request);
  (*env)->DeleteLocalRef(env, request);
  if ((*env)->ExceptionCheck(env)) {
    (*env)->ExceptionClear(env);
    return 0;
  }
  return copied;
}

void zx_dew_host_prepare(ZxRuntime *r, void *platform) {
  ZxAndroidContext *context = platform;
  if (!context || !context->env || !context->application) {
    DEW_LOG("prepare: no Android context; runtime continues without JVM seams");
    zx_dew_host_prepare_core(r, platform);
    return;
  }
  JNIEnv *env = context->env;
  jclass type = (*env)->FindClass(env, "com/ziran/modules/DewHost");
  if (!type) {
    if ((*env)->ExceptionCheck(env)) {
      (*env)->ExceptionDescribe(env);
      (*env)->ExceptionClear(env);
    }
    DEW_LOG("prepare: DewHost class not found; continuing without JVM seams");
    zx_dew_host_prepare_core(r, platform);
    return;
  }
  DEW_LOG("prepare: DewHost class found");
  jmethodID constructor =
      (*env)->GetMethodID(env, type, "<init>", "(Landroid/content/Context;)V");
  bridge.http =
      (*env)->GetMethodID(env, type, "http", "(Ljava/lang/String;)Ljava/lang/String;");
  bridge.open = (*env)->GetMethodID(env, type, "open", "(Ljava/lang/String;)Z");
  bridge.copy = (*env)->GetMethodID(env, type, "copy", "(Ljava/lang/String;)Z");
  jobject host = NULL;
  if (constructor && bridge.http && bridge.open && bridge.copy) {
    if ((*env)->ExceptionCheck(env)) {
      (*env)->ExceptionClear(env);
    }
    host = (*env)->NewObject(env, type, constructor, context->application);
  }
  (*env)->DeleteLocalRef(env, type);
  if ((*env)->ExceptionCheck(env)) {
    (*env)->ExceptionDescribe(env);
    (*env)->ExceptionClear(env);
    host = NULL;
  }
  if (!host) {
    DEW_LOG("prepare: JVM seam object unavailable; continuing without it");
    zx_dew_host_prepare_core(r, platform);
    return;
  }
  if ((*env)->GetJavaVM(env, &bridge.vm) != JNI_OK) {
    bridge.vm = NULL;
  }
  bridge.host = (*env)->NewGlobalRef(env, host);
  (*env)->DeleteLocalRef(env, host);
  if (!bridge.host) {
    bridge.vm = NULL;
    DEW_LOG("prepare: JVM seam retention failed; continuing without it");
    zx_dew_host_prepare_core(r, platform);
    return;
  }
  DEW_LOG("prepare: JVM seams ready");
  zx_dew_host_prepare_core(r, platform);
}

static void write_sink(void *host, const char *text, size_t length) {
  (void)host;
  (void)text;
  (void)length;
}

/* The installed image exports the API 1 service under its convention
   name. */
static ZxValue find_export(ZxRuntime *r, const char *name) {
  ZxProgram *program = &r->program;
  ZxModule *module = &program->modules[program->root];
  size_t length = strlen(name);
  for (uint32_t i = 0; i < module->export_count; i++) {
    ZxValue candidate = program->strings[module->exports[i].name];
    if (candidate.type == ZX_STRING && candidate.heap->length == length) {
      size_t j = 0;
      while (j < length && candidate.heap->text[j] == (unsigned char)name[j]) {
        j++;
      }
      if (j == length) {
        return *zx_global(r, program->root, module->exports[i].slot);
      }
    }
  }
  return zx_void();
}

static int boot(JNIEnv *env, jobject assets_manager, jstring directory,
                jobject context) {
  DEW_LOG("boot: starting");
  const char *root = (*env)->GetStringUTFChars(env, directory, NULL);
  if (!root) {
    DEW_LOG("boot: directory string unavailable");
    return 0;
  }
  setenv("XDG_DATA_HOME", root, 1);
  (*env)->ReleaseStringUTFChars(env, directory, root);
  jobject owner = (*env)->NewGlobalRef(env, context);
  if (!owner) {
    DEW_LOG("boot: context global reference failed");
    return 0;
  }
  AAssetManager *assets = AAssetManager_fromJava(env, assets_manager);
  if (!assets) {
    DEW_LOG("boot: native asset manager unavailable");
    return 0;
  }
  AAsset *asset = AAssetManager_open(assets, "app.zx", AASSET_MODE_BUFFER);
  if (!asset) {
    DEW_LOG("boot: app.zx asset missing");
    return 0;
  }
  off_t length = AAsset_getLength(asset);
  DEW_LOG("boot: app.zx is %lld bytes", (long long)length);
  if (length < 8 || length > 64 * 1024 * 1024) {
    AAsset_close(asset);
    DEW_LOG("boot: invalid ZX asset size");
    return 0;
  }
  void *bytes = malloc((size_t)length);
  const void *direct = bytes ? AAsset_getBuffer(asset) : NULL;
  if (!bytes || !direct) {
    free(bytes);
    AAsset_close(asset);
    DEW_LOG("boot: buffer for the ZX asset unavailable");
    return 0;
  }
  memcpy(bytes, direct, (size_t)length);
  AAsset_close(asset);
  memset(&machine, 0, sizeof machine);
  zx_load(&machine, bytes, (size_t)length);
  free(bytes);
  DEW_LOG("boot: image loaded (modules=%u strings=%u functions=%u)",
          machine.program.module_count, machine.program.string_count,
          machine.program.function_count);
  zx_host_prepare(&machine);
  machine.write = write_sink;
  ZxAndroidContext platform = {.env = env, .application = owner};
  DEW_LOG("boot: preparing services");
  ZIRAN_PREPARE_SERVICES(&machine, &platform);
  zx_native_bind(&machine);
  DEW_LOG("boot: native functions bound");
  zx_start(&machine);
  DEW_LOG("boot: runtime started");
  dew_service = find_export(&machine, "DewService");
  if (dew_service.type != ZX_FUNCTION) {
    ZxProgram *program = &machine.program;
    ZxModule *module = &program->modules[program->root];
    char names[512];
    size_t at = 0;
    names[0] = 0;
    for (uint32_t i = 0; i < module->export_count && at + 48 < sizeof names; i++) {
      ZxValue name = program->strings[module->exports[i].name];
      if (name.type != ZX_STRING) {
        continue;
      }
      if (i) {
        names[at++] = ' ';
      }
      for (size_t j = 0; j < name.heap->length && at + 8 < sizeof names; j++) {
        unsigned int unit = name.heap->text[j];
        names[at++] = unit < 128 ? (char)unit : '?';
      }
    }
    names[at] = 0;
    DEW_LOG("boot: DewService export missing; exports(%u): %s", module->export_count,
            names);
    return 0;
  }
  DEW_LOG("boot: DewService export ready");
  return 1;
}

JNIEXPORT jstring JNICALL Java_com_ziran_modules_DewProvider_nativeRequest(
    JNIEnv *env, jclass type, jobject assets_manager, jstring directory,
    jobject context, jstring request) {
  (void)type;
  pthread_mutex_lock(&dew_lock);
  if (!booted && !boot_failed) {
    DEW_LOG("request: booting the runtime");
    booted = boot(env, assets_manager, directory, context);
    boot_failed = !booted;
    if (boot_failed) {
      DEW_LOG("request: boot failed; every request answers null");
    }
  }
  jstring reply = NULL;
  if (booted) {
    const jchar *text = (*env)->GetStringChars(env, request, NULL);
    if (text) {
      jsize request_length = (*env)->GetStringLength(env, request);
      ZxValue ask = zx_string(&machine, text, (size_t)request_length);
      (*env)->ReleaseStringChars(env, request, text);
      DEW_LOG("request: calling DewService (%d chars)", (int)request_length);
      ZxValue answer = zx_call(&machine, dew_service, &ask, 1);
      if (answer.type == ZX_STRING) {
        DEW_LOG("request: reply of %zu chars", (size_t)answer.heap->length);
        reply = (*env)->NewString(env, answer.heap->text, (jsize)answer.heap->length);
      } else {
        DEW_LOG("request: DewService answered a non-string (type %d)",
                (int)answer.type);
      }
    } else {
      DEW_LOG("request: request string unavailable");
    }
  }
  pthread_mutex_unlock(&dew_lock);
  if (!reply) {
    DEW_LOG("request: answering null");
  }
  return reply;
}
