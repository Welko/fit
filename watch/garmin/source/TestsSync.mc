import Toybox.Lang;
import Toybox.Test;

// Unit tests for times, snapshots and batches (the phone's format, js/data/changes.js).

(:test)
function testIsoTimes(logger as Test.Logger) as Boolean {
    Test.assertEqual(Iso.toMs("2026-12-17T10:00:00+00:00"), 1797501600000l);
    Test.assertEqual(Iso.toMs("2026-12-17T10:00:00.123+00:00"), 1797501600123l);
    Test.assertEqual(Iso.toMs("2026-12-17T10:00:00.123456+00:00"), 1797501600123l);
    Test.assertEqual(Iso.toMs("2026-12-17T10:00:00.5Z"), 1797501600500l);
    Test.assertEqual(Iso.toMs("2026-12-17T11:30:00+01:30"), 1797501600000l);
    Test.assertEqual(Iso.toMs("2026-12-17T08:00:00-02:00"), 1797501600000l);
    Test.assertEqual(Iso.toMs("2024-02-29T23:59:59Z"), 1709251199000l);
    Test.assert(Iso.toMs(null) == null);
    Test.assert(Iso.toMs("soon") == null);
    Test.assertEqual(Iso.fromMs(1797501600123l), "2026-12-17T10:00:00.123Z");
    Test.assertEqual(Iso.fromMs(1709251199000l), "2024-02-29T23:59:59.000Z");
    Test.assert(Iso.fromMs(null) == null);
    return true;
}

/** A training as watch_training() returns it: one exercise with two sets, then a break. */
function serverTraining() as Dictionary {
    return {
        "id" => 40, "client_id" => "t-1", "revision" => 3, "archived" => false,
        "started_at" => "2026-12-17T10:00:00.123+00:00", "ended_at" => null, "note" => "from the phone", "plan_id" => 7,
        "items" => [
            { "id" => 1, "client_id" => "i-1", "position" => 1, "kind" => "exercise", "exercise_id" => 1,
              "break_seconds" => null, "break_started_at" => null, "started_at" => "2026-12-17T10:01:00.456+00:00",
              "ended_at" => null, "note" => null, "sets" => [
                { "id" => 1, "client_id" => "s-1", "position" => 1, "value" => 10, "weight_kg" => 61.25, "continues" => false, "is_break" => false },
                { "id" => 2, "client_id" => "s-2", "position" => 3, "value" => 8, "weight_kg" => 60, "continues" => false, "is_break" => false }
              ] },
            { "id" => 2, "client_id" => "i-2", "position" => 2, "kind" => "break", "exercise_id" => null,
              "break_seconds" => 90, "break_started_at" => "2026-12-17T10:05:00+00:00", "started_at" => null,
              "ended_at" => null, "note" => null, "sets" => [] }
        ]
    };
}

(:test)
function testFromServer(logger as Test.Logger) as Boolean {
    var t = Sync.fromServer(serverTraining());
    Test.assertEqual(t["clientId"], "t-1");
    Test.assertEqual(t["start"], 1797501600123l);
    Test.assertEqual(t["planId"], 7);
    var item = (t["items"] as Array)[0];
    Test.assertEqual(item["start"], 1797501660456l);
    Test.assertEqual((item["sets"] as Array)[0]["weightG"], 61250);
    Test.assertEqual((item["sets"] as Array)[1]["position"], 3);
    Test.assertEqual((t["items"] as Array)[1]["breakStartedAt"], 1797501900000l);
    return true;
}

(:test)
function testNothingChangedAfterLoading(logger as Test.Logger) as Boolean {
    var t = Sync.fromServer(serverTraining());
    Test.assert(Sync.diff(Sync.snapshot(t), Sync.snapshot(t)) == null);
    // Positions with gaps (a set logged elsewhere) stay as they are.
    var snap = Sync.snapshot(t);
    Test.assertEqual((snap["sets"] as Dictionary)["s-2"]["position"], 3);
    return true;
}

