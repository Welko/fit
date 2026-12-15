import Toybox.Lang;

module Fmt {
    /** 1:02:03 style training time. */
    function clock(seconds as Number) as String {
        if (seconds < 0) { seconds = 0; }
        return Lang.format("$1$:$2$:$3$", [seconds / 3600, (seconds % 3600 / 60).format("%02d"), (seconds % 60).format("%02d")]);
    }

    /** 0:45 / 12:05 style break time. */
    function minutes(seconds as Number) as String {
        if (seconds < 0) { seconds = 0; }
        return Lang.format("$1$:$2$", [seconds / 60, (seconds % 60).format("%02d")]);
    }

    /** Seconds as on the phone: 45 → "45s", 90 → "1m 30s", 600 → "10m". */
    function seconds(total as Number) as String {
        var m = total / 60;
        var s = total % 60;
        if (m == 0) { return s + "s"; }
        return s == 0 ? m + "m" : m + "m " + s + "s";
    }

    /** Grams as kg with at most two decimals: 60000 → "60", 62500 → "62.5", 61250 → "61.25". */
    function kg(grams as Number or Long) as String {
        var g = grams.toLong();
        var neg = g < 0;
        if (neg) { g = -g; }
        var tens = (g + 5) / 10; // hundredths of a kg
        var whole = tens / 100;
        var frac = tens % 100;
        var s = whole.toString();
        if (frac != 0) {
            s += "." + (frac % 10 == 0 ? (frac / 10).toString() : frac.format("%02d"));
        }
        return neg ? "-" + s : s;
    }

    /** "3–4", "3" or "" for two numbers that may be missing. */
    function range(a, b) as String {
        if (a != null && b != null && a != b) { return a + "–" + b; }
        if (a != null) { return a.toString(); }
        if (b != null) { return b.toString(); }
        return "";
    }

    /** "3–4 × 8–10 · 60 kg", "3 × 45s", "3 sets". Empty when there is no target. */
    function target(t as Dictionary or Null, timed as Boolean) as String {
        if (t == null) { return ""; }
        var min = t["min"], max = t["max"];
        var value = "";
        if (min != null && max != null && min != max) {
            value = timed ? seconds(min) + "–" + seconds(max) : min + "–" + max;
        } else if (min != null || max != null) {
            var one = min != null ? min : max;
            value = timed ? seconds(one) : one.toString();
        }
        var sets = range(t["sets"], t["setsMax"]);
        var out = "";
        if (!sets.equals("") && !value.equals("")) { out = sets + " × " + value; }
        else if (!sets.equals("")) { out = sets + " sets"; }
        else if (!value.equals("")) { out = timed ? value : value + " reps"; }
        if (t["weightG"] != null) { out += (out.equals("") ? "" : " · ") + kg(t["weightG"]) + " kg"; }
        return out;
    }

    /** 12345 → "12,345". */
    function thousands(n as Number or Long) as String {
        var s = n.toString();
        var out = "";
        var count = 0;
        for (var i = s.length() - 1; i >= 0; i--) {
            out = s.substring(i, i + 1) + out;
            count++;
            if (count % 3 == 0 && i > 0) { out = "," + out; }
        }
        return out;
    }
}
