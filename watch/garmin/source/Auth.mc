import Toybox.Application;
import Toybox.Communications;
import Toybox.Lang;
import Toybox.System;
import Toybox.Timer;

// Connecting the watch: it asks the `watch` Edge Function for a pairing and shows
// its 6-digit code; in Reps on the phone (Settings → Smart watches → Add Garmin) the
// user types it and taps Allow. The watch asks every few seconds; once allowed it
// gets a normal login of that user (access and refresh token), kept on the watch
// (Storage) and refreshed with Supabase Auth before it runs out.
module Auth {
    const POLL_MS = 3000;

    // { "access", "refresh", "expires" (ms) } or null
    var tokens as Dictionary or Null = null;
    // The pairing waiting for an answer: { "id", "code", "until" (ms) } or null.
    var pairing as Dictionary or Null = null;
    // What the login screen shows under the code or the button.
    var status as String = "";
    var refreshing as Boolean = false;
    var waiters as Array = [];
    var timer as Timer.Timer or Null = null;
    var asking as Boolean = false;

    function load() as Void {
        var t = Application.Storage.getValue("auth");
        tokens = t instanceof Dictionary ? t : null;
    }

    function loggedIn() as Boolean {
        return tokens != null && tokens["refresh"] != null;
    }

    function access() as String {
        return tokens != null && tokens["access"] != null ? tokens["access"] : "";
    }

    /** "Forerunner 970", shown in Reps' Settings once connected. */
    function deviceName() as String {
        var part = System.getDeviceSettings().partNumber;
        var names = {
            "006-B4565-00" => "Forerunner 970", "006-B4432-00" => "Forerunner 165", "006-B4433-00" => "Forerunner 165",
            "006-B4426-00" => "vívoactive 5", "006-B4625-00" => "vívoactive 6"
        };
        var n = names[part];
        return n != null ? n : "Garmin watch";
    }

    function call(body as Dictionary, cb as Symbol) as Void {
        post("/functions/v1/watch", body, cb);
    }

    function post(path as String, body as Dictionary, cb as Symbol) as Void {
        Communications.makeWebRequest(Config.URL + path, body, {
            :method => Communications.HTTP_REQUEST_METHOD_POST,
            :headers => { "Content-Type" => Communications.REQUEST_CONTENT_TYPE_JSON, "apikey" => Config.KEY },
            :responseType => Communications.HTTP_RESPONSE_CONTENT_TYPE_JSON
        }, new Lang.Method(Auth, cb));
    }

    /** Log in: asks for a code to type in Reps on the phone. */
    function start() as Void {
        if (asking) { return; }
        asking = true;
        status = "Getting a code…";
        call({ "action" => "start", "name" => deviceName() }, :onStart);
    }

    function onStart(code as Number, data) as Void {
        asking = false;
        if (code != 200 || !(data instanceof Dictionary) || data["id"] == null) {
            status = code < 0 ? "No connection to the phone. Try again." : "No code (" + code + "). Try again.";
            Nav.update();
            return;
        }
        var seconds = data["expires_in"] != null ? data["expires_in"] : 600;
        pairing = { "id" => data["id"], "code" => data["code"], "until" => Model.now() + seconds.toLong() * 1000l };
        status = "";
        if (timer == null) {
            timer = new Timer.Timer();
            timer.start(new Lang.Method(Auth, :ask), POLL_MS, true);
        }
        Nav.update();
    }

    /** Every few seconds while a code is shown: allowed yet? */
    function ask() as Void {
        if (pairing == null) { stopAsking(); return; }
        if (Model.now() > pairing["until"]) {
            pairing = null;
            status = "The code ran out. Log in again.";
            stopAsking();
            Nav.update();
            return;
        }
        if (asking) { return; }
        asking = true;
        call({ "action" => "poll", "id" => pairing["id"] }, :onAnswer);
    }

    function stopAsking() as Void {
        if (timer != null) { timer.stop(); timer = null; }
    }

    function onAnswer(code as Number, data) as Void {
        asking = false;
        if (pairing == null || code != 200 || !(data instanceof Dictionary)) { return; } // asked again soon
        var s = data["status"];
        if ("allowed".equals(s) && data["access_token"] != null) {
            keep(data);
            pairing = null;
            status = "";
            stopAsking();
            Nav.update();
            Net.kick();
        } else if ("denied".equals(s) || "expired".equals(s)) {
            pairing = null;
            status = "denied".equals(s) ? "Denied on the phone." : "The code ran out. Log in again.";
            stopAsking();
            Nav.update();
        }
    }

    function keep(data as Dictionary) as Void {
        var refresh = data["refresh_token"];
        tokens = {
            "access" => data["access_token"],
            "refresh" => refresh != null ? refresh : (tokens != null ? tokens["refresh"] : null),
            "expires" => Model.now() + (data["expires_in"] != null ? data["expires_in"].toLong() : 3600l) * 1000l
        };
        Application.Storage.setValue("auth", tokens);
    }

    /**
     * Calls back with true once there is an access token that is good for at least
     * another minute, refreshing it first if needed; false without a connection.
     */
    function ensure(cb as Method) as Void {
        if (!loggedIn()) { cb.invoke(false); return; }
        if (tokens["access"] != null && tokens["expires"] - Model.now() > 60000l) { cb.invoke(true); return; }
        waiters.add(cb);
        if (refreshing) { return; }
        refreshing = true;
        post("/auth/v1/token?grant_type=refresh_token", { "refresh_token" => tokens["refresh"] }, :onRefresh);
    }

    /** The access token was refused (401): refresh it before the next request. */
    function expire() as Void {
        if (tokens != null) { tokens["expires"] = 0l; }
    }

    function onRefresh(code as Number, data) as Void {
        refreshing = false;
        var ok = code == 200 && data instanceof Dictionary && data["access_token"] != null;
        if (ok) {
            keep(data);
        } else if (code == 400 || code == 401) {
            // Disconnected in Reps (or the login ran out): connect again. Nothing logged is
            // lost: it stays on the watch and is sent after the next login.
            tokens = null;
            Application.Storage.deleteValue("auth");
            status = "Logged out. Log in again.";
            Nav.update();
        }
        var w = waiters;
        waiters = [];
        for (var i = 0; i < w.size(); i++) { (w[i] as Method).invoke(ok); }
    }
}
