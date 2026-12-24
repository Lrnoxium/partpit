package com.atolyem.app;

import android.content.Context;
import android.content.SharedPreferences;

import java.util.Locale;

/** Kabuğun kendi metinleri için dil: arayüzde seçilen, seçilmediyse telefonun dili. Arayüzün metinleri dil/en.json dosyasındadır. */
final class Dil {
    private static volatile boolean english;

    private Dil() { }

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("dil", Context.MODE_PRIVATE); }

    static void load(Context c) {
        english = !"tr".equals(prefs(c).getString("kod", "tr".equals(Locale.getDefault().getLanguage()) ? "tr" : "en"));
    }

    static void set(Context c, String code) {
        english = "en".equals(code);
        if (!code().equals(prefs(c).getString("kod", ""))) prefs(c).edit().putString("kod", code()).apply();
    }

    static String code() { return english ? "en" : "tr"; }

    static String t(String tr, String en) { return english ? en : tr; }
}
