import Toybox.Lang;

// Where Reps lives. The publishable key is public by design (Row Level Security
// protects the data); the watch never holds a secret key.
module Config {
    const URL = "https://tpwvkixdxrsszkrtdnrw.supabase.co";
    const KEY = "sb_publishable_jeZLYGlAocmvKA7D9awecg_JVJokwF7";
    // The watch's OAuth client, listed in private.app_clients (0021).
    const CLIENT_ID = "WATCH_CLIENT_ID";
    // Where the login ends; Garmin Connect on the phone hands the code from it to the watch.
    const REDIRECT = "https://welko.github.io/fit/watch.html";
}
