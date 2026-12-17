import Toybox.Application;
import Toybox.Communications;
import Toybox.Lang;
import Toybox.WatchUi;

class RepsApp extends Application.AppBase {
    function initialize() {
        AppBase.initialize();
    }

    function onStart(state as Dictionary?) as Void {
        Model.load();
        Sync.load();
        Auth.load();
        Demo.setup();
        Communications.registerForOAuthMessages(new Lang.Method(Auth, :onOAuthMessage));
        Net.start();
    }

    /** The login, the running training (also after Exit), or the plans. */
    function getInitialView() as [WatchUi.Views] or [WatchUi.Views, WatchUi.InputDelegates] {
        var scene = Demo.initialView();
        if (scene != null) { return scene; }
        return Nav.initial();
    }
}
