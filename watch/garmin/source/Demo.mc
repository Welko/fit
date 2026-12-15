import Toybox.Lang;
import Toybox.WatchUi;

// Fake data until login and sync exist. SCENE > 0 opens a given screen for screenshots.
module Demo {
    const SCENE = 0;

    function setup() as Void {
        Model.categories = { 1 => "#e76f51", 2 => "#2a9d8f", 3 => "#457b9d", 4 => "#e9c46a" };
        Model.exercises = {
            1 => { "name" => "Bench press", "measure" => "reps", "categoryId" => 1 },
            2 => { "name" => "Back squat", "measure" => "reps", "categoryId" => 2 },
            3 => { "name" => "Bent-over barbell row", "measure" => "reps", "categoryId" => 3 },
            4 => { "name" => "Plank", "measure" => "time", "categoryId" => 4 },
            5 => { "name" => "Pull-up", "measure" => "reps", "categoryId" => 3 },
            6 => { "name" => "Overhead press", "measure" => "reps", "categoryId" => 1 }
        };
        Model.plans = [
            { "id" => 11, "name" => "Full body A", "abbr" => "A", "color" => "#2a9d8f", "items" => [
                { "exerciseId" => 1, "sets" => 3, "setsMax" => 4, "min" => 8, "max" => 10, "weightG" => 60000 },
                { "exerciseId" => 2, "sets" => 4, "setsMax" => null, "min" => 6, "max" => 8, "weightG" => 80000 },
                { "exerciseId" => 3, "sets" => 3, "setsMax" => null, "min" => 10, "max" => 12, "weightG" => 50000 },
                { "exerciseId" => 4, "sets" => 3, "setsMax" => null, "min" => 45, "max" => 60, "weightG" => null },
                { "exerciseId" => 5, "sets" => 3, "setsMax" => 4, "min" => 6, "max" => 10, "weightG" => null }
            ] },
            { "id" => 14, "name" => "Push day with extra shoulder accessories", "abbr" => "PD", "color" => "#8d5cf6", "items" => [
                { "exerciseId" => 6, "sets" => 3, "setsMax" => null, "min" => 8, "max" => 10, "weightG" => 40000 }
            ] },
            { "id" => 15, "name" => "Leg day", "abbr" => "💪", "color" => "#e9c46a", "items" => [
                { "exerciseId" => 2, "sets" => 3, "setsMax" => null, "min" => 8, "max" => 8, "weightG" => 70000 }
            ] },
            { "id" => 16, "name" => "Core", "abbr" => "🔥", "color" => "#e76f51", "items" => [] },
            { "id" => 17, "name" => "Arms", "abbr" => "A💪", "color" => "#457b9d", "items" => [] },
            { "id" => 12, "name" => "Full body B", "abbr" => "B", "color" => "#e76f51", "items" => [
                { "exerciseId" => 6, "sets" => 3, "setsMax" => null, "min" => 8, "max" => 10, "weightG" => 40000 },
                { "exerciseId" => 2, "sets" => 3, "setsMax" => null, "min" => 8, "max" => 8, "weightG" => 70000 }
            ] },
            { "id" => 13, "name" => "Upper body", "abbr" => "UB", "color" => "#457b9d", "items" => [
                { "exerciseId" => 1, "sets" => 4, "setsMax" => null, "min" => 6, "max" => 8, "weightG" => 62500 },
                { "exerciseId" => 5, "sets" => 3, "setsMax" => null, "min" => null, "max" => null, "weightG" => null }
            ] }
        ];
        if (SCENE >= 3) { fakeTraining(); }
    }

    /** 12 minutes in: bench press with two sets, then squats with one. */
    function fakeTraining() as Void {
        var at = Model.now();
        Model.startTraining(11, at - 754);
        var list = Model.entries();
        Model.logSet(list[0], 10, 60000, at - 700);
        Model.logSet(list[0], 9, 60000, at - 560);
        list = Model.entries();
        Model.logSet(list[1], 8, 80000, at - 300);
        if (SCENE == 6) { Model.startBreak(at - 83); }
    }

    function initialView() as [WatchUi.Views, WatchUi.InputDelegates] or Null {
        if (SCENE == 0) { return null; }
        if (SCENE == 1) { return PlanMenu.create(); }
        if (SCENE == 11 || SCENE == 12) {
            var pm = PlanMenu.create();
            var plv = pm[0] as PlanListView;
            plv.sel = SCENE == 11 ? 1 : 3;
            return pm;
        }
        if (SCENE == 13) {
            var cv = new ConfirmView("Push day with extra shoulder accessories", "1 exercise", "Start");
            return [cv, new ConfirmDelegate(cv, :start, 14)];
        }
        if (SCENE == 2) {
            var cv = new ConfirmView("Full body A", "5 exercises", "Start");
            return [cv, new ConfirmDelegate(cv, :start, 11)];
        }
        var tv = new TrainingView();
        if (SCENE == 3) { tv.index = 0; }
        if (SCENE == 4) { tv.index = 1; }
        if (SCENE == 5) {
            var lv = new LogView(Model.entries()[1]);
            return [lv, new LogDelegate(lv)];
        }
        if (SCENE == 6) { tv.index = 2; }
        if (SCENE == 7) { tv.index = 3; }
        if (SCENE == 8) { tv.index = Model.entries().size(); }
        if (SCENE == 9) {
            var cv = new ConfirmView("Finish training?", "", "Finish");
            return [cv, new ConfirmDelegate(cv, :finish, null)];
        }
        if (SCENE == 10) {
            var menu = new WatchUi.Menu2({ :title => "Training" });
            menu.addItem(new WatchUi.MenuItem("Finish", null, :finish, {}));
            menu.addItem(new WatchUi.MenuItem("Exit", "Keeps running", :exit, {}));
            return [menu, new TrainingMenuDelegate(tv)];
        }
        return [tv, new TrainingDelegate(tv)];
    }
}
