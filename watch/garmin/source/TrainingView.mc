import Toybox.Graphics;
import Toybox.Lang;
import Toybox.System;
import Toybox.Timer;
import Toybox.WatchUi;

// Screens 3, 5 and 6: one exercise at a time, then the end page.
class TrainingView extends WatchUi.View {
    var index as Number = 0;  // position in Model.entries(); == size() is the end page
    // What is on screen, so it stays there when the list changes (an exercise added on the phone).
    var key as String or Null = null;
    var targets as Array = [];
    var timer as Timer.Timer or Null;

    function initialize() {
        View.initialize();
    }

    function onShow() as Void {
        timer = new Timer.Timer();
        timer.start(method(:tick), 1000, true);
    }

    function onHide() as Void {
        if (timer != null) { timer.stop(); timer = null; }
    }

    function tick() as Void {
        WatchUi.requestUpdate();
    }

    function count() as Number {
        return Model.entries().size();
    }

    function move(by as Number) as Void {
        var list = Model.entries();
        var n = index + by;
        if (n < 0 || n > list.size()) { return; }
        index = n;
        key = n < list.size() ? keyOf(list[n]) : "end";
        WatchUi.requestUpdate();
    }

    function showEnd() as Void {
        index = count();
        key = "end";
        WatchUi.requestUpdate();
    }

    /** An exercise in the training by its row id, a planned one by its exercise. */
    function keyOf(e as Dictionary) as String {
        return e["item"] != null ? e["item"]["clientId"] : "plan:" + e["exerciseId"];
    }

    /** Stays on this exercise of the training (e.g. a planned one that just got its first set). */
    function follow(clientId as String) as Void {
        key = clientId;
    }

    /** Finds what was on screen again after the list changed. */
    function place(list as Array) as Void {
        if (key == null) { return; }
        if (key.equals("end")) { index = list.size(); return; }
        for (var i = 0; i < list.size(); i++) {
            if (key.equals(keyOf(list[i]))) { index = i; return; }
        }
    }

    function entry() as Dictionary or Null {
        var list = Model.entries();
        return index < list.size() ? list[index] : null;
    }

    function onUpdate(dc as Graphics.Dc) as Void {
        var w = dc.getWidth(), h = dc.getHeight();
        var at = Model.now();
        Ui.clear(dc);
        targets = [];
        if (!Model.running()) { return; } // finished on the phone: the plans come next
        var list = Model.entries();
        place(list);
        if (index > list.size()) { index = list.size(); }

        var clock = Fmt.clock(Model.seconds(at - Model.training["start"]));
        var top = index < list.size() ? clock + " · " + (index + 1) + " / " + list.size() : clock;
        Ui.text(dc, w / 2, h * 15 / 100, Graphics.FONT_XTINY, Ui.MUTE, top);

        var arrow = w * 6 / 100;
        if (index > 0) { targets.add(Ui.chevron(dc, :prev, w * 7 / 100, h * 45 / 100, arrow, -1, Graphics.COLOR_WHITE)); }
        if (index < list.size()) { targets.add(Ui.chevron(dc, :next, w * 93 / 100, h * 45 / 100, arrow, 1, Graphics.COLOR_WHITE)); }

        if (index < list.size()) { drawExercise(dc, list[index]); } else { drawEnd(dc); }
        if (!Auth.loggedIn() && Demo.SCENE == 0) {
            // Kept on the watch; sent after the next login (offered once the training is finished).
            Ui.text(dc, w / 2, h * 89 / 100, Graphics.FONT_XTINY, Ui.LIVE, "Logged out");
        }

        var bw = w * 34 / 100, bh = h * 13 / 100, y = h * 76 / 100;
        if (index >= list.size()) {
            // The end page has only Finish.
            targets.add(Ui.pill(dc, :main, w / 2, y, bw, bh, Ui.ACCENT, Graphics.COLOR_WHITE, "Finish"));
            return;
        }
        // Break running: the left button shows its time, the right one ends it.
        var brk = Model.runningBreak();
        var lx = w / 2 - bw / 2 - w / 80, rx = w / 2 + bw / 2 + w / 80;
        if (brk != null) {
            dc.setColor(Ui.LIVE, Graphics.COLOR_TRANSPARENT);
            dc.setPenWidth(3);
            dc.drawRoundedRectangle(lx - bw / 2, y - bh / 2, bw, bh, bh / 2);
            dc.setPenWidth(1);
            Ui.text(dc, lx, y, Graphics.FONT_SMALL, Ui.LIVE, Fmt.minutes(Model.seconds(at - brk["breakStartedAt"])));
            targets.add(Ui.pill(dc, :brk, rx, y, bw, bh, Ui.LIVE, Graphics.COLOR_WHITE, "Resume"));
        } else {
            targets.add(Ui.pill(dc, :main, lx, y, bw, bh, Ui.ACCENT, Graphics.COLOR_WHITE, "Log"));
            targets.add(Ui.pill(dc, :brk, rx, y, bw, bh, Ui.DARK, Graphics.COLOR_WHITE, "Break"));
        }
    }

