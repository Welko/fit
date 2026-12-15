import Toybox.Graphics;
import Toybox.Lang;
import Toybox.WatchUi;

// Screen 1: pick a plan, in the app's style (not the watch's own list).
// Only shown when no training is running.
module PlanMenu {
    function create() as [WatchUi.Views, WatchUi.InputDelegates] {
        var view = new PlanListView();
        return [view, new PlanListDelegate(view)];
    }

    /** "#2a9d8f" → 0x2A9D8F; grey if missing. */
    function color(hex) as Number {
        if (hex instanceof String && hex.length() == 7) {
            var n = hex.substring(1, 7).toNumberWithBase(16);
            if (n != null) { return n; }
        }
        return 0x686A6E;
    }

    function exercisesText(plan as Dictionary) as String {
        var n = (plan["items"] as Array).size();
        return n + (n == 1 ? " exercise" : " exercises");
    }
}

class PlanListView extends WatchUi.View {
    var sel as Number = 0;
    var targets as Array = [];

    function initialize() {
        View.initialize();
    }

    function move(by as Number) as Void {
        var n = sel + by;
        if (n >= 0 && n < Model.plans.size()) {
            sel = n;
            WatchUi.requestUpdate();
        }
    }

    function onUpdate(dc as Graphics.Dc) as Void {
        var w = dc.getWidth(), h = dc.getHeight();
        Ui.clear(dc);
        targets = [];
        if (Model.plans.size() == 0) {
            Ui.wrapped(dc, w / 2, h / 2, w * 70 / 100, Graphics.FONT_SMALL, Ui.MUTE, "No plans yet. Make them in the Reps app.");
            return;
        }
        var rowH = h * 24 / 100;
        for (var i = sel - 2; i <= sel + 2; i++) {
            if (i < 0 || i >= Model.plans.size()) { continue; }
            var y = h / 2 + (i - sel) * rowH;
            drawRow(dc, Model.plans[i], y, i == sel);
            targets.add([i, 0, y - rowH / 2, w, rowH]);
        }
        // A fade at the top for the title.
        dc.setColor(Graphics.COLOR_BLACK, Graphics.COLOR_BLACK);
        dc.fillRectangle(0, 0, w, h * 19 / 100);
        Ui.text(dc, w / 2, h * 12 / 100, Graphics.FONT_XTINY, Ui.MUTE, "Plans");
    }

    function drawRow(dc as Graphics.Dc, plan as Dictionary, y as Number, on as Boolean) as Void {
        var w = dc.getWidth(), h = dc.getHeight();
        if (on) {
            // The chosen plan sits on a card, like a selected row in the app.
            var ch = h * 20 / 100;
            dc.setColor(Ui.DARK, Graphics.COLOR_TRANSPARENT);
            dc.fillRoundedRectangle(w * 7 / 100, y - ch / 2, w * 86 / 100, ch, ch / 4);
        }
        var size = w * 13 / 100;
        var x = w * 12 / 100;
        dc.setColor(PlanMenu.color(plan["color"]), Graphics.COLOR_TRANSPARENT);
        dc.fillRoundedRectangle(x, y - size / 2, size, size, size / 4);
        var abbr = plan["abbr"] instanceof String ? plan["abbr"] : "";
        Ui.text(dc, x + size / 2, y, Graphics.FONT_TINY, Graphics.COLOR_WHITE, abbr);
        var tx = x + size + w * 4 / 100;
        var maxW = w * 90 / 100 - tx;
        var font = Graphics.FONT_SMALL;
        var name = Graphics.fitTextToArea(plan["name"], font, maxW, dc.getFontHeight(font), true);
        var fh = dc.getFontHeight(font), sh = dc.getFontHeight(Graphics.FONT_XTINY);
        var left = Graphics.TEXT_JUSTIFY_LEFT | Graphics.TEXT_JUSTIFY_VCENTER;
        dc.setColor(on ? Graphics.COLOR_WHITE : Ui.MUTE, Graphics.COLOR_TRANSPARENT);
        dc.drawText(tx, y - sh / 2, font, name, left);
        dc.setColor(Ui.MUTE, Graphics.COLOR_TRANSPARENT);
        dc.drawText(tx, y + fh / 2 - sh / 6, Graphics.FONT_XTINY, PlanMenu.exercisesText(plan), left);
    }

    function choose() as Void {
        if (Model.plans.size() == 0) { return; }
        var plan = Model.plans[sel];
        var view = new ConfirmView(plan["name"], PlanMenu.exercisesText(plan), "Start");
        WatchUi.pushView(view, new ConfirmDelegate(view, :start, plan["id"]), WatchUi.SLIDE_LEFT);
    }
}

class PlanListDelegate extends WatchUi.BehaviorDelegate {
    var view as PlanListView;

    function initialize(view as PlanListView) {
        BehaviorDelegate.initialize();
        self.view = view;
    }

    function onKey(evt as WatchUi.KeyEvent) as Boolean {
        var key = evt.getKey();
        if (key == WatchUi.KEY_ENTER) { view.choose(); return true; }
        if (key == WatchUi.KEY_UP) { view.move(-1); return true; }
        if (key == WatchUi.KEY_DOWN) { view.move(1); return true; }
        return false; // BACK closes the app
    }

    function onSwipe(evt as WatchUi.SwipeEvent) as Boolean {
        var d = evt.getDirection();
        if (d == WatchUi.SWIPE_UP) { view.move(1); return true; }
        if (d == WatchUi.SWIPE_DOWN) { view.move(-1); return true; }
        return false;
    }

    /** Tapping the chosen plan opens it; tapping another one chooses it. */
    function onTap(evt as WatchUi.ClickEvent) as Boolean {
        var xy = evt.getCoordinates();
        var i = Ui.hit(view.targets, xy[0], xy[1]);
        if (i == null) { return true; }
        if (i == view.sel) { view.choose(); } else { view.move((i as Number) - view.sel); }
        return true;
    }
}