(:test)
function testNewTrainingBatch(logger as Test.Logger) as Boolean {
    Model.exercises = { 1 => { "name" => "Bench press", "measure" => "reps" } };
    Model.plans = [];
    Model.training = { "id" => null, "clientId" => "t-2", "revision" => 0, "start" => 1797501600123l, "end" => null,
        "planId" => 7, "note" => null, "archived" => false, "items" => [] };
    var e = { "item" => null, "exerciseId" => 1 };
    Model.addItem({ "exerciseId" => 1, "start" => 1797501660000l });
    var item = Model.items()[0];
    (item["sets"] as Array).add({ "clientId" => "s-9", "position" => 1, "value" => 10, "weightG" => 61250, "continues" => false, "isBreak" => false });
    var ch = Sync.diff(null, Sync.snapshot(Model.training));
    var b = Sync.toBatch(ch, "t-2", "b-1", 1797501700000l);
    Test.assertEqual(b["v"], 1);
    Test.assertEqual(b["source"], "garmin");
    Test.assertEqual(b["training"]["client_id"], "t-2");
    Test.assertEqual(b["training"]["at"], "2026-12-17T10:01:40.000Z");
    Test.assertEqual(b["training"]["set"]["started_at"], "2026-12-17T10:00:00.123Z");
    Test.assertEqual(b["training"]["set"]["plan_id"], 7);
    Test.assert(b["training"]["was"] == null);             // a new row has no "was"
    Test.assertEqual((b["items"] as Array).size(), 1);
    Test.assertEqual(b["items"][0]["set"]["kind"], "exercise");
    Test.assertEqual(b["items"][0]["set"]["started_at"], "2026-12-17T10:01:00.000Z");
    Test.assertEqual(b["sets"][0]["item"], item["clientId"]);
    Test.assertEqual(b["sets"][0]["set"]["weight_kg"], 61.25d);
    Test.assertEqual(b["sets"][0]["set"]["is_break"], false);
    Test.assertEqual((b["deleted"] as Array).size(), 0);
    return true;
}

(:test)
function testChangesOnly(logger as Test.Logger) as Boolean {
    var t = Sync.fromServer(serverTraining());
    var base = Sync.snapshot(t);
    var item = (t["items"] as Array)[0];
    item["end"] = 1797501720000l;                               // the exercise ends
    (item["sets"] as Array).add({ "clientId" => "s-3", "position" => 4, "value" => 7, "weightG" => 60000, "continues" => false, "isBreak" => false });
    var ch = Sync.diff(base, Sync.snapshot(t));
    Test.assertEqual(ch["training"].size(), 0);
    Test.assertEqual((ch["items"] as Array).size(), 1);
    var ic = ch["items"][0];
    Test.assertEqual(ic["client_id"], "i-1");
    Test.assertEqual(ic["set"].size(), 1);
    Test.assertEqual(ic["set"]["ended_at"], "2026-12-17T10:02:00.000Z");
    Test.assert(ic["was"]["ended_at"] == null && ic["was"].hasKey("ended_at"));
    Test.assertEqual((ch["sets"] as Array).size(), 1);
    Test.assertEqual(ch["sets"][0]["client_id"], "s-3");
    Test.assertEqual(ch["sets"][0]["set"]["position"], 4);
    return true;
}

(:test)
function testRemovedRows(logger as Test.Logger) as Boolean {
    var t = Sync.fromServer(serverTraining());
    var base = Sync.snapshot(t);
    t["items"] = [(t["items"] as Array)[1]];   // the exercise is gone, the break stays
    var ch = Sync.diff(base, Sync.snapshot(t));
    var deleted = ch["deleted"] as Array;
    Test.assertEqual(deleted.size(), 3);       // two sets, then the exercise
    Test.assertEqual(deleted[2]["client_id"], "i-1");
    Test.assertEqual(deleted[2]["was"]["started_at"], "2026-12-17T10:01:00.456Z");
    var kg = deleted[0]["client_id"].equals("s-1") ? deleted[0]["was"]["weight_kg"] : deleted[1]["was"]["weight_kg"];
    Test.assertEqual(kg, 61.25d);
    return true;
}

(:test)
function testQueueAndReplace(logger as Test.Logger) as Boolean {
    Model.exercises = { 1 => { "name" => "Bench press", "measure" => "reps" } };
    Model.plans = [];
    Sync.outbox = [];
    Sync.replace(Sync.fromServer(serverTraining()));
    Test.assert(!Sync.dirty());
    Model.logSet({ "item" => Model.items()[0], "exerciseId" => 1 }, 9, 60000, 1797501800000l);
    Test.assert(Sync.dirty());
    var queue = Sync.state["queue"] as Array;
    Test.assertEqual(queue.size(), 1);
    // The break right after the exercise becomes a rest between its sets, as on the phone.
    Test.assertEqual(queue[0]["sets"].size(), 2);
    Test.assertEqual(queue[0]["deleted"].size(), 1);
    Test.assertEqual(queue[0]["deleted"][0]["client_id"], "i-2");
    var rest = queue[0]["sets"][0]["set"]["is_break"] ? queue[0]["sets"][0] : queue[0]["sets"][1];
    Test.assertEqual(rest["set"]["value"], 90);
    Test.assertEqual(rest["set"]["position"], 4);                  // after the gap
    // Finishing moves the last batches to the outbox; the watch is free for the next training.
    Model.finishTraining(1797501900000l);
    Sync.closeTraining();
    Test.assert(Model.training == null);
    Test.assertEqual(Sync.outbox.size(), 2);
    Test.assertEqual(Sync.outbox[1]["training"]["set"]["ended_at"], "2026-12-17T10:05:00.000Z");
    Sync.outbox = [];
    Sync.persist();
    return true;
}
