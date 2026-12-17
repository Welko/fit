import Toybox.Graphics;
import Toybox.Lang;
import Toybox.WatchUi;

// A list in the app's style (not the watch's own menus): rows with a title, a
// grey line under it and an optional coloured tile; the chosen row on a dark card.
// Rows: { "title", "sub", "tileColor" (Number or null), "tileText" }.
class ListView extends WatchUi.View {
    var heading as String;
    var rows as Array = [];
    var rowsOf as Method;
    var onChoose as Method;
    var sel as Number = 0;
    var targets as Array = [];
    var empty as String = "";

    function initialize(heading as String, rowsOf as Method, onChoose as Method) {
        View.initialize();
        self.heading = heading;
        self.rowsOf = rowsOf;
        self.onChoose = onChoose;
        rows = rowsOf.invoke() as Array;
    }

    function move(by as Number) as Void {
        var n = sel + by;
        if (n >= 0 && n < rows.size()) {
            sel = n;
            WatchUi.requestUpdate();
        }
    }

    function choose() as Void {
        if (rows.size() > 0) { onChoose.invoke(sel); }
    }

    function onUpdate(dc as Graphics.Dc) as Void {
        var w = dc.getWidth(), h = dc.getHeight();
        Ui.clear(dc);
        targets = [];
        rows = rowsOf.invoke() as Array;
        if (sel >= rows.size()) { sel = rows.size() > 0 ? rows.size() - 1 : 0; }
        if (rows.size() == 0) {
            Ui.wrapped(dc, w / 2, h / 2, w * 70 / 100, Graphics.FONT_SMALL, Ui.MUTE, empty);
            return;
        }
        var rowH = h * 24 / 100;
        for (var i = sel - 2; i <= sel + 2; i++) {
            if (i < 0 || i >= rows.size()) { continue; }
            var y = h / 2 + (i - sel) * rowH;
            drawRow(dc, rows[i], y, i == sel);
            targets.add([i, 0, y - rowH / 2, w, rowH]);
        }
        dc.setColor(Graphics.COLOR_BLACK, Graphics.COLOR_BLACK);
        dc.fillRectangle(0, 0, w, h * 19 / 100);
        Ui.text(dc, w / 2, h * 12 / 100, Graphics.FONT_XTINY, Ui.MUTE, heading);
    }

    function drawRow(dc as Graphics.Dc, row as Dictionary, y as Number, on as Boolean) as Void {
        var w = dc.getWidth(), h = dc.getHeight();
        if (on) {
            var ch = h * 20 / 100;
            dc.setColor(Ui.DARK, Graphics.COLOR_TRANSPARENT);
            dc.fillRoundedRectangle(w * 7 / 100, y - ch / 2, w * 86 / 100, ch, ch / 4);
        }
        var tx = w * 14 / 100;
        if (row["tileColor"] != null) {
            var size = w * 13 / 100;
            var x = w * 12 / 100;
            Ui.tile(dc, x + size / 2, y, size, row["tileColor"], row["tileText"], null);
            tx = x + size + w * 4 / 100;
        }
        var font = Graphics.FONT_SMALL;
        var maxW = w * 90 / 100 - tx;
        var title = Graphics.fitTextToArea(row["title"], font, maxW, dc.getFontHeight(font), true);
        var left = Graphics.TEXT_JUSTIFY_LEFT | Graphics.TEXT_JUSTIFY_VCENTER;
        var sub = row["sub"];
        if (sub == null || sub.equals("")) {
            dc.setColor(on ? Graphics.COLOR_WHITE : Ui.MUTE, Graphics.COLOR_TRANSPARENT);
            dc.drawText(tx, y, font, title, left);
            return;
        }
        var fh = dc.getFontHeight(font), sh = dc.getFontHeight(Graphics.FONT_XTINY);
        dc.setColor(on ? Graphics.COLOR_WHITE : Ui.MUTE, Graphics.COLOR_TRANSPARENT);
        dc.drawText(tx, y - sh / 2, font, title, left);
        dc.setColor(Ui.MUTE, Graphics.COLOR_TRANSPARENT);
        var subFitted = Graphics.fitTextToArea(sub, Graphics.FONT_XTINY, maxW, sh, true);
        dc.drawText(tx, y + fh / 2 - sh / 6, Graphics.FONT_XTINY, subFitted, left);
    }
}

class ListDelegate extends WatchUi.BehaviorDelegate {
    var view as ListView;

    function initialize(view as ListView) {
        BehaviorDelegate.initialize();
        self.view = view;
    }

    function onKey(evt as WatchUi.KeyEvent) as Boolean {
        var key = evt.getKey();
        if (key == WatchUi.KEY_ENTER) { view.choose(); return true; }
        if (key == WatchUi.KEY_UP) { view.move(-1); return true; }
        if (key == WatchUi.KEY_DOWN) { view.move(1); return true; }
        return false; // BACK: closes the list (the app, for the first screen)
    }

    function onSwipe(evt as WatchUi.SwipeEvent) as Boolean {
        var d = evt.getDirection();
        if (d == WatchUi.SWIPE_UP) { view.move(1); return true; }
        if (d == WatchUi.SWIPE_DOWN) { view.move(-1); return true; }
        return false;
    }

    /** Tapping the chosen row opens it; tapping another one chooses it. */
    function onTap(evt as WatchUi.ClickEvent) as Boolean {
        var xy = evt.getCoordinates();
        var i = Ui.hit(view.targets, xy[0], xy[1]);
        if (i == null) { return true; }
        if (i == view.sel) { view.choose(); } else { view.move((i as Number) - view.sel); }
        return true;
    }

    function onMenu() as Boolean {
        return true;
    }
}
