import Toybox.Application;
import Toybox.Cryptography;
import Toybox.Lang;
import Toybox.Time;

// The training on the watch, kept as plain Dictionaries so it can be written to
// Application.Storage after every change and sent to the server as it is.
// It mirrors js/data/trainings.js. Times are seconds since 1970 (UTC);
// weights are whole grams.
module Model {

    // Exercises by id: { "name" => String, "measure" => "reps" or "time" }.
    var exercises as Dictionary = {};
    // Category colours by id ("#rrggbb"), for the exercise tiles.
    var categories as Dictionary = {};
    // Plans: { "id", "name", "items" => [{ "exerciseId", "sets", "setsMax", "min", "max", "weightG" }] }.
    var plans as Array = [];
    // The training in progress, or null.
    var training as Dictionary or Null = null;
    // Grams added or taken away by one press when logging a weight.
    var weightStepG as Number = 1250;

    const STORAGE_KEY = "training";

    function now() as Number {
        return Time.now().value();
    }

    /** A random UUID v4 for a new row. */
    function newId() as String {
        var b = Cryptography.randomBytes(16);
        b[6] = (b[6] & 0x0f) | 0x40;
        b[8] = (b[8] & 0x3f) | 0x80;
        var hex = "0123456789abcdef";
        var s = "";
        for (var i = 0; i < 16; i++) {
            if (i == 4 || i == 6 || i == 8 || i == 10) { s += "-"; }
            s += hex.substring(b[i] >> 4, (b[i] >> 4) + 1) + hex.substring(b[i] & 15, (b[i] & 15) + 1);
        }
        return s;
    }

    /** Everything is written to the watch first, so nothing is lost. */
    function save() as Void {
        Application.Storage.setValue(STORAGE_KEY, training as Application.PropertyValueType);
    }

    function load() as Void {
        var t = Application.Storage.getValue(STORAGE_KEY);
        training = t instanceof Dictionary ? t : null;
    }

    function exercise(id) as Dictionary {
        var e = exercises[id];
        return e != null ? e : { "name" => "Exercise", "measure" => "reps" };
    }

    function categoryColor(id) as Number {
        return Ui.color(categories[id]);
    }

    function isTimed(exerciseId) as Boolean {
        return "time".equals(exercise(exerciseId)["measure"]);
    }

    function planById(id) as Dictionary or Null {
        for (var i = 0; i < plans.size(); i++) {
            if (plans[i]["id"] == id) { return plans[i]; }
        }
        return null;
    }

    // Trainings

    function startTraining(planId, at as Number) as Dictionary {
        training = { "clientId" => newId(), "start" => at, "end" => null, "planId" => planId, "items" => [] };
        save();
        return training;
    }

    function items() as Array {
        return training["items"] as Array;
    }

    function nextPosition(list as Array) as Number {
        var n = 0;
        for (var i = 0; i < list.size(); i++) {
            if (list[i]["position"] > n) { n = list[i]["position"]; }
        }
        return n + 1;
    }

    function isRunningBreak(item as Dictionary) as Boolean {
        return "break".equals(item["kind"]) && item["breakSeconds"] == null;
    }

    function isRunningExercise(item as Dictionary) as Boolean {
        return "exercise".equals(item["kind"]) && item["start"] != null && item["end"] == null;
    }

    /** Sets with a value that are not breaks: what counts. */
    function loggedSets(item as Dictionary) as Array {
        var out = [];
        var sets = item["sets"] as Array;
        for (var i = 0; i < sets.size(); i++) {
            if (sets[i]["value"] != null && !sets[i]["isBreak"]) { out.add(sets[i]); }
        }
        return out;
    }

