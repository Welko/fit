import Toybox.Application;
import Toybox.Lang;
import Toybox.WatchUi;

class RepsApp extends Application.AppBase {
    function initialize() {
        AppBase.initialize();
    }

    function onStart(state as Dictionary?) as Void {
        Model.load();
        Demo.setup();
    }

    /** The running training if there is one (also after Exit), else the plans. */
    function getInitialView() as [WatchUi.Views] or [WatchUi.Views, WatchUi.InputDelegates] {
        var scene = Demo.initialView();
        if (scene != null) { return scene; }
        if (Model.training != null && Model.training["end"] == null) {
            var view = new TrainingView();
            return [view, new TrainingDelegate(view)];
        }
        return PlanMenu.create();
    }
}
