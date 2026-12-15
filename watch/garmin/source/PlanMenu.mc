import Toybox.Lang;
import Toybox.WatchUi;

// Screen 1: pick a plan. Only shown when no training is running.
module PlanMenu {
    function create() as [WatchUi.Views, WatchUi.InputDelegates] {
        var menu = new WatchUi.Menu2({ :title => "Plans" });
        for (var i = 0; i < Model.plans.size(); i++) {
            var plan = Model.plans[i];
            var n = (plan["items"] as Array).size();
            menu.addItem(new WatchUi.MenuItem(plan["name"], n + (n == 1 ? " exercise" : " exercises"), plan["id"], {}));
        }
        return [menu, new PlanMenuDelegate()];
    }
}

class PlanMenuDelegate extends WatchUi.Menu2InputDelegate {
    function initialize() {
        Menu2InputDelegate.initialize();
    }

    function onSelect(item as WatchUi.MenuItem) as Void {
        var plan = Model.planById(item.getId());
        if (plan == null) { return; }
        var n = (plan["items"] as Array).size();
        var view = new ConfirmView(plan["name"], n + (n == 1 ? " exercise" : " exercises"), "Start");
        WatchUi.pushView(view, new ConfirmDelegate(view, :start, plan["id"]), WatchUi.SLIDE_LEFT);
    }
}
