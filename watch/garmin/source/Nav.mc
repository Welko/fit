import Toybox.Lang;
import Toybox.WatchUi;

// Which screen is at the bottom: the login, the plans (no training in progress)
// or the training. When that changes (logged in, a training started or finished
// on the phone), the screens on top are closed and the right one shown.
module Nav {
    var root as Symbol or Null = null;
    var depth as Number = 0;   // screens opened on top of the root
    var trainingView as TrainingView or Null = null;

    /**
     * A running training always stays on screen, also when logged out: what is
     * logged is kept on the watch and sent after the next login.
     */
    function wanted() as Symbol {
        if (Model.running()) { return :training; }
        return Auth.loggedIn() || Demo.SCENE > 0 ? :plans : :login;
    }

    function make(which as Symbol) as [WatchUi.Views, WatchUi.InputDelegates] {
        root = which;
        trainingView = null;
        if (which == :login) {
            var lv = new LoginView();
            return [lv, new LoginDelegate(lv)];
        }
        if (which == :training) {
            var tv = new TrainingView();
            trainingView = tv;
            return [tv, new TrainingDelegate(tv)];
        }
        return PlanMenu.create();
    }

    function initial() as [WatchUi.Views, WatchUi.InputDelegates] {
        return make(wanted());
    }

    function push(view as WatchUi.Views, delegate as WatchUi.InputDelegates, transition as WatchUi.SlideType) as Void {
        depth++;
        WatchUi.pushView(view, delegate, transition);
    }

    function pop(transition as WatchUi.SlideType) as Void {
        if (depth > 0) { depth--; }
        WatchUi.popView(transition);
    }

    /** Shows the right screen; just redraws when it is already showing. */
    function update() as Void {
        var w = wanted();
        if (w == root) {
            WatchUi.requestUpdate();
            return;
        }
        while (depth > 0) {
            depth--;
            WatchUi.popView(WatchUi.SLIDE_IMMEDIATE);
        }
        var v = make(w);
        WatchUi.switchToView(v[0], v[1], WatchUi.SLIDE_IMMEDIATE);
    }
}
