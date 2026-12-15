import Toybox.Graphics;
import Toybox.Lang;
import Toybox.WatchUi;

// Drawing helpers shared by the screens, and a simple list of tap targets.
module Ui {
    const ACCENT = 0x2A9D8F; // the app's teal
    const LIVE = 0xEB6263;   // running break
    const MUTE = 0x9A9C9F;
    const DARK = 0x2C2D30;
    const CENTER = Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER;

    function clear(dc as Graphics.Dc) as Void {
        dc.setColor(Graphics.COLOR_BLACK, Graphics.COLOR_BLACK);
        dc.clear();
    }

    function text(dc as Graphics.Dc, x, y, font, color, s as String) as Void {
        dc.setColor(color, Graphics.COLOR_TRANSPARENT);
        dc.drawText(x, y, font, s, CENTER);
    }

    /** Text fitted into a box of width w, at most two lines, centred on y. */
    function wrapped(dc as Graphics.Dc, x, y, w, font, color, s as String) as Void {
        var h = dc.getFontHeight(font) * 5 / 2;
        var fitted = Graphics.fitTextToArea(s, font, w, h, true);
        text(dc, x, y, font, color, fitted);
    }

    /**
     * A title fitted into width w: one line in a medium font, else two lines in a
     * smaller one, else three in a smaller one still (cut with "…"). [text, font, height]
     */
    function fitTitle(dc as Graphics.Dc, w, s as String, fonts as Array) as Array {
        var fitted = s;
        var font = fonts[0];
        for (var i = 0; i < fonts.size(); i++) {
            font = fonts[i];
            var last = i == fonts.size() - 1;
            fitted = Graphics.fitTextToArea(s, font, w, dc.getFontHeight(font) * (i + 1) + dc.getFontHeight(font) / 3, last);
            if (fitted != null && fitted.find("…") == null && fitted.length() > 0) { break; }
        }
        if (fitted == null) { fitted = ""; }
        return [fitted, font, dc.getTextDimensions(fitted, font)[1]];
    }

    /** A title (see fitTitle) whose block ends at y = bottom. Returns its height. */
    function title(dc as Graphics.Dc, x, bottom, w, color, s as String) as Number {
        return titleIn(dc, x, bottom, w, color, s, [Graphics.FONT_MEDIUM, Graphics.FONT_SMALL, Graphics.FONT_TINY]);
    }

    function titleIn(dc as Graphics.Dc, x, bottom, w, color, s as String, fonts as Array) as Number {
        var t = fitTitle(dc, w, s, fonts);
        text(dc, x, bottom - t[2] / 2, t[1], color, t[0]);
        return t[2];
    }

    /** True for a character the watch fonts can draw (not an emoji or its joiners and modifiers). */
    function drawableChar(c as Char) as Boolean {
        var n = c.toNumber();
        return n < 0x200B || (n > 0x200F && n < 0x2190 && n != 0x20E3);
    }

    /** The text without what the watch cannot draw: "A💪" → "A", "💪" → "". */
    function drawablePart(s as String) as String {
        var out = "";
        var chars = s.toCharArray();
        for (var i = 0; i < chars.size(); i++) {
            if (drawableChar(chars[i])) { out += chars[i].toString(); }
        }
        return out;
    }

    /** First letters of the first two words: "Leg day" → "LD", "Legs" → "L"; emoji are skipped. */
    function initials(name as String) as String {
        var out = "";
        var words = 0;
        var start = true;
        var chars = drawablePart(name).toCharArray();
        for (var i = 0; i < chars.size() && words < 2; i++) {
            var c = chars[i];
            if (c == ' ' || c == '-') { start = true; continue; }
            if (start) { out += c.toString().toUpper(); words++; start = false; }
        }
        return out.equals("") ? "?" : out;
    }

    /** "#2a9d8f" → 0x2A9D8F; grey if missing. */
    function color(hex) as Number {
        if (hex instanceof String && hex.length() == 7) {
            var n = hex.substring(1, 7).toNumberWithBase(16);
            if (n != null) { return n; }
        }
        return 0x686A6E;
    }

    /** A rounded tile on a colour, with a picture or text, like the app's thumbnails. */
    function tile(dc as Graphics.Dc, cx, cy, size, color as Number, label as String, image) as Void {
        var x = cx - size / 2, y = cy - size / 2;
        dc.setColor(color, Graphics.COLOR_TRANSPARENT);
        dc.fillRoundedRectangle(x, y, size, size, size / 4);
        if (image != null) {
            var b = size / 14 > 2 ? size / 14 : 2; // the colour shows as a border, as in the app
            dc.drawScaledBitmap(x + b, y + b, size - 2 * b, size - 2 * b, image);
            return;
        }
        var font = size > dc.getWidth() / 8 ? Graphics.FONT_SMALL : Graphics.FONT_TINY;
        text(dc, cx, cy, font, Graphics.COLOR_WHITE, label);
    }

