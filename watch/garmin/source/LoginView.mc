import Toybox.Graphics;
import Toybox.Lang;
import Toybox.WatchUi;

// Before the first use: Log in shows a code to type in Reps on the phone.
class LoginView extends WatchUi.View {
    var targets as Array = [];

    function initialize() {
        View.initialize();
    }

    function onUpdate(dc as Graphics.Dc) as Void {
        var w = dc.getWidth(), h = dc.getHeight();
        Ui.clear(dc);
        targets = [];
        var p = Auth.pairing;
        if (p != null) {
            var code = p["code"] as String;
            Ui.text(dc, w / 2, h * 22 / 100, Graphics.FONT_XTINY, Ui.MUTE, "In Reps on your phone:");
            Ui.text(dc, w / 2, h * 31 / 100, Graphics.FONT_XTINY, Graphics.COLOR_WHITE, "Settings › Add Garmin");
            Ui.text(dc, w / 2, h * 52 / 100, Graphics.FONT_NUMBER_MEDIUM, Ui.ACCENT, code.substring(0, 3) + " " + code.substring(3, 6));
            Ui.text(dc, w / 2, h * 72 / 100, Graphics.FONT_XTINY, Ui.MUTE, "Waiting for the phone…");
            return;
        }
        Ui.text(dc, w / 2, h * 30 / 100, Graphics.FONT_MEDIUM, Ui.ACCENT, "Reps");
        Ui.text(dc, w / 2, h * 45 / 100, Graphics.FONT_XTINY, Ui.MUTE, "Connect to your Reps account");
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
        if (Auth.pairing != null) { return; }
        Auth.start();
        WatchUi.requestUpdate();
    }

    function onKey(evt as WatchUi.KeyEvent) as Boolean {
        if (evt.getKey() == WatchUi.KEY_ENTER) { login(); return true; }
        if (evt.getKey() == WatchUi.KEY_ESC && Auth.pairing != null) {
            // Back while a code is shown: stop waiting.
            Auth.pairing = null;
            Auth.stopAsking();
            WatchUi.requestUpdate();
            return true;
        }
        return false; // BACK closes the app
    }

    function onTap(evt as WatchUi.ClickEvent) as Boolean {
        var xy = evt.getCoordinates();
        if (Ui.hit(view.targets, xy[0], xy[1]) == :login) { login(); }
        return true;
    }
}
