import Toybox.Lang;
import Toybox.Test;

// Unit tests, run in the simulator: monkeyc --unit-test, then monkeydo <prg> <device> -t.

(:test)
function testInitials(logger as Test.Logger) as Boolean {
    Test.assertEqual(Ui.initials("Leg day"), "LD");
    Test.assertEqual(Ui.initials("Legs"), "L");
    Test.assertEqual(Ui.initials("bent-over barbell row"), "BO");
    Test.assertEqual(Ui.initials("💪 Leg day"), "LD");
    Test.assertEqual(Ui.initials("💪"), "?");
    return true;
}

(:test)
function testPlanAbbreviation(logger as Test.Logger) as Boolean {
    Test.assertEqual(PlanMenu.abbr({ "abbr" => "A", "name" => "Full body A" }), "A");
    Test.assertEqual(PlanMenu.abbr({ "abbr" => "💪", "name" => "Leg day" }), "LD");
    Test.assertEqual(PlanMenu.abbr({ "abbr" => "🔥", "name" => "Core" }), "C");
    Test.assertEqual(PlanMenu.abbr({ "abbr" => "A💪", "name" => "Arms" }), "A");
    Test.assertEqual(PlanMenu.abbr({ "abbr" => "👍🏽", "name" => "Upper body" }), "UB"); // skin tone
    Test.assertEqual(PlanMenu.abbr({ "abbr" => "1️⃣", "name" => "Day one" }), "1");   // keycap
    Test.assertEqual(PlanMenu.abbr({ "abbr" => null, "name" => "Push" }), "P");
    return true;
}

(:test)
function testFormats(logger as Test.Logger) as Boolean {
    Test.assertEqual(Fmt.kg(60000), "60");
    Test.assertEqual(Fmt.kg(62500), "62.5");
    Test.assertEqual(Fmt.kg(61250), "61.25");
    Test.assertEqual(Fmt.kg(1250), "1.25");
    Test.assertEqual(Fmt.clock(3723), "1:02:03");
    Test.assertEqual(Fmt.minutes(87), "1:27");
    Test.assertEqual(Fmt.seconds(90), "1m 30s");
    Test.assertEqual(Fmt.thousands(1780), "1,780");
    var t = { "sets" => 3, "setsMax" => 4, "min" => 8, "max" => 10, "weightG" => 60000 };
    Test.assertEqual(Fmt.target(t, false), "3–4 × 8–10 · 60 kg");
    Test.assertEqual(Fmt.target({ "sets" => 3, "setsMax" => null, "min" => 45, "max" => 60, "weightG" => null }, true), "3 × 45s–1m");
    Test.assertEqual(Fmt.target({ "sets" => 3, "setsMax" => null, "min" => null, "max" => null, "weightG" => null }, false), "3 sets");
    return true;
}

(:test)
function testNewId(logger as Test.Logger) as Boolean {
    var id = Model.newId();
    Test.assertEqual(id.length(), 36);
    Test.assertEqual(id.substring(14, 15), "4");
    Test.assert(!id.equals(Model.newId()));
    return true;
}

/** A plan of three exercises and a training following it, started at 1000. */
function setUpTraining() as Void {
    Model.exercises = {
        1 => { "name" => "Bench press", "measure" => "reps" },
        2 => { "name" => "Squat", "measure" => "reps" },
        3 => { "name" => "Plank", "measure" => "time" }
    };
    Model.plans = [{ "id" => 7, "name" => "P", "items" => [
        { "exerciseId" => 1, "sets" => 3, "setsMax" => null, "min" => 8, "max" => 10, "weightG" => 60000 },
        { "exerciseId" => 2, "sets" => 3, "setsMax" => null, "min" => 5, "max" => 5, "weightG" => 80000 },
        { "exerciseId" => 3, "sets" => 2, "setsMax" => null, "min" => 45, "max" => null, "weightG" => null }
    ] }];
    Model.startTraining(7, 1000000l);
}

(:test)
function testEntriesOrder(logger as Test.Logger) as Boolean {
    setUpTraining();
    var list = Model.entries();
    Test.assertEqual(list.size(), 3);
    Test.assert(list[0]["item"] == null);
    // Logging the second planned exercise puts it first: exercises in the training, then Up next.
    Model.logSet(list[1], 5, 80000, 1100000l);
    list = Model.entries();
    Test.assertEqual(list.size(), 3);
    Test.assertEqual(list[0]["exerciseId"], 2);
    Test.assert(list[0]["item"] != null);
    Test.assertEqual(list[1]["exerciseId"], 1);
    Test.assertEqual(list[2]["exerciseId"], 3);
    return true;
}