    /** A pill button; returns its tap target [id, x, y, w, h]. */
    function pill(dc as Graphics.Dc, id as Symbol, cx, cy, w, h, fill, ink, label as String) as Array {
        var x = cx - w / 2, y = cy - h / 2;
        dc.setColor(fill, Graphics.COLOR_TRANSPARENT);
        dc.fillRoundedRectangle(x, y, w, h, h / 2);
        // The largest font that fits the button.
        var fonts = [Graphics.FONT_SMALL, Graphics.FONT_TINY, Graphics.FONT_XTINY];
        var font = fonts[0];
        for (var i = 0; i < fonts.size(); i++) {
            font = fonts[i];
            if (dc.getTextWidthInPixels(label, font) <= w - h / 2) { break; }
        }
        text(dc, cx, cy, font, ink, label);
        return [id, x, y, w, h];
    }

    /** A chevron pointing left (dir -1) or right (1); returns a generous tap target. */
    function chevron(dc as Graphics.Dc, id as Symbol, cx, cy, size, dir, color) as Array {
        dc.setColor(color, Graphics.COLOR_TRANSPARENT);
        dc.setPenWidth(size / 5 > 3 ? size / 5 : 3);
        var tip = cx + dir * size / 3, back = cx - dir * size / 3;
        dc.drawLine(back, cy - size / 2, tip, cy);
        dc.drawLine(tip, cy, back, cy + size / 2);
        dc.setPenWidth(1);
        return [id, cx - size * 3 / 2, cy - size * 2, size * 3, size * 4];
    }

    /** A dotted circle: an optional set. */
    function dottedCircle(dc as Graphics.Dc, x, y, r, color) as Void {
        dc.setColor(color, Graphics.COLOR_TRANSPARENT);
        dc.setPenWidth(2);
        for (var a = 0; a < 360; a += 45) {
            dc.drawArc(x, y, r, Graphics.ARC_COUNTER_CLOCKWISE, a, a + 22);
        }
        dc.setPenWidth(1);
    }

    /** Round button with a check mark or a cross. */
    function iconButton(dc as Graphics.Dc, id as Symbol, cx, cy, r, fill, check as Boolean) as Array {
        dc.setColor(fill, Graphics.COLOR_TRANSPARENT);
        dc.fillCircle(cx, cy, r);
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
        dc.setPenWidth(r / 6 > 3 ? r / 6 : 3);
        var s = r * 4 / 10;
        if (check) {
            dc.drawLine(cx - s, cy, cx - s / 3, cy + s * 2 / 3);
            dc.drawLine(cx - s / 3, cy + s * 2 / 3, cx + s, cy - s * 2 / 3);
        } else {
            dc.drawLine(cx - s, cy - s, cx + s, cy + s);
            dc.drawLine(cx - s, cy + s, cx + s, cy - s);
        }
        dc.setPenWidth(1);
        return [id, cx - r, cy - r, 2 * r, 2 * r];
    }

    /** A − or + stepper button. */
    function stepButton(dc as Graphics.Dc, id as Symbol, cx, cy, r, plus as Boolean) as Array {
        dc.setColor(DARK, Graphics.COLOR_TRANSPARENT);
        dc.fillCircle(cx, cy, r);
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
        dc.setPenWidth(r / 5 > 3 ? r / 5 : 3);
        var s = r / 2;
        dc.drawLine(cx - s, cy, cx + s, cy);
        if (plus) { dc.drawLine(cx, cy - s, cx, cy + s); }
        dc.setPenWidth(1);
        return [id, cx - r * 3 / 2, cy - r * 3 / 2, r * 3, r * 3];
    }

    /** The id of the tap target under (x, y), or null. */
    function hit(targets as Array, x as Number, y as Number) {
        for (var i = 0; i < targets.size(); i++) {
            var t = targets[i];
            if (x >= t[1] && x < t[1] + t[3] && y >= t[2] && y < t[2] + t[4]) { return t[0]; }
        }
        return null;
    }

    function tapOf(evt as WatchUi.ClickEvent) as Array {
        return evt.getCoordinates();
    }
}
