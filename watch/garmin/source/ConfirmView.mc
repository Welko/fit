import Toybox.Graphics;
import Toybox.Lang;
import Toybox.System;
import Toybox.WatchUi;

// Screens 2 and 6b: a title, a line under it, and OK / Back.
class ConfirmView extends WatchUi.View {
    var title as String, sub as String, okLabel as String;
    var targets as Array = [];

    function initialize(title as String, sub as String, okLabel as String) {
        View.initialize();
        self.title = title;
        self.sub = sub;
        self.okLabel = okLabel;
    }

    function onUpdate(dc as Graphics.Dc) as Void {
        var w = dc.getWidth(), h = dc.getHeight();
        Ui.clear(dc);
        Ui.wrapped(dc, w / 2, h * 36 / 100, w * 72 / 100, Graphics.FONT_MEDIUM, Graphics.COLOR_WHITE, title);
        Ui.text(dc, w / 2, h * 53 / 100, Graphics.FONT_SMALL, Ui.MUTE, sub);
        var bw = w * 34 / 100, bh = h * 13 / 100, y = h * 72 / 100;
        targets = [
            Ui.pill(dc, :ok, w / 2 - bw / 2 - w / 80, y, bw, bh, Ui.ACCENT, Graphics.COLOR_WHITE, okLabel),
            Ui.pill(dc, :back, w / 2 + bw / 2 + w / 80, y, bw, bh, Ui.DARK, Graphics.COLOR_WHITE, "Back")
        ];
    }
}

class ConfirmDelegate extends WatchUi.BehaviorDelegate {
    var view as ConfirmView;
    var kind as Symbol;
    var data;

    function initialize(view as ConfirmView, kind as Symbol, data) {
        BehaviorDelegate.initialize();
        self.view = view;
        self.kind = kind;
        self.data = data;
    }

    function ok() as Void {
        var at = Model.now();
        if (kind == :start) {
            Model.startTraining(data, at);
            var tv = new TrainingView();
            WatchUi.popView(WatchUi.SLIDE_IMMEDIATE);
            WatchUi.switchToView(tv, new TrainingDelegate(tv), WatchUi.SLIDE_LEFT);
        } else {
            Model.finishTraining(at);
            Model.closeFinished();
            WatchUi.popView(WatchUi.SLIDE_IMMEDIATE);
            var menu = PlanMenu.create();
            WatchUi.switchToView(menu[0], menu[1], WatchUi.SLIDE_LEFT);
        }
    }

    function onKey(evt as WatchUi.KeyEvent) as Boolean {
        var key = evt.getKey();
        if (key == WatchUi.KEY_ENTER) { ok(); return true; }
        if (key == WatchUi.KEY_ESC) { WatchUi.popView(WatchUi.SLIDE_RIGHT); return true; }
        return false;
    }

    function onTap(evt as WatchUi.ClickEvent) as Boolean {
        var xy = evt.getCoordinates();
        var id = Ui.hit(view.targets, xy[0], xy[1]);
        if (id == :ok) { ok(); }
        else if (id == :back) { WatchUi.popView(WatchUi.SLIDE_RIGHT); }
        return true;
    }

    function onBack() as Boolean {
        WatchUi.popView(WatchUi.SLIDE_RIGHT);
        return true;
    }
}
