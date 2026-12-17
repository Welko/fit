import Toybox.Lang;
import Toybox.Time;
import Toybox.Time.Gregorian;

// Times as the server writes them ("2026-12-17T10:00:00.123+00:00") and back
// ("2026-12-17T10:00:00.123Z"), in milliseconds since 1970 (Long).
module Iso {
    function fromMs(ms) as String or Null {
        if (ms == null) { return null; }
        var l = ms.toLong();
        var sec = l / 1000l;
        var milli = (l - sec * 1000l).toNumber();
        if (milli < 0) { sec -= 1; milli += 1000; }
        var i = Gregorian.utcInfo(new Time.Moment(sec.toNumber()), Time.FORMAT_SHORT);
        return Lang.format("$1$-$2$-$3$T$4$:$5$:$6$.$7$Z", [
            (i.year as Number).format("%04d"), (i.month as Number).format("%02d"), i.day.format("%02d"),
            i.hour.format("%02d"), i.min.format("%02d"), i.sec.format("%02d"), milli.format("%03d")]);
    }

    /** Milliseconds, or null for null or text that is not a time. */
    function toMs(s) as Long or Null {
        if (!(s instanceof String) || s.length() < 19) { return null; }
        var year = s.substring(0, 4).toNumber(), month = s.substring(5, 7).toNumber(), day = s.substring(8, 10).toNumber();
        var hour = s.substring(11, 13).toNumber(), minute = s.substring(14, 16).toNumber(), second = s.substring(17, 19).toNumber();
        if (year == null || month == null || day == null || hour == null || minute == null || second == null) { return null; }
        var m = Gregorian.moment({ :year => year, :month => month, :day => day, :hour => hour, :minute => minute, :second => second });
        var ms = m.value().toLong() * 1000l;
        var i = 19;
        var n = s.length();
        if (i < n && s.substring(i, i + 1).equals(".")) {
            // Fractions of a second: milliseconds are kept, finer digits dropped.
            i++;
            var digits = 0, frac = 0;
            while (i < n) {
                var d = s.substring(i, i + 1).toNumber();
                var c = s.substring(i, i + 1);
                if (d == null || c.equals("+") || c.equals("-")) { break; }
                if (digits < 3) { frac = frac * 10 + d; digits++; }
                i++;
            }
            while (digits < 3) { frac *= 10; digits++; }
            ms += frac;
        }
        if (i < n) {
            var sign = s.substring(i, i + 1);
            if (sign.equals("+") || sign.equals("-")) {
                var oh = s.substring(i + 1, i + 3).toNumber();
                var om = s.length() >= i + 6 ? s.substring(i + 4, i + 6).toNumber() : 0;
                if (oh == null) { oh = 0; }
                if (om == null) { om = 0; }
                var offset = (oh * 60 + om).toLong() * 60000l;
                ms = sign.equals("+") ? ms - offset : ms + offset;
            }
        }
        return ms;
    }
}
