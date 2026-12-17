import Toybox.Application;
import Toybox.Lang;

// What changed in the training since the server last confirmed it, as batches
// for sync_training() (0019), exactly as the phone makes them (js/data/changes.js).
// A snapshot is the training as the server stores it, by row id; the batch holds
// only changed fields ("set") with their values before ("was"), new rows (no
// "was") and removed rows ("deleted"). Snapshots keep times in milliseconds and
// weights in grams; they become text and kilograms only in a batch.
//
// Batches stay on the watch (Storage) until the server has answered and are sent
// again unchanged until then; the server ignores a batch it already applied.
// Batches of finished trainings wait in the outbox, sent before anything else.
module Sync {
    const T_FIELDS = ["started_at", "ended_at", "note", "plan_id", "archived"];
    const I_FIELDS = ["position", "kind", "exercise_id", "break_seconds", "break_started_at", "started_at", "ended_at", "note"];
    const S_FIELDS = ["position", "value", "weight_kg", "continues", "is_break"];

    // The current training: { "clientId", "base" (snapshot the server has, null if
    // nothing yet), "queue" (batches not yet answered), "revision", "pull" }.
    var state as Dictionary or Null = null;
    // Batches of finished trainings, oldest first.
    var outbox as Array = [];

    function load() as Void {
        var s = Application.Storage.getValue("sync");
        state = s instanceof Dictionary ? s : null;
        var o = Application.Storage.getValue("outbox");
        outbox = o instanceof Array ? o : [];
    }

    function persist() as Void {
        Application.Storage.setValue("sync", state as Application.PropertyValueType);
        Application.Storage.setValue("outbox", outbox as Application.PropertyValueType);
    }

    /** After every change of the training: queue what changed and send it soon. */
    function changed() as Void {
        var t = Model.training;
        if (t == null) { return; }
        if (state == null || !(t["clientId"] as String).equals(state["clientId"])) {
            state = { "clientId" => t["clientId"], "base" => null, "queue" => [], "revision" => t["revision"], "pull" => false };
        }
        queueChanges();
        persist();
        Net.kick();
    }

    function queueChanges() as Void {
        var cur = snapshot(Model.training);
        var ch = diff(state["base"], cur);
        if (ch == null) { return; }
        (state["queue"] as Array).add(toBatch(ch, Model.training["clientId"], Model.newId(), Model.now()));
        state["base"] = cur;
    }

    /** A finished training: its last batches go to the outbox; the watch is free for the next one. */
    function closeTraining() as Void {
        if (state != null && Model.training != null) {
            queueChanges();
            outbox.addAll(state["queue"] as Array);
        }
        state = null;
        Model.training = null;
        Model.saveLocal();
        persist();
        Net.kick();
    }

    /** True if the watch has changes the server does not have yet. */
    function dirty() as Boolean {
        if (outbox.size() > 0) { return true; }
        if (state == null || Model.training == null) { return false; }
        return (state["queue"] as Array).size() > 0 || diff(state["base"], snapshot(Model.training)) != null;
    }

    /** The server's copy replaces the watch's (only when the watch has nothing unsent). */
    function replace(fresh as Dictionary) as Void {
        Model.training = fresh;
        Model.saveLocal();
        state = { "clientId" => fresh["clientId"], "base" => snapshot(fresh), "queue" => [], "revision" => fresh["revision"], "pull" => false };
        persist();
    }

    /** Forgets the current training (finished or discarded on the phone, nothing unsent). */
    function drop() as Void {
        state = null;
        Model.training = null;
        Model.saveLocal();
        persist();
    }

    // Snapshots and batches

    /** Positions that keep the list's order (orderPositions in changes.js). */
    function orderPositions(rows as Array) as Array {
        var out = [];
        var prev = 0;
        for (var i = 0; i < rows.size(); i++) {
            var p = rows[i]["position"];
            prev = (p instanceof Number || p instanceof Long) && p > prev ? p.toNumber() : prev + 1;
            out.add(prev);
        }
        return out;
    }

