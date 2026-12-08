package com.ziran.modules;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import org.json.JSONArray;
import org.json.JSONObject;

/** Android platform seams for the Dew host: the C implementation in
    native.c performs every business step; this class only reaches the
    operating system through the JVM, which brings the system HTTPS
    certificate store, real ACTION_VIEW handoffs and the system clipboard. */
public final class DewHost {
    private static final int CONNECT_TIMEOUT_MS = 10000;
    private static final int READ_TIMEOUT_MS = 20000;
    private static final int BODY_MAX = 1048576;

    private final Context context;

    public DewHost(Context owner) {
        context = owner;
    }

    /** One synchronous exchange. The request carries {method, url, headers,
        body}; the reply carries {status, body} with a null body for an empty
        response and status 0 for a transport failure. */
    public String http(String request) {
        try {
            JSONObject query = new JSONObject(request);
            HttpURLConnection connection = (HttpURLConnection)
                new URL(query.getString("url")).openConnection();
            connection.setConnectTimeout(CONNECT_TIMEOUT_MS);
            connection.setReadTimeout(READ_TIMEOUT_MS);
            connection.setInstanceFollowRedirects(false);
            JSONArray headers = query.optJSONArray("headers");
            if (headers != null) {
                for (int i = 0; i < headers.length(); i++) {
                    String[] pair = headers.getString(i).split(":", 2);
                    if (pair.length == 2) {
                        connection.setRequestProperty(pair[0].trim(),
                                                      pair[1].trim());
                    }
                }
            }
            String body = query.isNull("body") ? null : query.getString("body");
            connection.setRequestMethod(query.getString("method"));
            if (body != null) {
                connection.setDoOutput(true);
                try (OutputStream out = connection.getOutputStream()) {
                    out.write(body.getBytes(StandardCharsets.UTF_8));
                }
            }
            int status = connection.getResponseCode();
            InputStream stream = status >= 400
                ? connection.getErrorStream() : connection.getInputStream();
            String text = stream == null ? null : read(stream);
            JSONObject reply = new JSONObject();
            reply.put("status", status);
            reply.put("body", text);
            return reply.toString();
        } catch (Exception failure) {
            return "{\"status\":0}";
        }
    }

    private static String read(InputStream stream) throws Exception {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        byte[] buffer = new byte[16384];
        int read;
        while ((read = stream.read(buffer)) > 0) {
            if (bytes.size() + read > BODY_MAX) {
                return null;
            }
            bytes.write(buffer, 0, read);
        }
        return bytes.size() == 0
            ? null : bytes.toString("UTF-8");
    }

    public boolean open(String url) {
        try {
            context.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))
                                      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            return true;
        } catch (Exception failure) {
            return false;
        }
    }

    public boolean copy(String value) {
        try {
            ClipboardManager clipboard = (ClipboardManager)
                context.getSystemService(Context.CLIPBOARD_SERVICE);
            if (clipboard == null) {
                return false;
            }
            clipboard.setPrimaryClip(ClipData.newPlainText("dew", value));
            return true;
        } catch (Exception failure) {
            return false;
        }
    }
}
