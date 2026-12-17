import Toybox.Lang;
import Toybox.WatchUi;

// Screen 1: pick a plan. Only shown when no training is running.
module PlanMenu {
    function create() as [WatchUi.Views, WatchUi.InputDelegates] {
        var view = new ListView("Plans", new Lang.Method(PlanMenu, :rows), new Lang.Method(PlanMenu, :choose));
        view.empty = "No plans yet. Make them in the Reps app.";
        return [view, new ListDelegate(view)];
    }

    /** The rows, made again on every redraw: plans can change on the phone. */
    function rows() as Array {
        var rows = [];
        for (var i = 0; i < Model.plans.size(); i++) {
            var plan = Model.plans[i];
            rows.add({ "title" => plan["name"], "sub" => exercisesText(plan), "tileColor" => Ui.color(plan["color"]), "tileText" => abbr(plan) });
        }
        return rows;
    }

    function choose(i as Number) as Void {
        if (i >= Model.plans.size()) { return; }
        var plan = Model.plans[i];
        var view = new ConfirmView(plan["name"], exercisesText(plan), "Start");
        Nav.push(view, new ConfirmDelegate(view, :start, plan["id"]), WatchUi.SLIDE_LEFT);
    }

    /**
     * The plan's abbreviation without its emoji (the watch cannot draw them);
     * if nothing is left, the first letters of the plan's first two words.
     */
    function abbr(plan as Dictionary) as String {
        var a = plan["abbr"] instanceof String ? Ui.drawablePart(plan["abbr"]) : "";
        return a.equals("") ? Ui.initials(plan["name"]) : a;
    }

    function exercisesText(plan as Dictionary) as String {
        var n = (plan["items"] as Array).size();
        return n + (n == 1 ? " exercise" : " exercises");
    }
}