    /** Plan items not yet in the training, in plan order (repeats count separately). */
    function remainingPlanItems() as Array {
        var plan = planById(training["planId"]);
        if (plan == null) { return []; }
        var done = {};
        var list = items();
        for (var i = 0; i < list.size(); i++) {
            if ("exercise".equals(list[i]["kind"])) {
                var id = list[i]["exerciseId"];
                done[id] = (done[id] == null ? 0 : done[id]) + 1;
            }
        }
        var out = [];
        var planItems = plan["items"] as Array;
        for (var i = 0; i < planItems.size(); i++) {
            var id = planItems[i]["exerciseId"];
            var left = done[id] == null ? 0 : done[id];
            if (left > 0) { done[id] = left - 1; } else { out.add(planItems[i]); }
        }
        return out;
    }

    /**
     * The watch's list, in the phone's order: exercises already in the training
     * (also those without sets), then the plan's remaining "Up next".
     * Each entry: { "item" => item or null, "exerciseId" }.
     */
    function entries() as Array {
        var out = [];
        var list = items();
        for (var i = 0; i < list.size(); i++) {
            if ("exercise".equals(list[i]["kind"])) {
                out.add({ "item" => list[i], "exerciseId" => list[i]["exerciseId"] });
            }
        }
        var left = remainingPlanItems();
        for (var i = 0; i < left.size(); i++) {
            out.add({ "item" => null, "exerciseId" => left[i]["exerciseId"] });
        }
        return out;
    }

    /** The plan's target for an exercise, if the training follows a plan that has it. */
    function targetFor(exerciseId) as Dictionary or Null {
        var plan = planById(training["planId"]);
        if (plan == null) { return null; }
        var planItems = plan["items"] as Array;
        for (var i = 0; i < planItems.size(); i++) {
            if (planItems[i]["exerciseId"] == exerciseId) { return planItems[i]; }
        }
        return null;
    }

    function addItem(fields as Dictionary) as Dictionary {
        var item = {
            "clientId" => newId(), "position" => nextPosition(items()), "kind" => "exercise", "exerciseId" => null,
            "breakSeconds" => null, "breakStartedAt" => null, "start" => null, "end" => null, "sets" => []
        };
        var keys = fields.keys();
        for (var i = 0; i < keys.size(); i++) { item[keys[i]] = fields[keys[i]]; }
        items().add(item);
        return item;
    }

    function endExercises(at as Number) as Void {
        var list = items();
        for (var i = 0; i < list.size(); i++) {
            if (isRunningExercise(list[i])) { list[i]["end"] = at > list[i]["start"] ? at : list[i]["start"]; }
        }
    }

    /** A new exercise starts now and ends the one before. */
    function addExercise(exerciseId, at as Number) as Dictionary {
        endBreaks(at);
        endExercises(at);
        var item = addItem({ "exerciseId" => exerciseId, "start" => at });
        save();
        return item;
    }

    function runningBreak() as Dictionary or Null {
        var list = items();
        for (var i = 0; i < list.size(); i++) {
            if (isRunningBreak(list[i])) { return list[i]; }
        }
        return null;
    }

    /** A break also ends the running exercise. */
    function startBreak(at as Number) as Void {
        endExercises(at);
        addItem({ "kind" => "break", "breakStartedAt" => at });
        save();
    }

    function endBreaks(at as Number) as Void {
        var list = items();
        for (var i = 0; i < list.size(); i++) {
            if (isRunningBreak(list[i])) { list[i]["breakSeconds"] = at - list[i]["breakStartedAt"]; }
        }
        save();
    }

    /** The ended break at the end of the training, which can be resumed. */
    function lastEndedBreak() as Dictionary or Null {
        var list = items();
        if (list.size() == 0) { return null; }
        var last = list[list.size() - 1];
        return "break".equals(last["kind"]) && !isRunningBreak(last) ? last : null;
    }

    /** Break: resumes the last break if no set was logged since, else starts a new one. */
    function takeBreak(at as Number) as Void {
        var last = lastEndedBreak();
        if (last == null) {
            startBreak(at);
            return;
        }
        if (last["breakStartedAt"] == null) { last["breakStartedAt"] = at - last["breakSeconds"]; }
        last["breakSeconds"] = null;
        save();
    }

