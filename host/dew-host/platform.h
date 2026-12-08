/* Platform seams of the Dew host. The weak definitions in native.c serve
   the POSIX desktop (libcurl, xdg-open, the X11 session clipboard); a
   platform build overrides each seam, as the Android bridge in android.c
   does with the JVM's real HTTPS stack, ACTION_VIEW and the system
   clipboard. */
#ifndef DEW_HOST_PLATFORM_H
#define DEW_HOST_PLATFORM_H

#include <stddef.h>

typedef struct {
  long status;
  char *body;
  size_t length;
} DewHttpResult;

/* One synchronous HTTP exchange. Success carries the HTTP status and the
   response body (NULL for an empty body); a transport failure answers 0
   with status 0. The caller releases result->body. */
int dew_http_perform(const char *method, const char *url,
                     const char *const headers[], size_t header_count,
                     const char *body, DewHttpResult *result);

/* Hand one URL to the platform opener; answers whether the handoff
   succeeded. */
int dew_open_url(const char *url);

/* Place one value on the platform clipboard; answers whether the platform
   accepted it. */
int dew_clipboard_copy(const char *value);

#endif
