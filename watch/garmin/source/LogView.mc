import Toybox.Graphics;
import Toybox.Lang;
import Toybox.WatchUi;

// Screen 4: log a set with two steppers, reps (or seconds) and kg.
class LogView extends WatchUi.View {
    var entry as Dictionary;
    var value as Number or Null; // null: empty (stepping down to 0 clears it, js/steps.js)
    var weightG as Number or Null;
    var focus as Number = 0; // 0 = reps/seconds, 1 = kg
    var timed as Boolean;
    var targets as Array = [];

    function initialize(entry as Dictionary) {
        View.initialize();
        self.entry = entry;
        timed = Model.isTimed(entry["exerciseId"]);
        var start = Model.prefill(entry);
        value = start[0];
        weightG = start[1];
    }

    function setNumber() as Number {
        var item = entry["item"];
        return (item != null ? Model.loggedSets(item).size() : 0) + 1;
    }

    function step(by as Number) as Void {
        if (focus == 0) {
            var s = timed ? 5 : 1;
            value = by > 0 ? Steps.up(value, s) : Steps.down(value, s);
        } else {
            weightG = by > 0 ? Steps.up(weightG, Model.weightStepG) : Steps.down(weightG, Model.weightStepG);
        }
        WatchUi.requestUpdate();
    }

    function onUpdate(dc as Graphics.Dc) as Void {
        var w = dc.getWidth(), h = dc.getHeight();
        Ui.clear(dc);
        targets = [];
        var name = Model.exercise(entry["exerciseId"])["name"];
        Ui.text(dc, w / 2, h * 13 / 100, Graphics.FONT_XTINY, Ui.MUTE, "Set " + setNumber());
        Ui.wrapped(dc, w / 2, h * 21 / 100, w * 60 / 100, Graphics.FONT_XTINY, Graphics.COLOR_WHITE, name);
        row(dc, 0, h * 40 / 100, value == null ? "–" : timed ? Fmt.seconds(value as Number) : (value as Number).toString(), timed || value == null ? "" : "reps");
        row(dc, 1, h * 62 / 100, weightG == null ? "–" : Fmt.kg(weightG as Number), weightG == null ? "" : "kg");
        var r = w * 8 / 100, y = h * 84 / 100;
        targets.add(Ui.iconButton(dc, :cancel, w / 2 - r * 3 / 2, y, r, Ui.DARK, false));
        targets.add(Ui.iconButton(dc, :save, w / 2 + r * 3 / 2, y, r, Ui.ACCENT, true));
    }

    function row(dc as Graphics.Dc, n as Number, y as Number, s as String, unit as String) as Void {
        var w = dc.getWidth();
        var on = focus == n;
        var bw = w * 44 / 100, bh = w * 17 / 100;
        if (on) {
            dc.setColor(Ui.ACCENT, Graphics.COLOR_TRANSPARENT);
            dc.setPenWidth(3);
            dc.drawRoundedRectangle(w / 2 - bw / 2, y - bh / 2, bw, bh, bh / 4);
            dc.setPenWidth(1);
        }
        var label = unit.equals("") ? s : s + " " + unit;
        Ui.text(dc, w / 2, y, Graphics.FONT_MEDIUM, on ? Graphics.COLOR_WHITE : Ui.MUTE, label);
        targets.add([n == 0 ? :field0 : :field1, w / 2 - bw / 2, y - bh / 2, bw, bh]);
        var r = w * 6 / 100;
        targets.add(Ui.stepButton(dc, n == 0 ? :minus0 : :minus1, w / 2 - bw / 2 - r * 3 / 2, y, r, false));
        targets.add(Ui.stepButton(dc, n == 0 ? :plus0 : :plus1, w / 2 + bw / 2 + r * 3 / 2, y, r, true));
    }

    function save() as Void {
        // No reps (or seconds): nothing to log, like an empty row on the phone.
        if (Model.running() && value != null) {
            var item = Model.logSet(entry, value as Number, weightG, Model.now());
            if (Nav.trainingView != null) { Nav.trainingView.follow(item["clientId"]); }
        }
        Nav.pop(WatchUi.SLIDE_DOWN);
    }
}

class LogDelegate extends WatchUi.BehaviorDelegate {
    var view as LogView;

    function initialize(view as LogView) {
        BehaviorDelegate.initialize();
        self.view = view;
    }

    function onKey(evt as WatchUi.KeyEvent) as Boolean {
        var key = evt.getKey();
        if (key == WatchUi.KEY_UP) { view.step(1); return true; }
        if (key == WatchUi.KEY_DOWN) { view.step(-1); return true; }
        if (key == WatchUi.KEY_ESC) { Nav.pop(WatchUi.SLIDE_DOWN); return true; }
        if (key == WatchUi.KEY_ENTER) {
            // START moves from reps to kg, then saves.
            if (view.focus == 0) { view.focus = 1; WatchUi.requestUpdate(); } else { view.save(); }
            return true;
        }
        return false;
    }

    function onTap(evt as WatchUi.ClickEvent) as Boolean {
        var xy = evt.getCoordinates();
        var id = Ui.hit(view.targets, xy[0], xy[1]);
        if (id == :save) { view.save(); }
        else if (id == :cancel) { Nav.pop(WatchUi.SLIDE_DOWN); }
        else if (id == :minus0 || id == :plus0 || id == :field0) { view.focus = 0; if (id != :field0) { view.step(id == :plus0 ? 1 : -1); } }
        else if (id == :minus1 || id == :plus1 || id == :field1) { view.focus = 1; if (id != :field1) { view.step(id == :plus1 ? 1 : -1); } }
        WatchUi.requestUpdate();
        return true;
    }

    function onSwipe(evt as WatchUi.SwipeEvent) as Boolean {
        return true; // no accidental paging while logging
    }

    function onBack() as Boolean {
        Nav.pop(WatchUi.SLIDE_DOWN);
        return true;
    }

    function onMenu() as Boolean {
        return true;
    }
}