    function snapshot(t as Dictionary) as Dictionary {
        var items = {};
        var sets = {};
        var list = t["items"] as Array;
        var ip = orderPositions(list);
        for (var k = 0; k < list.size(); k++) {
            var item = list[k];
            var isBreak = "break".equals(item["kind"]);
            items[item["clientId"]] = {
                "position" => ip[k], "kind" => item["kind"], "exercise_id" => item["exerciseId"],
                "break_seconds" => isBreak ? item["breakSeconds"] : null,
                "break_started_at" => isBreak ? item["breakStartedAt"] : null,
                "started_at" => isBreak ? null : item["start"],
                "ended_at" => isBreak ? null : item["end"],
                "note" => item["note"]
            };
            var filled = [];
            var all = item["sets"] as Array;
            for (var i = 0; i < all.size(); i++) {
                if (all[i]["value"] != null) { filled.add(all[i]); }
            }
            var sp = orderPositions(filled);
            for (var i = 0; i < filled.size(); i++) {
                var s = filled[i];
                sets[s["clientId"]] = {
                    "item" => item["clientId"], "position" => sp[i], "value" => s["value"], "weight_kg" => s["weightG"],
                    "continues" => s["continues"] == true, "is_break" => s["isBreak"] == true
                };
            }
        }
        return {
            "training" => {
                "started_at" => t["start"], "ended_at" => t["end"], "note" => t["note"], "plan_id" => t["planId"],
                "archived" => t["archived"] == true
            },
            "items" => items, "sets" => sets
        };
    }

    function same(a, b) as Boolean {
        if (a == null || b == null) { return a == null && b == null; }
        if (a instanceof String) { return a.equals(b); }
        if (a instanceof Boolean || b instanceof Boolean) { return a == b; }
        return a.toLong() == b.toLong();
    }

    /** A value as the server takes it: times as text, weights in kilograms with at most 2 decimals. */
    function out(field as String, v) {
        if (v == null) { return null; }
        if (field.equals("weight_kg")) { return ((v.toLong() + 5l) / 10l).toDouble() / 100.0d; }
        if (field.length() > 3 && field.substring(field.length() - 3, field.length()).equals("_at")) { return Iso.fromMs(v); }
        return v;
    }

    /** { "set", "was" } for the fields that differ, or null. Without before, every field is new (no "was"). */
    function fieldChanges(fields as Array, before, after as Dictionary) as Dictionary or Null {
        var set = {};
        if (before == null) {
            for (var i = 0; i < fields.size(); i++) { set[fields[i]] = out(fields[i], after[fields[i]]); }
            return { "set" => set };
        }
        var was = {};
        var n = 0;
        for (var i = 0; i < fields.size(); i++) {
            var f = fields[i];
            if (!same(before[f], after[f])) {
                set[f] = out(f, after[f]);
                was[f] = out(f, before[f]);
                n++;
            }
        }
        return n == 0 ? null : { "set" => set, "was" => was };
    }

    function pick(fields as Array, row as Dictionary) as Dictionary {
        var d = {};
        for (var i = 0; i < fields.size(); i++) { d[fields[i]] = out(fields[i], row[fields[i]]); }
        return d;
    }

    function withId(id as String, ch as Dictionary) as Dictionary {
        var d = { "client_id" => id };
        var keys = ch.keys();
        for (var i = 0; i < keys.size(); i++) { d[keys[i]] = ch[keys[i]]; }
        return d;
    }

    /** The changes from snapshot base (null: the server has nothing yet) to cur, or null if there are none. */
    function diff(base as Dictionary or Null, cur as Dictionary) as Dictionary or Null {
        var items = [];
        var sets = [];
        var deleted = [];
        var training = fieldChanges(T_FIELDS, base != null ? base["training"] : null, cur["training"]);
        var curItems = cur["items"] as Dictionary, curSets = cur["sets"] as Dictionary;
        var baseItems = base != null ? base["items"] as Dictionary : {}, baseSets = base != null ? base["sets"] as Dictionary : {};

        var ids = curItems.keys();
        for (var i = 0; i < ids.size(); i++) {
            var ch = fieldChanges(I_FIELDS, base != null ? baseItems[ids[i]] : null, curItems[ids[i]]);
            if (ch != null) { items.add(withId(ids[i], ch)); }
        }
        ids = curSets.keys();
        for (var i = 0; i < ids.size(); i++) {
            var row = curSets[ids[i]];
            var before = base != null ? baseSets[ids[i]] : null;
            if (before != null && !same(before["item"], row["item"])) { before = null; }
            var ch = fieldChanges(S_FIELDS, before, row);
            if (ch != null) {
                var d = withId(ids[i], ch);
                d["item"] = row["item"];
                sets.add(d);
            }
        }
        ids = baseSets.keys();
        for (var i = 0; i < ids.size(); i++) {
            if (curSets[ids[i]] == null) { deleted.add({ "client_id" => ids[i], "was" => pick(S_FIELDS, baseSets[ids[i]]) }); }
        }
        ids = baseItems.keys();
        for (var i = 0; i < ids.size(); i++) {
            if (curItems[ids[i]] == null) { deleted.add({ "client_id" => ids[i], "was" => pick(I_FIELDS, baseItems[ids[i]]) }); }
        }
        if (training == null && items.size() == 0 && sets.size() == 0 && deleted.size() == 0) { return null; }
        return { "training" => training != null ? training : {}, "items" => items, "sets" => sets, "deleted" => deleted };
    }

