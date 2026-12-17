import Toybox.Application;
import Toybox.Communications;
import Toybox.Cryptography;
import Toybox.Lang;
import Toybox.StringUtil;

// Login through Supabase Auth's OAuth server (authorization code with PKCE):
// the watch asks Garmin Connect on the phone to open the Reps login and consent
// page; the phone hands the code back, and the watch swaps it for tokens.
// Tokens stay on the watch (Storage) and are refreshed before they run out.
module Auth {
    // { "access", "refresh", "expires" (ms) } or null
    var tokens as Dictionary or Null = null;
    // What the login screen shows under its button.
    var status as String = "";
    var refreshing as Boolean = false;
    var waiters as Array = [];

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

    /** "+/" → "-_" and no "=": base64url, as PKCE wants it. */
    function base64url(bytes as ByteArray) as String {
        var b64 = StringUtil.convertEncodedString(bytes, {
            :fromRepresentation => StringUtil.REPRESENTATION_BYTE_ARRAY,
            :toRepresentation => StringUtil.REPRESENTATION_STRING_BASE64
        }) as String;
        var chars = b64.toCharArray();
        var out = "";
        for (var i = 0; i < chars.size(); i++) {
            var c = chars[i];
            if (c == '=') { continue; }
            out += c == '+' ? "-" : (c == '/' ? "_" : c.toString());
        }
        return out;
    }

    function challengeFor(verifier as String) as String {
        var bytes = StringUtil.convertEncodedString(verifier, {
            :fromRepresentation => StringUtil.REPRESENTATION_STRING_PLAIN_TEXT,
            :toRepresentation => StringUtil.REPRESENTATION_BYTE_ARRAY
        }) as ByteArray;
        var hash = new Cryptography.Hash({ :algorithm => Cryptography.HASH_SHA256 });
        hash.update(bytes);
        return base64url(hash.digest());
    }

    /** Opens the login on the phone. */
    function start() as Void {
        var verifier = base64url(Cryptography.randomBytes(32));
        var state = base64url(Cryptography.randomBytes(12));
        Application.Storage.setValue("oauth", { "verifier" => verifier, "state" => state });
        status = "Continue on your phone";
        Communications.makeOAuthRequest(Config.URL + "/auth/v1/oauth/authorize", {
            "response_type" => "code", "client_id" => Config.CLIENT_ID, "redirect_uri" => Config.REDIRECT,
            "code_challenge" => challengeFor(verifier), "code_challenge_method" => "S256", "state" => state
        }, Config.REDIRECT, Communications.OAUTH_RESULT_TYPE_URL, { "code" => "code", "state" => "state", "error" => "error" });
    }

    /** The phone's answer: a code to swap for tokens. */
    function onOAuthMessage(msg as Communications.OAuthMessage) as Void {
        var data = msg.data;
        var pending = Application.Storage.getValue("oauth");
        if (data == null || data["code"] == null || !(pending instanceof Dictionary)) {
            status = data != null && data["error"] != null ? "Login was cancelled" : "Login did not finish. Try again.";
            Nav.update();
            return;
        }
        if (!(pending["state"] as String).equals(data["state"])) {
            status = "Login did not match. Try again.";
            Nav.update();
            return;
        }
        status = "Connecting…";
        Nav.update();
        post({
            "grant_type" => "authorization_code", "code" => data["code"], "redirect_uri" => Config.REDIRECT,
            "client_id" => Config.CLIENT_ID, "code_verifier" => pending["verifier"]
        }, :onToken);
    }

    function post(form as Dictionary, cb as Symbol) as Void {
        Communications.makeWebRequest(Config.URL + "/auth/v1/oauth/token", form, {
            :method => Communications.HTTP_REQUEST_METHOD_POST,
            :headers => { "Content-Type" => Communications.REQUEST_CONTENT_TYPE_URL_ENCODED, "apikey" => Config.KEY },
            :responseType => Communications.HTTP_RESPONSE_CONTENT_TYPE_JSON
        }, new Lang.Method(Auth, cb));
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

    function onToken(code as Number, data) as Void {
        if (code == 200 && data instanceof Dictionary && data["access_token"] != null) {
            keep(data);
            Application.Storage.deleteValue("oauth");
            status = "";
            Nav.update();
            Net.kick();
            return;
        }
        status = code < 0 ? "No connection to the phone. Try again." : "Login failed (" + code + "). Try again.";
        Nav.update();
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
        post({ "grant_type" => "refresh_token", "refresh_token" => tokens["refresh"], "client_id" => Config.CLIENT_ID }, :onRefresh);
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
            // The login was revoked (Disconnect on the phone) or ran out: log in again.
            // Nothing logged is lost: it stays on the watch and is sent after the next login.
            tokens = null;
            Application.Storage.deleteValue("auth");
            status = "Logged out. Log in again to keep saving.";
            Nav.update();
        }
        var w = waiters;
        waiters = [];
        for (var i = 0; i < w.size(); i++) { (w[i] as Method).invoke(ok); }
    }
}
