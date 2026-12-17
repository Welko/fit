import Toybox.Graphics;
import Toybox.Lang;
import Toybox.WatchUi;

// Before the first use: log in to Reps on the phone (Garmin Connect opens the page).
class LoginView extends WatchUi.View {
    var targets as Array = [];

    function initialize() {
        View.initialize();
    }

    function onUpdate(dc as Graphics.Dc) as Void {
        var w = dc.getWidth(), h = dc.getHeight();
        Ui.clear(dc);
        Ui.text(dc, w / 2, h * 30 / 100, Graphics.FONT_MEDIUM, Ui.ACCENT, "Reps");
        Ui.wrapped(dc, w / 2, h * 45 / 100, w * 70 / 100, Graphics.FONT_XTINY, Ui.MUTE, "Log in with your Reps account on your phone.");
        targets = [Ui.pill(dc, :login, w / 2, h * 64 / 100, w * 50 / 100, h * 13 / 100, Ui.ACCENT, Graphics.COLOR_WHITE, "Log in")];
        if (!Auth.status.equals("")) {
            Ui.wrapped(dc, w / 2, h * 80 / 100, w * 60 / 100, Graphics.FONT_XTINY, Graphics.COLOR_WHITE, Auth.status);
        }
    }
}

class LoginDelegate extends WatchUi.BehaviorDelegate {
    var view as LoginView;

    function initialize(view as LoginView) {
        BehaviorDelegate.initialize();
        self.view = view;
    }

    function login() as Void {
        Auth.start();
        WatchUi.requestUpdate();
    }

    function onKey(evt as WatchUi.KeyEvent) as Boolean {
        if (evt.getKey() == WatchUi.KEY_ENTER) { login(); return true; }
        return false; // BACK closes the app
    }

    function onTap(evt as WatchUi.ClickEvent) as Boolean {
        var xy = evt.getCoordinates();
        if (Ui.hit(view.targets, xy[0], xy[1]) == :login) { login(); }
        return true;
    }
}