    /** A batch for sync_training(), format v 1, from a diff. */
    function toBatch(ch as Dictionary, clientId as String, batchId as String, at as Long) as Dictionary {
        var training = withId(clientId, ch["training"]);
        training["at"] = Iso.fromMs(at);
        return {
            "v" => 1, "batch_id" => batchId, "source" => "garmin", "training" => training,
            "items" => ch["items"], "sets" => ch["sets"], "deleted" => ch["deleted"]
        };
    }

    // From the server (watch_training, rows as in js/data/rows.js)

    function grams(kg) as Number or Null {
        if (kg == null) { return null; }
        var g = kg.toDouble() * 1000.0d;
        return (g >= 0 ? g + 0.5d : g - 0.5d).toNumber();
    }

    function fromServer(row as Dictionary) as Dictionary {
        var items = [];
        var rows = row["items"] as Array;
        for (var k = 0; k < rows.size(); k++) {
            var r = rows[k];
            var sets = [];
            var srows = r["sets"] as Array;
            for (var i = 0; i < srows.size(); i++) {
                var s = srows[i];
                sets.add({
                    "clientId" => s["client_id"], "position" => s["position"], "value" => s["value"], "weightG" => grams(s["weight_kg"]),
                    "continues" => s["continues"] == true, "isBreak" => s["is_break"] == true
                });
            }
            items.add({
                "clientId" => r["client_id"], "position" => r["position"], "kind" => r["kind"], "exerciseId" => r["exercise_id"],
                "breakSeconds" => r["break_seconds"], "breakStartedAt" => Iso.toMs(r["break_started_at"]),
                "start" => Iso.toMs(r["started_at"]), "end" => Iso.toMs(r["ended_at"]), "note" => r["note"], "sets" => sets
            });
        }
        return {
            "id" => row["id"], "clientId" => row["client_id"], "revision" => row["revision"], "archived" => row["archived"] == true,
            "start" => Iso.toMs(row["started_at"]), "end" => Iso.toMs(row["ended_at"]), "note" => row["note"],
            "planId" => row["plan_id"], "items" => items
        };
    }

    /** Exercises, plans and the weight step from watch_data(). */
    function dataFromServer(d as Dictionary) as Void {
        var ex = {};
        var rows = d["exercises"] as Array;
        for (var i = 0; i < rows.size(); i++) {
            ex[rows[i]["id"]] = { "name" => rows[i]["name"], "measure" => rows[i]["measure"] };
        }
        var plans = [];
        rows = d["plans"] as Array;
        for (var i = 0; i < rows.size(); i++) {
            var p = rows[i];
            var its = [];
            var prow = p["items"] as Array;
            for (var j = 0; j < prow.size(); j++) {
                var it = prow[j];
                its.add({
                    "exerciseId" => it["exercise_id"], "sets" => it["sets"], "setsMax" => it["sets_max"],
                    "min" => it["value_min"], "max" => it["value_max"], "weightG" => grams(it["weight_kg"])
                });
            }
            plans.add({ "id" => p["id"], "name" => p["name"], "abbr" => p["abbr"], "color" => p["color"], "items" => its });
        }
        var step = grams(d["weight_step"]);
        Model.setData(ex, plans, step != null && step > 0 ? step : 1250);
    }
}