    function drawExercise(dc as Graphics.Dc, e as Dictionary) as Void {
        var w = dc.getWidth(), h = dc.getHeight();
        var ex = Model.exercise(e["exerciseId"]);
        var timed = "time".equals(ex["measure"]);
        Ui.titleIn(dc, w / 2, h * 42 / 100, w * 74 / 100, Graphics.COLOR_WHITE, ex["name"],
            [Graphics.FONT_MEDIUM, Graphics.FONT_SMALL, Graphics.FONT_TINY]);
        var target = Model.targetFor(e["exerciseId"]);
        var line = Fmt.target(target, timed);
        if (!line.equals("")) { Ui.text(dc, w / 2, h * 48 / 100, Graphics.FONT_XTINY, Ui.MUTE, line); }

        // Dots: filled = logged, open = planned, dotted = optional (up to sets_max).
        var logged = e["item"] != null ? Model.loggedSets(e["item"]).size() : 0;
        var planned = target != null && target["sets"] != null ? target["sets"] : 0;
        var most = target != null && target["setsMax"] != null ? target["setsMax"] : planned;
        var n = logged > most ? logged : most;
        if (n == 0) { return; }
        var r = w * 22 / 1000;
        var gap = r * 7 / 2;
        if (n * gap > w * 60 / 100) { gap = w * 60 / 100 / n; r = gap * 2 / 7; }
        var x0 = w / 2 - (n - 1) * gap / 2, y = h * 59 / 100;
        for (var i = 0; i < n; i++) {
            var x = x0 + i * gap;
            if (i < logged) {
                dc.setColor(Ui.ACCENT, Graphics.COLOR_TRANSPARENT);
                dc.fillCircle(x, y, r);
            } else if (i < planned) {
                dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
                dc.setPenWidth(2);
                dc.drawCircle(x, y, r);
                dc.setPenWidth(1);
            } else {
                Ui.dottedCircle(dc, x, y, r, Ui.MUTE);
            }
        }
    }

    function drawEnd(dc as Graphics.Dc) as Void {
        var w = dc.getWidth(), h = dc.getHeight();
        var s = Model.summary();
        var ex = s["exercises"], sets = s["sets"];
        Ui.text(dc, w / 2, h * 31 / 100, Graphics.FONT_MEDIUM, Graphics.COLOR_WHITE, ex + (ex == 1 ? " exercise" : " exercises"));
        Ui.text(dc, w / 2, h * 44 / 100, Graphics.FONT_SMALL, Graphics.COLOR_WHITE, sets + (sets == 1 ? " set" : " sets"));
        var kg = (s["volumeG"] as Long) / 1000;
        Ui.text(dc, w / 2, h * 56 / 100, Graphics.FONT_SMALL, Ui.MUTE, Fmt.thousands(kg) + " kg");
    }
}

class TrainingDelegate extends WatchUi.BehaviorDelegate {
    var view as TrainingView;

    function initialize(view as TrainingView) {
        BehaviorDelegate.initialize();
        self.view = view;
    }

    /** START / Log: log a set, or Finish on the end page. Does nothing while a break runs. */
    function main() as Void {
        if (!Model.running()) { return; }
        var e = view.entry();
        if (e != null && Model.runningBreak() != null) { return; }
        if (e == null) {
            var cv = new ConfirmView("Finish training?", "", "Finish");
            Nav.push(cv, new ConfirmDelegate(cv, :finish, null), WatchUi.SLIDE_LEFT);
            return;
        }
        var lv = new LogView(e);
        Nav.push(lv, new LogDelegate(lv), WatchUi.SLIDE_UP);
    }

    /** BACK: Break, or Resume (ends the break) while one runs. Finishing ends a running break too. */
    function breakKey() as Void {
        if (!Model.running()) { return; }
        var at = Model.now();
        if (view.entry() == null && Model.runningBreak() == null) { return; } // no Break on the end page
        if (Model.runningBreak() != null) { Model.endBreaks(at); } else { Model.takeBreak(at); }
        WatchUi.requestUpdate();
    }

    function onKey(evt as WatchUi.KeyEvent) as Boolean {
        var key = evt.getKey();
        if (key == WatchUi.KEY_ENTER) { main(); return true; }
        if (key == WatchUi.KEY_ESC) { breakKey(); return true; }
        if (key == WatchUi.KEY_UP) { view.move(-1); return true; }
        if (key == WatchUi.KEY_DOWN) { view.move(1); return true; }
        return false;
    }

