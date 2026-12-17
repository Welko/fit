import Toybox.Communications;
import Toybox.Lang;
import Toybox.Timer;
import Toybox.WatchUi;

// Talks to Supabase through Garmin Connect on the phone, one request at a time:
//  1. batches waiting on the watch (finished trainings first), oldest first;
//  2. every minute: exercises, plans and the weight step (watch_data);
//  3. every 8 s: the revisions of the training in progress and of the watch's
//     own (watch_poll); a newer one is loaded (watch_training) once the watch
//     has nothing left to send, so the watch shows what the phone shows.
// Without a connection it tries again after growing pauses (up to a minute).
module Net {
    const POLL_MS = 8000l;
    const DATA_MS = 60000l;

    var timer as Timer.Timer or Null = null;
    var busy as Boolean = false;
    var nextAt as Long = 0l;
    var dataAt as Long = 0l;   // when watch_data last arrived
    var failures as Number = 0;
    var sendingOutbox as Boolean = false;
    var online as Boolean = false; // the last request got an answer

    function start() as Void {
        timer = new Timer.Timer();
        timer.start(new Lang.Method(Net, :tick), 1000, true);
        kick();
    }

    /** Something to send: go now (or as soon as the request under way is done). */
    function kick() as Void {
        nextAt = 0l;
        tick();
    }

    function tick() as Void {
        if (busy || !Auth.loggedIn() || Demo.SCENE > 0 || Model.now() < nextAt) { return; }
        busy = true;
        Auth.ensure(new Lang.Method(Net, :step));
    }

    /** One step of the round; each answer calls the next until there is nothing left to do. */
    function step(ok as Boolean) as Void {
        if (!ok) { fail(); return; }
        if (Sync.outbox.size() > 0) {
            sendingOutbox = true;
            rpc("sync_training", { "doc" => Sync.outbox[0] }, :onSent);
            return;
        }
        var s = Sync.state;
        if (s != null && Model.training != null) {
            Sync.queueChanges();
            var queue = s["queue"] as Array;
            if (queue.size() > 0) {
                sendingOutbox = false;
                Sync.persist();
                rpc("sync_training", { "doc" => queue[0] }, :onSent);
                return;
            }
        }
        if (dataAt == 0l || Model.now() - dataAt > DATA_MS) {
            rpc("watch_data", {}, :onData);
            return;
        }
        rpc("watch_poll", { "training" => Model.training != null ? Model.training["clientId"] : null }, :onPoll);
    }

    function rpc(name as String, body as Dictionary, cb as Symbol) as Void {
        Communications.makeWebRequest(Config.URL + "/rest/v1/rpc/" + name, body, {
            :method => Communications.HTTP_REQUEST_METHOD_POST,
            :headers => {
                "Content-Type" => Communications.REQUEST_CONTENT_TYPE_JSON,
                "apikey" => Config.KEY,
                "Authorization" => "Bearer " + Auth.access()
            },
            :responseType => Communications.HTTP_RESPONSE_CONTENT_TYPE_JSON
        }, new Lang.Method(Net, cb));
    }

    /** True if the answer can be used; otherwise the round ends and is tried again later. */
    function answered(code as Number, data) as Boolean {
        if (code == 200 && data instanceof Dictionary) {
            failures = 0;
            online = true;
            return true;
        }
        if (code == 401) { Auth.expire(); }
        fail();
        return false;
    }

    function fail() as Void {
        busy = false;
        online = false;
        failures++;
        var wait = 2000l;
        for (var i = 1; i < failures && wait < 60000l; i++) { wait *= 2; }
        nextAt = Model.now() + (wait < 60000l ? wait : 60000l);
        WatchUi.requestUpdate();
    }

    /** The round is over: the next one starts after the poll interval. */
    function done() as Void {
        busy = false;
        nextAt = Model.now() + POLL_MS;
    }

    function onSent(code as Number, data) as Void {
        if (!answered(code, data)) { return; }
        var status = data["status"];
        if (sendingOutbox) {
            if (Sync.outbox.size() > 0) { Sync.outbox.remove(Sync.outbox[0]); }
        } else if (Sync.state != null) {
            var s = Sync.state;
            var queue = s["queue"] as Array;
            if (queue.size() > 0) { queue.remove(queue[0]); }
            if ("saved".equals(status) && Model.training != null) {
                if (data["id"] != null) { Model.training["id"] = data["id"]; }
                var rev = data["revision"];
                // Only the watch's own save in between: the watch is up to date. Otherwise
                // (the phone saved too) load the server's copy once everything is sent.
                if (rev != null && s["revision"] != null && rev == s["revision"] + 1) {
                    s["revision"] = rev;
                    Model.training["revision"] = rev;
                } else {
                    s["pull"] = true;
                }
                Model.saveLocal();
            } else {
                s["pull"] = true; // kept as an issue on the server: show what it really has
            }
        }
        Sync.persist();
        step(true);
    }

    function onData(code as Number, data) as Void {
        if (!answered(code, data)) { return; }
        Sync.dataFromServer(data);
        dataAt = Model.now();
        WatchUi.requestUpdate();
        step(true);
    }

    function onPoll(code as Number, data) as Void {
        if (!answered(code, data)) { return; }
        var running = data["running"];
        var mine = data["training"];
        var t = Model.training;
        if (t != null && Model.running()) {
            if (mine instanceof Dictionary) {
                if (mine["ended"] == true || mine["archived"] == true) {
                    // Finished or discarded on the phone.
                    if (!Sync.dirty()) { Sync.drop(); Nav.update(); }
                    done();
                    return;
                }
                var s = Sync.state;
                if (s != null && (s["pull"] == true || mine["revision"] > s["revision"]) && !Sync.dirty()) {
                    load(t["clientId"]);
                    return;
                }
            } else if (running instanceof Dictionary && !Sync.dirty() && Sync.state != null && Sync.state["base"] != null) {
                // The server never took this training (another one was already in progress, so
                // it was kept as an issue on the phone): join the one in progress.
                load(null);
                return;
            }
        } else if (running instanceof Dictionary && !Sync.dirty()) {
            // A training was started elsewhere: show it.
            load(null);
            return;
        }
        done();
    }

    function load(clientId) as Void {
        rpc("watch_training", { "training" => clientId }, :onTraining);
    }

    function onTraining(code as Number, data) as Void {
        if (!answered(code, data)) { return; }
        var row = data["training"];
        if (row instanceof Dictionary && !Sync.dirty()) {
            var fresh = Sync.fromServer(row);
            if (fresh["end"] == null && fresh["archived"] != true) {
                Sync.replace(fresh);
            } else {
                Sync.drop();
            }
            Nav.update();
        }
        done();
    }
}