    /**
     * A new set in the exercise just before the training's last break takes that
     * break with it: the break becomes a row in between the sets.
     */
    function takeBreakAsRest(item as Dictionary, set as Dictionary, at as Number) as Boolean {
        var list = items();
        var k = list.indexOf(item);
        if (k < 0 || k + 2 != list.size()) { return false; }
        var brk = list[k + 1];
        if (!"break".equals(brk["kind"])) { return false; }
        var others = loggedSets(item);
        if (others.size() == 0 || (others.size() == 1 && others[0] == set)) { return false; }
        var seconds = isRunningBreak(brk) ? at - brk["breakStartedAt"] : brk["breakSeconds"];
        var sets = item["sets"] as Array;
        var row = { "clientId" => newId(), "position" => 0, "value" => seconds, "weightG" => null, "continues" => false, "isBreak" => true };
        var j = sets.indexOf(set);
        var before = sets.slice(0, j);
        before.add(row);
        item["sets"] = before.addAll(sets.slice(j, null));
        list.remove(brk);
        item["end"] = null; // the exercise goes on
        return true;
    }

    /** Logs a set; a planned exercise not yet in the training is added first. Returns the item. */
    function logSet(entry as Dictionary, value as Number, weightG as Number or Null, at as Number) as Dictionary {
        var item = entry["item"];
        if (item == null) {
            item = addExercise(entry["exerciseId"], at);
            entry["item"] = item;
        }
        var sets = item["sets"] as Array;
        var set = { "clientId" => newId(), "position" => nextPosition(sets), "value" => value, "weightG" => weightG, "continues" => false, "isBreak" => false };
        sets.add(set);
        takeBreakAsRest(item, set, at);
        save();
        return item;
    }

    /** Ends breaks and exercises, drops exercises without sets and stores the end time. */
    function finishTraining(at as Number) as Void {
        endBreaks(at);
        endExercises(at);
        training["end"] = at;
        var kept = [];
        var list = items();
        for (var i = 0; i < list.size(); i++) {
            if (!"exercise".equals(list[i]["kind"]) || loggedSets(list[i]).size() > 0) { kept.add(list[i]); }
        }
        training["items"] = kept;
        save();
    }

    /** A finished training waits in the outbox until the server has it; then a new one can start. */
    function closeFinished() as Void {
        var outbox = Application.Storage.getValue("outbox");
        if (!(outbox instanceof Array)) { outbox = []; }
        outbox.add(training);
        Application.Storage.setValue("outbox", outbox as Application.PropertyValueType);
        training = null;
        save();
    }

    /** { "exercises", "sets", "volumeG" } of what was logged; volume counts reps × kg. */
    function summary() as Dictionary {
        var ex = 0, sets = 0, volume = 0l;
        var list = items();
        for (var i = 0; i < list.size(); i++) {
            if (!"exercise".equals(list[i]["kind"])) { continue; }
            var logged = loggedSets(list[i]);
            if (logged.size() == 0) { continue; }
            ex++;
            sets += logged.size();
            if (isTimed(list[i]["exerciseId"])) { continue; }
            for (var j = 0; j < logged.size(); j++) {
                if (logged[j]["weightG"] != null) { volume += logged[j]["value"].toLong() * logged[j]["weightG"]; }
            }
        }
        return { "exercises" => ex, "sets" => sets, "volumeG" => volume };
    }

    /** Values a new set starts with: the last set, else the plan, else a default. [value, weightG] */
    function prefill(entry as Dictionary) as Array {
        var item = entry["item"];
        if (item != null) {
            var logged = loggedSets(item);
            if (logged.size() > 0) {
                var last = logged[logged.size() - 1];
                return [last["value"], last["weightG"]];
            }
        }
        var target = targetFor(entry["exerciseId"]);
        var timed = isTimed(entry["exerciseId"]);
        var value = timed ? 30 : 10;
        var weight = null;
        if (target != null) {
            if (target["min"] != null) { value = target["min"]; } else if (target["max"] != null) { value = target["max"]; }
            weight = target["weightG"];
        }
        return [value, weight];
    }
}