    function onTap(evt as WatchUi.ClickEvent) as Boolean {
        var xy = evt.getCoordinates();
        var id = Ui.hit(view.targets, xy[0], xy[1]);
        if (id == :main) { main(); }
        else if (id == :brk) { breakKey(); }
        else if (id == :prev) { view.move(-1); }
        else if (id == :next) { view.move(1); }
        return true;
    }

    function onSwipe(evt as WatchUi.SwipeEvent) as Boolean {
        var d = evt.getDirection();
        if (d == WatchUi.SWIPE_LEFT || d == WatchUi.SWIPE_UP) { view.move(1); return true; }
        if (d == WatchUi.SWIPE_RIGHT || d == WatchUi.SWIPE_DOWN) { view.move(-1); return true; }
        return false;
    }

    function onBack() as Boolean {
        breakKey();
        return true;
    }

    /** Hold UP (hold BACK on two-button watches): Finish, Exit. */
    function onMenu() as Boolean {
        TrainingMenu.open(view);
        return true;
    }
}

// Hold UP: Finish (to the end page), Exit (the training keeps running) or Back.
module TrainingMenu {
    function create(view as TrainingView) as [WatchUi.Views, WatchUi.InputDelegates] {
        var mv = new TrainingMenuView();
        return [mv, new TrainingMenuDelegate(mv, view)];
    }

    function open(view as TrainingView) as Void {
        var m = create(view);
        Nav.push(m[0], m[1], WatchUi.SLIDE_UP);
    }
}

class TrainingMenuView extends WatchUi.View {
    var targets as Array = [];
    var focus as Number = 2; // 0 Finish, 1 Exit, 2 Back: moved with UP/DOWN, pressed with START

    function initialize() {
        View.initialize();
    }

    function onUpdate(dc as Graphics.Dc) as Void {
        var w = dc.getWidth(), h = dc.getHeight();
        Ui.clear(dc);
        var bw = w * 62 / 100, bh = h * 13 / 100;
        var white = Graphics.COLOR_WHITE;
        Ui.text(dc, w / 2, h * 17 / 100, Graphics.FONT_SMALL, Ui.MUTE, "Training");
        targets = [
            Ui.pill(dc, :finish, w / 2, h * 35 / 100, bw, bh, Ui.ACCENT, white, "Finish"),
            Ui.pill(dc, :exit, w / 2, h * 52 / 100, bw, bh, Ui.DARK, white, "Exit"),
            Ui.pill(dc, :back, w / 2, h * 69 / 100, bw, bh, Ui.DARK, white, "Back")
        ];
        // On watches with UP/DOWN, an outline shows which button START presses.
        if ((System.getDeviceSettings().inputButtons & System.BUTTON_INPUT_DOWN) == 0) { return; }
        var t = targets[focus];
        var g = w / 70 + 2;
        dc.setColor(white, Graphics.COLOR_TRANSPARENT);
        dc.setPenWidth(3);
        dc.drawRoundedRectangle(t[1] - g, t[2] - g, t[3] + 2 * g, t[4] + 2 * g, (t[4] + 2 * g) / 2);
        dc.setPenWidth(1);
    }
}

class TrainingMenuDelegate extends WatchUi.BehaviorDelegate {
    var view as TrainingMenuView;
    var training as TrainingView;

    function initialize(view as TrainingMenuView, training as TrainingView) {
        BehaviorDelegate.initialize();
        self.view = view;
        self.training = training;
    }

    function act(id) as Void {
        if (id == :finish) {
            Nav.pop(WatchUi.SLIDE_DOWN);
            training.showEnd();
        } else if (id == :exit) {
            System.exit();
        } else if (id == :back) {
            Nav.pop(WatchUi.SLIDE_DOWN);
        }
    }

    /** UP/DOWN move the ring, START presses that button, BACK goes back to the training. */
    function onKey(evt as WatchUi.KeyEvent) as Boolean {
        var key = evt.getKey();
        if (key == WatchUi.KEY_ENTER) { act([:finish, :exit, :back][view.focus]); return true; }
        if (key == WatchUi.KEY_ESC) { act(:back); return true; }
        if (key == WatchUi.KEY_DOWN) { view.focus = (view.focus + 1) % 3; WatchUi.requestUpdate(); return true; }
        if (key == WatchUi.KEY_UP) { view.focus = (view.focus + 2) % 3; WatchUi.requestUpdate(); return true; }
        return true;
    }

    function onTap(evt as WatchUi.ClickEvent) as Boolean {
        var xy = evt.getCoordinates();
        act(Ui.hit(view.targets, xy[0], xy[1]));
        return true;
    }

    function onBack() as Boolean {
        act(:back);
        return true;
    }

    /** Holding UP again closes the menu. */
    function onMenu() as Boolean {
        act(:back);
        return true;
    }
}
