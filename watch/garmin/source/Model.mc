import Toybox.Application;
import Toybox.Cryptography;
import Toybox.Lang;
import Toybox.Time;

// The training on the watch, kept as plain Dictionaries so it can be written to
// Application.Storage after every change. It mirrors js/data/trainings.js.
// Times are milliseconds since 1970 (UTC, Long), as on the phone, so they go
// back to the server exactly as they came; weights are whole grams.
// Every change is written to the watch first (save), then handed to Sync.
module Model {

    // Exercises by id: { "name" => String, "measure" => "reps" or "time" }.
    var exercises as Dictionary = {};
    // Plans: { "id", "name", "items" => [{ "exerciseId", "sets", "setsMax", "min", "max", "weightG" }] }.
    var plans as Array = [];
    // The training in progress, or null.
    var training as Dictionary or Null = null;
    // Grams added or taken away by one press when logging a weight.
    var weightStepG as Number = 1250;

    const STORAGE_KEY = "training";

    function now() as Long {
        return Time.now().value().toLong() * 1000l;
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

    /** After every change: written to the watch first, so nothing is lost, then sent. */
    function save() as Void {
        saveLocal();
        Sync.changed();
    }

    function saveLocal() as Void {
        Application.Storage.setValue(STORAGE_KEY, training as Application.PropertyValueType);
    }

    /** The training and the data last loaded from the server, kept for when there is no connection. */
    function load() as Void {
        var t = Application.Storage.getValue(STORAGE_KEY);
        training = t instanceof Dictionary ? t : null;
        var d = Application.Storage.getValue("data");
        if (d instanceof Dictionary) {
            exercises = d["exercises"];
            plans = d["plans"];
            weightStepG = d["weightStepG"];
        }
    }

    /** Exercises, plans and the weight step from the server. */
    function setData(ex as Dictionary, pl as Array, stepG as Number) as Void {
        exercises = ex;
        plans = pl;
        weightStepG = stepG;
        Application.Storage.setValue("data", { "exercises" => ex, "plans" => pl, "weightStepG" => stepG } as Application.PropertyValueType);
    }

    function running() as Boolean {
        return training != null && training["end"] == null && training["archived"] != true;
    }

    function exercise(id) as Dictionary {
        var e = exercises[id];
        return e != null ? e : { "name" => "Exercise", "measure" => "reps" };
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

    function startTraining(planId, at as Long) as Dictionary {
        training = { "id" => null, "clientId" => newId(), "revision" => 0, "start" => at, "end" => null, "planId" => planId,
            "note" => null, "archived" => false, "items" => [] };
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
            "breakSeconds" => null, "breakStartedAt" => null, "start" => null, "end" => null, "note" => null, "sets" => []
        };
        var keys = fields.keys();
        for (var i = 0; i < keys.size(); i++) { item[keys[i]] = fields[keys[i]]; }
        items().add(item);
        return item;
    }

    function endExercises(at as Long) as Void {
        var list = items();
        for (var i = 0; i < list.size(); i++) {
            if (isRunningExercise(list[i])) { list[i]["end"] = at > list[i]["start"] ? at : list[i]["start"]; }
        }
    }

    /** A new exercise starts now and ends the one before. */
    function addExercise(exerciseId, at as Long) as Dictionary {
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
    function startBreak(at as Long) as Void {
        endExercises(at);
        addItem({ "kind" => "break", "breakStartedAt" => at });
        save();
    }

    function endBreaks(at as Long) as Void {
        var list = items();
        for (var i = 0; i < list.size(); i++) {
            if (isRunningBreak(list[i])) { list[i]["breakSeconds"] = seconds(at - list[i]["breakStartedAt"]); }
        }
        save();
    }

    /** Whole seconds of a length in milliseconds (never below 0). */
    function seconds(ms) as Number {
        var s = (ms / 1000).toNumber();
        return s < 0 ? 0 : s;
    }

    /** The ended break at the end of the training, which can be resumed. */
    function lastEndedBreak() as Dictionary or Null {
        var list = items();
        if (list.size() == 0) { return null; }
        var last = list[list.size() - 1];
        return "break".equals(last["kind"]) && !isRunningBreak(last) ? last : null;
    }

    /** Break: resumes the last break if no set was logged since, else starts a new one. */
    function takeBreak(at as Long) as Void {
        var last = lastEndedBreak();
        if (last == null) {
            startBreak(at);
            return;
        }
        if (last["breakStartedAt"] == null) { last["breakStartedAt"] = at - last["breakSeconds"].toLong() * 1000l; }
        last["breakSeconds"] = null;
        save();
    }

    /**
     * A new set in the exercise just before the training's last break takes that
     * break with it: the break becomes a row in between the sets.
     */
    function takeBreakAsRest(item as Dictionary, set as Dictionary, at as Long) as Boolean {
        var list = items();
        var k = list.indexOf(item);
        if (k < 0 || k + 2 != list.size()) { return false; }
        var brk = list[k + 1];
        if (!"break".equals(brk["kind"])) { return false; }
        var others = loggedSets(item);
        if (others.size() == 0 || (others.size() == 1 && others[0] == set)) { return false; }
        var length = isRunningBreak(brk) ? seconds(at - brk["breakStartedAt"]) : brk["breakSeconds"];
        var sets = item["sets"] as Array;
        var row = { "clientId" => newId(), "position" => 0, "value" => length, "weightG" => null, "continues" => false, "isBreak" => true };
        var j = sets.indexOf(set);
        var before = sets.slice(0, j);
        before.add(row);
        item["sets"] = before.addAll(sets.slice(j, null));
        list.remove(brk);
        item["end"] = null; // the exercise goes on
        return true;
    }

    /** The training's item with this row id, or null (e.g. removed on the phone meanwhile). */
    function itemByClientId(id) as Dictionary or Null {
        var list = items();
        for (var i = 0; i < list.size(); i++) {
            if (id != null && id.equals(list[i]["clientId"])) { return list[i]; }
        }
        return null;
    }

    /**
     * Logs a set; a planned exercise not yet in the training is added first. Returns the item.
     * The training may have been reloaded from the server while the set was typed in,
     * so the exercise is looked up again by its id.
     */
    function logSet(entry as Dictionary, value as Number, weightG as Number or Null, at as Long) as Dictionary {
        var item = entry["item"];
        if (item != null) { item = itemByClientId(item["clientId"]); }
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
    function finishTraining(at as Long) as Void {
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
