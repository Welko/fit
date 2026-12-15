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

    /** Like wrapped(), but the text block ends at y = bottom, whether one or two lines. */
    function wrappedAbove(dc as Graphics.Dc, x, bottom, w, font, color, s as String) as Void {
        // A name that needs two lines uses the next smaller font.
        if (dc.getTextWidthInPixels(s, font) > w && font == Graphics.FONT_MEDIUM) { font = Graphics.FONT_SMALL; }
        var fitted = Graphics.fitTextToArea(s, font, w, dc.getFontHeight(font) * 5 / 2, true);
        var size = dc.getTextDimensions(fitted, font);
        text(dc, x, bottom - size[1] / 2, font, color, fitted);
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
    function hit(targets as Array, x as Number, y as Number) as Symbol or Null {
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
