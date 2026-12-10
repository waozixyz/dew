package com.ziran.modules;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Binder;
import android.os.Bundle;
import android.os.Process;

/**
   The shared Dew installation on Android: one exported provider per stable
    application ID serves every consumer over IPC (the contract in
    modules/app/README.md). Each call runs one DewService request through
    the real headless runtime and its linked dew-host provider.
 */
public final class DewProvider extends ContentProvider {
    static final String METHOD = "org.ziranlang.installedapp.request";
    static final String ID = "dew";
    static final int API = 1;

    static {
        System.loadLibrary("ziran");
    }

    private static native String nativeRequest(
        Object assetManager, String directory, Object context, String request);

    @Override
    public boolean onCreate() {
        return true;
    }

    @Override
    public Bundle call(String method, String argument, Bundle extras) {
        /* Callers deliver the api extra as a parcelled number; the adb
           content tool sends a Long on some platforms, and reading it as
           int alone answers 0 and silently rejects every request. */
        Object requested = extras == null ? null : extras.get("api");
        if (!METHOD.equals(method) || extras == null
            || !ID.equals(extras.getString("id")) || !(requested instanceof Number)
            || ((Number) requested).doubleValue() != API || argument == null) {
            return null;
        }
        Context context = getContext();
        // ContentProvider.call leaves authorization to the provider.
        if (context == null
            || (!"api".equals(argument)
                && context.getPackageManager().checkSignatures(
                       Binder.getCallingUid(), Process.myUid())
                    != PackageManager.SIGNATURE_MATCH)) {
            return null;
        }
        String reply;
        synchronized (DewProvider.class) {
            reply = nativeRequest(context.getAssets(),
                context.getFilesDir().getAbsolutePath(), context, argument);
        }
        if (reply == null) {
            return null;
        }
        Bundle answer = new Bundle();
        answer.putString("reply", reply);
        return answer;
    }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection,
        String[] arguments, String order) {
        return null;
    }

    @Override
    public String getType(Uri uri) {
        return null;
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) {
        return null;
    }

    @Override
    public int delete(Uri uri, String selection, String[] arguments) {
        return 0;
    }

    @Override
    public int update(
        Uri uri, ContentValues values, String selection, String[] arguments) {
        return 0;
    }
}