(:test)
function testPrefill(logger as Test.Logger) as Boolean {
    setUpTraining();
    var list = Model.entries();
    var p = Model.prefill(list[0]);
    Test.assertEqual(p[0], 8);       // the plan's lower number
    Test.assertEqual(p[1], 60000);
    Model.logSet(list[0], 10, 62500, 1100000l);
    p = Model.prefill(Model.entries()[0]);
    Test.assertEqual(p[0], 10);      // the last set
    Test.assertEqual(p[1], 62500);
    return true;
}

(:test)
function testBreakResumesUntilASetIsLogged(logger as Test.Logger) as Boolean {
    setUpTraining();
    var e = Model.entries()[0];
    Model.logSet(e, 8, 60000, 1100000l);
    Model.takeBreak(1200000l);
    Test.assert(Model.runningBreak() != null);
    Test.assert(Model.items()[0]["end"] == 1200000l); // a break ends the exercise
    Model.endBreaks(1260000l);
    Test.assert(Model.runningBreak() == null);
    Model.takeBreak(1300000l);                        // no set since: the same break goes on
    Test.assertEqual(Model.items().size(), 2);
    Test.assertEqual(Model.runningBreak()["breakStartedAt"], 1200000l);
    Model.endBreaks(1320000l);
    Test.assertEqual(Model.items()[1]["breakSeconds"], 120);
    return true;
}

(:test)
function testSetAfterBreakTakesItAsRest(logger as Test.Logger) as Boolean {
    setUpTraining();
    var e = Model.entries()[0];
    Model.logSet(e, 8, 60000, 1100000l);
    Model.takeBreak(1200000l);
    Model.endBreaks(1290000l);
    Model.logSet(Model.entries()[0], 8, 60000, 1300000l);
    var item = Model.items()[0];
    Test.assertEqual(Model.items().size(), 1);    // the break became a row between the sets
    var sets = item["sets"] as Array;
    Test.assertEqual(sets.size(), 3);
    Test.assert(sets[1]["isBreak"]);
    Test.assertEqual(sets[1]["value"], 90);
    Test.assert(item["end"] == null);             // the exercise goes on
    Test.assertEqual(Model.loggedSets(item).size(), 2);
    // A new break after that set is a new break, not the old one resumed.
    Model.takeBreak(1400000l);
    Test.assertEqual(Model.runningBreak()["breakStartedAt"], 1400000l);
    return true;
}

(:test)
function testSetInAnotherExerciseKeepsTheBreak(logger as Test.Logger) as Boolean {
    setUpTraining();
    Model.logSet(Model.entries()[0], 8, 60000, 1100000l);
    Model.takeBreak(1200000l);
    Model.endBreaks(1290000l);
    Model.logSet(Model.entries()[1], 5, 80000, 1300000l); // squat: a new exercise after the break
    var list = Model.items();
    Test.assertEqual(list.size(), 3);
    Test.assert("break".equals(list[1]["kind"]));
    Test.assertEqual(list[1]["breakSeconds"], 90);
    Test.assertEqual(list[2]["start"], 1300000l);
    return true;
}

(:test)
function testFinishDropsEmptyExercisesAndSums(logger as Test.Logger) as Boolean {
    setUpTraining();
    Model.logSet(Model.entries()[0], 10, 60000, 1100000l);
    Model.logSet(Model.entries()[0], 8, 62500, 1200000l);
    Model.addExercise(2, 1300000l); // started, nothing logged
    Model.logSet(Model.entries()[2], 45, null, 1400000l); // plank: timed, no volume
    var s = Model.summary();
    Test.assertEqual(s["exercises"], 2);
    Test.assertEqual(s["sets"], 3);
    Test.assertEqual(s["volumeG"], 1100000l); // 10 × 60 + 8 × 62.5 = 1100 kg
    Model.finishTraining(1500000l);
    Test.assertEqual(Model.training["end"], 1500000l);
    Test.assertEqual(Model.items().size(), 2);
    return true;
}
